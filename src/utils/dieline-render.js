import { renderFaceCanvas } from "./face-canvas.js";
import { jsPDF } from "jspdf";
import { buildDielineSvgString, euroSlotPolygon, getFaceSizeMm, getFaceSlots, getPressFrame, layoutSignature } from "../domain/dieline-engine.js";
import {
  getCmykProfile,
  normalizeExportColorSettings,
  processCanvasForExportColor,
} from "./color-profile.js";
import { embedCmykImageInJsPdf, encodeCmykTiffBands, setPrintPageBoxes } from "./cmyk-encoders.js";
import { loadHtmlImage, getPressRaster, preparePressSheet, renderPressTile } from "./press-artwork.js";
import { getPressIccProfile, separatePressRgba, PRESS_PROFILE_NAME } from "./press-color.js";

const CRAFT_TINT = {
  gold: "rgba(234, 179, 8, 0.52)",
  roseGold: "rgba(244, 114, 182, 0.48)",
  silver: "rgba(148, 163, 184, 0.52)",
  uv: "rgba(56, 189, 248, 0.42)",
};

export { loadHtmlImage } from "./press-artwork.js";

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
  exportColor = null,
  applyColorPipeline = false,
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

  const panelFill = boardFillColor || "#f5efe4";
  const matches = !sheetArtworkSignature || sheetArtworkSignature === layoutSignature(layout);
  const sheet = await preparePressSheet(layout, {
    textures: includeArtwork ? textures : {}, boardFillColor: panelFill,
    sheetArtworkUrl: includeArtwork && matches ? sheetArtworkUrl : "", sheetArtworkSignature,
  });
  const frame = { x: 0, y: 0, sx: scale, sy: scale };
  // Match the production master, including folded lips, nonrectangular edges and glue knockouts.
  // Composite transparent waste over the screen-only grid.
  const rows = Math.min(800, Math.max(1, Math.floor(1_200_000 / canvas.width)));
  const stripe = document.createElement("canvas");
  stripe.width = canvas.width;
  stripe.height = rows;
  const stripeCtx = stripe.getContext("2d");
  for (let y = 0; y < canvas.height; y += rows) {
    const h = Math.min(rows, canvas.height-y);
    stripeCtx.putImageData(renderPressTile(sheet, frame, 0, y, canvas.width, h, true), 0, 0);
    ctx.drawImage(stripe, 0, 0, stripe.width, h, 0, y, stripe.width, h);
  }
  stripe.width = stripe.height = 1;
  if (includeArtwork && includeCraftOverlay) {
    for (const [faceId, faceSlots] of Object.entries(getFaceSlots(layout))) {
      const layer = craftLayers[faceId];
      if (layer?.kind !== "mask" || !layer.url || !faceSlots.length) continue;
      const image = await loadHtmlImage(layer.url);
      if (!image) continue;
      const faceMm = getFaceSizeMm(layout, faceId);
      const mask = renderFaceCanvas(image, layer, faceMm.width*scale, faceMm.height*scale, "#000");
      for (const slot of faceSlots) {
        const p = slot.panel, w = p.width*scale, h = p.height*scale;
        const art = tintMaskCanvas(composePanelCanvas(mask, slot, w, h), renderSettings.craftType);
        ctx.save();
        tracePoly(ctx,p.polygon,scale);
        ctx.clip();
        ctx.drawImage(art,p.x*scale,p.y*scale,w,h);
        ctx.restore();
      }
    }
  }

  // Optional color-space transform / CMYK soft-proof applied cleanly to artwork BEFORE drawing crisp vector guides
  if (applyColorPipeline && exportColor) {
    const processed = processCanvasForExportColor(canvas, exportColor);
    if (processed !== canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(processed, 0, 0);
    }
  }

  if (includeCutFold) {
    // 1. Green BLEED guides
    if (includeBleed && layout.bleedMm > 0) {
      ctx.save();
      ctx.strokeStyle = "#16a34a";
      ctx.lineWidth = Math.max(1, 0.35 * scale);
      ctx.setLineDash([2.8 * scale, 1.8 * scale]);
      for (const contour of layout.bleedContours) {
        tracePoly(ctx,contour,scale);
        ctx.stroke();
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
  exportColor = null,
} = {}) {
  const colorCfg = normalizeExportColorSettings(exportColor);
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
      exportColor: colorCfg,
      applyColorPipeline: true,
    });
    artworkDataUrl = artworkCanvas.toDataURL("image/png");
  }

  const svg = buildDielineSvgString(layout, {
    artworkDataUrl,
    title,
    includeBleed,
    includeSafe,
    includeDimensions,
    showLabels: true,
    hasArtworkOnFace: (faceId) => includeArtwork && (Boolean(sheetArtworkUrl) || Boolean(textures[faceId]?.url)),
  });

  const colorNote = colorCfg.mode === "cmyk"
    ? `<!-- ColorMode: CMYK Soft-Proof Preview (${getCmykProfile(colorCfg.cmykProfile).shortLabel}, TAC ${colorCfg.tacLimit}%, GCR ${colorCfg.gcrStrength}) — For native DeviceCMYK press separation use PDF or CMYK TIFF -->`
    : `<!-- ColorMode: RGB (${colorCfg.rgbSpace.toUpperCase()}) -->`;
  return svg.replace("<svg ", `${colorNote}\n<svg `);
}

export async function generatePrintDielinePng(layout, opts = {}) {
  const colorCfg = normalizeExportColorSettings(opts.exportColor);
  const canvas = await renderDielineCanvas(layout, {
    ...opts,
    pxPerMm: computeSafePxPerMm(layout, 6, 4800),
    includeCutFold: true,
    backgroundColor: "#ffffff",
    drawDraftingGrid: false,
    exportColor: colorCfg,
    applyColorPipeline: true,
  });
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

function createPlateDocument(frame, bleed, slug = 0) {
  const w = frame.width + 2 * slug, h = frame.height + 2 * slug;
  const doc = new jsPDF({ orientation: w < h ? "p" : "l", unit: "mm", format: [w, h],
    compress: true, floatPrecision: 12, putOnlyUsedFonts: true });
  setPrintPageBoxes(doc, { widthMm: w, heightMm: h, bleedMm: bleed, slugMm: slug });
  return doc;
}

function drawCutAndCrease(doc, layout, frame) {
  const line = (x1, y1, x2, y2) => doc.line(x1-frame.x, y1-frame.y, x2-frame.x, y2-frame.y);
  doc.setLineWidth(0.18);
  doc.internal.write("/Crease BMC");
  doc.setDrawColor("0", "1", "0", "0");
  doc.setLineDashPattern([2, 1.2], 0);
  for (const s of layout.foldLines) line(s.x1, s.y1, s.x2, s.y2);
  doc.internal.write("EMC", "/Cut BMC");
  doc.setDrawColor("1", "0", "0", "0");
  doc.setLineDashPattern([], 0);
  for (const s of layout.cutLines) line(s.x1, s.y1, s.x2, s.y2);
  for (const h of layout.holes) doc.circle(h.cx-frame.x, h.cy-frame.y, h.r, "S");
  for (const hole of layout.cutouts) {
    if (hole.type === "rect") doc.rect(hole.x-frame.x, hole.y-frame.y, hole.width, hole.height, "S");
    else if (hole.type === "euro-slot") {
      const points = euroSlotPolygon(hole);
      for (let i = 0; i < points.length; i++) line(...points[i], ...points[(i+1) % points.length]);
    }
  }
  doc.internal.write("EMC");
}

const SLUG_MM = 10;
function drawPressMarks(doc, frame, bleed) {
  const s = SLUG_MM, w = frame.width + 2*s, h = frame.height + 2*s;
  doc.setLineWidth(0.25 * 25.4 / 72);
  doc.setDrawColor("0", "0", "0", "1");
  for (const x of [s + bleed, w - s - bleed]) {
    doc.line(x, 1.5, x, s - 1.5);
    doc.line(x, h - s + 1.5, x, h - 1.5);
  }
  for (const y of [s + bleed, h - s - bleed]) {
    doc.line(1.5, y, s - 1.5, y);
    doc.line(w - s + 1.5, y, w - 1.5, y);
  }
  // 75% per separation makes all four plates visible without exceeding the 300% ink ceiling.
  doc.setDrawColor("0.75", "0.75", "0.75", "0.75");
  for (const x of [s/2, w - s/2]) {
    const y = h / 2;
    doc.line(x - 3, y, x + 3, y);
    doc.line(x, y - 3, x, y + 3);
    doc.circle(x, y, 1.8, "S");
  }
}

async function writePressPlates(layout, opts, kinds) {
  const frame = getPressRaster(layout, opts.pressDpi);
  const { pixelsX: width, pixelsY: height } = frame;
  const documents = {};
  for (const kind of kinds) {
    if (kind !== "tiff") documents[kind] = createPlateDocument(frame, layout.bleedMm, kind === "markedPdf" ? SLUG_MM : 0);
  }
  const sheet = await preparePressSheet(layout, opts);
  const iccProfile = await getPressIccProfile();
  // Bands cap the working raster memory. Large sheets retain the same sample density.
  const rows = Math.min(1024, Math.max(1, Math.floor(1_600_000 / width)));
  async function* bands() {
    for (let y = 0; y < height; y += rows) {
      const h = Math.min(rows, height - y);
      const tiffBand = kinds.includes("tiff") ? new Uint8Array(width * h * 4) : null;
      for (let x = 0; x < width; x += 6000) {
        const w = Math.min(6000, width - x);
        const tile = renderPressTile(sheet, frame, x, y, w, h);
        const { cmykBytes } = await separatePressRgba(tile.data, w, h, opts.exportColor);
        for (const [kind, doc] of Object.entries(documents)) {
          const slug = kind === "markedPdf" ? SLUG_MM : 0;
          await embedCmykImageInJsPdf(doc, { cmykBytes, iccProfile, width: w, height: h,
            x: slug + x / frame.sx, y: slug + y / frame.sy, w: w / frame.sx, h: h / frame.sy });
        }
        if (tiffBand) {
          if (w === width) tiffBand.set(cmykBytes);
          else for (let row = 0; row < h; row++) {
            tiffBand.set(cmykBytes.subarray(row * w * 4, (row+1) * w * 4), (row * width + x) * 4);
          }
        }
      }
      yield tiffBand;
      if (opts.onProgress) {
        opts.onProgress((y + h) / height);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  }
  const output = { raster: {widthPx: width, heightPx: height, dpiX: frame.sx * 25.4, dpiY: frame.sy * 25.4} };
  if (kinds.includes("tiff")) {
    output.tiff = await encodeCmykTiffBands(width, height, bands(), {
      iccProfile, widthMm: frame.width, heightMm: frame.height,
      software: "WangWang Packaging Studio / " + PRESS_PROFILE_NAME,
    });
  } else {
    for await (const band of bands()) { /* PDF image objects are written as each band is separated. */ }
  }
  if (documents.markedPdf) drawPressMarks(documents.markedPdf, frame, layout.bleedMm);
  if (documents.proofPdf) drawCutAndCrease(documents.proofPdf, layout, frame);
  for (const [kind, doc] of Object.entries(documents)) output[kind] = doc.output("blob");
  return output;
}

/** One registered CMYK separation for the press PDF, marked PDF, reference overlay and TIFF. */
export function generatePressPlates(layout, opts = {}) {
  return writePressPlates(layout, opts, ["printPdf", "markedPdf", "proofPdf", "tiff"]);
}

export async function generatePrintDielineTiff(layout, opts = {}) {
  return (await writePressPlates(layout, opts, ["tiff"])).tiff;
}

export async function generatePrintDielinePdf(layout, opts = {}) {
  if (opts.kind === "die") {
    const frame = getPressFrame(layout);
    const doc = createPlateDocument(frame, layout.bleedMm);
    drawCutAndCrease(doc, layout, frame);
    return doc.output("blob");
  }
  const kind = opts.kind === "marked" ? "markedPdf" : opts.kind === "proof" ? "proofPdf" : "printPdf";
  return (await writePressPlates(layout, opts, [kind]))[kind];
}
