export const faces = [
  { id: "top", label: "顶面", hint: "包装上方面" },
  { id: "front", label: "正面", hint: "主展示面" },
  { id: "right", label: "右侧", hint: "右侧面" },
  { id: "left", label: "左侧", hint: "左侧面" },
  { id: "back", label: "背面", hint: "背部信息面" },
  { id: "bottom", label: "底面", hint: "底部或留白面" },
];

export const faceNameAliases = {
  top: ["top", "up", "lid", "cover", "roof", "顶", "上", "盖"],
  front: ["front", "main", "face", "正", "前", "主"],
  right: ["right", "rside", "右"],
  left: ["left", "lside", "左"],
  back: ["back", "rear", "behind", "背", "后"],
  bottom: ["bottom", "base", "down", "底", "下"],
};

export const boxTypes = [
  { id: "foldingCarton", label: "标准六面盒", description: "常规彩盒 / 药盒 / 食品盒" },
  { id: "lidBox", label: "天地盖", description: "礼盒、精品盒" },
  { id: "mailerBox", label: "飞机盒", description: "电商快递盒" },
  { id: "paperBag", label: "纸袋", description: "手提袋、礼品袋" },
];

export const viewPresets = [
  { id: "hero", label: "45度主视角" },
  { id: "front", label: "正面" },
  { id: "top", label: "顶视" },
  { id: "back", label: "背面" },
];

export const steps = [
  { id: "project", label: "项目", description: "保存、打开、示例" },
  { id: "box", label: "盒型", description: "尺寸、纸张、画面" },
  { id: "print", label: "印刷图", description: "六面贴图" },
  { id: "craft", label: "工艺", description: "烫金、UV mask" },
  { id: "ai", label: "AI", description: "提示词、生图" },
  { id: "export", label: "导出", description: "3D图、2D刀模" },
];

export const starterTextures = Object.fromEntries(faces.map((face) => [face.id, null]));
export const starterCraftLayers = Object.fromEntries(faces.map((face) => [face.id, null]));
export const storageKey = "packaging-studio-projects";
export const sampleFaceFiles = {
  top: "top.png", front: "front.png", right: "right.png",
  left: "left.png", back: "back.png", bottom: "bottom.png",
};
export const sampleCraftFiles = { top: "top-craft.png", front: "front-craft.png", right: "right-craft.png" };

export function normalizeTexture(texture) {
  if (!texture) return null;
  return {
    name: texture.name,
    url: texture.url,
    sourceFileId: texture.sourceFileId || undefined,
    sourceKind: texture.sourceKind || undefined,
    sourcePage: texture.sourcePage || undefined,
    originalPdfWidthMm: texture.originalPdfWidthMm || undefined,
    originalPdfHeightMm: texture.originalPdfHeightMm || undefined,
    rotation: texture.rotation || 0,
    flipX: Boolean(texture.flipX),
    flipY: Boolean(texture.flipY),
    fit: texture.fit || "cover",
    scale: texture.scale || 1,
    offsetX: texture.offsetX || 0,
    offsetY: texture.offsetY || 0,
    pixelWidth: texture.pixelWidth || undefined,
    pixelHeight: texture.pixelHeight || undefined,
    sourcePixelWidth: texture.sourcePixelWidth || undefined,
    sourcePixelHeight: texture.sourcePixelHeight || undefined,
    sourceDpi: texture.sourceDpi ?? undefined,
    sheetSourceDpi: texture.sheetSourceDpi ?? undefined,
    lidSkirt: texture.lidSkirt?.url ? texture.lidSkirt : undefined,
  };
}

export function normalizeTextures(nextTextures = {}) {
  return Object.fromEntries(faces.map((face) => [face.id, normalizeTexture(nextTextures[face.id])]));
}

export function normalizeCraftLayers(nextLayers = {}) {
  return Object.fromEntries(faces.map((face) => {
    const source = nextLayers[face.id];
    const layer = normalizeTexture(source);
    return [face.id, layer ? { ...layer, kind: source?.kind === "mask" ? "mask" : "legacy" } : null];
  }));
}

export function readProjects() {
  try {
    const projects = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(projects) ? projects.filter(isProjectLike) : [];
  } catch {
    return [];
  }
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function createCraftMaskDataUrl(sourceUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(1, image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height);
      for (let index = 0; index < pixels.data.length; index += 4) {
        const red = pixels.data[index] / 255;
        const green = pixels.data[index + 1] / 255;
        const blue = pixels.data[index + 2] / 255;
        const maximum = Math.max(red, green, blue);
        const minimum = Math.min(red, green, blue);
        const saturation = maximum === 0 ? 0 : (maximum - minimum) / maximum;
        const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
        const mask = Math.max(0, Math.min(1, saturation * 1.35 + (1 - luminance) * 0.62 - 0.28));
        const value = mask > 0.16 ? Math.round(mask * 255) : 0;
        pixels.data[index] = value;
        pixels.data[index + 1] = value;
        pixels.data[index + 2] = value;
        pixels.data[index + 3] = 255;
      }
      context.putImageData(pixels, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => reject(new Error("无法转换图片为工艺蒙版"));
    image.src = sourceUrl;
  });
}

export function createCraftPresetDataUrl(preset, faceId, dimensions) {
  const aspect = {
    top: dimensions.length / dimensions.width, bottom: dimensions.length / dimensions.width,
    front: dimensions.length / dimensions.height, back: dimensions.length / dimensions.height,
    right: dimensions.width / dimensions.height, left: dimensions.width / dimensions.height,
  }[faceId] || 1;
  const width = 1600;
  const height = Math.max(420, Math.round(width / Math.max(aspect, 0.1)));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "#fff";
  context.fillStyle = "#fff";
  context.lineJoin = "round";
  if (preset === "border") {
    const margin = Math.min(width, height) * 0.075;
    context.lineWidth = Math.max(10, Math.min(width, height) * 0.016);
    context.strokeRect(margin, margin, width - margin * 2, height - margin * 2);
    const corner = Math.min(width, height) * 0.055;
    [[margin, margin], [width - margin, margin], [margin, height - margin], [width - margin, height - margin]].forEach(([x, y]) => {
      context.beginPath();
      context.arc(x, y, corner, 0, Math.PI * 2);
      context.fill();
    });
  } else {
    const radius = Math.min(width, height) * 0.115;
    context.beginPath();
    context.arc(width * 0.72, height * 0.3, radius, 0, Math.PI * 2);
    context.fill();
    context.lineWidth = Math.max(8, Math.min(width, height) * 0.012);
    context.beginPath();
    context.moveTo(width * 0.12, height * 0.75);
    context.lineTo(width * 0.58, height * 0.75);
    context.stroke();
  }
  return canvas.toDataURL("image/png");
}

export const textToBytes = (text) => new TextEncoder().encode(text);

export function dataUrlToBytes(dataUrl = "") {
  const [, payload = ""] = dataUrl.split(",");
  return Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
}

export async function blobToBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  return crc;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16(target, offset, value) {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
}

function writeUint32(target, offset, value) {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

export function makeZip(files, onProgress) {
  if (files.length > 65535) throw new Error("文件数量超出 ZIP 上限，请拆分项目。");
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  files.forEach((file, index) => {
    const nameBytes = textToBytes(file.name.replace(/\\/g, "/"));
    const data = file.bytes instanceof Uint8Array ? file.bytes : textToBytes(String(file.bytes || ""));
    const checksum = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    if (offset + local.length + data.length >= 0xffffffff) throw new Error("交付包超过 4 GB，请拆分项目。");
    writeUint32(local, 0, 0x04034b50); writeUint16(local, 4, 20); writeUint16(local, 6, 0x0800);
    writeUint16(local, 8, 0); writeUint32(local, 14, checksum); writeUint32(local, 18, data.length);
    writeUint32(local, 22, data.length); writeUint16(local, 26, nameBytes.length);
    local.set(nameBytes, 30); localParts.push(local, data);
    const central = new Uint8Array(46 + nameBytes.length);
    writeUint32(central, 0, 0x02014b50); writeUint16(central, 4, 20); writeUint16(central, 6, 20);
    writeUint16(central, 8, 0x0800); writeUint16(central, 10, 0); writeUint32(central, 16, checksum);
    writeUint32(central, 20, data.length); writeUint32(central, 24, data.length);
    writeUint16(central, 28, nameBytes.length); writeUint32(central, 42, offset);
    central.set(nameBytes, 46); centralParts.push(central); offset += local.length + data.length;
    onProgress?.((index + 1) / files.length);
  });
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  writeUint32(end, 0, 0x06054b50); writeUint16(end, 8, files.length); writeUint16(end, 10, files.length);
  writeUint32(end, 12, centralSize); writeUint32(end, 16, offset);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

export function downloadBlobFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function safeFileName(value = "wangwang-packaging") {
  return String(value).replace(/[<>:"/\\|?*\u0000-\u001F]+/g, "-").slice(0, 80) || "wangwang-packaging";
}

export async function urlToDataUrl(url) {
  if (!url || url.startsWith("data:")) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Cannot read asset: ${url}`);
  return blobToDataUrl(await response.blob());
}

export async function materializeLayerAssets(layers = {}) {
  const entries = await Promise.all(faces.map(async (face) => {
    const layer = layers[face.id];
    return [face.id, layer?.url ? { ...layer, url: await urlToDataUrl(layer.url) } : null];
  }));
  return Object.fromEntries(entries);
}

export function isProjectLike(project) {
  return Boolean(project && typeof project === "object" && project.dimensions && project.textures && project.renderSettings);
}

export function createDeliveryReadme(project, exportSizeLabel, viewCount) {
  return [
    "汪汪队包装生成 / WangWang Packaging Studio", "", `项目名称：${project.name}`,
    `盒型：${project.boxType}`, `尺寸：${project.dimensions.length} x ${project.dimensions.width} x ${project.dimensions.height} mm`,
    `导出 PNG：${exportSizeLabel}`, `多视角图：${viewCount} 张`, "", "文件夹说明：",
    "- views/hero.png：客户提案主图。", "- views/transparent.png：透明背景图，适合后期合成。",
    "- views/view-*.png：多视角 PNG。", "- model/packaging-model.glb：3D 模型。",
    "- model/glb-preview.html：GLB 浏览器预览页，和 GLB 放在同一目录打开。",
    "- project/project.json：本软件项目数据。", "- assets/print：印刷图素材。", "- assets/craft：工艺 mask 素材。", "",
    "GLB 打开方式：", "可使用 Windows 3D Viewer、Blender、在线 glTF Viewer，或打开 model/glb-preview.html。", "",
  ].join("\r\n");
}

export function createDeliveryIndexHtml(project, exportSizeLabel, views = []) {
  const displayName = String(project.name || "未命名包装").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const cards = views.map((view) => `<figure><img src="views/view-${view.id}.png" alt="${view.label}" /><figcaption>${view.label}</figcaption></figure>`).join("\n");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${displayName} - WangWang Packaging Delivery</title><style>body{margin:0;background:#eef2f6;color:#172033;font-family:"Microsoft YaHei","Segoe UI",Arial,sans-serif}header{padding:24px 28px;background:#fff;border-bottom:1px solid #dce3ee}h1{margin:0;font-size:24px}p{margin:8px 0 0;color:#667085}main{display:grid;gap:18px;padding:20px 28px 32px}section{background:#fff;border:1px solid #dce3ee;border-radius:10px;padding:16px}h2{margin:0 0 12px;font-size:16px}.hero img{width:100%;max-height:520px;object-fit:contain;background:#f5f2ea;border-radius:8px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}figure{margin:0;border:1px solid #e3e8f0;border-radius:8px;overflow:hidden;background:#f8fafc}figure img{width:100%;aspect-ratio:4/3;object-fit:contain;display:block}figcaption{padding:8px 10px;color:#667085;font-size:12px;background:#fff}a{color:#3158e8;font-weight:700}</style></head><body><header><h1>${displayName}</h1><p>${project.dimensions.length} x ${project.dimensions.width} x ${project.dimensions.height} mm / ${exportSizeLabel}</p></header><main><section class="hero"><h2>客户提案主图</h2><img src="views/hero.png" alt="Hero render" /></section><section><h2>多视角预览</h2><div class="grid">${cards}</div></section><section><h2>3D 模型</h2><p>打开 <a href="model/glb-preview.html">model/glb-preview.html</a> 预览 GLB，或用 Windows 3D Viewer、Blender、在线 glTF Viewer 打开 <strong>model/packaging-model.glb</strong>。</p></section></main></body></html>`;
}

export function createGlbPreviewHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>GLB Preview - 汪汪队包装生成</title><style>body{margin:0;min-height:100vh;background:#eef1f5;font-family:"Microsoft YaHei",Arial,sans-serif;color:#20242f}header{padding:14px 18px;background:#fff;border-bottom:1px solid #d9dee8}h1{margin:0;font-size:18px}p{margin:5px 0 0;color:#667085;font-size:13px}model-viewer{width:100vw;height:calc(100vh - 68px);background:#f7f4ec}</style><script type="module" src="https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js"></script></head><body><header><h1>汪汪队包装生成 GLB 预览</h1><p>若页面未显示模型，请用 Windows 3D Viewer、Blender 或在线 glTF Viewer 打开 packaging-model.glb。</p></header><model-viewer src="./packaging-model.glb" camera-controls auto-rotate shadow-intensity="0.8" exposure="0.95"></model-viewer></body></html>`;
}

export function createAiPromptPack(project, boxTypeLabel, loadedPrint, loadedCraft) {
  const size = `${project.dimensions.length} x ${project.dimensions.width} x ${project.dimensions.height} mm`;
  return ["# 汪汪队包装生成 AI 方案提示词包", "", "## 项目基础信息", `- 项目名称：${project.name}`,
    `- 盒型：${boxTypeLabel}`, `- 尺寸：${size}`, `- 印刷面：${loadedPrint}/6`, `- 工艺 mask：${loadedCraft}/6`,
    `- 纸张：${project.renderSettings.paper}`, `- 膜面：${project.renderSettings.finish}`, "", "## 包装视觉生成提示词",
    `请为「${project.name}」设计一套适合 ${boxTypeLabel} 的包装视觉方案。包装尺寸为 ${size}。风格要求：干净、商业化、适合真实印刷落地。请输出正面主视觉、侧边信息区、背面说明区、顶面识别区的设计建议，并说明主色、辅助色、字体气质和图形元素。`,
    "", "## 电商展示图提示词", `请基于 ${boxTypeLabel} 包装生成电商展示场景：白底主图、生活方式场景图、节日促销图各一版。要求突出包装结构、材质和工艺，不要遮挡品牌主视觉。`,
    "", "## 包装文案提示词", `请为「${project.name}」生成包装正面卖点文案、侧边短说明、背面产品介绍、3 条电商详情页标题。语气专业、简洁、适合印刷包装。`,
    "", "## 印前检查清单", "- 图片分辨率是否足够？", "- 正面主视觉是否居中且不靠近边缘？", "- 重要文字是否远离折线/裁切边？",
    "- 工艺 mask 是否和印刷图对齐？", "- 是否需要出血线、安全区、条码区、生产批号区？", "",
  ].join("\n");
}
