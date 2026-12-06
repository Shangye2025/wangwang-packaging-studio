import { buildDielineLayout, buildDielineSvgString } from "./dieline-engine.js";
import { getPressDpi } from "./press-resolution.js";

const PRESETS = {
  "gift-small": { length: 160, width: 120, height: 60 },
  "mailer-medium": { length: 300, width: 220, height: 100 },
  "retail-large": { length: 480, width: 330, height: 120 },
};

export function convertUnit(value, from, to) {
  if (from === to) return Number(value);
  const converted = from === "mm" ? Number(value) / 25.4 : Number(value) * 25.4;
  return Number(converted.toFixed(to === "in" ? 3 : 2));
}

export function applyDimensionPreset(id) {
  return PRESETS[id] ? { ...PRESETS[id] } : null;
}

export function updateDimensionWithRatio(dimensions, key, value, locked) {
  const numeric = Number(value);
  if (!locked || !dimensions[key]) return { ...dimensions, [key]: numeric };
  const sizes = Object.values(dimensions);
  const ratio = Math.min(1200 / Math.max(...sizes), Math.max(20 / Math.min(...sizes), numeric / dimensions[key]));
  return Object.fromEntries(Object.entries(dimensions).map(([dimensionKey, current]) => [dimensionKey, Number((current * ratio).toFixed(2))]));
}

function faceSize(faceId, dimensions) {
  if (["front", "back"].includes(faceId)) return [dimensions.length, dimensions.height];
  if (["left", "right"].includes(faceId)) return [dimensions.width, dimensions.height];
  return [dimensions.length, dimensions.width];
}

export function evaluatePrintPreflight({ dimensions, textures = {}, bleedMm = 3, safeMm = 5, templateId, pressDpi }) {
  const minimumDpi = getPressDpi(templateId, pressDpi);
  const faces = {};
  for (const faceId of ["top", "front", "right", "left", "back", "bottom"]) {
    const layer = textures[faceId];
    if (!layer?.url) {
      faces[faceId] = { state: "missing", dpi: null };
      continue;
    }
    if (!layer.pixelWidth || !layer.pixelHeight) {
      faces[faceId] = { state: "unknown", dpi: null };
      continue;
    }
    const face = faceSize(faceId, dimensions);
    const [widthMm, heightMm] = Math.abs(layer.rotation % 180) === 90 ? [face[1], face[0]] : face;
    const horizontal = Math.min(layer.pixelWidth, layer.sourcePixelWidth || Infinity) * 25.4 / widthMm;
    const vertical = Math.min(layer.pixelHeight, layer.sourcePixelHeight || Infinity) * 25.4 / heightMm;
    const dpi = (layer.fit === "contain" ? Math.max(horizontal, vertical) : Math.min(horizontal, vertical)) / (Number(layer.scale) || 1);
    faces[faceId] = { dpi: Math.floor(dpi + 1e-7), state: dpi + 1e-7 >= minimumDpi ? "good" : dpi >= 150 ? "warning" : "low" };
  }
  return { faces, bleedMm, safeMm, pressDpi: minimumDpi, colorMode: "RGB-preview" };
}

export function createDielineSvg({ boxType = "foldingCarton", dimensions, bleedMm = 3, safeMm = 5, includeFlaps = true, artworkDataUrl = "", includeDimensions = true }) {
  const layout = buildDielineLayout({ boxType, dimensions, bleedMm, safeMm, includeFlaps });
  return buildDielineSvgString(layout, {
    artworkDataUrl,
    includeBleed: true,
    includeSafe: true,
    includeDimensions,
    showLabels: true,
  });
}
