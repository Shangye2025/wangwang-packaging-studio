import { getFaceSizeMm, getFaceSlots, getLidSkirtSlots, getPressFrame, layoutSignature } from "../domain/dieline-engine.js";

import { getPressDpi } from "../domain/press-resolution.js";
const MAX_PRESS_PIXELS = 250_000_000;

export function getPressRaster(layout, requestedDpi) {
  const dpi = getPressDpi(layout.templateId, requestedDpi);
  if (!layout.includeFlaps) throw new Error("生产刀模必须包含折耳和糊口，请开启「折耳/糊口」。");
  if (!Number.isFinite(layout.bleedMm) || layout.bleedMm < 3) throw new Error("印刷交付至少需要 3 mm 出血，请调整印刷参数。");
  const frame = getPressFrame(layout);
  const width = Math.ceil(frame.width * dpi / 25.4);
  const height = Math.ceil(frame.height * dpi / 25.4);
  if (!(width > 0 && height > 0) || width * height > MAX_PRESS_PIXELS) {
    const alternative = layout.templateId === "rsc-0201" && dpi === 300 ? "可与印厂确认后在「盒型 → 印刷参数」选择 200 DPI，或拆版输出。" : "请拆版或交由印厂拼版。";
    throw new Error("当前展开面积超出 " + dpi + " DPI 单张输出上限（2.5 亿像素）。" + alternative);
  }
  return { ...frame, pixelsX: width, pixelsY: height, sx: width / frame.width, sy: height / frame.height };
}

function pathFor(polygon) {
  const path = new Path2D();
  polygon.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
  path.closePath();
  return path;
}

const imageCache = new Map();
const pixelCosts = new Map();
const decodedBudget = 28_000_000;

export function releaseArtworkCache() {
  imageCache.clear();
  pixelCosts.clear();
}

function forget(url) {
  imageCache.delete(url);
  pixelCosts.delete(url);
}

export function loadHtmlImage(url) {
  if (!url) return Promise.resolve(null);
  if (imageCache.has(url)) return imageCache.get(url);
  const promise = new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (imageCache.get(url)===promise) {
        pixelCosts.set(url,image.naturalWidth*image.naturalHeight);
        let total=Array.from(pixelCosts.values()).reduce((sum,px)=>sum+px,0);
        for(const [key,px] of pixelCosts) {
          if (total<=decodedBudget) break;
          forget(key);
          total-=px;
        }
      }
      resolve(image);
    };
    image.onerror = () => { if (imageCache.get(url)===promise) forget(url); resolve(null); };
    image.src = url;
  });
  if (imageCache.size >= 16) forget(imageCache.keys().next().value);
  imageCache.set(url, promise);
  return promise;
}

async function decodeArtwork(url) {
  if (typeof ImageBitmap !== "undefined" && url instanceof ImageBitmap) return url;
  const image = await loadHtmlImage(url);
  if (!image) throw new Error("印刷图读取失败，请重新载入素材后再导出。");
  return image;
}

export async function preparePressSheet(layout, opts) {
  const fill = opts.boardFillColor || "#ffffff";
  const sheetUrl = opts.sheetArtworkUrl;
  const signature = opts.sheetArtworkSignature;
  if (sheetUrl && signature && signature !== layoutSignature(layout)) {
    throw new Error("整版印刷图与当前刀模不匹配，请重新对齐或移除整版图后再导出。");
  }
  const original = opts.originalSheet;
  const sheet = original?.keepSheet ? await decodeArtwork(original.url) : sheetUrl ? await decodeArtwork(sheetUrl) : null;
  const decoded = original && {...original, url:sheet || await decodeArtwork(original.url)};
  const material = new Path2D();
  const bleedPath = new Path2D();
  for (const polygon of layout.bleedContours || []) bleedPath.addPath(pathFor(polygon));
  const glue = new Path2D();
  const panelPaths = new Map();
  for (const panel of layout.panels) {
    const path = pathFor(panel.polygon);
    panelPaths.set(panel.id, path);
    material.addPath(path);
    if (panel.role === "glue") glue.addPath(path);
  }
  for (const polygon of layout.glueAreas || []) glue.addPath(pathFor(polygon));

  const slots = [];
  for (const [faceId, faceSlots] of Object.entries(getFaceSlots(layout))) {
    const layer = opts.textures?.[faceId];
    if (!layer?.url || !faceSlots.length) continue;
    const source = layer.sourceKind === "sheet" && layer.sourceFileId === decoded?.id ? decoded : null;
    const img = source?.url || await decodeArtwork(layer.url);
    const size = getFaceSizeMm(layout, faceId);
    for (const slot of faceSlots) slots.push({ ...slot, size, layer, img, source, faceId, path: panelPaths.get(slot.panel.id) });
  }
  for (const slot of getLidSkirtSlots(layout)) {
    if (original?.keepSheet) continue;
    const layer = opts.textures?.[slot.face]?.lidSkirt;
    if (!layer?.url) continue;
    slots.push({ ...slot, layer, img: await decodeArtwork(layer.url), path: panelPaths.get(slot.panel.id) });
  }
  return { layout, fill, material, bleedPath, glue, sheet, original:decoded, aligned: Boolean(signature), slots };
}

function drawOriginalSheet(ctx, source) {
  const {x,y,w,h,rotation = 0,url} = source;
  const turn = Math.abs(rotation % 180) === 90;
  const width = turn ? h : w, height = turn ? w : h;
  ctx.save();
  ctx.translate(x + w/2, y + h/2);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(url, -width/2, -height/2, width, height);
  ctx.restore();
}

// Undo the source panel's placement directly in the output tile. This also
// handles a single top/bottom artwork assembled from two corrugated flaps.
function paintOriginalFace(ctx, source, id, width, height) {
  const portions = source.slots[id];
  if (!portions?.length) throw new Error("找不到原稿所对应的刀模面，请重新对齐。");
  for (const {panel, region, rotate} of portions) {
    const quarter = Math.abs(rotate % 180) === 90;
    const band = height * (region.v1 - region.v0);
    const y = height * (region.v0 - 0.5);
    ctx.save();
    ctx.beginPath();
    ctx.rect(-width/2, y, width, band);
    ctx.clip();
    ctx.translate(0,y + band/2);
    ctx.scale(width / (quarter ? panel.height : panel.width), band / (quarter ? panel.width : panel.height));
    ctx.rotate(-rotate * Math.PI / 180);
    ctx.translate(-panel.x-panel.width/2, -panel.y-panel.height/2);
    drawOriginalSheet(ctx, source);
    ctx.restore();
  }
}

// Place the original image directly in paper coordinates. Splitting a large sheet into
// RIP-sized bands must never rasterize a face into a smaller intermediate texture.
function paintSlot(ctx, { panel, region, rotate, size, layer, img, path, source, faceId }, fill, extra=0) {
  ctx.save();
  if (extra>0) {
    ctx.beginPath();
    ctx.rect(panel.x-extra,panel.y-extra,panel.width+2*extra,panel.height+2*extra);
    ctx.clip();
  } else {
    ctx.clip(path);
    ctx.fillStyle = fill;
    ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
  }
  ctx.translate(panel.x + panel.width / 2, panel.y + panel.height / 2);
  ctx.rotate(rotate * Math.PI / 180);
  const quarter = Math.abs(rotate % 180) === 90;
  ctx.scale((quarter ? panel.height : panel.width) / size.width,
    (quarter ? panel.width : panel.height) / (size.height * (region.v1 - region.v0)));
  ctx.translate((Number(layer.offsetX) || 0) * size.width,
    size.height * (0.5 - (region.v0 + region.v1) / 2 - (Number(layer.offsetY) || 0)));
  const angle = Number(layer.rotation) || 0;
  ctx.rotate(angle * Math.PI / 180);
  ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
  const turn = Math.abs(angle % 180) === 90;
  let w = turn ? size.height : size.width;
  let h = turn ? size.width : size.height;
  const zoom = Number(layer.scale) || 1;
  if (layer.fit === "contain") {
    const nativeWidth = source ? layer.pixelWidth : img.naturalWidth || img.width;
    const nativeHeight = source ? layer.pixelHeight : img.naturalHeight || img.height;
    const fit = Math.min(w / nativeWidth, h / nativeHeight);
    w = nativeWidth * fit;
    h = nativeHeight * fit;
  }
  if (source) paintOriginalFace(ctx,source,faceId,w * zoom,h * zoom);
  else ctx.drawImage(img, -w * zoom / 2, -h * zoom / 2, w * zoom, h * zoom);
  ctx.restore();
}

// Grow actual edge colours into waste only. A distance rank in the temporary alpha
// channel resolves competing edges at concave corners. Opaque pixels are never overwritten.
function extendToBleed(data, w, h, frame, left, top, edges, bleed, transparentWaste) {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, w * h);
  const radius = Math.max(frame.sx, frame.sy) * bleed;
  const radius2 = radius * radius;
  for (const edge of radius > 0 ? edges : []) {
    const ax = (edge.x1 - frame.x) * frame.sx - left;
    const ay = (edge.y1 - frame.y) * frame.sy - top;
    const dx = (edge.x2 - edge.x1) * frame.sx;
    const dy = (edge.y2 - edge.y1) * frame.sy;
    const len2 = dx * dx + dy * dy;
    if (!len2) continue;
    const length = Math.sqrt(len2);
    const nx = -dy / length, ny = dx / length;
    const minX = Math.max(0, Math.floor(Math.min(ax, ax + dx) - radius));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(ax, ax + dx) + radius));
    const minY = Math.max(0, Math.floor(Math.min(ay, ay + dy) - radius));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(ay, ay + dy) + radius));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dest = y * w + x;
        const alpha = data[dest * 4 + 3];
        if (alpha === 255) continue;
        const t = Math.max(0, Math.min(1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2));
        const qx = ax + t * dx, qy = ay + t * dy;
        const d2 = (x + 0.5 - qx) ** 2 + (y + 0.5 - qy) ** 2;
        if (d2 > radius2) continue;
        const rank = 1 + Math.round(225 * (1 - d2 / radius2));
        if (alpha >= rank) continue;
        // At the extreme vertex move the sample a few pixels along the segment so an
        // acute/chamfered corner samples solid paper instead of transparent antialias.
        const end = Math.min(0.5, 2 / length);
        const insideT = Math.max(end, Math.min(1 - end, t));
        const qix = ax + insideT * dx, qiy = ay + insideT * dy;
        for (const n of [1.5, -1.5, 3, -3]) {
          const u = Math.floor(qix + n * nx), v = Math.floor(qiy + n * ny);
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const src = v * w + u;
          if (data[src * 4 + 3] !== 255) continue;
          pixels[dest] = pixels[src];
          data[dest * 4 + 3] = rank;
          break;
        }
      }
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) {
      if (transparentWaste) continue;
      data[i] = data[i + 1] = data[i + 2] = 255;
    }
    data[i + 3] = 255;
  }
}

export function renderPressTile(sheet, frame, x, y, width, height, transparentWaste = false) {
  const { layout, fill, glue, material, slots } = sheet;
  const pad = Math.ceil(layout.bleedMm * Math.max(frame.sx, frame.sy)) + 5;
  const left = x - pad, top = y - pad;
  const canvas = typeof document === "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  canvas.width = width + 2 * pad;
  canvas.height = height + 2 * pad;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.setTransform(frame.sx, 0, 0, frame.sy, -frame.x * frame.sx - left, -frame.y * frame.sy - top);
  ctx.fillStyle = fill;
  ctx.fill(material);
  ctx.imageSmoothingQuality = "high";
  if (sheet.sheet) {
    ctx.save();
    ctx.clip(material);
    if (sheet.original?.keepSheet) drawOriginalSheet(ctx, sheet.original);
    else if (sheet.aligned) ctx.drawImage(sheet.sheet, 0, 0, layout.sheetWidth, layout.sheetHeight);
    else {
      const f = getPressFrame(layout);
      ctx.drawImage(sheet.sheet, f.x, f.y, f.width, f.height);
    }
    ctx.restore();
  }
  for (const slot of slots) paintSlot(ctx, slot, fill);
  // Preserve real overscan (e.g. a photograph continuing past a cut) behind
  // opaque board. Edge extension below only supplies missing waste pixels.
  if (layout.bleedMm>0 && layout.bleedContours?.length) {
    ctx.save();
    ctx.clip(sheet.bleedPath,"evenodd");
    ctx.globalCompositeOperation="destination-over";
    for (const slot of slots) {
      if (!slot.source) paintSlot(ctx,slot,fill,layout.bleedMm);
    }
    if (sheet.original?.keepSheet) drawOriginalSheet(ctx,sheet.original);
    else if (sheet.sheet && sheet.aligned) ctx.drawImage(sheet.sheet,0,0,layout.sheetWidth,layout.sheetHeight);
    ctx.restore();
  }
  // A glue ear has no ink to extend. Exclude it from the edge sampling so its
  // paper white cannot steal a neighbouring printed edge's bleed in shared waste.
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fill(glue);
  ctx.restore();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  extendToBleed(image.data, canvas.width, canvas.height, frame, left, top, layout.cutLines, layout.bleedMm, transparentWaste);
  ctx.putImageData(image, 0, 0);
  ctx.fillStyle = "#fff";
  ctx.fill(glue);
  const tile = ctx.getImageData(pad, pad, width, height);
  canvas.width = canvas.height = 1;
  return tile;
}
