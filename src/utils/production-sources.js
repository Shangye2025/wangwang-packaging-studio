import { buildDielineLayout, getFaceSizeMm, getFaceSlots, layoutSignature } from "../domain/dieline-engine.js";
import { resolveOriginal } from "./source-assets.js";
import { decodeFaceFile } from "./sheet-import.js";
import { artworkBounds } from "../domain/artwork-placement.js";

async function verifiedFile(source) {
  if (!source?.url?.startsWith("data:")) throw new Error("工程未内嵌原始文件，请重新载入印刷稿后保存。");
  const bytes = await (await fetch(source.url)).arrayBuffer();
  if (source.byteLength && source.byteLength !== bytes.byteLength) throw new Error(source.name + " 原件长度不符，请重新载入。");
  if (/^[0-9a-f]{64}$/i.test(source.id)) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    const sha = Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
    if (sha !== source.id.toLowerCase()) throw new Error(source.name + " 原件校验失败，请重新导入原图。");
  }
  return new File([bytes], source.name, {type:source.mime || "application/octet-stream"});
}

function sourceLayout(layout, source) {
  if (source.layoutSignature === layoutSignature(layout)) return layout;
  // Without a retained board, faces may have been moved to another template.
  // Rebuild the original cutting coordinates instead of sampling a resized face.
  const [templateId,length,width,height,thickness,flaps,bleed] = String(source.layoutSignature).split("|");
  const original = buildDielineLayout({templateId, dimensions:{length:+length,width:+width,height:+height},
    boardThickness:+thickness,includeFlaps:flaps === "1",bleedMm:+bleed,
    tuckMm:String(source.layoutSignature).split("|").find(part=>part.startsWith("tuck="))?.slice(5)});
  if (layoutSignature(original) !== source.layoutSignature) throw new Error("无法复原整版原图的切分位置，请按当前刀模重新对齐。");
  return original;
}

function requiredDpi(layer,size,pressDpi) {
  if (!(layer.originalPdfWidthMm && layer.originalPdfHeightMm)) return 0;
  const bounds = artworkBounds(layer,size);
  const quarter = Math.abs((layer.rotation || 0) % 180) === 90;
  return Math.ceil(pressDpi * Math.max(bounds.width*size.width/(quarter ? layer.originalPdfHeightMm : layer.originalPdfWidthMm),
    bounds.height*size.height/(quarter ? layer.originalPdfWidthMm : layer.originalPdfHeightMm)) + 2);
}

// Only native images can point directly to a layer. Converted previews (including
// sliced sheets) never become source material when the original is available.
export async function prepareOriginals(project, layout, opts, progress) {
  const textures = {...project.textures}, sheet = project.sheetSource;
  const required = new Map(), legacy = [];
  const need = (id,dpi) => required.set(id,Math.max(required.get(id)||0,dpi));
  let usesSheet = Boolean(sheet?.id && sheet.keepSheet && opts.sheetArtworkUrl);
  for (const [face, layer] of Object.entries(textures)) {
    if (!layer?.url) continue;
    if (!layer.sourceFileId) { legacy.push(face); continue; }
    if (layer.sourceKind === "sheet") {
      if (sheet?.id !== layer.sourceFileId) throw new Error("工程缺少整版图原件的对齐信息，请重新导入整版图。");
      usesSheet = true;
    } else need(layer.sourceFileId,requiredDpi(layer,getFaceSizeMm(layout,face),opts.pressDpi));
  }
  if (usesSheet) {
    if (sheet.keepSheet && sheet.layoutSignature !== layoutSignature(layout)) throw new Error("整版印刷稿与当前刀模不匹配。请重新对齐或清除整版图。");
    const width = sheet.rotation % 180 ? sheet.originalPdfHeightMm : sheet.originalPdfWidthMm;
    need(sheet.id,width ? Math.ceil(opts.pressDpi * sheet.w / width + 2) : 0);
  }
  const native = new Map();
  for (const [id,dpi] of required) {
    opts.signal?.throwIfAborted();
    const file = await verifiedFile(resolveOriginal(project,id));
    const decoded = await decodeFaceFile(file, opts.pressDpi, dpi);
    native.set(id, decoded);
    progress?.(native.size/required.size);
  }
  for (const [face, layer] of Object.entries(textures)) {
    if (!layer?.sourceFileId || layer.sourceKind === "sheet") continue;
    const decoded = native.get(layer.sourceFileId);
    if (!decoded) continue;
    const {url,pixelWidth,pixelHeight,sourcePixelWidth,sourcePixelHeight,textBoxes} = decoded;
    textures[face] = {...layer,url,pixelWidth,pixelHeight,sourcePixelWidth,sourcePixelHeight,textBoxes};
  }
  const original = usesSheet ? native.get(sheet.id) : null;
  let originalSheet;
  if (original) {
    const originalLayout = sourceLayout(layout, sheet);
    const turned = Math.abs(sheet.rotation % 180) === 90;
    const nativeWidth = turned ? original.pixelHeight : original.pixelWidth;
    const nativeHeight = turned ? original.pixelWidth : original.pixelHeight;
    const effectiveWidth = (turned ? original.sourcePixelHeight : original.sourcePixelWidth) || nativeWidth;
    const effectiveHeight = (turned ? original.sourcePixelWidth : original.sourcePixelHeight) || nativeHeight;
    const h = sheet.w * sheet.sourceHeight / sheet.sourceWidth;
    if (![sheet.w,h,sheet.x,sheet.y].every(Number.isFinite) || sheet.w <= 0 || h <= 0) throw new Error("整版原图定位参数无效，请重新对齐。");
    originalSheet = {...sheet, h, url:original.url, slots:getFaceSlots(originalLayout), textBoxes:original.textBoxes,
      pixelWidth:original.pixelWidth, pixelHeight:original.pixelHeight,
      dpi:25.4*Math.min(effectiveWidth/sheet.w,effectiveHeight/h)};
  }
  return {textures,originalSheet, legacy, originalCount:native.size};
}
