import { serializeProject } from "../domain/project-document.js";
import { createDielineSvg } from "../domain/print-preflight.js";
import {
  blobToBytes,
  createAiPromptPack,
  createDeliveryIndexHtml,
  createDeliveryReadme,
  createGlbPreviewHtml,
  dataUrlToBytes,
  downloadBlobFile,
  faces,
  makeZip,
  materializeLayerAssets,
  safeFileName,
  textToBytes,
  viewPresets,
} from "../utils/studio.js";

export function useExportController({
  desktopApi,
  previewApi,
  createProjectSnapshot,
  exportPixels,
  exportBackground,
  exportSizeLabel,
  pngExportOptions,
  exportPreflight,
  exportBusy,
  setExportBusy,
  setExportReceipt,
  setExportMenuOpen,
  setDesktopMessage,
  setLastOutputFolder,
  setActiveStep,
  selectedBoxType,
  loadedCount,
  craftCount,
  dimensions,
  printSettings,
  projectName,
}) {
  async function rememberDownloadsFolder() {
    if (!desktopApi) return;
    const result = await desktopApi.getDownloadsFolder();
    if (result?.targetPath) setLastOutputFolder(result.targetPath);
  }

  async function exportSinglePng() {
    const result = await previewApi?.exportPng(pngExportOptions);
    if (result?.filename) {
      setDesktopMessage(`PNG 已导出：${result.filename}`);
      if (desktopApi) rememberDownloadsFolder();
    }
    if (result?.dataUrl) return { ...result, size: dataUrlToBytes(result.dataUrl).length };
    return result;
  }

  async function exportMultiViewPng() {
    const result = await previewApi?.exportMultiViewPng({ ...pngExportOptions, views: viewPresets });
    if (result?.count) {
      setDesktopMessage(`已导出 ${result.count} 张多视角 PNG`);
      if (desktopApi) rememberDownloadsFolder();
    }
    return result;
  }

  async function exportGlb() {
    const result = await previewApi?.exportGlb();
    if (result?.filename) {
      setDesktopMessage(`${result.filename} 已导出。推荐用 Windows 3D Viewer、Blender 或在线 glTF Viewer 打开。`);
      if (desktopApi) rememberDownloadsFolder();
    }
    return result;
  }

  async function exportDeliveryZip() {
    if (!previewApi) return undefined;
    try {
      setDesktopMessage("正在整理客户交付包素材...");
      const snapshot = createProjectSnapshot();
      const materializedTextures = await materializeLayerAssets(snapshot.textures);
      const materializedCraftLayers = await materializeLayerAssets(snapshot.craftLayers);
      const deliveryProject = { ...snapshot, textures: materializedTextures, craftLayers: materializedCraftLayers };
      setDesktopMessage("正在生成客户预览图...");
      const hero = previewApi.capturePng({ size: exportPixels, background: "studio", filename: "hero.png", download: false });
      const transparent = previewApi.capturePng({ size: exportPixels, background: "transparent", filename: "transparent.png", download: false });
      const viewCaptures = viewPresets.map((view) => ({
        view,
        capture: previewApi.capturePng({ size: exportPixels, background: exportBackground, view: view.id, filename: `view-${view.id}.png`, download: false }),
      }));
      setDesktopMessage("正在生成 3D 模型 GLB...");
      const glb = await previewApi.captureGlb();
      if (!glb?.blob) {
        setDesktopMessage(`客户交付包生成失败：${glb?.error || "GLB 生成失败"}`);
        return undefined;
      }
      setDesktopMessage("正在打包 ZIP 文件...");
      const files = [
        { name: "index.html", bytes: textToBytes(createDeliveryIndexHtml(deliveryProject, exportSizeLabel, viewPresets)) },
        { name: "README.txt", bytes: textToBytes(createDeliveryReadme(deliveryProject, exportSizeLabel, viewPresets.length)) },
        { name: "project/project.json", bytes: textToBytes(serializeProject(deliveryProject)) },
        { name: "project/ai-prompts.md", bytes: textToBytes(createAiPromptPack(deliveryProject, selectedBoxType.label, loadedCount, craftCount)) },
        { name: "views/hero.png", bytes: dataUrlToBytes(hero.dataUrl) },
        { name: "views/transparent.png", bytes: dataUrlToBytes(transparent.dataUrl) },
        { name: "model/packaging-model.glb", bytes: await blobToBytes(glb.blob) },
        { name: "model/glb-preview.html", bytes: textToBytes(createGlbPreviewHtml()) },
      ];
      viewCaptures.forEach(({ view, capture }) => files.push({ name: `views/view-${view.id}.png`, bytes: dataUrlToBytes(capture.dataUrl) }));
      faces.forEach((face) => {
        const printLayer = materializedTextures[face.id];
        if (printLayer?.url?.startsWith("data:")) files.push({ name: `assets/print/${face.id}.png`, bytes: dataUrlToBytes(printLayer.url) });
        const craftLayer = materializedCraftLayers[face.id];
        if (craftLayer?.url?.startsWith("data:")) files.push({ name: `assets/craft/${face.id}.png`, bytes: dataUrlToBytes(craftLayer.url) });
      });
      const zip = makeZip(files);
      const filename = `${safeFileName(snapshot.name)}-delivery.zip`;
      downloadBlobFile(zip, filename);
      setDesktopMessage(`客户交付包已导出：${filename}`);
      if (desktopApi) rememberDownloadsFolder();
      return { filename, size: zip.size };
    } catch (error) {
      setDesktopMessage(`客户交付包生成失败：${error.message}`);
      return undefined;
    }
  }

  function exportAiPromptPack() {
    const snapshot = createProjectSnapshot();
    const content = createAiPromptPack(snapshot, selectedBoxType.label, loadedCount, craftCount);
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const filename = `${safeFileName(snapshot.name)}-ai-prompts.md`;
    downloadBlobFile(blob, filename);
    setDesktopMessage(`AI 方案提示词包已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  function exportDielineSvg() {
    const content = createDielineSvg({ dimensions, ...printSettings });
    const blob = new Blob([content], { type: "image/svg+xml;charset=utf-8" });
    const filename = `${safeFileName(projectName)}-dieline.svg`;
    downloadBlobFile(blob, filename);
    setDesktopMessage(`刀版 SVG 已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function runExportAction(action, label = "导出") {
    if (exportBusy) return;
    if (exportPreflight.errors.length > 0) {
      setActiveStep("export");
      setDesktopMessage(`导出前需要修复：${exportPreflight.errors[0].message}`);
      return;
    }
    setExportMenuOpen(false);
    setExportBusy(label);
    setDesktopMessage(`正在${label}...`);
    const startedAt = performance.now();
    try {
      const result = await action();
      if (result) {
        const size = Number(result.size) || 0;
        setExportReceipt({
          type: label,
          fileName: result.filePath || result.filename || "已发送到下载目录",
          sizeLabel: size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : size > 0 ? `${Math.ceil(size / 1024)} KB` : "大小由系统管理",
          durationLabel: `${((performance.now() - startedAt) / 1000).toFixed(1)} 秒`,
        });
      }
    } finally {
      setExportBusy("");
    }
  }

  return {
    rememberDownloadsFolder,
    exportSinglePng,
    exportMultiViewPng,
    exportGlb,
    exportDeliveryZip,
    exportAiPromptPack,
    exportDielineSvg,
    runExportAction,
  };
}
