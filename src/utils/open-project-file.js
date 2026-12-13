import { parseProjectDocument } from "../domain/project-document.js";
import { BlobReader, TextWriter, ZipReader } from "@zip.js/zip.js/index-native.js";

async function readSourceArchive(file) {
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false, checkCrc32: true });
  let text;
  try {
    const entries = (await zip.getEntries()).filter(entry => !entry.directory);
    const documentPath = "project/project.json";
    const candidates = entries.filter(({filename}) => filename === documentPath || filename.endsWith("/" + documentPath));
    if (candidates.length > 1) throw new Error("ambiguous source package");
    if (candidates.length) text = await candidates[0].getData(new TextWriter());
  } catch {
    throw new Error("可编辑 ZIP 读取失败。请确认压缩包完整、未加密，并且只包含一个工程。");
  } finally {
    await zip.close();
  }
  if (text === undefined) {
    throw new Error("此 ZIP 缺少可编辑工程。请打开「可编辑源文件 ZIP」或项目 JSON。");
  }
  return text;
}

/** Both hosts open the same self-contained JSON used by the source package exporter. */
export async function readEditableProjectFile(file, filename = file.name, {resolveFolderAssets} = {}) {
  if (typeof filename !== "string" || !/\.(zip|json)$/i.test(filename)) {
    throw new Error("请选择可编辑源文件 ZIP 或项目 JSON。");
  }
  const raw = /\.zip$/i.test(filename) ? await readSourceArchive(file) : await file.text();
  const document = parseProjectDocument(raw.replace(/^\uFEFF/, ""));
  const project = document.project;
  const layers = [...Object.values(project.textures), ...Object.values(project.craftLayers || {}),
    ...Object.values(project.sourceFiles || {}), {url:project.sheetArtworkUrl}];
  const relative = layer => /^(?:\.\/)?assets[\\/](print|craft)[\\/]/i.test(layer?.url || layer?.path);
  const hasFolderAssets = layers.some(layer => relative(layer) || relative(layer?.lidSkirt));
  if (hasFolderAssets) {
    if (!resolveFolderAssets || /\.zip$/i.test(filename)) {
      throw new Error("这个项目引用同目录的 assets 素材。请保留完整项目文件夹，在桌面版打开其中的 project.json。");
    }
    document.project = await resolveFolderAssets(project);
  }
  return document;
}
