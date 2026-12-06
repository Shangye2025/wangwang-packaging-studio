import { FACE_IDS, getFaceSizeMm, getFaceSlots, layoutSignature } from "../domain/dieline-engine.js";
import { decodeImageFile } from "./image-decoder.js";

const MAX_SOURCE_EDGE = 8000;
const MAX_SOURCE_AREA = 40_000_000;
const MAX_FACE_EDGE = 4096;
const MAX_SHEET_EDGE = 4600;
const PREVIEW_EDGE = 2400;

function isPdfFile(file, head) {
  const name = String(file?.name || "").toLowerCase();
  const mime = String(file?.type || "").toLowerCase();
  const pdfMagic = head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46; // %PDF
  return pdfMagic || name.endsWith(".pdf") || mime.includes("pdf");
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}

function makeCanvas(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

function sourceSize(source) {
  return {
    width: source.naturalWidth || source.width,
    height: source.naturalHeight || source.height,
  };
}

function makePreviewUrl(source) {
  const { width, height } = sourceSize(source);
  const scale = Math.min(1, PREVIEW_EDGE / Math.max(width, height, 1));
  const canvas = makeCanvas(width * scale, height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

async function rasterizePdf(file) {
  // Electron loads the app from file://, where pdf.js's module Worker silently never starts.
  // Importing the worker module on the main thread registers `globalThis.pdfjsWorker`, which makes
  // pdf.js use its in-process ("fake") worker reliably — no network/worker permissions needed.
  await import("pdfjs-dist/build/pdf.worker.min.mjs");
  const pdfjs = await import("pdfjs-dist");

  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: false }).promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    // Target 300 DPI (PDF user units are 1/72 inch) while staying inside safe canvas limits.
    let scale = 300 / 72;
    scale = Math.min(scale, MAX_SOURCE_EDGE / Math.max(base.width, base.height));
    scale = Math.min(scale, Math.sqrt(MAX_SOURCE_AREA / Math.max(1, base.width * base.height)));
    const viewport = page.getViewport({ scale });
    const canvas = makeCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport, background: "#ffffff" }).promise;
    return {
      source: canvas,
      width: canvas.width,
      height: canvas.height,
      kind: "PDF",
      pageCount: doc.numPages,
      physicalWidthMm: (base.width * 25.4) / 72,
      physicalHeightMm: (base.height * 25.4) / 72,
      dpi: Math.round(scale * 72),
    };
  } finally {
    // NOTE: doc.destroy() deadlocks pdf.js's in-process (fake) worker inside Electron, so the document
    // is simply released for garbage collection instead.
  }
}

/**
 * Decodes an unfolded print sheet (JPG / PNG / WebP / TIFF / PSD / single-page PDF) into a
 * full-resolution drawable source plus a lightweight preview for the alignment dialog.
 */
export async function decodeSheetFile(file) {
  if (!file) throw new Error("未选择展开图文件");
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());

  let result;
  if (isPdfFile(file, head)) {
    try {
      result = await rasterizePdf(file);
    } catch (error) {
      throw new Error(`PDF 解析失败：${error?.message || error}`);
    }
  } else {
    const decoded = await decodeImageFile(file);
    const img = await loadImage(decoded.url);
    result = {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      kind: decoded.convertedFrom || "图片",
      pageCount: 1,
      physicalWidthMm: null,
      physicalHeightMm: null,
    };
  }
  const previewUrl = makePreviewUrl(result.source);
  return { ...result, name: file.name, previewUrl };
}

/** Returns a new decoded sheet rotated clockwise by 90°. */
export function rotateSheet90(sheet) {
  const { width, height } = sourceSize(sheet.source);
  const canvas = makeCanvas(height, width);
  const ctx = canvas.getContext("2d");
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(sheet.source, 0, 0, width, height);
  return {
    ...sheet,
    source: canvas,
    width: canvas.width,
    height: canvas.height,
    physicalWidthMm: sheet.physicalHeightMm,
    physicalHeightMm: sheet.physicalWidthMm,
    previewUrl: makePreviewUrl(canvas),
  };
}

/**
 * Finds the bounding box of the actual artwork on the sheet (ignoring the uniform paper
 * background / transparent margin), in full-resolution source pixels.
 */
export function detectContentBounds(sheet) {
  const { width, height } = sourceSize(sheet.source);
  const scale = Math.min(1, 700 / Math.max(width, height, 1));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(sheet.source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Background = average of the four 6x6 corner patches.
  let br = 0;
  let bg = 0;
  let bb = 0;
  let n = 0;
  const patch = Math.max(1, Math.min(6, Math.floor(Math.min(w, h) / 10)));
  for (const [cx, cy] of [[0, 0], [w - patch, 0], [0, h - patch], [w - patch, h - patch]]) {
    for (let y = cy; y < cy + patch; y += 1) {
      for (let x = cx; x < cx + patch; x += 1) {
        const i = (y * w + x) * 4;
        br += data[i];
        bg += data[i + 1];
        bb += data[i + 2];
        n += 1;
      }
    }
  }
  br /= n;
  bg /= n;
  bb /= n;

  const rowCounts = new Uint32Array(h);
  const colCounts = new Uint32Array(w);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 24) continue;
      const diff = Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb);
      if (diff > 42) {
        rowCounts[y] += 1;
        colCounts[x] += 1;
      }
    }
  }
  const rowMin = Math.max(1, Math.round(w * 0.004));
  const colMin = Math.max(1, Math.round(h * 0.004));
  let top = 0;
  while (top < h && rowCounts[top] < rowMin) top += 1;
  let bottom = h - 1;
  while (bottom > top && rowCounts[bottom] < rowMin) bottom -= 1;
  let left = 0;
  while (left < w && colCounts[left] < colMin) left += 1;
  let right = w - 1;
  while (right > left && colCounts[right] < colMin) right -= 1;

  if (top >= bottom || left >= right) {
    return { x: 0, y: 0, width, height, detected: false };
  }
  return {
    x: left / scale,
    y: top / scale,
    width: (right - left + 1) / scale,
    height: (bottom - top + 1) / scale,
    detected: true,
  };
}

/**
 * Computes an image placement (in sheet millimetres) mapping `bounds` (source pixels) onto the
 * layout's dieline content box. Placement = { x, y, w } where the image spans w mm wide.
 */
export function fitPlacementToContent(sheet, layout, bounds) {
  const { width, height } = sourceSize(sheet.source);
  const b = bounds || { x: 0, y: 0, width, height };
  const sx = layout.contentWidth / Math.max(1, b.width);
  const sy = layout.contentHeight / Math.max(1, b.height);
  // Uniform scale only (never distort artwork). If the aspects agree, average them; otherwise fit inside.
  const s = Math.abs(sx - sy) / Math.max(sx, sy) < 0.15 ? (sx + sy) / 2 : Math.min(sx, sy);
  const cx = layout.contentX + layout.contentWidth / 2;
  const cy = layout.contentY + layout.contentHeight / 2;
  return {
    x: cx - (b.x + b.width / 2) * s,
    y: cy - (b.y + b.height / 2) * s,
    w: width * s,
  };
}

/** 1:1 physical placement for PDFs (page size known), centred on the dieline content. */
export function physicalPlacement(sheet, layout) {
  if (!sheet.physicalWidthMm || !sheet.physicalHeightMm) return null;
  const cx = layout.contentX + layout.contentWidth / 2;
  const cy = layout.contentY + layout.contentHeight / 2;
  return { x: cx - sheet.physicalWidthMm / 2, y: cy - sheet.physicalHeightMm / 2, w: sheet.physicalWidthMm };
}

/**
 * Cuts each 3D face out of the aligned sheet using the same face-slot mapping the 2D renderer
 * uses, undoing each panel's print rotation so every texture ends up upright on the 3D box.
 * Optionally also rasterises the whole aligned sheet (flaps / glue tabs included) for 2D export.
 */
export function splitSheetToFaces(sheet, layout, placement, { keepSheet = true } = {}) {
  const { width: natW } = sourceSize(sheet.source);
  const k = natW / Math.max(1e-6, placement.w); // source pixels per sheet millimetre
  const slots = getFaceSlots(layout);
  const textures = {};

  for (const faceId of FACE_IDS) {
    const faceSlots = slots[faceId];
    if (!faceSlots || faceSlots.length === 0) continue;
    const faceMm = getFaceSizeMm(layout, faceId);
    let pxPerMm = Math.max(1, k);
    pxPerMm = Math.min(pxPerMm, MAX_FACE_EDGE / Math.max(faceMm.width, faceMm.height));
    const fw = Math.max(64, Math.round(faceMm.width * pxPerMm));
    const fh = Math.max(64, Math.round(faceMm.height * pxPerMm));
    const canvas = makeCanvas(fw, fh);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, fw, fh);
    ctx.imageSmoothingQuality = "high";

    for (const slot of faceSlots) {
      const { panel, region, rotate } = slot;
      const destY = region.v0 * fh;
      const destH = (region.v1 - region.v0) * fh;
      const quarter = Math.abs(rotate % 180) === 90;
      const drawW = quarter ? destH : fw;
      const drawH = quarter ? fw : destH;
      const sx = (panel.x - placement.x) * k;
      const sy = (panel.y - placement.y) * k;
      const sw = panel.width * k;
      const sh = panel.height * k;

      // Render the panel crop into its own canvas first (handles crops that fall partly outside the image).
      const crop = makeCanvas(Math.max(1, Math.min(MAX_FACE_EDGE, sw)), Math.max(1, Math.min(MAX_FACE_EDGE, sh)));
      const cctx = crop.getContext("2d");
      cctx.fillStyle = "#ffffff";
      cctx.fillRect(0, 0, crop.width, crop.height);
      cctx.imageSmoothingQuality = "high";
      const cs = crop.width / sw;
      cctx.drawImage(sheet.source, -sx * cs, -sy * cs, natW * cs, sourceSize(sheet.source).height * cs);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, destY, fw, destH);
      ctx.clip();
      ctx.translate(fw / 2, destY + destH / 2);
      if (rotate) ctx.rotate((-rotate * Math.PI) / 180);
      ctx.drawImage(crop, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    textures[faceId] = {
      url: canvas.toDataURL("image/jpeg", 0.95),
      pixelWidth: fw,
      pixelHeight: fh,
    };
  }

  let alignedSheetUrl = "";
  if (keepSheet) {
    const ps = Math.min(k, MAX_SHEET_EDGE / Math.max(layout.sheetWidth, layout.sheetHeight));
    const canvas = makeCanvas(layout.sheetWidth * ps, layout.sheetHeight * ps);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    const { height: natH } = sourceSize(sheet.source);
    ctx.drawImage(sheet.source, placement.x * ps, placement.y * ps, placement.w * ps, placement.w * (natH / natW) * ps);
    alignedSheetUrl = canvas.toDataURL("image/jpeg", 0.92);
  }

  return { textures, alignedSheetUrl, signature: layoutSignature(layout), sourcePxPerMm: k };
}
