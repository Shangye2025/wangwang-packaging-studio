import { FACE_IDS, getFaceSizeMm, getFaceSlots, getLidSkirtSlots, layoutSignature } from "../domain/dieline-engine.js";
import { decodeImageFile } from "./image-decoder.js";
import { getPressDpi } from "../domain/press-resolution.js";

const MAX_SOURCE_EDGE = 16384;
const MAX_SOURCE_AREA = 150_000_000;
const MAX_FACE_AREA = 40_000_000;
const ALIGNED_CANVAS_AREA = 16_000_000;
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

function sheetEdgeLimit(dpi) {
  return dpi === 200 ? 32767 : MAX_SOURCE_EDGE;
}

function assertSheetCapacity(w, h, dpi) {
  const edge = sheetEdgeLimit(dpi);
  if (!Number.isFinite(w * h) || w > edge || h > edge || w * h > MAX_SOURCE_AREA) {
    throw new Error(`整版稿超过单张处理容量（最长边 ${edge} 像素、总量 1.5 亿像素）。请分面导入原图或分张输出。`);
  }
}

// For large sheets store the source image and physical placement together. Drawing a second
// full-size aligned bitmap would double peak memory and re-encode an already compressed JPEG.
function preserveSheetPlacement(sheet, layout, placement, pxPerMm) {
  const { width, height } = sourceSize(sheet.source);
  const original = sheet.source.currentSrc || sheet.source.src || sheet.source.toDataURL("image/png");
  // XML escaping also covers SVG images supplied as URL-encoded data instead of base64.
  const href = original.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.ceil(layout.sheetWidth * pxPerMm)}" height="${Math.ceil(layout.sheetHeight * pxPerMm)}" viewBox="0 0 ${layout.sheetWidth} ${layout.sheetHeight}" preserveAspectRatio="none"><rect width="100%" height="100%" fill="white"/><image x="${placement.x}" y="${placement.y}" width="${placement.w}" height="${placement.w*height/width}" preserveAspectRatio="none" xlink:href="${href}"/></svg>`;
  return "data:image/svg+xml;base64," + btoa(svg);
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

// A PDF page rendered at 305 dpi can still contain a 72 dpi photograph. Measure each
// painted image in PDF user space before reporting usable source resolution.
async function embeddedImageDpi(page, ops) {
  const { fnArray, argsArray } = await page.getOperatorList();
  let matrix = new DOMMatrix().scale(page.userUnit || 1);
  const stack = [];
  let minimum = Infinity;
  const transform = (m, a) => a ? m.multiply(new DOMMatrix(a)) : m;
  function measure(w, h, m = matrix) {
    if (!(w > 0 && h > 0)) { minimum = 0; return; }
    const a = m.a / w, b = m.b / w, c = m.c / h, d = m.d / h;
    const x = a * a + b * b, y = c * c + d * d, cross = a * c + b * d;
    const pointsPerPixel = Math.sqrt((x + y + Math.hypot(x - y, 2 * cross)) / 2);
    if (pointsPerPixel > 0) minimum = Math.min(minimum, 72 / pointsPerPixel);
  }
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i], a = argsArray[i] || [];
    if (op === ops.save || op === ops.paintFormXObjectBegin || op === ops.beginGroup) {
      stack.push(matrix);
      if (op === ops.paintFormXObjectBegin) matrix = transform(matrix, a[0]);
    } else if (op === ops.restore || op === ops.paintFormXObjectEnd || op === ops.endGroup) {
      matrix = stack.pop() || matrix;
    } else if (op === ops.transform) {
      matrix = transform(matrix, a);
    } else if (op === ops.paintImageXObject) {
      measure(a[1], a[2]);
    } else if (op === ops.paintInlineImageXObject || op === ops.paintImageMaskXObject) {
      measure(a[0].width, a[0].height);
    } else if (op === ops.paintInlineImageXObjectGroup) {
      for (const entry of a[1]) measure(entry.w, entry.h, transform(matrix, entry.transform));
    } else if (op === ops.paintImageXObjectRepeat) {
      const objects = a[0].startsWith("g_") ? page.commonObjs : page.objs;
      const img = objects.has(a[0]) ? objects.get(a[0]) : null;
      measure(img?.width, img?.height, matrix.scale(a[1], a[2]));
    } else if (op === ops.paintImageMaskXObjectRepeat) {
      measure(a[0].width, a[0].height, transform(matrix, [a[1], a[2], a[3], a[4], 0, 0]));
    } else if (op === ops.paintImageMaskXObjectGroup) {
      for (const img of a[0]) measure(img.width, img.height, transform(matrix, img.transform));
    }
  }
  return minimum;
}

async function readTextBoxes(page, viewport, pdfjs) {
  const {items, styles} = await page.getTextContent();
  const boxes = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;
    const [a,b,c,d,x,y] = pdfjs.Util.transform(viewport.transform, item.transform);
    const font = styles[item.fontName] || {};
    const length = Math.hypot(a,b);
    if (!length) continue;
    const width = item.width * viewport.scale / length;
    const point = (u,v) => [(x + u*a + v*c)/viewport.width,(y + u*b + v*d)/viewport.height];
    const top = font.ascent || 0.85, bottom = font.descent || -0.2;
    boxes.push([point(0,top),point(width,top),point(width,bottom),point(0,bottom)]);
  }
  return boxes;
}

async function rasterizePdf(file, pressDpi, requestedDpi = 0) {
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
    // Keep the usual import density on small originals. Wide corrugated pages may
    // use the selected production density with a small allowance for crop rounding.
    const fits = dpi => {
      const w = Math.ceil(base.width * dpi / 72), h = Math.ceil(base.height * dpi / 72);
      return Math.max(w, h) <= sheetEdgeLimit(pressDpi) && w * h <= MAX_SOURCE_AREA;
    };
    const fallback = pressDpi === 200 && !fits(305) ? (fits(205) ? 205 : 200) : 305;
    const renderDpi = requestedDpi > fallback && fits(requestedDpi) ? requestedDpi : fallback;
    const scale = renderDpi / 72;
    const viewport = page.getViewport({ scale });
    assertSheetCapacity(Math.ceil(viewport.width), Math.ceil(viewport.height), pressDpi);
    const canvas = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport, background: "#ffffff" }).promise;
    const imageDpi = await embeddedImageDpi(page, pdfjs.OPS);
    const textBoxes = await readTextBoxes(page, base, pdfjs).catch(() => null);
    return {
      source: canvas,
      width: canvas.width,
      height: canvas.height,
      kind: "PDF",
      pageCount: doc.numPages,
      textBoxes,
      physicalWidthMm: (base.width * 25.4) / 72,
      physicalHeightMm: (base.height * 25.4) / 72,
      dpi: Math.min(scale * 72, imageDpi),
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
export async function decodeSheetFile(file, pressDpi = 300) {
  if (!file) throw new Error("未选择展开图文件");
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());

  let result;
  if (isPdfFile(file, head)) {
    try {
      result = await rasterizePdf(file, pressDpi);
    } catch (error) {
      throw new Error(`PDF 解析失败：${error?.message || error}`);
    }
  } else {
    const decoded = await decodeImageFile(file);
    const img = await loadImage(decoded.url);
    assertSheetCapacity(img.naturalWidth, img.naturalHeight, pressDpi);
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

export async function decodeFaceFile(file, pressDpi = 300, requestedDpi = 0) {
  if (!isPdfFile(file, new Uint8Array(await file.slice(0, 4).arrayBuffer()))) return decodeImageFile(file);
  const page = await rasterizePdf(file, pressDpi, requestedDpi);
  const blob = await new Promise(resolve => page.source.toBlob(resolve, "image/png"));
  page.source.width = page.source.height = 1;
  if (!blob) throw new Error("PDF 原稿解码失败，请缩小单页尺寸或分面导入。");
  const url = await new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
  return { url, pixelWidth: page.width, pixelHeight: page.height, convertedFrom: "PDF 第 1 页",
    sourcePixelWidth: page.physicalWidthMm * page.dpi / 25.4, sourcePixelHeight: page.physicalHeightMm * page.dpi / 25.4,
    originalPdfWidthMm: page.physicalWidthMm, originalPdfHeightMm: page.physicalHeightMm, sourcePage: 1, textBoxes:page.textBoxes };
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
    rotation: ((sheet.rotation || 0) + 90) % 360,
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
export function splitSheetToFaces(sheet, layout, placement, { keepSheet = true, pressDpi } = {}) {
  const targetDpi = getPressDpi(layout.templateId, pressDpi);
  const { width: natW, height: natH } = sourceSize(sheet.source);
  const k = natW / Math.max(1e-6, placement.w); // source pixels per sheet millimetre
  const sourceScale = Number.isFinite(sheet.dpi) && sheet.physicalWidthMm
    ? Math.min(k, sheet.dpi * sheet.physicalWidthMm / (25.4 * placement.w)) : k;
  const sheetLimit = Math.min(sheetEdgeLimit(targetDpi) / Math.max(layout.sheetWidth, layout.sheetHeight),
    Math.sqrt(MAX_SOURCE_AREA / (layout.sheetWidth * layout.sheetHeight)) * .999);
  const sheetScale = Math.min(k, Math.max(targetDpi / 25.4, sheetLimit));
  if (keepSheet) assertSheetCapacity(Math.ceil(layout.sheetWidth * sheetScale), Math.ceil(layout.sheetHeight * sheetScale), targetDpi);
  const slots = getFaceSlots(layout);
  const textures = {};

  for (const faceId of FACE_IDS) {
    const faceSlots = slots[faceId];
    if (!faceSlots || faceSlots.length === 0) continue;
    const faceMm = getFaceSizeMm(layout, faceId);
    const faceLimit = Math.min(MAX_SOURCE_EDGE / Math.max(faceMm.width, faceMm.height), Math.sqrt(MAX_FACE_AREA / (faceMm.width * faceMm.height)) * .999);
    const pxPerMm = Math.min(k, faceLimit);
    if (pxPerMm + 1e-6 < Math.min(k, targetDpi / 25.4)) {
      throw new Error("单个印刷面超过原精度切分容量（4000 万像素）。请分面上传原图并使用单面导出。");
    }
    const fw = Math.max(1, Math.ceil(faceMm.width * pxPerMm));
    const fh = Math.max(1, Math.ceil(faceMm.height * pxPerMm));
    const canvas = makeCanvas(fw, fh);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, fw, fh);
    ctx.imageSmoothingQuality = "high";

    let usableScale = Math.min(sourceScale, pxPerMm);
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

      const slotHeightMm = (region.v1 - region.v0) * faceMm.height;
      usableScale = Math.min(usableScale,
        sourceScale * (quarter ? panel.height : panel.width) / faceMm.width,
        sourceScale * (quarter ? panel.width : panel.height) / slotHeightMm);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, destY, fw, destH);
      ctx.clip();
      ctx.translate(fw / 2, destY + destH / 2);
      if (rotate) ctx.rotate((-rotate * Math.PI) / 180);
      ctx.drawImage(sheet.source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    textures[faceId] = {
      url: canvas.toDataURL("image/png"),
      pixelWidth: fw,
      pixelHeight: fh,
      sourcePixelWidth: faceMm.width * usableScale,
      sourcePixelHeight: faceMm.height * usableScale,
      sourceDpi: usableScale * 25.4,
      sheetSourceDpi: Math.min(sheetScale, sourceScale) * 25.4,
    };
    canvas.width = canvas.height = 1;
  }

  let alignedSheetUrl = "";
  if (keepSheet) {
    const ps = sheetScale;
    if (layout.sheetWidth * layout.sheetHeight * ps * ps > ALIGNED_CANVAS_AREA) {
      alignedSheetUrl = preserveSheetPlacement(sheet, layout, placement, ps);
    } else {
      const canvas = makeCanvas(Math.ceil(layout.sheetWidth * ps), Math.ceil(layout.sheetHeight * ps));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(sheet.source, placement.x * ps, placement.y * ps, placement.w * ps, placement.w * (natH / natW) * ps);
      alignedSheetUrl = canvas.toDataURL("image/png");
      canvas.width = canvas.height = 1;
    }
    for (const { face, panel, rotate, size } of getLidSkirtSlots(layout)) {
      const skirt = makeCanvas(Math.ceil(size.width * ps), Math.ceil(size.height * ps));
      const paint = skirt.getContext("2d");
      paint.translate(skirt.width / 2, skirt.height / 2);
      paint.rotate(-rotate * Math.PI / 180);
      const dw = Math.abs(rotate) === 90 ? skirt.height : skirt.width;
      const dh = Math.abs(rotate) === 90 ? skirt.width : skirt.height;
      paint.drawImage(sheet.source, (panel.x - placement.x) * k, (panel.y - placement.y) * k,
        panel.width * k, panel.height * k, -dw / 2, -dh / 2, dw, dh);
      const nativeScale = Math.min(ps, sourceScale);
      textures[face].lidSkirt = {
        url: skirt.toDataURL("image/png"), fit: "cover", pixelWidth: skirt.width, pixelHeight: skirt.height,
        sourcePixelWidth: size.width * nativeScale, sourcePixelHeight: size.height * nativeScale, sourceDpi: nativeScale * 25.4,
      };
      skirt.width = skirt.height = 1;
    }
  }

  return { textures, alignedSheetUrl, signature: layoutSignature(layout), sourcePxPerMm: Math.min(sourceScale, sheetScale) };
}
