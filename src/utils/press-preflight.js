import { getFaceSizeMm, getFaceSlots, getLidSkirtSlots, layoutSignature } from "../domain/dieline-engine.js";
import { loadHtmlImage } from "./press-artwork.js";
import { getPressDpi } from "../domain/press-resolution.js";

const faceNames = { front: "正面", back: "背面", top: "顶面", bottom: "底面", left: "左侧", right: "右侧" };

async function readPixels(layer, label) {
  const image = await loadHtmlImage(layer.url);
  if (!image?.naturalWidth || !image.naturalHeight) throw new Error(label + "无法读取原图，请重新导入。");
  return {
    w: image.naturalWidth, h: image.naturalHeight,
    sourceW: Math.min(image.naturalWidth, Number(layer.sourcePixelWidth) || image.naturalWidth),
    sourceH: Math.min(image.naturalHeight, Number(layer.sourcePixelHeight) || image.naturalHeight),
  };
}

function checkDpi(dpi, label, minimumDpi) {
  if (!Number.isFinite(dpi) || dpi + 1e-7 < minimumDpi) {
    throw new Error(label + "有效分辨率为 " + Math.floor(dpi) + " DPI。请换用更高分辨率原稿或缩小画面，本单生产输出要求至少 " + minimumDpi + " DPI。");
  }
}

// Include scaling from the canonical 3D face to the actual die panel (e.g. lid allowances and split flaps).
function placedDpi(layer, pixels, face, slot) {
  const quarter = Math.abs((Number(layer.rotation) || 0) % 180) === 90;
  const w = quarter ? face.height : face.width;
  const h = quarter ? face.width : face.height;
  const scale = Number(layer.scale) || 1;
  const fit = Math.min(w / pixels.w, h / pixels.h);
  const drawnW = (layer.fit === "contain" ? pixels.w * fit : w) * scale;
  const drawnH = (layer.fit === "contain" ? pixels.h * fit : h) * scale;
  const xDensity = 25.4 * pixels.sourceW / drawnW;
  const yDensity = 25.4 * pixels.sourceH / drawnH;
  const turned = Math.abs(slot.rotate % 180) === 90;
  const panelW = turned ? slot.panel.height : slot.panel.width;
  const panelH = turned ? slot.panel.width : slot.panel.height;
  return Math.min((quarter ? yDensity : xDensity) * face.width / panelW,
    (quarter ? xDensity : yDensity) * face.height * (slot.region.v1 - slot.region.v0) / panelH);
}

export async function assertPressArtworkResolution(layout, { textures, sheetArtworkUrl, sheetArtworkSignature, pressDpi }) {
  const minimumDpi = getPressDpi(layout.templateId, pressDpi);
  if (sheetArtworkUrl && sheetArtworkSignature && sheetArtworkSignature !== layoutSignature(layout)) {
    throw new Error("整版印刷稿与当前刀模不匹配。请用当前尺寸重新对齐整版图，或清除整版图后使用六面贴图。");
  }
  const results = {};
  if (sheetArtworkUrl) {
    const px = await readPixels({url:sheetArtworkUrl}, "整版印刷稿");
    const aligned = Boolean(sheetArtworkSignature);
    const width = aligned ? layout.sheetWidth : layout.contentWidth + 2 * layout.bleedMm;
    const height = aligned ? layout.sheetHeight : layout.contentHeight + 2 * layout.bleedMm;
    const sourceLimits = Object.values(textures).map(layer => layer?.sheetSourceDpi).filter(v => v > 0);
    const dpi = Math.min(25.4 * px.w / width, 25.4 * px.h / height, ...sourceLimits);
    checkDpi(dpi, "整版印刷稿", minimumDpi);
    results.sheet = Math.floor(dpi);
  }
  for (const [id, slots] of Object.entries(getFaceSlots(layout))) {
    const layer = textures[id];
    if (!layer?.url || !slots.length) continue;
    const px = await readPixels(layer, faceNames[id]);
    const face = getFaceSizeMm(layout, id);
    const dpi = Math.min(...slots.map(slot => placedDpi(layer, px, face, slot)));
    checkDpi(dpi, faceNames[id], minimumDpi);
    results[id] = Math.floor(dpi);
  }
  for (const {face, size} of getLidSkirtSlots(layout)) {
    const skirt = textures[face]?.lidSkirt;
    if (!skirt?.url) continue;
    const px = await readPixels(skirt, "盖裙");
    const dpi = Math.min(25.4 * px.sourceW / size.width, 25.4 * px.sourceH / size.height,
      Number(textures[face].sheetSourceDpi) || Infinity);
    checkDpi(dpi, faceNames[face] + "盖裙", minimumDpi);
    results[face + "Skirt"] = Math.floor(dpi);
  }
  return results;
}
