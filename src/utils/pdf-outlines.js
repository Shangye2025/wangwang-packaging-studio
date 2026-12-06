import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFStream, PDFObjectCopier,
  decodePDFRawStream,
} from "pdf-lib";

const n = PDFName.of;
const get = (dict, key) => dict?.lookup(n(key));
const name = value => value instanceof PDFName ? value.decodeText() : "";
const fail = message => { throw new Error(message); };
const latin = new TextDecoder("latin1");

// Strings may contain PDF operators as plain text. Skip complete literal / hex strings
// before examining the graphics instructions. Inline-image bytes are never tokenized.
function* tokens(text) {
  for (let i = 0; i < text.length;) {
    const c = text[i++];
    if (/[\s\0]/.test(c)) continue;
    if (c === "%") { while (i < text.length && !/[\r\n]/.test(text[i])) i++; continue; }
    if (c === "(") {
      let depth = 1;
      while (depth && i < text.length) {
        const s = text[i++];
        if (s === "\\") i++;
        else if (s === "(") depth++;
        else if (s === ")") depth--;
      }
      yield "#string"; continue;
    }
    if (c === "<" && text[i] !== "<") {
      const end = text.indexOf(">", i);
      i = end < 0 ? text.length : end + 1; yield "#string"; continue;
    }
    if (c === "<" || c === ">") { if (text[i] === c) i++; yield c; continue; }
    if ("[]{}".includes(c)) { yield c; continue; }
    const start = i - 1;
    while (i < text.length && !/[\s\0()[\]<>/{%}]/.test(text[i])) i++;
    const token = text.slice(start, i);
    yield token;
    if (token === "BI") return;
  }
}

function instructions(stream) {
  const streams = stream instanceof PDFArray ? stream.asArray().map((_, i) => stream.lookup(i)) : [stream];
  return streams.filter(Boolean).map(s => latin.decode(decodePDFRawStream(s).decode())).join("\n");
}

// An unused default font (common in ReportLab exports) does not need substitution.
// With inline images, inherited graphics state or opaque constructs, require all resource fonts.
function inspectInstructions(stream, resources, inheritedFont) {
  const used = new Set(), forms = [], stack = [];
  let active = inheritedFont, previous = "", prevPrevious = "", paths = 0, texts = 0, uncertain = false;
  const named = (group,key) => key.startsWith("/") ? get(get(resources,group),key.slice(1)) : null;
  for (const token of tokens(instructions(stream))) {
    if (token === "BI") { uncertain = true; break; }
    if (token === "q") stack.push(active);
    if (token === "Q") active = stack.pop();
    if (token === "Tf") active = named("Font", prevPrevious);
    if (["Tj", "TJ", "'", '"'].includes(token)) {
      texts++;
      if (active) used.add(active); else fail("PDF 文字引用缺失的字体资源。请从设计源文件重新输出。");
    }
    if (token === "Do") {
      const obj=named("XObject",previous);
      if (obj instanceof PDFStream && name(get(obj.dict,"Subtype")) === "Form") forms.push({obj,font:active});
    }
    if (token === "gs") {
      const font=get(named("ExtGState",previous),"Font");
      if (font instanceof PDFArray) active=font.lookup(0);
    }
    if (["c", "l", "re", "v", "y"].includes(token)) paths++;
    prevPrevious = previous; previous = token;
  }
  return { used, forms, paths, texts, uncertain };
}

function auditPage(page) {
  const fonts = new Set(), visited = new Map();
  let paths = 0, texts = 0, fontsInResources = 0;
  function checkFont(font) {
    const base = name(get(font, "BaseFont")) || "未命名字体";
    if (name(get(font, "Subtype")) === "Type3") fail("字体 " + base + " 为 Type 3，可能含位图字形。请在设计软件内将文字转为矢量路径。");
    const descendants = get(font, "DescendantFonts");
    const fontDicts = descendants instanceof PDFArray ? descendants.asArray().map((_, i) => descendants.lookup(i)) : [font];
    if (!fontDicts.length || fontDicts.some(f => !["FontFile", "FontFile2", "FontFile3"].some(k => {
      const s = get(get(f, "FontDescriptor"), k);
      return s instanceof PDFStream && s.getContentsSize() > 0;
    }))) fail("原稿字体 " + base + " 未嵌入。请嵌入所用字体或在设计软件内转曲后重新导入。");
    fonts.add(base);
  }
  function visit(resources, contents, inheritedFont) {
    if (!resources || !contents) return;
    const seen=visited.get(contents) || new Set();
    if (seen.has(inheritedFont)) return;
    seen.add(inheritedFont); visited.set(contents,seen);
    const scan = inspectInstructions(contents,resources,inheritedFont);
    paths += scan.paths; texts += scan.texts;
    for (const font of scan.used) checkFont(font);
    if (scan.uncertain && inheritedFont) checkFont(inheritedFont);
    const declared = get(resources, "Font");
    if (declared instanceof PDFDict) for (const key of declared.keys()) {
      fontsInResources++;
      if (scan.uncertain) checkFont(declared.lookup(key));
    }
    for (const {obj,font} of scan.forms) visit(get(obj.dict,"Resources")||resources,obj,font);
    for (const type of scan.uncertain ? ["XObject","Pattern"] : ["Pattern"]) {
      const dict = get(resources, type);
      if (dict instanceof PDFDict) for (const key of dict.keys()) {
        const obj = dict.lookup(key);
        if (obj instanceof PDFStream && (name(get(obj.dict, "Subtype")) === "Form" || get(obj.dict, "PatternType"))) {
          visit(get(obj.dict, "Resources") || resources, obj);
        }
      }
    }
    const states = get(resources, "ExtGState");
    if (states instanceof PDFDict) for (const key of states.keys()) {
      const gs = states.lookup(key), gsFont = get(gs, "Font");
      if (gsFont instanceof PDFArray) { fontsInResources++; checkFont(gsFont.lookup(0)); }
      const mask = get(gs, "SMask");
      const form = mask instanceof PDFDict ? get(mask, "G") : null;
      if (form instanceof PDFStream) visit(get(form.dict, "Resources") || resources, form);
    }
  }
  visit(page.node.Resources(), page.node.Contents());
  return { fonts: [...fonts], paths, texts, fontsInResources };
}

export async function outlineSourcePdf(sourceBytes, converter = globalThis.packagingStudioDesktop?.outlinePdf) {
  const original = await PDFDocument.load(sourceBytes, { updateMetadata: false });
  if (original.catalog.has(n("AcroForm")) || original.catalog.has(n("OCProperties"))) {
    fail("PDF 含交互表单或可选图层。请先在设计软件中合并需要输出的图层、拼合表单，再导入转曲。");
  }
  const pages = original.getPages();
  const info = pages.map(page => {
    if (page.node.Annots()?.size()) fail("PDF 含批注或交互对象。请先拼合为页面内容并重新导出。");
    return auditPage(page);
  });
  const fonts = [...new Set(info.flatMap(i => i.fonts))];
  const pageCount = pages.length;
  if (!info.some(i => i.fontsInResources || i.texts)) {
    return { bytes: sourceBytes, pageCount, fonts, engine: null, status: "no-live-text" };
  }
  if (!converter) fail("带字 PDF 转曲需要 Windows 桌面版和 Ghostscript 10 或 PDF24 Creator。");
  const result = await converter(sourceBytes);
  const output = await PDFDocument.load(result.bytes, { updateMetadata: false });
  const converted = output.getPages();
  if (converted.length !== pageCount) fail("转曲后页数发生变化，已停止交付。");
  for (let i = 0; i < pageCount; i++) {
    const page = converted[i], source = pages[i], post = auditPage(page);
    if (post.fontsInResources || post.texts || (info[i].texts && !post.paths)) {
      fail("第 " + (i+1) + " 页未通过字体及矢量轮廓检查。请从原设计软件输出转曲 PDF。");
    }
    const before = source.getMediaBox(), after = page.getMediaBox();
    if (["x","y","width","height"].some(k => Math.abs(before[k] - after[k]) > .02) ||
        source.getRotation().angle % 360 !== page.getRotation().angle % 360 ||
        Number(get(source.node,"UserUnit") || 1) !== Number(get(page.node,"UserUnit") || 1)) {
      fail("第 " + (i+1) + " 页存在不兼容的页面原点、旋转或尺寸，请在设计软件将页面旋转归零并重新输出。");
    }
    for (const box of ["MediaBox","CropBox","TrimBox","BleedBox","ArtBox"]) {
      const b = source["get" + box]();
      page["set" + box](b.x, b.y, b.width, b.height);
    }
  }
  const intents = original.catalog.get(n("OutputIntents"));
  if (intents) output.catalog.set(n("OutputIntents"), PDFObjectCopier.for(original.context, output.context).copy(intents));
  return { bytes: await output.save(), fonts, pageCount, engine: result.engine, status: fonts.length ? "outlined" : "no-live-text" };
}

// Re-emit a deliberately small, audited PDF graphics language. Every paint in the
// resulting Form is DeviceCMYK. An unfamiliar color space, image,
// transparency, shading, overprint or blend mode makes this source proof-only.
export async function managedVectorPage(document, index = 0, settings = {}) {
  const page = document.getPages()[index];
  const content = page.node.Contents();
  const operators = new Set("q Q cm w J j M d i m l c v y h re S s f F f* B B* b b* n W W*".split(" "));
  const parts = ["0 0 0 1 k", "0 0 0 1 K"];
  const args = [];
  const colors = new Map();
  let painted = false;
  const states = get(page.node.Resources(), "ExtGState");
  const originalXObjects = get(page.node.Resources(), "XObject");
  const outputXObjects = document.context.obj({});
  const spaces = get(page.node.Resources(), "ColorSpace");
  if (spaces instanceof PDFDict && ["DefaultRGB","DefaultGray","DefaultCMYK"].some(k=>spaces.has(n(k)))) return null;
  let matchingCmykIntent;
  async function checkCmykIntent() {
    const intents = get(document.catalog, "OutputIntents");
    if (!(intents instanceof PDFArray) || intents.size() !== 1) return false;
    const profile = get(intents.lookup(0), "DestOutputProfile");
    if (!(profile instanceof PDFStream)) return false;
    const { getPressIccProfile } = await import("./press-color.js");
    const bytes = decodePDFRawStream(profile).decode(), target = await getPressIccProfile();
    return bytes.length === target.length && bytes.every((v,i) => v === target[i]);
  }
  for (const token of tokens(instructions(content))) {
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token) || token === "[" || token === "]" || token.startsWith("/")) {
      args.push(token); continue;
    }
    if (["g","G","k","K","rg","RG"].includes(token)) {
      const color = args.map(Number);
      let black;
      if (token.toLowerCase() === "g" && color.length === 1) black = 1 - color[0];
      if (token.toLowerCase() === "k" && color.length === 4 && color.slice(0, 3).every(v => v === 0)) black = color[3];
      if (token.toLowerCase() === "rg" && color.length === 3 && color.every(v => v === color[0]) && [0,1].includes(color[0])) black = 1-color[0];
      const op = token === token.toUpperCase() ? "K" : "k";
      if (black >= 0 && black <= 1) parts.push("0 0 0 " + black + " " + op);
      else if (token.toLowerCase() === "k" && color.length===4 && color.every(v=>v>=0 && v<=1) &&
          color.reduce((sum,v)=>sum+v,0) <= Math.min(300,Number(settings?.tacLimit)||300)/100) {
        matchingCmykIntent ??= await checkCmykIntent();
        if (!matchingCmykIntent) return null;
        parts.push([...color,op].join(" "));
      }
      else if (token.toLowerCase() === "rg" && color.length === 3 && color.every(v => v >= 0 && v <= 1)) {
        const rgb = color.map(v => Math.round(v * 255)), key = rgb.join(",");
        if (!colors.has(key)) colors.set(key, { rgb, index: colors.size });
        parts.push({ key, op });
      } else return null;
    } else if (token === "Do") {
      if (args.length !== 1 || args[0][0] !== "/" || !(originalXObjects instanceof PDFDict)) return null;
      const key = n(args[0].slice(1));
      if (!outputXObjects.has(key)) {
        const { managedImageRef } = await import("./outline-image.js");
        const converted = await managedImageRef(document, originalXObjects.get(key), settings);
        if (!converted) return null;
        outputXObjects.set(key, converted);
      }
      parts.push(args[0] + " Do"); painted = true;
    } else if (token === "gs") {
      const gs = args.length === 1 && args[0][0] === "/" ? get(states, args[0].slice(1)) : null;
      if (!(gs instanceof PDFDict) || !gs.keys().every(key => {
        const k = key.decodeText(), val = String(gs.lookup(key));
        return k === "Type" || (k === "SA" && val === "false") ||
          (["CA","ca"].includes(k) && val === "1") || (k === "BM" && val === "/Normal") ||
          (["OP","op"].includes(k) && val === "false") || (k === "OPM" && val === "0");
      })) return null;
    } else if (operators.has(token) && !args.some(a => a.startsWith("/"))) {
      parts.push([...args, token].join(" "));
      if (/^(?:[sSfFbB]|[bBf]\*)$/.test(token)) painted = true;
    } else return null;
    args.length = 0;
  }
  if (!painted || args.length || get(page.node, "Group")) return null;
  if (colors.size) {
    const { separatePressRgba } = await import("./press-color.js");
    const rgba = Uint8Array.from([...colors.values()].flatMap(c => [...c.rgb, 255]));
    const { cmykBytes } = await separatePressRgba(rgba, colors.size, 1, settings, { raster: false });
    for (let i = 0; i < parts.length; i++) if (typeof parts[i] === "object") {
      const { key, op } = parts[i], start = colors.get(key).index * 4;
      const channels = cmykBytes.subarray(start, start + 4);
      // Floor in decimal space as well so rounding never pushes an exact 300% over the cap.
      parts[i] = [...channels].map(v => Math.floor(v * 1e7 / 255) / 1e7).join(" ") + " " + op;
    }
  }
  const stream = document.context.flateStream(parts.join("\n"));
  page.node.set(n("Contents"), document.context.register(stream));
  page.node.set(n("Resources"), document.context.obj({XObject:outputXObjects}));
  return page;
}
