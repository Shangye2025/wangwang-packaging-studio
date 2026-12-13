const path = require("node:path");
const fs = require("node:fs/promises");
const {randomUUID} = require("node:crypto");

const types = {
  jpg:"image/jpeg", jpeg:"image/jpeg", svg:"image/svg+xml", png:"image/png", webp:"image/webp",
  gif:"image/gif", bmp:"image/bmp", avif:"image/avif", pdf:"application/pdf",
  tif:"image/tiff", tiff:"image/tiff", psd:"image/vnd.adobe.photoshop",
};

async function readAsset(filename) {
  const type = types[path.extname(filename).slice(1).toLowerCase()];
  if (typeof type !== "string") throw new Error("不支持此素材格式：" + path.basename(filename));
  const bytes = await fs.readFile(filename);
  if (!bytes.length) throw new Error("素材文件为空：" + path.basename(filename));
  return "data:" + type + ";base64," + bytes.toString("base64");
}

async function readSample(root, name) {
  if (typeof name !== "string" || !/^(top|bottom|front|back|left|right)(-craft)?\.png$/.test(name)) {
    throw new Error("示例素材名无效");
  }
  return readAsset(path.join(root, "samples", name));
}

// A project document never grants permission to read arbitrary absolute paths.
// Only load legacy project-relative images inside the selected asset directory.
async function embedFolderAssets(project, directory) {
  const root = await fs.realpath(directory);
  async function embed(layer) {
    if (!layer) return layer;
    const url = layer.url || layer.path || "";
    const result = {...layer};
    if (layer.lidSkirt) result.lidSkirt = await embed(layer.lidSkirt);
    if (!/^(?:\.\/)?assets[\\/](print|craft)[\\/]/i.test(url)) return result;
    const parts = url.replace(/^\.\//,"").split(/[\\/]/);
    if (parts.some(part => !part || part === ".." || part === "." || part.includes(":"))) {
      throw new Error("项目素材路径无效，请检查 assets 目录。");
    }
    try {
      const actual = await fs.realpath(path.join(root, ...parts));
      const relative = path.relative(root, actual);
      if (!/^assets[\\/](print|craft)[\\/]/i.test(relative)) throw new Error("素材不在项目目录中。");
      result.url = await readAsset(actual);
      delete result.path;
    } catch (error) {
      // Leave missing originals for the explicit relink dialog.
      if (error.code !== "ENOENT") throw error;
    }
    return result;
  }
  const result = {...project};
  for (const key of ["textures","craftLayers","sourceFiles"]) {
    if (!project[key]) continue;
    const entries = [];
    for (const [face,layer] of Object.entries(project[key])) entries.push([face, await embed(layer)]);
    result[key] = Object.fromEntries(entries);
  }
  if (project.sheetArtworkUrl) result.sheetArtworkUrl = (await embed({url:project.sheetArtworkUrl})).url;
  return result;
}

async function relinkAssets(dialog, names) {
  if (!Array.isArray(names) || !names.length || names.length > 100 ||
    names.some(name => typeof name !== "string" || !name || name !== path.basename(name) || /[\x00-\x1f]/.test(name))) {
    throw new Error("请检查旧工程中的素材文件名。");
  }
  const wanted = new Set(names.map(name => name.toLowerCase()));
  const selected = await dialog.showOpenDialog({
    title:"旧工程需要原图，请选择 " + names.slice(0,3).join("、") + (names.length > 3 ? " 等 " + names.length + " 个文件" : ""),
    filters:[{name:"原始素材", extensions:Object.keys(types)}], properties:["openFile","multiSelections"],
  });
  if (selected.canceled) return null;
  const assets = [];
  for (const filename of selected.filePaths) {
    const key = path.basename(filename).toLowerCase();
    if (!wanted.delete(key)) throw new Error("选中的原图与工程文件名不匹配或重名：" + path.basename(filename));
    assets.push([key,await readAsset(filename)]);
  }
  if (wanted.size) throw new Error("仍缺少原图：" + [...wanted].slice(0,3).join("、"));
  return assets;
}

function checkEmbedded(document) {
  const project = document.project || document;
  const check = layer => {
    if (!layer) return;
    if ((layer.path || layer.url) && !/^data:[^,]+,.+/i.test(layer.url)) {
      throw new Error("仍有外部素材，请重新关联原图后保存：" + (layer.name || "未命名"));
    }
    if (layer.lidSkirt) check(layer.lidSkirt);
  };
  for (const key of ["textures","craftLayers","sourceFiles"]) Object.values(project[key] || {}).forEach(check);
  check({url:project.sheetArtworkUrl});
}

async function writeProject(filename, document) {
  checkEmbedded(document);
  const temp = path.join(path.dirname(filename), "." + randomUUID() + ".tmp");
  const file = await fs.open(temp, "wx");
  try {
    try {
      await file.writeFile(JSON.stringify(document), "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    await fs.rename(temp,filename);
  } catch (error) {
    await fs.unlink(temp).catch(()=>{});
    throw error;
  }
}

module.exports = {readSample, relinkAssets, embedFolderAssets, writeProject, checkEmbedded};
