import {sampleFaceFiles, sampleCraftFiles, urlToDataUrl} from "./studio.js";

const samples = new Set([...Object.values(sampleFaceFiles), ...Object.values(sampleCraftFiles)]);

function assetName(path) {
  const filename = path.replace(/^file:\/\//i,"").split(/[\\/]/).pop();
  try { return decodeURIComponent(filename); } catch { return filename; }
}

// Resolve assets before mounting a new tab. A failed migration leaves all
// existing tabs, the original file and the recovery entry untouched.
export async function portableProject(project, desktop) {
  const copy = {...project};
  const external = new Map();
  const pending = new Map();
  const imported = new Map();
  async function embed(layer) {
    if (!layer) return layer;
    const {path, ...result} = layer;
    const source = result.url || path;
    if (layer.lidSkirt) result.lidSkirt = await embed(layer.lidSkirt);
    if (!source) return result;
    if (typeof source !== "string") throw new Error("工程中有无效的素材路径，请核对原始工程。");
    if (source.startsWith("data:")) {
      result.url = source;
      return result;
    }
    const sample = /^(?:\.?\/)?samples\/([a-z-]+\.png)$/.exec(source)?.[1];
    if (samples.has(sample)) {
      if (!imported.has(sample)) {
        const data = desktop?.readBundledSample ? await desktop.readBundledSample(sample)
          : await urlToDataUrl(import.meta.env.BASE_URL + "samples/" + sample);
        imported.set(sample,data);
      }
      result.url = imported.get(sample);
    } else if (source.startsWith("blob:")) {
      result.url = await urlToDataUrl(source);
    } else {
      const name = assetName(source);
      const key = name.toLowerCase();
      if (!name || (external.has(key) && external.get(key).source !== source)) {
        throw new Error("原图文件名为空或重名，请先在旧工程中区分文件名，再重新打开。");
      }
      external.set(key,{name,source});
      pending.set(result,key);
    }
    return result;
  }
  for (const group of ["textures","craftLayers","sourceFiles"]) {
    if (!project[group]) continue;
    const entries = [];
    for (const [key, layer] of Object.entries(project[group])) entries.push([key, await embed(layer)]);
    copy[group] = Object.fromEntries(entries);
  }
  const sheet = await embed({url:project.sheetArtworkUrl});
  if (pending.size) {
    const names = [...external.values()].map(item => item.name);
    if (!desktop?.relinkProjectAssets) throw new Error("此旧工程引用外部素材，请在桌面版打开并重新关联：" + names.slice(0,3).join("、"));
    const selected = await desktop.relinkProjectAssets(names);
    if (!selected) throw new Error("已取消关联，原项目保持不变。请准备好原图再打开旧工程。");
    const relinked = new Map(selected);
    for (const [layer,key] of pending) {
      layer.url = relinked.get(key);
      if (!layer.url?.startsWith("data:")) throw new Error("未找到原图：" + external.get(key).name);
    }
  }
  if (sheet.url) copy.sheetArtworkUrl = sheet.url;
  return {project:copy, relinked:pending.size > 0};
}
