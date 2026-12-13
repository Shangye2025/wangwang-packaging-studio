import {
  instantiate, TYPE_RGB_8, TYPE_CMYK_8, INTENT_PERCEPTUAL, INTENT_RELATIVE_COLORIMETRIC,
  cmsFLAGS_BLACKPOINTCOMPENSATION,
} from "lcms-wasm";
import wasmUrl from "lcms-wasm/dist/lcms.wasm?url&inline";
import profileUrl from "../assets/ISOcoated_v2_300_bas.icc?url&inline";
import { applyCustomRgbTransformInPlace, hasCustomAdjust, normalizeExportColorSettings } from "./color-profile.js";

export const PRESS_PROFILE_NAME = "ISO Coated v2 300% (basICColor)";
let profilePromise;
let enginePromise;

// Vite embeds both resources in the local application. fetch supports the resulting data URLs
// in Electron's file:// renderer and in the browser without any external service.
async function readResource(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("无法加载生产分色资源");
  return new Uint8Array(await response.arrayBuffer());
}

export function getPressIccProfile() {
  return profilePromise ||= readResource(profileUrl).catch(error => { profilePromise = null; throw error; });
}

async function loadEngine() {
  const [wasmBinary, iccProfile] = await Promise.all([readResource(wasmUrl), getPressIccProfile()]);
  // Blob workers have no relative base URL. Keep the wasm loader on the same
  // bundled resource even when running inside a packaged file:// application.
  const cms = await instantiate({ wasmBinary, locateFile: () => wasmUrl });
  const rgb = cms.cmsCreate_sRGBProfile();
  const cmyk = cms.cmsOpenProfileFromMem(iccProfile, iccProfile.length);
  if (!rgb || !cmyk) throw new Error("LittleCMS 无法打开生产 ICC");
  const transforms = {};
  const neutralK = new Uint8Array(256);
  try {
    for (const [key, intent] of [["perceptual", INTENT_PERCEPTUAL], ["relative", INTENT_RELATIVE_COLORIMETRIC]]) {
      transforms[key] = cms.cmsCreateTransform(rgb, TYPE_RGB_8, cmyk, TYPE_CMYK_8, intent, cmsFLAGS_BLACKPOINTCOMPENSATION);
      if (!transforms[key]) throw new Error("无法建立 sRGB 到 FOGRA39 的分色转换");
    }
    const toRgb = cms.cmsCreateTransform(cmyk, TYPE_CMYK_8, rgb, TYPE_RGB_8, INTENT_RELATIVE_COLORIMETRIC, cmsFLAGS_BLACKPOINTCOMPENSATION);
    if (!toRgb) throw new Error("无法计算单黑灰阶");
    try {
      const ramp = new Uint8Array(256 * 4);
      for (let k = 0; k < 256; k++) ramp[k * 4 + 3] = k;
      const proof = cms.cmsDoTransform(toRgb, ramp, 256);
      for (let tone = 0; tone < 256; tone++) {
        let smallest = Infinity;
        for (let k = 0; k < 256; k++) {
          const value = 0.2126 * proof[k*3] + 0.7152 * proof[k*3+1] + 0.0722 * proof[k*3+2];
          const error = Math.abs(value - tone);
          if (error < smallest) { smallest = error; neutralK[tone] = k; }
        }
      }
    } finally { cms.cmsDeleteTransform(toRgb); }
  } finally {
    cms.cmsCloseProfile(rgb);
    cms.cmsCloseProfile(cmyk);
  }
  return { cms, transforms, iccProfile, neutralK };
}

function getEngine() {
  return enginePromise ||= loadEngine().catch(error => { enginePromise = null; throw error; });
}

export async function cmykTiffToSrgb(bytes, embeddedIcc) {
  const { cms, iccProfile } = await getEngine();
  const source = embeddedIcc?.length ? embeddedIcc : iccProfile;
  const input = cms.cmsOpenProfileFromMem(source, source.length);
  if (!input) throw new Error("CMYK TIFF 的 ICC 配置无法读取，请在原软件中重新嵌入输出配置。");
  const output = cms.cmsCreate_sRGBProfile();
  let transform;
  try {
    if (cms.cmsGetColorSpaceASCII(input) !== "CMYK") throw new Error("TIFF 中的 ICC 与四色通道不匹配。");
    transform = cms.cmsCreateTransform(input, TYPE_CMYK_8, output, TYPE_RGB_8, INTENT_RELATIVE_COLORIMETRIC, cmsFLAGS_BLACKPOINTCOMPENSATION);
    if (!transform) throw new Error("此 ICC 缺少 CMYK 到显示色彩的有效转换。");
    const rgba = new Uint8ClampedArray(bytes.length);
    for (let offset = 0; offset < bytes.length; offset += 4 * 65536) {
      const band = bytes.subarray(offset, Math.min(bytes.length, offset + 4 * 65536));
      const rgb = cms.cmsDoTransform(transform, band, band.length / 4);
      for (let p = 0, j = offset; p < rgb.length; p += 3, j += 4) {
        rgba[j] = rgb[p]; rgba[j + 1] = rgb[p + 1]; rgba[j + 2] = rgb[p + 2]; rgba[j + 3] = 255;
      }
    }
    return rgba;
  } finally {
    if (transform) cms.cmsDeleteTransform(transform);
    if (output) cms.cmsCloseProfile(output);
    cms.cmsCloseProfile(input);
  }
}

// In the darkest sRGB tones JPEG noise can put otherwise neutral letters on four
// plates. Fade protection in both brightness and chroma to avoid a hard contour.
function fadeToZero(value, full, none) {
  const t = Math.max(0, Math.min(1, (value - full) / (none - full)));
  return 1 - t * t * (3 - 2 * t);
}

function protectDarkNeutral(bytes, offset, r, g, b, neutralK) {
  const peak = Math.max(r, g, b);
  if (peak >= 72) return;
  const spread = peak - Math.min(r, g, b);
  if (spread >= 20) return;
  const weight = fadeToZero(peak, 40, 72) * fadeToZero(spread, 8, 20);
  const tone = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  for (let c = 0; c < 3; c++) bytes[offset + c] = Math.round(bytes[offset + c] * (1 - weight));
  bytes[offset + 3] = Math.round(bytes[offset + 3] * (1 - weight) + neutralK[tone] * weight);
}

export async function separatePressRgba(rgba, width, height, settings, { raster = true } = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || rgba.length !== width * height * 4) {
    throw new Error("印刷稿的像素尺寸与输入数据不符");
  }
  const engine = await getEngine();
  const cfg = normalizeExportColorSettings({ ...settings, mode: "cmyk" });
  const input = hasCustomAdjust(cfg.customAdjust) ? applyCustomRgbTransformInPlace(new Uint8ClampedArray(rgba), cfg) : rgba;
  const result = new Uint8Array(input.length);
  const maxSum = Math.floor(Math.min(300, cfg.tacLimit) * 255 / 100);
  const pixels = width * height;
  const rgb = new Uint8Array(Math.min(pixels, 65536) * 3);
  for (let start = 0; start < pixels; start += 65536) {
    const count = Math.min(65536, pixels - start);
    let white = true;
    for (let p = 0; p < count; p++) {
      const i = (start + p) * 4, j = p * 3, a = input[i + 3] / 255;
      // White represents uncovered stock (including glue tabs). Preserve solid
      // black type as a single separation even under optional image adjustments.
      if (!a || (rgba[i] === rgba[i + 1] && rgba[i + 1] === rgba[i + 2] && (rgba[i] === 255 || rgba[i] === 0))) {
        const value = Math.round(255 - (255 - rgba[i]) * a);
        rgb[j] = rgb[j + 1] = rgb[j + 2] = value;
        if (value !== 255) white = false;
        continue;
      }
      for (let channel = 0; channel < 3; channel++) {
        rgb[j + channel] = Math.round(255 - (255 - input[i + channel]) * a);
        if (rgb[j + channel] !== 255) white = false;
      }
    }
    if (white) continue;
    const converted = engine.cms.cmsDoTransform(engine.transforms[cfg.renderingIntent], rgb.subarray(0, count * 3), count);
    for (let p = 0; p < count; p++) {
      const i = p * 4, j = p * 3;
      const r = rgb[j], g = rgb[j + 1], b = rgb[j + 2];
      if (r === g && g === b && (cfg.pureBlackInk || r === 0 || r === 255)) {
        converted[i] = converted[i + 1] = converted[i + 2] = 0;
        converted[i + 3] = r === 255 ? 0 : r === 0 ? 255 : engine.neutralK[r];
        continue;
      }
      if (raster && cfg.pureBlackInk) protectDarkNeutral(converted, i, r, g, b, engine.neutralK);
      const cmy = converted[i] + converted[i + 1] + converted[i + 2];
      const budget = maxSum - converted[i + 3];
      if (cmy > budget) {
        const scale = budget / cmy;
        for (let k = 0; k < 3; k++) converted[i + k] = Math.floor(converted[i + k] * scale);
      }
    }
    result.set(converted, start * 4);
  }
  return { cmykBytes: result, iccProfile: engine.iccProfile };
}
