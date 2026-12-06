import { euroSlotPolygon, getFaceSizeMm, getFaceSlots, getLidSkirtSlots, getPressFrame, layoutSignature } from "../domain/dieline-engine.js";
import { serializeProject } from "../domain/project-document.js";
import { resolveOriginal } from "./source-assets.js";
import { faces, materializeLayerAssets, safeFileName, textToBytes, urlToDataUrl } from "./studio.js";

const xml = value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const points = vertices => vertices.map(point => point.join(",")).join(" ");
const polygon = vertices => '<polygon points="' + points(vertices) + '"/>';
const group = (id, label, content, hidden = false) =>
  '<g id="' + xml(id) + '" inkscape:groupmode="layer" inkscape:label="' + xml(label) + '"' +
  (hidden ? ' style="display:none"' : '') + '>\n' + content + '\n</g>';
const hrefFor = path => (path.startsWith("originals/") ? "../" + path : path.slice("editable/".length))
  .split("/").map(encodeURIComponent).join("/");
const attr = (key, value) => ' ' + key + '="' + xml(value) + '"';

function placedImage(href, x, y, w, h, transform = "") {
  return '<image' + attr("xlink:href", href) + attr("x", x) + attr("y", y) + attr("width", w) + attr("height", h) +
    (transform ? attr("transform", transform) : "") + ' preserveAspectRatio="none"/>';
}

function slotImage(slot, size, layer, asset, fill) {
  const { panel, rotate, region } = slot;
  const quarter = Math.abs(rotate % 180) === 90;
  const angle = Number(layer.rotation) || 0;
  const turn = Math.abs(angle % 180) === 90;
  let w = turn ? size.height : size.width;
  let h = turn ? size.width : size.height;
  if (layer.fit === "contain") {
    const scale = Math.min(w / asset.pixelWidth, h / asset.pixelHeight);
    w = asset.pixelWidth * scale;
    h = asset.pixelHeight * scale;
  }
  w *= Number(layer.scale) || 1;
  h *= Number(layer.scale) || 1;
  const tx = (Number(layer.offsetX) || 0) * size.width;
  const ty = size.height * (0.5 - (region.v0 + region.v1) / 2 - (Number(layer.offsetY) || 0));
  const sx = (quarter ? panel.height : panel.width) / size.width;
  const sy = (quarter ? panel.width : panel.height) / (size.height * (region.v1 - region.v0));
  const transform = [
    'translate(' + (panel.x + panel.width/2) + ' ' + (panel.y + panel.height/2) + ')',
    'rotate(' + rotate + ')', 'scale(' + sx + ' ' + sy + ')', 'translate(' + tx + ' ' + ty + ')',
    'rotate(' + angle + ')', 'scale(' + (layer.flipX ? -1 : 1) + ' ' + (layer.flipY ? -1 : 1) + ')',
  ].join(' ');
  const background = fill ? '<g fill="' + xml(fill) + '">' + polygon(panel.polygon) + '</g>' : '';
  return '<g clip-path="url(#clip-' + xml(panel.id) + ')">' + background +
    placedImage(asset.href, -w/2, -h/2, w, h, transform) + '</g>';
}

async function getPixelSize(layer, url) {
  if (layer.pixelWidth > 0 && layer.pixelHeight > 0) return [layer.pixelWidth, layer.pixelHeight];
  const image = new Image();
  image.src = url;
  await image.decode();
  return [image.naturalWidth, image.naturalHeight];
}

function extensionFor(dataUrl) {
  const mime = dataUrl.match(/^data:([^;,]+)[;,]/i)?.[1]?.toLowerCase();
  return ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg",
    "image/gif": "gif", "image/bmp": "bmp", "image/avif": "avif" })[mime] || "bin";
}

async function readData(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("无法读取项目素材");
  return new Uint8Array(await response.arrayBuffer());
}

function dieLines(layout) {
  const line = item => '<line' + ["x1","y1","x2","y2"].map(key => attr(key,item[key])).join("") + '/>';
  const cut = layout.cutLines.map(line);
  for (const h of layout.holes) cut.push('<circle' + attr('cx',h.cx) + attr('cy',h.cy) + attr('r',h.r) + '/>');
  for (const c of layout.cutouts) cut.push(c.type === "rect" ?
    '<rect' + ["x","y","width","height"].map(key => attr(key,c[key])).join("") + '/>' : polygon(euroSlotPolygon(c)));
  return group("die-cut", "刀线 / Cut", '<g fill="none" stroke="#2563eb" stroke-width="0.18">' + cut.join("") + '</g>', true) + '\n' +
    group("die-fold", "压痕 / Crease", '<g fill="none" stroke="#e11d48" stroke-width="0.18" stroke-dasharray="2 1">' +
    layout.foldLines.map(line).join("") + '</g>', true);
}

export async function buildEditableSourceFiles(layout, snapshot) {
  const project = { ...snapshot, textures: await materializeLayerAssets(snapshot.textures),
    craftLayers: await materializeLayerAssets(snapshot.craftLayers), sheetArtworkUrl: await urlToDataUrl(snapshot.sheetArtworkUrl || "") };
  for (const layer of Object.values(project.textures)) {
    if (layer?.lidSkirt?.url) layer.lidSkirt = { ...layer.lidSkirt, url: await urlToDataUrl(layer.lidSkirt.url) };
  }
  const files = [], originalById = new Map(), originalUrls = new Map();
  const frame = getPressFrame(layout);
  const manifest = { version: 1, units: "mm", frame, sheetSource: project.sheetSource || null,
    originals: [], layers: [], layout: layout.templateId,
    notes: ["artwork.svg 使用相对路径链接素材，请保留目录结构。各面、整版、工艺和刀线可分别选择；裁切和压痕层默认隐藏。",
      "编辑 SVG 与源素材按其原色彩空间保留。修改后请重新输出印刷文件，重新检查出血、总墨量与有效分辨率。",
      "位图内部的文字以像素保留。PDF/PSD 原件中的原有文字、图层和矢量保存在 originals 目录。"] };
  for (const id of Object.keys(project.sourceFiles || {})) {
    const original = resolveOriginal(project, id);
    if (!original) throw new Error("找不到原始素材，请重新载入：" + id.slice(0, 12));
    const originalUrl = await urlToDataUrl(original.url);
    const bytes = await readData(originalUrl);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
    if (id !== digest) throw new Error("原始素材 SHA-256 与导入记录不符：" + original.name);
    const basename = original.name.split(/[/\\]/).pop();
    const extension = /\.[a-z\d]{1,12}$/i.exec(basename)?.[0] || "";
    const stem = extension ? basename.slice(0, -extension.length) : basename;
    const name = "originals/" + digest.slice(0, 16) + "-" + safeFileName(stem).slice(0, 80-extension.length) + extension;
    files.push({ name, bytes });
    const record = { name: original.name, file: name, mime: original.mime, sha256: digest, bytes: bytes.length };
    manifest.originals.push(record);
    originalById.set(id, record);
    originalUrls.set(id, originalUrl);
    if (original.url !== originalUrl && !project.sourceFiles[id].layerRef) {
      project.sourceFiles = { ...project.sourceFiles, [id]: { ...project.sourceFiles[id], url: originalUrl } };
    }
  }
  async function assetFor(layer, key) {
    // Two independent PSD/TIFF designs may have identical flattened pixels. Keep their
    // linked previews independently replaceable even when the byte strings happen to match.
    let path = originalUrls.get(layer.sourceFileId) === layer.url ? originalById.get(layer.sourceFileId)?.file : null;
    if (!path) {
      path = "editable/assets/" + key + "." + extensionFor(layer.url);
      files.push({ name: path, bytes: await readData(layer.url) });
    }
    const [pixelWidth, pixelHeight] = await getPixelSize(layer, layer.url);
    return { href: hrefFor(path), file: path, pixelWidth, pixelHeight };
  }
  const groups = [], defs = [], fill = project.boardFillColor || "#ffffff";
  const material = layout.panels.map(p => polygon(p.polygon)).join("");
  defs.push('<clipPath id="material">' + material + '</clipPath>');
  for (const p of layout.panels) defs.push('<clipPath id="clip-' + xml(p.id) + '">' + polygon(p.polygon) + '</clipPath>');
  groups.push(group("paper", "纸张底色", '<g fill="' + xml(fill) + '">' + material + '</g>'));
  const sheetMatches = !project.sheetArtworkSignature || project.sheetArtworkSignature === layoutSignature(layout);
  if (project.sheetArtworkUrl && !sheetMatches) manifest.notes.push("原整版与当前刀模尺寸不同，工程和原件中保留其位置；请重新对齐后制版。");
  if (project.sheetArtworkUrl && sheetMatches) {
    const alignment = project.sheetSource;
    const original = originalById.get(alignment?.id);
    let image, sourcePath;
    if (original && /\.(jpe?g|png|webp|gif|svg|bmp|avif)$/i.test(original.name) && alignment.w > 0) {
      const { x, y, w, sourceWidth, sourceHeight, rotation } = alignment;
      const h = w * sourceHeight/sourceWidth;
      const quarter = Math.abs(rotation % 180) === 90;
      const iw = quarter ? h : w, ih = quarter ? w : h;
      image = placedImage(hrefFor(original.file), -iw/2, -ih/2, iw, ih,
        'translate(' + (x+w/2) + ' ' + (y+h/2) + ') rotate(' + (rotation || 0) + ')');
      sourcePath = original.file;
    } else {
      const asset = await assetFor({ url: project.sheetArtworkUrl, pixelWidth: 1, pixelHeight: 1 }, "aligned-sheet");
      const aligned = Boolean(project.sheetArtworkSignature);
      image = placedImage(asset.href, aligned ? 0 : frame.x, aligned ? 0 : frame.y,
        aligned ? layout.sheetWidth : frame.width, aligned ? layout.sheetHeight : frame.height);
      sourcePath = asset.file;
    }
    groups.push(group("sheet-artwork", "整版底稿与折耳", '<g clip-path="url(#material)">' + image + '</g>'));
    manifest.layers.push({ type: "sheet", file: sourcePath, original: original?.file || null });
  }
  const slotsByFace = getFaceSlots(layout);
  async function addImageLayer(face, type, label, layer, slots, size, hidden = false) {
    if (!layer?.url || !slots.length) return;
    const key = type + "-" + face;
    const asset = await assetFor(layer, key);
    groups.push(group(key, label, slots.map(slot => slotImage(slot, size, layer, asset, hidden ? null : fill)).join("\n"), hidden));
    const original = originalById.get(layer.sourceFileId);
    const transform = { rotation: layer.rotation || 0, flipX: !!layer.flipX, flipY: !!layer.flipY, scale: layer.scale || 1,
      offsetX: layer.offsetX || 0, offsetY: layer.offsetY || 0, fit: layer.fit || "cover" };
    manifest.layers.push({ type, face, file: asset.file, original: original?.file || null, sourceKind: layer.sourceKind || null,
      provenance: original ? "导入原件已保留" : "项目保存的图像；独立原件未记录", transform,
      sizeMm: size, slots: slots.map(({ panel, region, rotate }) => ({ id: panel.id, polygon: panel.polygon, region, rotate })) });
  }
  for (const face of faces) {
    const size = getFaceSizeMm(layout, face.id);
    const slots = slotsByFace[face.id];
    const layer = project.textures[face.id];
    if (!layer?.url && slots.length) {
      groups.push(group("print-" + face.id, face.label + " · 待添加印图", slots.map(({panel}) =>
        '<g clip-path="url(#clip-' + xml(panel.id) + ')"><title>' + xml(panel.label) + '</title></g>').join("")));
    } else {
      await addImageLayer(face.id, "print", face.label + " · 印图", layer, slots, size);
    }
  }
  for (const slot of getLidSkirtSlots(layout)) {
    const skirt = project.textures[slot.face]?.lidSkirt;
    if (skirt) await addImageLayer(slot.face, "lid", slot.panel.label, { ...skirt, sourceKind: "sheet",
      sourceFileId: project.sheetSource?.id }, [slot], slot.size);
  }
  const masks = [...layout.panels.filter(p => p.role === "glue").map(p => p.polygon), ...(layout.glueAreas || [])];
  groups.push(group("glue-knockout", "糊口留白", '<g fill="white">' + masks.map(polygon).join("") + '</g>'));
  for (const face of faces) {
    await addImageLayer(face.id, "craft", face.label + " · 工艺", project.craftLayers[face.id], slotsByFace[face.id], getFaceSizeMm(layout, face.id), true);
  }
  groups.push(dieLines(layout));
  const svg = '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" ' +
    'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"' +
    attr("width", frame.width+"mm") + attr("height", frame.height+"mm") +
    attr("viewBox", [frame.x,frame.y,frame.width,frame.height].join(" ")) + '>\n<title>' + xml(project.name) + '</title>\n<defs>' +
    defs.join("\n") + '</defs>\n' + groups.join("\n") + '\n</svg>';
  files.push({ name:"editable/artwork.svg", bytes:textToBytes(svg) },
    { name:"editable/sources.json", bytes:textToBytes(JSON.stringify(manifest, null, 2)) },
    { name:"project/project.json", bytes:textToBytes(serializeProject(project)) });
  return { files, manifest };
}
