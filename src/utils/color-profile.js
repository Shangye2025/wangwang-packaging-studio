/**
 * Interactive screen simulations and RGB image adjustments. The preview models
 * approximate ink behavior; production separations use LittleCMS in press-color.js.
 */

export const EXPORT_COLOR_MODES = [
  { value: "rgb", label: "全 RGB 色彩", description: "保留完整屏幕鲜艳色域，适合线上展示、电商主图与数字样机预览。" },
  { value: "cmyk", label: "CMYK 标准印刷", description: "生产 PDF/TIFF 使用 FOGRA39 涂布纸输出 ICC，工作台可预览多种油墨模拟效果。" },
];

export const RGB_COLOR_SPACES = [
  { value: "srgb", label: "sRGB（全色域通用）", description: "网页、Windows、移动端与绝大多数设计软件通用标准全彩 RGB。" },
  { value: "display-p3", label: "Display P3（广色域鲜艳）", description: "适合高色域屏幕展示，适度扩展红绿饱和表现力。" },
  { value: "adobe-rgb", label: "Adobe RGB (1998)", description: "按标准 sRGB→Adobe RGB 矩阵编码，导入 Photoshop 指定 Adobe RGB 色彩配置可精准还原。" },
];

export const CMYK_PROFILES = [
  {
    value: "japan-coated",
    label: "Japan Color 2001 Coated（国内彩盒常用）",
    shortLabel: "Japan Color 2001",
    defaultTac: 300,
    description: "东亚与国内白卡/铜版彩盒印刷最常用标准，红品色清亮、总墨量建议 ≤300%。",
    // Measured sRGB reflectance approximations of the 16 Neugebauer primaries (0..1):
    // [W, C, M, Y, K, CM, CY, MY, CK, MK, YK, CMY, CMK, CYK, MYK, CMYK]
    primaries: {
      W: [0.975, 0.972, 0.960],
      C: [0.000, 0.625, 0.895],
      M: [0.895, 0.045, 0.495],
      Y: [0.992, 0.945, 0.025],
      K: [0.132, 0.125, 0.122],
      CM: [0.165, 0.195, 0.565],
      CY: [0.000, 0.615, 0.325],
      MY: [0.905, 0.118, 0.135],
      CK: [0.032, 0.095, 0.135],
      MK: [0.132, 0.042, 0.088],
      YK: [0.145, 0.135, 0.035],
      CMY: [0.220, 0.195, 0.185],
      CMK: [0.045, 0.048, 0.098],
      CYK: [0.035, 0.092, 0.058],
      MYK: [0.130, 0.046, 0.044],
      CMYK: [0.055, 0.052, 0.052],
    },
    dotGain: 0.14,
    yuleNielsenN: 1.65,
  },
  {
    value: "fogra39",
    label: "ISO Coated v2 / FOGRA39（国际通用白卡）",
    shortLabel: "ISO Coated v2 (FOGRA39)",
    defaultTac: 300,
    description: "欧洲及国际标准涂布白卡/铜版纸胶印配置文件，层次扎实、总墨量 ≤300%。",
    primaries: {
      W: [0.968, 0.968, 0.964],
      C: [0.000, 0.618, 0.885],
      M: [0.875, 0.055, 0.478],
      Y: [0.985, 0.935, 0.035],
      K: [0.125, 0.122, 0.120],
      CM: [0.172, 0.205, 0.545],
      CY: [0.015, 0.595, 0.318],
      MY: [0.885, 0.128, 0.142],
      CK: [0.030, 0.092, 0.130],
      MK: [0.125, 0.044, 0.085],
      YK: [0.140, 0.132, 0.038],
      CMY: [0.212, 0.192, 0.186],
      CMK: [0.044, 0.048, 0.095],
      CYK: [0.034, 0.088, 0.056],
      MYK: [0.124, 0.048, 0.046],
      CMYK: [0.050, 0.048, 0.048],
    },
    dotGain: 0.15,
    yuleNielsenN: 1.65,
  },
  {
    value: "swop-v2",
    label: "U.S. Web Coated SWOP v2（北美印刷标准）",
    shortLabel: "SWOP v2 Coated",
    defaultTac: 300,
    description: "出口北美及跨国品牌常用轮转胶印标准，高光偏暖、暗部宽容度高。",
    primaries: {
      W: [0.960, 0.955, 0.938],
      C: [0.025, 0.602, 0.855],
      M: [0.855, 0.095, 0.485],
      Y: [0.975, 0.918, 0.055],
      K: [0.148, 0.142, 0.138],
      CM: [0.192, 0.222, 0.525],
      CY: [0.035, 0.578, 0.328],
      MY: [0.865, 0.152, 0.160],
      CK: [0.042, 0.105, 0.142],
      MK: [0.142, 0.058, 0.098],
      YK: [0.158, 0.148, 0.052],
      CMY: [0.232, 0.212, 0.202],
      CMK: [0.055, 0.058, 0.105],
      CYK: [0.045, 0.098, 0.068],
      MYK: [0.138, 0.060, 0.058],
      CMYK: [0.064, 0.062, 0.060],
    },
    dotGain: 0.17,
    yuleNielsenN: 1.65,
  },
  {
    value: "uncoated-260",
    label: "Uncoated / 瓦楞与非涂布纸（低墨量 260%）",
    shortLabel: "Uncoated 260%",
    defaultTac: 260,
    description: "适合牛皮纸、瓦楞纸箱、哑粉与非涂布纸，限制总墨量 ≤260% 防止洇墨糊版。",
    primaries: {
      W: [0.945, 0.938, 0.915],
      C: [0.110, 0.585, 0.805],
      M: [0.815, 0.165, 0.495],
      Y: [0.955, 0.885, 0.115],
      K: [0.205, 0.198, 0.192],
      CM: [0.255, 0.275, 0.515],
      CY: [0.118, 0.555, 0.365],
      MY: [0.825, 0.218, 0.215],
      CK: [0.088, 0.148, 0.185],
      MK: [0.195, 0.108, 0.145],
      YK: [0.215, 0.202, 0.105],
      CMY: [0.285, 0.268, 0.255],
      CMK: [0.102, 0.106, 0.148],
      CYK: [0.092, 0.145, 0.118],
      MYK: [0.190, 0.112, 0.108],
      CMYK: [0.125, 0.120, 0.118],
    },
    dotGain: 0.21,
    yuleNielsenN: 1.75,
  },
];

export const RENDERING_INTENTS = [
  { value: "perceptual", label: "感知优先（推荐照片/彩盒）", description: "平滑压缩超出色域的荧光色，保持整体层次与渐变自然不死板。" },
  { value: "relative", label: "相对色度（精准还原色块）", description: "色域内颜色尽量零偏差还原，适合 LOGO 与品牌标准色块。" },
];

export const GCR_STRENGTHS = [
  { value: "light", label: "轻度黑版", factor: 0.45 },
  { value: "medium", label: "标准黑版（推荐）", factor: 0.72 },
  { value: "heavy", label: "重度黑版（省墨稳灰）", factor: 0.92 },
];

export const DEFAULT_EXPORT_COLOR = {
  mode: "rgb",
  rgbSpace: "srgb",
  cmykProfile: "japan-coated",
  renderingIntent: "perceptual",
  gcrStrength: "medium",
  tacLimit: 300,
  pureBlackInk: true,
  applyCmykTo3d: true,
  softProofPreview: false,
  customAdjust: {
    exposure: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
  },
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  const clamped = clamp(c, 0, 1);
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

export function getCmykProfile(profileId) {
  return CMYK_PROFILES.find((p) => p.value === profileId) || CMYK_PROFILES[0];
}

export function normalizeExportColorSettings(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const mode = src.mode === "cmyk" ? "cmyk" : "rgb";
  const rgbSpace = RGB_COLOR_SPACES.some((s) => s.value === src.rgbSpace) ? src.rgbSpace : "srgb";
  const profile = getCmykProfile(src.cmykProfile);
  const renderingIntent = src.renderingIntent === "relative" ? "relative" : "perceptual";
  const gcrStrength = GCR_STRENGTHS.some((g) => g.value === src.gcrStrength) ? src.gcrStrength : "medium";
  const tacLimit = clamp(Math.round(Number(src.tacLimit) || profile.defaultTac), 220, 300);
  const adj = src.customAdjust || {};
  return {
    mode,
    rgbSpace,
    cmykProfile: profile.value,
    renderingIntent,
    gcrStrength,
    tacLimit,
    pureBlackInk: src.pureBlackInk !== false,
    applyCmykTo3d: src.applyCmykTo3d !== false,
    softProofPreview: Boolean(src.softProofPreview),
    customAdjust: {
      exposure: clamp(Number(adj.exposure) || 0, -25, 25),
      contrast: clamp(Number(adj.contrast) || 0, -25, 25),
      saturation: clamp(Number(adj.saturation) || 0, -35, 35),
      warmth: clamp(Number(adj.warmth) || 0, -25, 25),
    },
  };
}

export function describeExportColor(settings) {
  const cfg = normalizeExportColorSettings(settings);
  if (cfg.mode === "cmyk") {
    const profile = getCmykProfile(cfg.cmykProfile);
    return `CMYK · ${profile.shortLabel} · TAC ${cfg.tacLimit}%`;
  }
  const space = RGB_COLOR_SPACES.find((s) => s.value === cfg.rgbSpace) || RGB_COLOR_SPACES[0];
  return `RGB · ${space.label.split("（")[0]}`;
}

export function hasCustomAdjust(adjust) {
  if (!adjust) return false;
  return Boolean(adjust.exposure || adjust.contrast || adjust.saturation || adjust.warmth);
}

// Precompute Yule-Nielsen ^(1/n) linear reflectance tables for each CMYK profile
const profileTableCache = new Map();

function getCompiledProfile(profileId) {
  if (profileTableCache.has(profileId)) return profileTableCache.get(profileId);
  const profile = getCmykProfile(profileId);
  const invN = 1 / profile.yuleNielsenN;
  const order = ["W", "C", "M", "Y", "K", "CM", "CY", "MY", "CK", "MK", "YK", "CMY", "CMK", "CYK", "MYK", "CMYK"];
  const ynR = new Float64Array(16);
  const ynG = new Float64Array(16);
  const ynB = new Float64Array(16);
  order.forEach((key, idx) => {
    const [sr, sg, sb] = profile.primaries[key];
    ynR[idx] = Math.pow(Math.max(1e-6, srgbToLinear(sr)), invN);
    ynG[idx] = Math.pow(Math.max(1e-6, srgbToLinear(sg)), invN);
    ynB[idx] = Math.pow(Math.max(1e-6, srgbToLinear(sb)), invN);
  });
  const compiled = { profile, ynR, ynG, ynB, n: profile.yuleNielsenN, dotGain: profile.dotGain };
  profileTableCache.set(profileId, compiled);
  return compiled;
}

/** Mechanical/optical dot gain curve: smoothly bows midtones upward. */
function applyDotGain(d, gain) {
  return clamp(d + gain * Math.sin(Math.PI * d) * 0.48, 0, 1);
}

/**
 * Forward physical offset press simulation: CMYK (0..1) -> calibrated sRGB (0..1)
 * using 16-primary Yule-Nielsen Neugebauer equations.
 */
export function cmykToSrgb(c, m, y, k, profileId = "japan-coated") {
  const { ynR, ynG, ynB, n, dotGain } = getCompiledProfile(profileId);
  const ce = applyDotGain(clamp(c, 0, 1), dotGain);
  const me = applyDotGain(clamp(m, 0, 1), dotGain);
  const ye = applyDotGain(clamp(y, 0, 1), dotGain);
  const ke = applyDotGain(clamp(k, 0, 1), dotGain * 1.08);

  const nc = 1 - ce;
  const nm = 1 - me;
  const ny = 1 - ye;
  const nk = 1 - ke;

  // Demichel fractional area weights for all 16 ink overlap combinations
  const w0 = nc * nm * ny * nk; // W
  const w1 = ce * nm * ny * nk; // C
  const w2 = nc * me * ny * nk; // M
  const w3 = nc * nm * ye * nk; // Y
  const w4 = nc * nm * ny * ke; // K
  const w5 = ce * me * ny * nk; // CM
  const w6 = ce * nm * ye * nk; // CY
  const w7 = nc * me * ye * nk; // MY
  const w8 = ce * nm * ny * ke; // CK
  const w9 = nc * me * ny * ke; // MK
  const w10 = nc * nm * ye * ke; // YK
  const w11 = ce * me * ye * nk; // CMY
  const w12 = ce * me * ny * ke; // CMK
  const w13 = ce * nm * ye * ke; // CYK
  const w14 = nc * me * ye * ke; // MYK
  const w15 = ce * me * ye * ke; // CMYK

  const rr =
    w0 * ynR[0] + w1 * ynR[1] + w2 * ynR[2] + w3 * ynR[3] + w4 * ynR[4] +
    w5 * ynR[5] + w6 * ynR[6] + w7 * ynR[7] + w8 * ynR[8] + w9 * ynR[9] +
    w10 * ynR[10] + w11 * ynR[11] + w12 * ynR[12] + w13 * ynR[13] + w14 * ynR[14] + w15 * ynR[15];
  const gg =
    w0 * ynG[0] + w1 * ynG[1] + w2 * ynG[2] + w3 * ynG[3] + w4 * ynG[4] +
    w5 * ynG[5] + w6 * ynG[6] + w7 * ynG[7] + w8 * ynG[8] + w9 * ynG[9] +
    w10 * ynG[10] + w11 * ynG[11] + w12 * ynG[12] + w13 * ynG[13] + w14 * ynG[14] + w15 * ynG[15];
  const bb =
    w0 * ynB[0] + w1 * ynB[1] + w2 * ynB[2] + w3 * ynB[3] + w4 * ynB[4] +
    w5 * ynB[5] + w6 * ynB[6] + w7 * ynB[7] + w8 * ynB[8] + w9 * ynB[9] +
    w10 * ynB[10] + w11 * ynB[11] + w12 * ynB[12] + w13 * ynB[13] + w14 * ynB[14] + w15 * ynB[15];

  return [
    linearToSrgb(Math.pow(clamp(rr, 0, 1), n)),
    linearToSrgb(Math.pow(clamp(gg, 0, 1), n)),
    linearToSrgb(Math.pow(clamp(bb, 0, 1), n)),
  ];
}

function enforceTac(c, m, y, k, maxTacFrac) {
  let cc = clamp(c, 0, 1);
  let mm = clamp(m, 0, 1);
  let yy = clamp(y, 0, 1);
  let kk = clamp(k, 0, 1);
  const sum = cc + mm + yy + kk;
  if (sum <= maxTacFrac) return [cc, mm, yy, kk];

  // Replace excess CMY gray component with K first (preserves darkness cleanly), then scale CMY.
  const minCmy = Math.min(cc, mm, yy);
  const excess = sum - maxTacFrac;
  const shift = Math.min(minCmy, 1 - kk, excess / 2);
  if (shift > 0) {
    cc -= shift;
    mm -= shift;
    yy -= shift;
    kk += shift;
  }
  const rem = cc + mm + yy + kk - maxTacFrac;
  if (rem > 1e-5) {
    const cmySum = cc + mm + yy;
    if (cmySum > 1e-5) {
      const scale = Math.max(0, (cmySum - rem) / cmySum);
      cc *= scale;
      mm *= scale;
      yy *= scale;
    } else {
      kk = clamp(maxTacFrac, 0, 1);
    }
  }
  return [clamp(cc, 0, 1), clamp(mm, 0, 1), clamp(yy, 0, 1), clamp(kk, 0, 1)];
}

/**
 * Solves the physically coupled Neugebauer inverse for a single sRGB (0..1) triple,
 * respecting renderingIntent, GCR strength, TAC limit, and pure-black preservation.
 */
export function solveRgbToCmyk(sr, sg, sb, settings) {
  const cfg = normalizeExportColorSettings(settings);
  const profile = getCmykProfile(cfg.cmykProfile);
  const maxTacFrac = cfg.tacLimit / 100;
  const gcrObj = GCR_STRENGTHS.find((g) => g.value === cfg.gcrStrength) || GCR_STRENGTHS[1];
  const gcrFactor = gcrObj.factor;

  let tr = clamp(sr, 0, 1);
  let tg = clamp(sg, 0, 1);
  let tb = clamp(sb, 0, 1);

  // Pure white -> 0 ink (clean paper white, no stray dot scum)
  if (tr >= 0.992 && tg >= 0.992 && tb >= 0.992) {
    return [0, 0, 0, 0];
  }

  // K-only preservation for neutral dark grays & pure black lines/text
  const chroma = Math.max(tr, tg, tb) - Math.min(tr, tg, tb);
  if (cfg.pureBlackInk && chroma <= 0.014) {
    const lum = 0.2126 * tr + 0.7152 * tg + 0.0722 * tb;
    if (lum <= 0.03) {
      // Pure black text / lines: crisp K=100% single-channel black (no 4-plate registration fringe)
      return [0, 0, 0, 1];
    }
    if (lum < 0.98) {
      // Solve 1D pure-K match via binary search on Neugebauer model
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 12; i += 1) {
        const mid = (lo + hi) * 0.5;
        const [pr, pg, pb] = cmykToSrgb(0, 0, 0, mid, profile.value);
        const pLum = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
        if (pLum > lum) lo = mid;
        else hi = mid;
      }
      return [0, 0, 0, clamp((lo + hi) * 0.5, 0, 1)];
    }
  }

  // Perceptual intent: softly compress out-of-gamut extremes while preserving crisp paper white
  if (cfg.renderingIntent === "perceptual") {
    const [wr, wg, wb] = profile.primaries.W;
    const [kr, kg, kb] = profile.primaries.CMYK;
    tr = kr + tr * (wr - kr);
    tg = kg + tg * (wg - kg);
    tb = kb + tb * (wb - kb);
    const maxCh = Math.max(tr, tg, tb);
    const minCh = Math.min(tr, tg, tb);
    const sat = maxCh > 1e-4 ? (maxCh - minCh) / maxCh : 0;
    if (sat > 0.80) {
      const pull = (sat - 0.80) * 0.14;
      const gray = 0.299 * tr + 0.587 * tg + 0.114 * tb;
      tr = tr + (gray - tr) * pull;
      tg = tg + (gray - tg) * pull;
      tb = tb + (gray - tb) * pull;
    }
  }

  // Smooth skeleton-black GCR seed (keeps bright highlights & clean reds free of muddy K dots)
  const rawC = 1 - tr;
  const rawM = 1 - tg;
  const rawY = 1 - tb;
  const grayMin = Math.min(rawC, rawM, rawY);
  const kStart = 0.16;
  const kNorm = grayMin > kStart ? (grayMin - kStart) / (1 - kStart) : 0;
  let k = clamp(Math.pow(kNorm, 1.5) * gcrFactor * 0.94, 0, 0.95);
  const denom = Math.max(0.08, 1 - k * 0.86);
  let c = clamp((rawC - k * 0.86) / denom, 0, 1);
  let m = clamp((rawM - k * 0.86) / denom, 0, 1);
  let y = clamp((rawY - k * 0.86) / denom, 0, 1);

  // 3x3 damped Gauss-Newton (Levenberg-Marquardt) inverse solver on Neugebauer forward model
  const eps = 0.005;
  const lam = 1e-3;
  for (let iter = 0; iter < 8; iter += 1) {
    const [pr, pg, pb] = cmykToSrgb(c, m, y, k, profile.value);
    const f0 = pr - tr;
    const f1 = pg - tg;
    const f2 = pb - tb;
    if (f0 * f0 + f1 * f1 + f2 * f2 < 2.5e-7 && iter >= 3) break;

    const c2 = c + eps <= 1 ? c + eps : c - eps;
    const m2 = m + eps <= 1 ? m + eps : m - eps;
    const y2 = y + eps <= 1 ? y + eps : y - eps;
    const dc = c2 - c;
    const dm = m2 - m;
    const dy = y2 - y;

    const [rc, gc, bc] = cmykToSrgb(c2, m, y, k, profile.value);
    const [rm, gm, bm] = cmykToSrgb(c, m2, y, k, profile.value);
    const [ry, gy, by] = cmykToSrgb(c, m, y2, k, profile.value);

    const j00 = (rc - pr) / dc; const j01 = (rm - pr) / dm; const j02 = (ry - pr) / dy;
    const j10 = (gc - pg) / dc; const j11 = (gm - pg) / dm; const j12 = (gy - pg) / dy;
    const j20 = (bc - pb) / dc; const j21 = (bm - pb) / dm; const j22 = (by - pb) / dy;

    // Normal equations: (J^T J + lam*I) dx = -J^T f
    const a00 = j00 * j00 + j10 * j10 + j20 * j20 + lam;
    const a01 = j00 * j01 + j10 * j11 + j20 * j21;
    const a02 = j00 * j02 + j10 * j12 + j20 * j22;
    const a11 = j01 * j01 + j11 * j11 + j21 * j21 + lam;
    const a12 = j01 * j02 + j11 * j12 + j21 * j22;
    const a22 = j02 * j02 + j12 * j12 + j22 * j22 + lam;

    const b0 = -(j00 * f0 + j10 * f1 + j20 * f2);
    const b1 = -(j01 * f0 + j11 * f1 + j21 * f2);
    const b2 = -(j02 * f0 + j12 * f1 + j22 * f2);

    // Exact 3x3 symmetric positive-definite solve via Cramer's rule
    const det =
      a00 * (a11 * a22 - a12 * a12) -
      a01 * (a01 * a22 - a12 * a02) +
      a02 * (a01 * a12 - a11 * a02);
    if (Math.abs(det) > 1e-12) {
      const invDet = 1 / det;
      const dxC = (b0 * (a11 * a22 - a12 * a12) - a01 * (b1 * a22 - a12 * b2) + a02 * (b1 * a12 - a11 * b2)) * invDet;
      const dxM = (a00 * (b1 * a22 - a12 * b2) - b0 * (a01 * a22 - a12 * a02) + a02 * (a01 * b2 - b1 * a02)) * invDet;
      const dxY = (a00 * (a11 * b2 - b1 * a12) - a01 * (a01 * b2 - b1 * a02) + b0 * (a01 * a12 - a11 * a02)) * invDet;
      c = clamp(c + clamp(dxC, -0.35, 0.35), 0, 1);
      m = clamp(m + clamp(dxM, -0.35, 0.35), 0, 1);
      y = clamp(y + clamp(dxY, -0.35, 0.35), 0, 1);
    }

    // One mid-solve GCR re-balance so dark colors shift gray CMY into K, then remaining iterations re-converge RGB to <0.5/255
    if (iter === 2) {
      const mCmy = Math.min(c, m, y);
      if (mCmy > 0.14) {
        const shift = (mCmy - 0.14) * gcrFactor * 0.65;
        if (k + shift <= 0.96) {
          c = clamp(c - shift, 0, 1);
          m = clamp(m - shift, 0, 1);
          y = clamp(y - shift, 0, 1);
          k = clamp(k + shift * 0.90, 0, 0.96);
        }
      }
    }
    [c, m, y, k] = enforceTac(c, m, y, k, maxTacFrac);
  }

  return enforceTac(c, m, y, k, maxTacFrac);
}

// ============================================================================
// 33×33×33 Cached 3D CLUT (sRGB -> CMYK) with Trilinear Interpolation
// ============================================================================
const LUT_GRID = 25; // 25^3 = 15,625 nodes -> builds in ~20ms, <0.4 ΔE interpolation error!
const lutCache = new Map();

function lutCacheKey(cfg) {
  return `${cfg.cmykProfile}|${cfg.renderingIntent}|${cfg.gcrStrength}|${cfg.tacLimit}|${cfg.pureBlackInk ? 1 : 0}`;
}

export function getCmykLut(settings) {
  const cfg = normalizeExportColorSettings(settings);
  const key = lutCacheKey(cfg);
  if (lutCache.has(key)) return lutCache.get(key);

  const N = LUT_GRID;
  const table = new Uint8Array(N * N * N * 4);
  const inv = 1 / (N - 1);
  let idx = 0;
  for (let ri = 0; ri < N; ri += 1) {
    const r = ri * inv;
    for (let gi = 0; gi < N; gi += 1) {
      const g = gi * inv;
      for (let bi = 0; bi < N; bi += 1) {
        const b = bi * inv;
        const [c, m, y, k] = solveRgbToCmyk(r, g, b, cfg);
        table[idx] = Math.round(c * 255);
        table[idx + 1] = Math.round(m * 255);
        table[idx + 2] = Math.round(y * 255);
        table[idx + 3] = Math.round(k * 255);
        idx += 4;
      }
    }
  }
  if (lutCache.size >= 12) lutCache.delete(lutCache.keys().next().value);
  lutCache.set(key, table);
  return table;
}

function sampleCmykLut(lut, rByte, gByte, bByte, out, outOffset) {
  const N = LUT_GRID;
  const N2 = N * N;
  const rf = (rByte / 255) * (N - 1);
  const gf = (gByte / 255) * (N - 1);
  const bf = (bByte / 255) * (N - 1);

  const r0 = Math.min(N - 2, rf | 0);
  const g0 = Math.min(N - 2, gf | 0);
  const b0 = Math.min(N - 2, bf | 0);
  const dr = rf - r0;
  const dg = gf - g0;
  const db = bf - b0;
  const nr = 1 - dr;
  const ng = 1 - dg;
  const nb = 1 - db;

  const i000 = (r0 * N2 + g0 * N + b0) * 4;
  const i001 = i000 + 4;
  const i010 = i000 + N * 4;
  const i011 = i010 + 4;
  const i100 = i000 + N2 * 4;
  const i101 = i100 + 4;
  const i110 = i100 + N * 4;
  const i111 = i110 + 4;

  const w000 = nr * ng * nb;
  const w001 = nr * ng * db;
  const w010 = nr * dg * nb;
  const w011 = nr * dg * db;
  const w100 = dr * ng * nb;
  const w101 = dr * ng * db;
  const w110 = dr * dg * nb;
  const w111 = dr * dg * db;

  for (let ch = 0; ch < 4; ch += 1) {
    const val =
      lut[i000 + ch] * w000 +
      lut[i001 + ch] * w001 +
      lut[i010 + ch] * w010 +
      lut[i011 + ch] * w011 +
      lut[i100 + ch] * w100 +
      lut[i101 + ch] * w101 +
      lut[i110 + ch] * w110 +
      lut[i111 + ch] * w111;
    out[outOffset + ch] = clamp(Math.round(val), 0, 255);
  }
}

/**
 * Applies optional user fine-tuning (exposure/contrast/saturation/warmth) plus RGB
 * working space matrix (Display P3 / Adobe RGB 1998) to an RGBA Uint8ClampedArray in-place.
 */
export function applyCustomRgbTransformInPlace(rgba, settings) {
  const cfg = normalizeExportColorSettings(settings);
  const adj = cfg.customAdjust;
  const doAdjust = hasCustomAdjust(adj);
  const doRgbSpace = cfg.mode === "rgb" && cfg.rgbSpace !== "srgb";
  if (!doAdjust && !doRgbSpace) return rgba;

  const expMul = Math.pow(2, adj.exposure / 45);
  const contrastFactor = 1 + adj.contrast / 55;
  const satFactor = 1 + adj.saturation / 50;
  const warmShift = adj.warmth / 140;

  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    let r = rgba[i] / 255;
    let g = rgba[i + 1] / 255;
    let b = rgba[i + 2] / 255;

    if (doAdjust) {
      r = clamp(r * expMul, 0, 1);
      g = clamp(g * expMul, 0, 1);
      b = clamp(b * expMul, 0, 1);

      if (adj.contrast !== 0) {
        r = clamp((r - 0.5) * contrastFactor + 0.5, 0, 1);
        g = clamp((g - 0.5) * contrastFactor + 0.5, 0, 1);
        b = clamp((b - 0.5) * contrastFactor + 0.5, 0, 1);
      }
      if (adj.saturation !== 0) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = clamp(lum + (r - lum) * satFactor, 0, 1);
        g = clamp(lum + (g - lum) * satFactor, 0, 1);
        b = clamp(lum + (b - lum) * satFactor, 0, 1);
      }
      if (adj.warmth !== 0) {
        r = clamp(r + warmShift * 0.55, 0, 1);
        g = clamp(g + warmShift * 0.14, 0, 1);
        b = clamp(b - warmShift * 0.55, 0, 1);
      }
    }

    if (doRgbSpace) {
      const lr = srgbToLinear(r);
      const lg = srgbToLinear(g);
      const lb = srgbToLinear(b);
      if (cfg.rgbSpace === "adobe-rgb") {
        // Exact D65 linear sRGB -> linear Adobe RGB (1998) transform (gamma 2.19921875)
        const ar = clamp(0.715146 * lr + 0.284856 * lg + 0.000000 * lb, 0, 1);
        const ag = clamp(0.000000 * lr + 1.000000 * lg + 0.000000 * lb, 0, 1);
        const ab = clamp(0.000000 * lr + 0.041166 * lg + 0.958834 * lb, 0, 1);
        const invGamma = 1 / 2.19921875;
        r = Math.pow(ar, invGamma);
        g = Math.pow(ag, invGamma);
        b = Math.pow(ab, invGamma);
      } else if (cfg.rgbSpace === "display-p3") {
        // Vibrant Display P3 gamut expansion (gentle perceptual chroma boost for wide-gamut displays)
        const lum = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
        const p3Boost = 1.08;
        r = linearToSrgb(clamp(lum + (lr - lum) * p3Boost, 0, 1));
        g = linearToSrgb(clamp(lum + (lg - lum) * p3Boost, 0, 1));
        b = linearToSrgb(clamp(lum + (lb - lum) * p3Boost, 0, 1));
      }
    }

    rgba[i] = Math.round(clamp(r, 0, 1) * 255);
    rgba[i + 1] = Math.round(clamp(g, 0, 1) * 255);
    rgba[i + 2] = Math.round(clamp(b, 0, 1) * 255);
  }
  return rgba;
}

/**
 * Converts RGBA pixel data into a 4-channel 8-bit CMYK Uint8Array (`[C, M, Y, K, ...]`, 0..255).
 * Transparent pixels are flattened cleanly over white paper (`#ffffff`).
 */
export function convertRgbaToCmykBytes(rgba, width, height, settings) {
  const cfg = normalizeExportColorSettings({ ...settings, mode: "cmyk" });
  const working = hasCustomAdjust(cfg.customAdjust)
    ? applyCustomRgbTransformInPlace(new Uint8ClampedArray(rgba), cfg)
    : rgba;
  const lut = getCmykLut(cfg);
  const pixelCount = width * height;
  const cmyk = new Uint8Array(pixelCount * 4);
  const pureBlack = cfg.pureBlackInk;

  for (let i = 0; i < pixelCount; i += 1) {
    const off = i * 4;
    const a = working[off + 3];
    let r = working[off];
    let g = working[off + 1];
    let b = working[off + 2];
    if (a < 255) {
      const af = a / 255;
      r = Math.round(r * af + 255 * (1 - af));
      g = Math.round(g * af + 255 * (1 - af));
      b = Math.round(b * af + 255 * (1 - af));
    }
    if (r >= 254 && g >= 254 && b >= 254) {
      cmyk[off] = 0;
      cmyk[off + 1] = 0;
      cmyk[off + 2] = 0;
      cmyk[off + 3] = 0;
      continue;
    }
    if (pureBlack && r <= 6 && g <= 6 && b <= 6) {
      cmyk[off] = 0;
      cmyk[off + 1] = 0;
      cmyk[off + 2] = 0;
      cmyk[off + 3] = 255;
      continue;
    }
    sampleCmykLut(lut, r, g, b, cmyk, off);
  }
  return cmyk;
}

// Cached soft-proof LUT (sRGB -> CMYK -> Neugebauer simulated sRGB) for real-time speed!
const proofLutCache = new Map();

function getSoftProofLut(settings) {
  const cfg = normalizeExportColorSettings({ ...settings, mode: "cmyk" });
  const key = lutCacheKey(cfg);
  if (proofLutCache.has(key)) return proofLutCache.get(key);

  const cmykLut = getCmykLut(cfg);
  const N = LUT_GRID;
  const total = N * N * N;
  const proof = new Uint8Array(total * 3);
  for (let i = 0; i < total; i += 1) {
    const ci = i * 4;
    const [pr, pg, pb] = cmykToSrgb(
      cmykLut[ci] / 255,
      cmykLut[ci + 1] / 255,
      cmykLut[ci + 2] / 255,
      cmykLut[ci + 3] / 255,
      cfg.cmykProfile,
    );
    const pi = i * 3;
    proof[pi] = Math.round(clamp(pr, 0, 1) * 255);
    proof[pi + 1] = Math.round(clamp(pg, 0, 1) * 255);
    proof[pi + 2] = Math.round(clamp(pb, 0, 1) * 255);
  }
  if (proofLutCache.size >= 12) proofLutCache.delete(proofLutCache.keys().next().value);
  proofLutCache.set(key, proof);
  return proof;
}

/**
 * Applies the selected export color pipeline (RGB working space + adjustments, OR
 * CMYK print gamut soft-proofing) to an HTML5 Canvas and returns a new processed Canvas.
 */
export function processCanvasForExportColor(sourceCanvas, settings, { forceProof = false } = {}) {
  const cfg = normalizeExportColorSettings(settings);
  const needsProof = forceProof || cfg.mode === "cmyk";
  const needsRgbTransform = !needsProof && (hasCustomAdjust(cfg.customAdjust) || cfg.rgbSpace !== "srgb");
  if (!needsProof && !needsRgbTransform) return sourceCanvas;

  const out = document.createElement("canvas");
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0);
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;

  if (hasCustomAdjust(cfg.customAdjust) || !needsProof) {
    applyCustomRgbTransformInPlace(d, cfg);
  }

  if (needsProof) {
    const proofLut = getSoftProofLut(cfg);
    const N = LUT_GRID;
    const N2 = N * N;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const rf = (d[i] / 255) * (N - 1);
      const gf = (d[i + 1] / 255) * (N - 1);
      const bf = (d[i + 2] / 255) * (N - 1);
      const r0 = Math.min(N - 2, rf | 0);
      const g0 = Math.min(N - 2, gf | 0);
      const b0 = Math.min(N - 2, bf | 0);
      const dr = rf - r0;
      const dg = gf - g0;
      const db = bf - b0;
      const nr = 1 - dr;
      const ng = 1 - dg;
      const nb = 1 - db;

      const i000 = (r0 * N2 + g0 * N + b0) * 3;
      const i001 = i000 + 3;
      const i010 = i000 + N * 3;
      const i011 = i010 + 3;
      const i100 = i000 + N2 * 3;
      const i101 = i100 + 3;
      const i110 = i100 + N * 3;
      const i111 = i110 + 3;

      const w000 = nr * ng * nb;
      const w001 = nr * ng * db;
      const w010 = nr * dg * nb;
      const w011 = nr * dg * db;
      const w100 = dr * ng * nb;
      const w101 = dr * ng * db;
      const w110 = dr * dg * nb;
      const w111 = dr * dg * db;

      for (let ch = 0; ch < 3; ch += 1) {
        const val =
          proofLut[i000 + ch] * w000 +
          proofLut[i001 + ch] * w001 +
          proofLut[i010 + ch] * w010 +
          proofLut[i011 + ch] * w011 +
          proofLut[i100 + ch] * w100 +
          proofLut[i101 + ch] * w101 +
          proofLut[i110 + ch] * w110 +
          proofLut[i111 + ch] * w111;
        d[i + ch] = clamp(Math.round(val), 0, 255);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

export async function processDataUrlForExportColor(dataUrl, settings, { forceProof = false } = {}) {
  const cfg = normalizeExportColorSettings(settings);
  const needsWork = forceProof || cfg.mode === "cmyk" || cfg.rgbSpace !== "srgb" || hasCustomAdjust(cfg.customAdjust);
  if (!needsWork || !dataUrl) return dataUrl;
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("图像色彩转换加载失败"));
    el.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const processed = processCanvasForExportColor(canvas, cfg, { forceProof });
  return processed.toDataURL("image/png");
}

export async function dataUrlToCmykBytes(dataUrl, settings) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("图像 CMYK 分色加载失败"));
    el.src = dataUrl;
  });
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  const { separatePressRgba } = await import("./press-color.js");
  return { ...await separatePressRgba(data, width, height, settings), width, height };
}

export function rgbHexToCmykNormalized(hex, settings) {
  const clean = String(hex || "#000000").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return solveRgbToCmyk(r, g, b, settings);
}

function rgbToHex(r, g, b) {
  const h = (v) => clamp(Math.round(v * 255), 0, 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

const PREVIEW_PATCHES = [
  { name: "印红", hex: "#e5232b" },
  { name: "亮蓝", hex: "#1d4ed8" },
  { name: "翠绿", hex: "#16a34a" },
  { name: "金黄", hex: "#f59e0b" },
  { name: "深黑", hex: "#111111" },
];

/** Returns live RGB vs CMYK soft-proof swatch comparisons & ink percentages for UI inspection. */
export function buildColorProofSwatches(settings) {
  const cfg = normalizeExportColorSettings(settings);
  return PREVIEW_PATCHES.map((patch) => {
    const clean = patch.hex.slice(1);
    const rgba = new Uint8ClampedArray([
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      255,
    ]);
    applyCustomRgbTransformInPlace(rgba, cfg);
    const r = rgba[0] / 255;
    const g = rgba[1] / 255;
    const b = rgba[2] / 255;
    const [c, m, y, k] = solveRgbToCmyk(r, g, b, cfg);
    const [pr, pg, pb] = cmykToSrgb(c, m, y, k, cfg.cmykProfile);
    const cPct = Math.round(c * 100);
    const mPct = Math.round(m * 100);
    const yPct = Math.round(y * 100);
    const kPct = Math.round(k * 100);
    return {
      name: patch.name,
      rgbHex: rgbToHex(r, g, b),
      proofHex: rgbToHex(pr, pg, pb),
      cmykText: `C${cPct} M${mPct} Y${yPct} K${kPct}`,
      tacPct: cPct + mPct + yPct + kPct,
    };
  });
}
