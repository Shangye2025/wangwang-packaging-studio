import { serializeProject } from "../domain/project-document.js";
import { buildDielineLayout, generateDielineDxf } from "../domain/dieline-engine.js";
import { generatePrintDielinePdf, generatePrintDielinePng, generatePrintDielineSvg } from "../utils/dieline-render.js";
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
  boxType,
  dielineTemplate,
  dimMode,
  boardThickness,
  boardFillColor,
  sheetArtworkUrl,
  sheetArtworkSignature,
  textures,
  craftLayers,
  renderSettings,
  dielineOptions,
  loadedCount,
  craftCount,
  dimensions,
  printSettings,
  projectName,
}) {
  function currentDielineLayout() {
    return buildDielineLayout({
      boxType,
      templateId: dielineTemplate,
      dimensions,
      dimMode,
      boardThickness,
      bleedMm: printSettings?.bleedMm ?? 3,
      safeMm: printSettings?.safeMm ?? 5,
      includeFlaps: dielineOptions?.includeFlaps ?? true,
    });
  }

  function currentDielineRenderOpts() {
    return {
      textures,
      craftLayers,
      renderSettings,
      sheetArtworkUrl,
      sheetArtworkSignature,
      boardFillColor: boardFillColor || "#ffffff",
      title: projectName || "WangWang Packaging Dieline",
      includeArtwork: dielineOptions?.includeArtwork ?? true,
      includeCraftOverlay: dielineOptions?.includeCraftOverlay ?? false,
      includeBleed: dielineOptions?.includeGuides ?? true,
      includeSafe: dielineOptions?.includeGuides ?? true,
      includeDimensions: dielineOptions?.includeDimensions ?? true,
    };
  }

  async function rememberDownloadsFolder() {
    const result = await desktopApi?.getDownloadsFolder?.().catch(() => null);
    if (result?.targetPath) setLastOutputFolder(result.targetPath);
  }

  async function exportSinglePng() {
    const result = await previewApi?.exportPng(pngExportOptions);
    if (result?.filename) {
      setDesktopMessage(`3D 参考图 PNG 已导出：${result.filename}`);
      if (desktopApi) rememberDownloadsFolder();
    }
    if (result?.dataUrl) return { ...result, size: dataUrlToBytes(result.dataUrl).length };
    return result;
  }

  async function exportMultiViewPng() {
    const result = await previewApi?.exportMultiViewPng({ ...pngExportOptions, views: viewPresets });
    if (result?.count) {
      setDesktopMessage(`已导出 ${result.count} 张多视角 3D 参考图`);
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
    if (!previewApi) throw new Error("3D 预览尚未就绪");
    setDesktopMessage("正在整理客户交付包素材...");
    const snapshot = createProjectSnapshot();
    const materializedTextures = await materializeLayerAssets(snapshot.textures);
    const materializedCraftLayers = await materializeLayerAssets(snapshot.craftLayers);
    const deliveryProject = { ...snapshot, textures: materializedTextures, craftLayers: materializedCraftLayers };
    setDesktopMessage("正在生成 3D 客户参考图...");
    const hero = await previewApi.capturePng({ size: exportPixels, background: "studio", filename: "hero.png", download: false });
    const transparent = await previewApi.capturePng({ size: exportPixels, background: "transparent", filename: "transparent.png", download: false });
    const viewCaptures = [];
    for (const view of viewPresets) {
      const capture = await previewApi.capturePng({ size: exportPixels, background: exportBackground, view: view.id, filename: `view-${view.id}.png`, download: false });
      viewCaptures.push({ view, capture });
    }
    setDesktopMessage("正在生成 3D 模型 GLB...");
    const glb = await previewApi.captureGlb();
    if (!glb?.blob) {
      throw new Error(glb?.error || "GLB 生成失败");
    }
    setDesktopMessage("正在生成 2D 带图印刷刀模（PDF / SVG / PNG / DXF）...");
    const layout = currentDielineLayout();
    const renderOpts = {
      ...currentDielineRenderOpts(),
      textures: materializedTextures,
      craftLayers: materializedCraftLayers,
    };
    const [dielineSvg, dielinePdfBlob, dielinePngBlob] = await Promise.all([
      generatePrintDielineSvg(layout, renderOpts),
      generatePrintDielinePdf(layout, renderOpts),
      generatePrintDielinePng(layout, renderOpts),
    ]);
    const dielineDxf = generateDielineDxf(layout, { includeBleed: dielineOptions?.includeGuides ?? true });

    setDesktopMessage("正在打包完整交付 ZIP...");
    const files = [
      { name: "index.html", bytes: textToBytes(createDeliveryIndexHtml(deliveryProject, exportSizeLabel, viewPresets)) },
      { name: "README.txt", bytes: textToBytes(createDeliveryReadme(deliveryProject, exportSizeLabel, viewPresets.length)) },
      { name: "project/project.json", bytes: textToBytes(serializeProject(deliveryProject)) },
      { name: "project/ai-prompts.md", bytes: textToBytes(createAiPromptPack(deliveryProject, selectedBoxType.label, loadedCount, craftCount)) },
      { name: "views/hero.png", bytes: dataUrlToBytes(hero.dataUrl) },
      { name: "views/transparent.png", bytes: dataUrlToBytes(transparent.dataUrl) },
      { name: "model/packaging-model.glb", bytes: await blobToBytes(glb.blob) },
      { name: "model/glb-preview.html", bytes: textToBytes(createGlbPreviewHtml()) },
      { name: "dieline/print-dieline-1to1.pdf", bytes: await blobToBytes(dielinePdfBlob) },
      { name: "dieline/print-dieline.svg", bytes: textToBytes(dielineSvg) },
      { name: "dieline/cad-dieline.dxf", bytes: textToBytes(dielineDxf) },
    ];
    if (dielinePngBlob) {
      files.push({ name: "dieline/print-dieline.png", bytes: await blobToBytes(dielinePngBlob) });
    }
    viewCaptures.forEach(({ view, capture }) => files.push({ name: `views/view-${view.id}.png`, bytes: dataUrlToBytes(capture.dataUrl) }));
    for (const [directory, layers] of Object.entries({ print: materializedTextures, craft: materializedCraftLayers })) {
      for (const { id } of faces) {
        const url = layers[id]?.url;
        if (!url?.startsWith("data:")) continue;
        const format = /^data:image\/(png|jpe?g|webp|gif|bmp|svg\+xml|avif)(?:;|,)/i.exec(url)?.[1]?.toLowerCase();
        const extension = format === "jpeg" ? "jpg" : format === "svg+xml" ? "svg" : format || "bin";
        files.push({ name: `assets/${directory}/${id}.${extension}`, bytes: dataUrlToBytes(url) });
      }
    }
    const zip = makeZip(files);
    const filename = `${safeFileName(snapshot.name)}-delivery.zip`;
    downloadBlobFile(zip, filename);
    setDesktopMessage(`完整客户交付包（含 3D + 2D 带图刀模）已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: zip.size };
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

  async function exportDielineSvg() {
    const layout = currentDielineLayout();
    const content = await generatePrintDielineSvg(layout, currentDielineRenderOpts());
    const blob = new Blob([content], { type: "image/svg+xml;charset=utf-8" });
    const suffix = dielineOptions?.includeArtwork ? "print-dieline" : "dieline";
    const filename = `${safeFileName(projectName)}-${suffix}.svg`;
    downloadBlobFile(blob, filename);
    setDesktopMessage(`2D 印刷刀模 SVG 已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielinePdf() {
    const layout = currentDielineLayout();
    const blob = await generatePrintDielinePdf(layout, currentDielineRenderOpts());
    const suffix = dielineOptions?.includeArtwork ? "print-dieline-1to1" : "dieline-1to1";
    const filename = `${safeFileName(projectName)}-${suffix}.pdf`;
    downloadBlobFile(blob, filename);
    setDesktopMessage(`1:1 印刷刀模 PDF 已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielinePng() {
    const layout = currentDielineLayout();
    const blob = await generatePrintDielinePng(layout, currentDielineRenderOpts());
    if (!blob) throw new Error("刀模 PNG 生成失败");
    const suffix = dielineOptions?.includeArtwork ? "print-dieline" : "dieline";
    const filename = `${safeFileName(projectName)}-${suffix}.png`;
    downloadBlobFile(blob, filename);
    setDesktopMessage(`2D 高清刀模 PNG 已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  function exportDielineDxf() {
    const layout = currentDielineLayout();
    const content = generateDielineDxf(layout, { includeBleed: dielineOptions?.includeGuides ?? true });
    const blob = new Blob([content], { type: "application/dxf;charset=utf-8" });
    const filename = `${safeFileName(projectName)}-cad-dieline.dxf`;
    downloadBlobFile(blob, filename);
    setDesktopMessage(`CAD 刀模 DXF（CUT/FOLD 毫米图层）已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function runExportAction(action, label = "导出") {
    if (exportBusy) return;
    setExportMenuOpen(false);
    setExportReceipt(null);
    if (exportPreflight.errors.length > 0) {
      setActiveStep("export");
      setDesktopMessage(`导出前需要修复：${exportPreflight.errors[0].message}`);
      return;
    }
    setExportBusy(label);
    setDesktopMessage(`正在${label}...`);
    const startedAt = performance.now();
    try {
      const result = await action();
      if (!result || result.error) throw new Error(result?.error || "3D 预览尚未就绪，请稍后重试");
      const size = Number(result.size) || 0;
      setExportReceipt({
        type: label,
        fileName: result.filePath || result.filename || "已发送到下载目录",
        sizeLabel: size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : size > 0 ? `${Math.ceil(size / 1024)} KB` : "大小由系统管理",
        durationLabel: `${((performance.now() - startedAt) / 1000).toFixed(1)} 秒`,
      });
    } catch (error) {
      setDesktopMessage(`${label}失败：${error.message}`);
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
    exportDielinePdf,
    exportDielinePng,
    exportDielineDxf,
    runExportAction,
  };
}
