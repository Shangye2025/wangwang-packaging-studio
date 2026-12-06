import { renderFaceCanvas } from "./face-canvas.js";
import { jsPDF } from "jspdf";
import { buildDielineSvgString, euroSlotPolygon, getFaceSizeMm, getFaceSlots, layoutSignature } from "../domain/dieline-engine.js";

const CRAFT_TINT = {
  gold: "rgba(234, 179, 8, 0.52)",
  roseGold: "rgba(244, 114, 182, 0.48)",
  silver: "rgba(148, 163, 184, 0.52)",
  uv: "rgba(56, 189, 248, 0.42)",
};

const imageCache = new Map();

function loadHtmlImage(src) {
  if (!src) return Promise.resolve(null);
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (imageCache.size >= 16) imageCache.delete(imageCache.keys().next().value);
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function tracePoly(ctx, pts, scale) {
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px * scale, py * scale);
    else ctx.lineTo(px * scale, py * scale);
  });
  ctx.closePath();
}

/** Cuts a face-texture slice and turns it into the exact orientation it is printed on a panel. */
function composePanelCanvas(faceCanvas, slot, pw, ph) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(pw));
  canvas.height = Math.max(1, Math.round(ph));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const { v0, v1 } = slot.region;
  const sy = v0 * faceCanvas.height;
  const sh = Math.max(1, (v1 - v0) * faceCanvas.height);
  const quarter = Math.abs(slot.rotate % 180) === 90;
  const dw = quarter ? canvas.height : canvas.width;
  const dh = quarter ? canvas.width : canvas.height;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (slot.rotate) ctx.rotate((slot.rotate * Math.PI) / 180);
  ctx.drawImage(faceCanvas, 0, sy, faceCanvas.width, sh, -dw / 2, -dh / 2, dw, dh);
  return canvas;
}

/**
 * Draws panel artwork at its exact position (so artwork registers perfectly across fold lines)
 * and fills each free outer edge's bleed strip by clamping the outermost pixels outward.
 */
function blitPanelWithBleed(ctx, src, x, y, w, h, edges, bleedPx) {
  ctx.drawImage(src, x, y, w, h);
  if (!bleedPx || bleedPx <= 0) return;
  const sw = src.width;
  const sh = src.height;
  const L = edges.left ? bleedPx : 0;
  const R = edges.right ? bleedPx : 0;
  const T = edges.top ? bleedPx : 0;
  const B = edges.bottom ? bleedPx : 0;
  if (T) ctx.drawImage(src, 0, 0, sw, 1, x, y - T, w, T);
  if (B) ctx.drawImage(src, 0, sh - 1, sw, 1, x, y + h, w, B);
  if (L) ctx.drawImage(src, 0, 0, 1, sh, x - L, y, L, h);
  if (R) ctx.drawImage(src, sw - 1, 0, 1, sh, x + w, y, R, h);
  if (T && L) ctx.drawImage(src, 0, 0, 1, 1, x - L, y - T, L, T);
  if (T && R) ctx.drawImage(src, sw - 1, 0, 1, 1, x + w, y - T, R, T);
  if (B && L) ctx.drawImage(src, 0, sh - 1, 1, 1, x - L, y + h, L, B);
  if (B && R) ctx.drawImage(src, sw - 1, sh - 1, 1, 1, x + w, y + h, R, B);
}

function tintMaskCanvas(maskCanvas, craftType) {
  const ctx = maskCanvas.getContext("2d");
  const imgData = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
  const d = imgData.data;
  const tint = CRAFT_TINT[craftType] || CRAFT_TINT.gold;
  const rgba = tint.match(/[\d.]+/g).map(Number);
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    d[i] = rgba[0];
    d[i + 1] = rgba[1];
    d[i + 2] = rgba[2];
    d[i + 3] = Math.round(lum * rgba[3] * 255);
  }
  ctx.putImageData(imgData, 0, 0);
  return maskCanvas;
}

export function computeSafePxPerMm(layout, targetPxPerMm = 6, maxEdgePx = 4600) {
  const maxDimMm = Math.max(layout.sheetWidth, layout.sheetHeight, 1);
  return Math.min(targetPxPerMm, maxEdgePx / maxDimMm);
}

/**
 * Renders the 2D dieline artwork + drafting lines onto an HTML5 Canvas.
 * Line convention (matches Chinese print-factory CAD standard):
 *  - Blue solid  (#2563eb): CUT / 割线
 *  - Red dashed  (#e11d48): FOLD / 折线
 *  - Green line  (#16a34a): BLEED / 出血线
 *  - Cyan dashed (#0891b2): SAFE / 安全区
 */
export async function renderDielineCanvas(layout, {
  textures = {},
  craftLayers = {},
  renderSettings = {},
  sheetArtworkUrl = "",
  sheetArtworkSignature = "",
  boardFillColor = "#f5efe4",
  pxPerMm,
  includeArtwork = true,
  includeCraftOverlay = false,
  includeCutFold = true,
  includeBleed = true,
  includeSafe = true,
  includeDimensions = true,
  showFaceLabels = true,
  selectedFaceId = null,
  backgroundColor = "#ffffff",
  drawDraftingGrid = false,
} = {}) {
  const scale = pxPerMm || computeSafePxPerMm(layout, 6, 4600);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(layout.sheetWidth * scale));
  canvas.height = Math.max(1, Math.round(layout.sheetHeight * scale));
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Optional subtle drafting dot grid for on-screen 2D preview (never printed in PDF/SVG exports)
  if (drawDraftingGrid) {
    const step = Math.max(14, Math.round(10 * scale));
    ctx.fillStyle = "rgba(148, 163, 184, 0.34)";
    for (let gx = step; gx < canvas.width; gx += step) {
      for (let gy = step; gy < canvas.height; gy += step) {
        ctx.fillRect(gx, gy, 1.4, 1.4);
      }
    }
  }

  // Fill every panel polygon (warm board tone or custom brand base color)
  const panelFill = boardFillColor || "#f5efe4";
  for (const panel of layout.panels) {
    ctx.save();
    tracePoly(ctx, panel.polygon, scale);
    ctx.fillStyle = panelFill;
    ctx.fill();
    ctx.restore();
  }

  // Optional full-sheet unfolded artwork.
  // - Aligned sheets (from the "一键导入整张展开图" dialog) are pre-rasterised in exact sheet
  //   coordinates and only drawn while the layout still matches (otherwise they'd misregister).
  // - Legacy free sheets are stretched over the content box.
  if (includeArtwork && sheetArtworkUrl) {
    const aligned = Boolean(sheetArtworkSignature);
    const matches = !aligned || sheetArtworkSignature === layoutSignature(layout);
    const sheetImg = matches ? await loadHtmlImage(sheetArtworkUrl) : null;
    if (sheetImg) {
      const bleedPx = layout.bleedMm * scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        layout.contentX * scale - bleedPx,
        layout.contentY * scale - bleedPx,
        layout.contentWidth * scale + bleedPx * 2,
        layout.contentHeight * scale + bleedPx * 2,
      );
      ctx.clip();
      if (aligned) {
        ctx.drawImage(sheetImg, 0, 0, layout.sheetWidth * scale, layout.sheetHeight * scale);
      } else {
        ctx.drawImage(
          sheetImg,
          layout.contentX * scale - bleedPx,
          layout.contentY * scale - bleedPx,
          layout.contentWidth * scale + bleedPx * 2,
          layout.contentHeight * scale + bleedPx * 2,
        );
      }
      ctx.restore();
    }
  }

  // Draw per-face artwork using the shared face-slot mapping (same rotations as the importer and 3D)
  if (includeArtwork) {
    const bleedPx = layout.bleedMm * scale;
    const slots = getFaceSlots(layout);
    for (const [faceId, faceSlots] of Object.entries(slots)) {
      const layer = textures[faceId];
      if (!layer?.url || faceSlots.length === 0) continue;
      const img = await loadHtmlImage(layer.url);
      if (!img) continue;

      const faceMm = getFaceSizeMm(layout, faceId);
      const faceCanvas = renderFaceCanvas(img, layer, faceMm.width * scale, faceMm.height * scale, panelFill);
      let craftFaceCanvas = null;
      const craftLayer = craftLayers[faceId];
      if (includeCraftOverlay && craftLayer?.url && craftLayer.kind === "mask") {
        const maskImg = await loadHtmlImage(craftLayer.url);
        if (maskImg) craftFaceCanvas = renderFaceCanvas(maskImg, craftLayer, faceMm.width * scale, faceMm.height * scale, "#000");
      }

      for (const slot of faceSlots) {
        const panel = slot.panel;
        const x = panel.x * scale;
        const y = panel.y * scale;
        const w = panel.width * scale;
        const h = panel.height * scale;
        const edges = panel.bleedEdges || { top: false, right: false, bottom: false, left: false };
        const panelCanvas = composePanelCanvas(faceCanvas, slot, w, h);
        blitPanelWithBleed(ctx, panelCanvas, x, y, w, h, edges, bleedPx);
        if (craftFaceCanvas) {
          const craftPanel = tintMaskCanvas(composePanelCanvas(craftFaceCanvas, slot, w, h), renderSettings.craftType);
          ctx.drawImage(craftPanel, x, y, w, h);
        }
      }
    }
  }

  if (includeCutFold) {
    // 1. Green BLEED guides
    if (includeBleed && layout.bleedMm > 0) {
      ctx.save();
      ctx.strokeStyle = "#16a34a";
      ctx.lineWidth = Math.max(1, 0.35 * scale);
      ctx.setLineDash([2.8 * scale, 1.8 * scale]);
      for (const p of layout.panels) {
        if (!p.faceId || !p.bleedEdges) continue;
        const bx = (p.x - (p.bleedEdges.left ? layout.bleedMm : 0)) * scale;
        const by = (p.y - (p.bleedEdges.top ? layout.bleedMm : 0)) * scale;
        const bw = (p.width + (p.bleedEdges.left ? layout.bleedMm : 0) + (p.bleedEdges.right ? layout.bleedMm : 0)) * scale;
        const bh = (p.height + (p.bleedEdges.top ? layout.bleedMm : 0) + (p.bleedEdges.bottom ? layout.bleedMm : 0)) * scale;
        ctx.strokeRect(bx, by, bw, bh);
      }
      ctx.restore();
    }

    // 2. Cyan SAFE guides
    if (includeSafe && layout.safeMm > 0) {
      ctx.save();
      ctx.strokeStyle = "#0891b2";
      ctx.lineWidth = Math.max(1, 0.28 * scale);
      ctx.setLineDash([2 * scale, 2 * scale]);
      for (const p of layout.panels) {
        if (!p.faceId || p.width <= layout.safeMm * 2 || p.height <= layout.safeMm * 2) continue;
        ctx.strokeRect(
          (p.x + layout.safeMm) * scale,
          (p.y + layout.safeMm) * scale,
          (p.width - layout.safeMm * 2) * scale,
          (p.height - layout.safeMm * 2) * scale,
        );
      }
      ctx.restore();
    }

    // 3. Red dashed FOLD lines
    ctx.save();
    ctx.strokeStyle = "#e11d48";
    ctx.lineWidth = Math.max(1.15, 0.42 * scale);
    ctx.setLineDash([2.8 * scale, 2 * scale]);
    for (const f of layout.foldLines) {
      ctx.beginPath();
      ctx.moveTo(f.x1 * scale, f.y1 * scale);
      ctx.lineTo(f.x2 * scale, f.y2 * scale);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Blue solid CUT lines + handle holes + lock/Euro cutouts
    ctx.save();
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = Math.max(1.4, 0.52 * scale);
    ctx.lineCap = "round";
    for (const c of layout.cutLines) {
      ctx.beginPath();
      ctx.moveTo(c.x1 * scale, c.y1 * scale);
      ctx.lineTo(c.x2 * scale, c.y2 * scale);
      ctx.stroke();
    }
    for (const h of layout.holes || []) {
      ctx.fillStyle = backgroundColor;
      ctx.beginPath();
      ctx.arc(h.cx * scale, h.cy * scale, h.r * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const cut of layout.cutouts || []) {
      if (cut.type === "rect") {
        ctx.fillStyle = "rgba(148, 163, 184, 0.45)";
        ctx.fillRect(cut.x * scale, cut.y * scale, cut.width * scale, cut.height * scale);
        ctx.strokeRect(cut.x * scale, cut.y * scale, cut.width * scale, cut.height * scale);
      } else if (cut.type === "euro-slot") {
        const pts = euroSlotPolygon(cut);
        tracePoly(ctx, pts, scale);
        ctx.fillStyle = backgroundColor;
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    // 5. Selected face highlight (interactive 2D preview)
    if (selectedFaceId) {
      const sel = layout.panels.find((p) => p.faceId === selectedFaceId);
      if (sel) {
        ctx.save();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = Math.max(2.6, 0.95 * scale);
        ctx.strokeRect(sel.x * scale, sel.y * scale, sel.width * scale, sel.height * scale);
        ctx.restore();
      }
    }

    // 6. Panel labels (only for structural flaps or unprinted faces)
    if (showFaceLabels) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const p of layout.panels) {
        if (!p.label) continue;
        const hasArt = includeArtwork && (Boolean(sheetArtworkUrl) || (p.faceId && Boolean(textures[p.faceId]?.url)));
        if (hasArt && p.faceId) continue;
        const fontPx = Math.max(9, Math.min(Math.min(p.width, p.height) * scale * 0.16, 24));
        ctx.font = `600 ${fontPx}px "Microsoft YaHei", "PingFang SC", Arial, sans-serif`;
        ctx.fillStyle = "#64748b";
        ctx.fillText(p.label, (p.x + p.width / 2) * scale, (p.y + p.height / 2) * scale);
      }
      ctx.restore();
    }

    // 7. Blue double-headed millimeter dimension arrows
    if (includeDimensions) {
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.fillStyle = "#2563eb";
      ctx.lineWidth = Math.max(1, 0.3 * scale);
      const headLen = Math.max(5, 2.6 * scale);
      const headHalfW = Math.max(2.5, 1.25 * scale);
      const fontPx = Math.max(10, 3.6 * scale);
      ctx.font = `600 ${fontPx}px Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const drawArrow = (tx, ty, outX, outY) => {
        const bx = tx - outX * headLen;
        const by = ty - outY * headLen;
        const px = -outY;
        const py = outX;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(bx + px * headHalfW, by + py * headHalfW);
        ctx.lineTo(bx - px * headHalfW, by - py * headHalfW);
        ctx.closePath();
        ctx.fill();
      };

      for (const d of layout.dimensionLines) {
        const x1 = d.x1 * scale;
        const y1 = d.y1 * scale;
        const x2 = d.x2 * scale;
        const y2 = d.y2 * scale;
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const ux = (x2 - x1) / len;
        const uy = (y2 - y1) / len;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        drawArrow(x1, y1, -ux, -uy);
        drawArrow(x2, y2, ux, uy);

        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const tw = ctx.measureText(d.label).width + 8;
        const th = fontPx + 4;
        ctx.save();
        ctx.translate(mx, my);
        if (d.orientation === "v") ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.fillRect(-tw / 2, -th / 2, tw, th);
        ctx.fillStyle = "#2563eb";
        ctx.fillText(d.label, 0, 0.5);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  return canvas;
}

export async function generatePrintDielineSvg(layout, {
  textures = {},
  craftLayers = {},
  renderSettings = {},
  sheetArtworkUrl = "",
  sheetArtworkSignature = "",
  boardFillColor = "#ffffff",
  title = "WangWang Packaging Dieline",
  includeArtwork = true,
  includeCraftOverlay = false,
  includeBleed = true,
  includeSafe = true,
  includeDimensions = true,
} = {}) {
  let artworkDataUrl = "";
  if (includeArtwork) {
    const artworkCanvas = await renderDielineCanvas(layout, {
      textures,
      craftLayers,
      renderSettings,
      sheetArtworkUrl,
      sheetArtworkSignature,
      boardFillColor,
      pxPerMm: computeSafePxPerMm(layout, 6, 4600),
      includeArtwork: true,
      includeCraftOverlay,
      includeCutFold: false,
      backgroundColor: "#ffffff",
      drawDraftingGrid: false,
    });
    artworkDataUrl = artworkCanvas.toDataURL("image/png");
  }

  return buildDielineSvgString(layout, {
    artworkDataUrl,
    title,
    includeBleed,
    includeSafe,
    includeDimensions,
    showLabels: true,
    hasArtworkOnFace: (faceId) => includeArtwork && (Boolean(sheetArtworkUrl) || Boolean(textures[faceId]?.url)),
  });
}

export async function generatePrintDielinePng(layout, opts = {}) {
  const canvas = await renderDielineCanvas(layout, {
    ...opts,
    pxPerMm: computeSafePxPerMm(layout, 6, 4800),
    includeCutFold: true,
    backgroundColor: "#ffffff",
    drawDraftingGrid: false,
  });
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export async function generatePrintDielinePdf(layout, {
  textures = {},
  craftLayers = {},
  renderSettings = {},
  sheetArtworkUrl = "",
  sheetArtworkSignature = "",
  boardFillColor = "#ffffff",
  title = "Packaging Dieline",
  includeArtwork = true,
  includeCraftOverlay = false,
  includeBleed = true,
  includeSafe = true,
  includeDimensions = true,
} = {}) {
  const pageW = layout.sheetWidth;
  const pageH = layout.sheetHeight;
  const orientation = pageW >= pageH ? "l" : "p";

  const doc = new jsPDF({
    orientation,
    unit: "mm",
    format: [pageW, pageH],
    compress: true,
  });

  // 1. High-resolution artwork layer underneath vector die lines
  if (includeArtwork) {
    const artworkCanvas = await renderDielineCanvas(layout, {
      textures,
      craftLayers,
      renderSettings,
      sheetArtworkUrl,
      sheetArtworkSignature,
      boardFillColor,
      pxPerMm: computeSafePxPerMm(layout, 6, 4600),
      includeArtwork: true,
      includeCraftOverlay,
      includeCutFold: false,
      backgroundColor: "#ffffff",
      drawDraftingGrid: false,
    });
    const artworkPng = artworkCanvas.toDataURL("image/png");
    doc.addImage(artworkPng, "PNG", 0, 0, pageW, pageH, undefined, "FAST");
  }

  // 2. Green BLEED guides
  if (includeBleed && layout.bleedMm > 0) {
    doc.setDrawColor(22, 163, 74);
    doc.setLineWidth(0.26);
    doc.setLineDashPattern([2.5, 1.8], 0);
    for (const p of layout.panels) {
      if (!p.faceId || !p.bleedEdges) continue;
      const bx = p.x - (p.bleedEdges.left ? layout.bleedMm : 0);
      const by = p.y - (p.bleedEdges.top ? layout.bleedMm : 0);
      const bw = p.width + (p.bleedEdges.left ? layout.bleedMm : 0) + (p.bleedEdges.right ? layout.bleedMm : 0);
      const bh = p.height + (p.bleedEdges.top ? layout.bleedMm : 0) + (p.bleedEdges.bottom ? layout.bleedMm : 0);
      doc.rect(bx, by, bw, bh);
    }
  }

  // 3. Cyan SAFE guides
  if (includeSafe && layout.safeMm > 0) {
    doc.setDrawColor(8, 145, 178);
    doc.setLineWidth(0.24);
    doc.setLineDashPattern([2, 2], 0);
    for (const p of layout.panels) {
      if (!p.faceId || p.width <= layout.safeMm * 2 || p.height <= layout.safeMm * 2) continue;
      doc.rect(p.x + layout.safeMm, p.y + layout.safeMm, p.width - layout.safeMm * 2, p.height - layout.safeMm * 2);
    }
  }

  // 4. Vector FOLD lines (red dashed)
  doc.setDrawColor(225, 29, 72);
  doc.setLineWidth(0.32);
  doc.setLineDashPattern([2.6, 1.8], 0);
  for (const f of layout.foldLines) {
    doc.line(f.x1, f.y1, f.x2, f.y2);
  }

  // 5. Vector CUT lines (blue solid) + holes + cutouts
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.4);
  doc.setLineDashPattern([], 0);
  for (const c of layout.cutLines) {
    doc.line(c.x1, c.y1, c.x2, c.y2);
  }
  for (const h of layout.holes || []) {
    doc.circle(h.cx, h.cy, h.r, "S");
  }
  for (const cut of layout.cutouts || []) {
    if (cut.type === "rect") {
      doc.rect(cut.x, cut.y, cut.width, cut.height, "S");
    } else if (cut.type === "euro-slot") {
      const pts = euroSlotPolygon(cut);
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        doc.line(a[0], a[1], b[0], b[1]);
      }
    }
  }

  // 6. Corner crop marks around content bounding box
  const tick = 5;
  const cx1 = layout.contentX;
  const cy1 = layout.contentY;
  const cx2 = layout.contentX + layout.contentWidth;
  const cy2 = layout.contentY + layout.contentHeight;
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.25);
  doc.line(cx1 - tick, cy1, cx1 - 1.5, cy1);
  doc.line(cx1, cy1 - tick, cx1, cy1 - 1.5);
  doc.line(cx2 + 1.5, cy1, cx2 + tick, cy1);
  doc.line(cx2, cy1 - tick, cx2, cy1 - 1.5);
  doc.line(cx1 - tick, cy2, cx1 - 1.5, cy2);
  doc.line(cx1, cy2 + 1.5, cx1, cy2 + tick);
  doc.line(cx2 + 1.5, cy2, cx2 + tick, cy2);
  doc.line(cx2, cy2 + 1.5, cx2, cy2 + tick);

  // 7. Dimension lines (blue ASCII mm numbers)
  if (includeDimensions) {
    doc.setDrawColor(37, 99, 235);
    doc.setTextColor(37, 99, 235);
    doc.setLineWidth(0.25);
    doc.setFontSize(7.5);
    for (const d of layout.dimensionLines) {
      doc.line(d.x1, d.y1, d.x2, d.y2);
      const mx = (d.x1 + d.x2) / 2;
      const my = (d.y1 + d.y2) / 2;
      const asciiLabel = d.label.replace(/[^\x20-\x7E]/g, "").trim() || `${Math.round(Math.hypot(d.x2 - d.x1, d.y2 - d.y1))}`;
      if (d.orientation === "h") {
        doc.text(asciiLabel, mx, my - 1.2, { align: "center" });
      } else {
        doc.text(asciiLabel, mx - 1.2, my, { align: "center", angle: 90 });
      }
    }
  }

  // 8. Clean ASCII print-spec footer (zero CJK mojibake in PDF Helvetica)
  const asciiTitle = String(title || "Dieline").replace(/[^\x20-\x7E]/g, "").trim() || "WangWang Packaging Dieline";
  const { mfg, inner, outer, boardThickness } = layout.dimensionTriple || {
    mfg: layout.dimensions,
    inner: layout.dimensions,
    outer: layout.dimensions,
    boardThickness: layout.boardThickness || 1.5,
  };
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(7);
  doc.text(
    `${asciiTitle} | 1:1 SCALE | Mfg ${mfg.length}x${mfg.width}x${mfg.height}mm | In ${inner.length}x${inner.width}x${inner.height}mm | Out ${outer.length}x${outer.width}x${outer.height}mm | Board ${boardThickness}mm | Bleed ${layout.bleedMm}mm | BLUE=CUT RED=FOLD GREEN=BLEED`,
    layout.margin,
    pageH - 4,
  );

  return doc.output("blob");
}
