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
  const ratio = numeric / dimensions[key];
  return Object.fromEntries(Object.entries(dimensions).map(([dimensionKey, current]) => [dimensionKey, Math.round(current * ratio)]));
}

function faceSize(faceId, dimensions) {
  if (["front", "back"].includes(faceId)) return [dimensions.length, dimensions.height];
  if (["left", "right"].includes(faceId)) return [dimensions.width, dimensions.height];
  return [dimensions.length, dimensions.width];
}

export function evaluatePrintPreflight({ dimensions, textures = {}, bleedMm = 3, safeMm = 5 }) {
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
    const [widthMm, heightMm] = faceSize(faceId, dimensions);
    const dpi = Math.min(layer.pixelWidth / (widthMm / 25.4), layer.pixelHeight / (heightMm / 25.4));
    faces[faceId] = { dpi: Math.round(dpi), state: dpi >= 250 ? "good" : dpi >= 150 ? "warning" : "low" };
  }
  return { faces, bleedMm, safeMm, colorMode: "RGB-preview" };
}

export function createDielineSvg({ dimensions, bleedMm = 3, safeMm = 5 }) {
  const { length: l, width: w, height: h } = dimensions;
  const margin = bleedMm + 12;
  const bodyY = margin + w;
  const panels = [
    ["正面", margin, bodyY, l, h], ["右侧", margin + l, bodyY, w, h],
    ["背面", margin + l + w, bodyY, l, h], ["左侧", margin + 2 * l + w, bodyY, w, h],
    ["顶面", margin, margin, l, w], ["底面", margin, bodyY + h, l, w],
  ];
  const totalWidth = 2 * margin + 2 * l + 2 * w;
  const totalHeight = 2 * margin + 2 * w + h;
  const rects = panels.map(([label, x, y, width, height]) => `
    <rect data-zone="bleed" x="${x - bleedMm}" y="${y - bleedMm}" width="${width + 2 * bleedMm}" height="${height + 2 * bleedMm}" fill="none" stroke="#d35f68" stroke-width="0.35"/>
    <rect data-line="cut" x="${x}" y="${y}" width="${width}" height="${height}" fill="none" stroke="#20242a" stroke-width="0.55"/>
    <rect data-zone="safe" x="${x + safeMm}" y="${y + safeMm}" width="${Math.max(1, width - 2 * safeMm)}" height="${Math.max(1, height - 2 * safeMm)}" fill="none" stroke="#4b9a78" stroke-width="0.35" stroke-dasharray="2 2"/>
    <text x="${x + width / 2}" y="${y + height / 2}" text-anchor="middle" font-size="6" fill="#59606a">${label}</text>`).join("");
  const foldXs = [margin + l, margin + l + w, margin + 2 * l + w];
  const folds = foldXs.map((x) => `<line data-line="fold" x1="${x}" y1="${bodyY}" x2="${x}" y2="${bodyY + h}" stroke="#7184a6" stroke-width="0.4" stroke-dasharray="3 2"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}mm" height="${totalHeight}mm" viewBox="0 0 ${totalWidth} ${totalHeight}"><rect width="100%" height="100%" fill="white"/>${rects}${folds}<metadata>WangWang Packaging Studio preview dieline; verify with printer before production.</metadata></svg>`;
}
