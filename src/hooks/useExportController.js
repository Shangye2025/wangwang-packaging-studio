import { jsPDF } from "jspdf";
import { serializeProject } from "../domain/project-document.js";
import { pressMarginWarnings, recommendedBleedMm } from "../domain/press-margins.js";
import { buildEditableSourceFiles } from "../utils/editable-source.js";
import { reviewPressJob } from "../utils/press-review.js";
import { assembleArchive, renderPressOutput } from "../utils/press-job.js";
import { prepareOriginals } from "../utils/production-sources.js";
import { getPressDpi } from "../domain/press-resolution.js";
import { buildDielineLayout, generateDielineDxf } from "../domain/dieline-engine.js";
import {
  generatePrintDielinePng,
  generatePrintDielineSvg,
} from "../utils/dieline-render.js";
import {
  dataUrlToCmykBytes,
  normalizeExportColorSettings,
  processDataUrlForExportColor,
} from "../utils/color-profile.js";
import { encodeCmykTiff } from "../utils/cmyk-encoders.js";
import {
  blobToBytes,
  createAiPromptPack,
  createDeliveryIndexHtml,
  createDeliveryReadme,
  createGlbPreviewHtml,
  dataUrlToBytes,
  faces,
  materializeLayerAssets,
  safeFileName,
  textToBytes,
  viewPresets,
} from "../utils/studio.js";

export function useExportController({
  monitor,
  desktopApi,
  previewApi,
  createProjectSnapshot,
  exportPixels,
  exportBackground,
  exportSizeLabel,
  exportColor,
  pngExportOptions,
  exportPreflight,
  exportBusy,
  setExportBusy,
  setExportReceipt,
  setPressReview,
  setExportMenuOpen,
  setDesktopMessage,
  pushToast,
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
  const colorCfg = normalizeExportColorSettings(exportColor);
  const isCmykMode = colorCfg.mode === "cmyk";
  const render3dColorCfg = isCmykMode && !colorCfg.applyCmykTo3d
    ? { ...colorCfg, mode: "rgb", rgbSpace: "srgb" }
    : colorCfg;

  function currentDielineLayout(production = false) {
    return buildDielineLayout({
      boxType,
      templateId: dielineTemplate,
      dimensions,
      dimMode,
      boardThickness,
      bleedMm: production ? Math.max(3, printSettings?.bleedMm ?? 3) : printSettings?.bleedMm ?? 3,
      safeMm: printSettings?.safeMm ?? 5,
      tuckMm:printSettings?.tuckMm,
      includeFlaps: production || (dielineOptions?.includeFlaps ?? true),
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
      pressDpi: getPressDpi(dielineTemplate, printSettings?.pressDpi),
      exportColor: colorCfg,
    };
  }

  async function rememberDownloadsFolder() {
    const result = await desktopApi?.getDownloadsFolder?.().catch(() => null);
    if (result?.targetPath) setLastOutputFolder(result.targetPath);
  }

  async function productionJob() {
    const warnings = pressMarginWarnings(dielineTemplate, boardThickness, printSettings);
    const invalid = warnings.find(issue => issue.id === "no-safe-margin");
    if (invalid) throw new Error(invalid.message);
    const narrow = warnings.find(issue => issue.id === "narrow-safe-margin");
    if (narrow && !window.confirm(narrow.message + "\n已与印厂确认按当前安全区制版？")) {
      throw new DOMException("已取消，可在「盒型 → 印刷参数」调整安全区。", "AbortError");
    }
    monitor.step(2, "回读并校验工程原件");
    const layout = currentDielineLayout(true);
    const opts = { ...currentDielineRenderOpts(), includeArtwork: true, includeCraftOverlay: false,
      signal: monitor.signal(), onProgress: fraction => monitor.step(10 + 62 * fraction, "分色并写入四色图像") };
    Object.assign(opts, await prepareOriginals(createProjectSnapshot(),layout,opts,
      value => monitor.step(2 + 5*value, "回读并校验工程原件")));
    monitor.step(8, "核对原图分辨率与刀模");
    const {sourceDpi,issues} = await reviewPressJob(layout,opts);
    if (issues.length) {
      monitor.step(9,"等待确认印前提示");
      const proceed = await new Promise(resolve=>{
        const abort=()=>respond(false);
        function respond(value) {
          opts.signal.removeEventListener("abort",abort);
          setPressReview(null);
          resolve(value);
        }
        opts.signal.addEventListener("abort",abort,{once:true});
        setPressReview({layout,issues,respond});
      });
      if (!proceed) throw new DOMException("已返回调整，尚未生成印刷文件。","AbortError");
    }
    opts.warnings=issues.map(({id,face,message})=>({id,face,message}));
    return { layout, opts, sourceDpi };
  }

  async function exportEditableZip() {
    monitor.step(8, "读取原始素材与项目");
    const {files} = await buildEditableSourceFiles(currentDielineLayout(true), createProjectSnapshot());
    files.push({name: "README.txt", bytes: textToBytes([
      "可编辑源文件 · " + projectName,
      "本软件：点顶栏「打开」直接选择本 ZIP，或选择解压后的 project/project.json。修改后点「保存」存入项目中心，需要交接新稿时请再次导出可编辑源文件。",
      "其他编辑器：保持目录结构，用 Illustrator 或 Inkscape 打开 editable/artwork.svg，可独立调整纸面、印图和工艺图层。",
      "artwork.svg 通过相对路径链接素材。交接编辑时发送完整源包；交给印厂制版时请使用印厂交付的四色 PDF。",
      "originals 保存本版软件导入过的原始素材。可在对应设计软件中编辑保留的 PDF、PSD 等原件。",
      "JPG 和 PNG 中的文字是像素。历史项目仅能导出其实际保存的素材。整理完毕后，请再次生成制版交付件。",
    ].join("\r\n"))});
    monitor.step(83, "打包工程、分层版面和原件");
    const zip = await assembleArchive(files, fraction => monitor.step(83 + 12 * fraction, "打包工程、分层版面和原件"), monitor.signal());
    const filename = safeFileName(projectName) + "-editable.zip";
    await monitor.save(zip, filename);
    setDesktopMessage("可编辑源文件已导出：" + filename);
    return {filename, size: zip.size};
  }

  async function exportPressZip({ separateFinishing = false, outline = false } = {}) {
    if (!previewApi) throw new Error("3D 预览尚未就绪");
    const { layout, opts, sourceDpi } = await productionJob();
    const finishFaces = Object.entries(craftLayers || {}).filter(([, layer]) => layer?.url);
    if (finishFaces.length && !separateFinishing) {
      throw new Error("此项目含烫印或光油。请在「导出 → 印厂交付」确认工艺版另交，再生成四色作业；工艺蒙版会保留在项目中。");
    }
    setDesktopMessage("正在制作四色印刷稿与带裁切标记的上机稿…");
    monitor.step(10, "分色并写入四色图像");
    const plates = await renderPressOutput(layout, opts, "plates");
    monitor.step(75, "生成矢量刀模");
    const die = await renderPressOutput(layout, opts, "die");
    const proof = plates.proofPdf;
    const glue = layout.panels.some(panel => panel.role === "glue") || Boolean(layout.glueAreas?.length);
    const film = ["亮膜", "哑光膜", "哑膜", "光膜"].includes(renderSettings.finish);
    const finishingNotes = [`本单出血 ${layout.bleedMm} mm，安全区 ${layout.safeMm} mm，请核对关键文字及条码。`];
    if (layout.bleedMm < recommendedBleedMm(layout.templateId, layout.boardThickness)) {
      finishingNotes.push("此结构建议 5 mm 出血，本单沿用项目设定，请按印厂确认的公差拼版。");
    }
    if (glue && film) finishingNotes.push(`膜面为${renderSettings.finish}。糊口及粘接区须开窗避膜；若已覆膜，应按印厂工艺打磨处理并试粘确认，再上胶。`);
    monitor.step(80, "渲染 3D 参考图");
    const hero = await previewApi.capturePng({ ...pngExportOptions, view: "hero", background: "studio", download: false });
    if (!hero?.dataUrl) throw new Error("3D 参考图生成失败");
    const job = { project: projectName, template: layout.templateId, dimensionsMm: layout.dimensions,
      boardThicknessMm: layout.boardThickness, bleedMm: layout.bleedMm, tuckMm:layout.tuckMm, sourceDpi,
      originalsVerified:opts.originalCount, legacyFaces:opts.legacy, acceptedWarnings:opts.warnings,
      outputCondition: "ISO Coated v2 300% (FOGRA39)", rasterDpiMinimum: opts.pressDpi, maxTac: Math.min(300, colorCfg.tacLimit),
      raster: plates.raster, safeMm: layout.safeMm, finishingNotes,
      separateFinishing: finishFaces.length ? {type: renderSettings.craftType, faces: finishFaces.map(([id]) => id)} : null };
    const rasterNote = `栅格制版目标 ${opts.pressDpi} DPI，实际 ${plates.raster.widthPx} × ${plates.raster.heightPx} 像素（${plates.raster.dpiX.toFixed(3)} × ${plates.raster.dpiY.toFixed(3)} DPI）。原图已按实际放置尺寸检查。`;
    const files = [
      { name: "print/artwork-cmyk.pdf", bytes: await blobToBytes(plates.printPdf) },
      { name: "print/artwork-cmyk-marked.pdf", bytes: await blobToBytes(plates.markedPdf) },
      { name: "print/artwork-cmyk.tif", bytes: await blobToBytes(plates.tiff) },
      { name: "die/cut-crease.pdf", bytes: await blobToBytes(die) },
      { name: "die/cut-crease.dxf", bytes: textToBytes(generateDielineDxf(layout, { includeBleed: false })) },
      { name: "proof/overlay.pdf", bytes: await blobToBytes(proof) },
      { name: "proof/3d.png", bytes: dataUrlToBytes(hero.dataUrl) },
      { name: "job.json", bytes: textToBytes(JSON.stringify(job, null, 2)) },
      { name: "README.txt", bytes: textToBytes([
        projectName + " · 四色印刷工单", "印刷条件 ISO Coated v2 300%（FOGRA39），1:1 毫米。",
        rasterNote,
        "print/artwork-cmyk.pdf 为无刀线净画面，含 " + layout.bleedMm + " mm 出血。需要裁切角线和套准十字时使用同目录的 marked.pdf 版本。两份择一制版。",
        "print/artwork-cmyk.tif 为同画面的四色位图。die 目录只供模切与压痕，DXF 单位毫米，按图层区分 CUT / FOLD。",
        "proof/overlay.pdf 用于套位核对，proof/3d.png 供外观参考。印刷以 print 目录中的文件为准。",
        "糊口留白。拼版时按 TrimBox 对位，保留出血。材料、模切加工公差、纸纹及机台条件请按已确认工单执行。",
        ...finishingNotes,
        ...opts.warnings.map(item=>"已确认的预检提示 · "+item.message),
        ...(finishFaces.length ? ["本单仅交四色与刀模。项目中的烫印 / 光油工艺版另交，当前包不含对应工艺版。"] : []),
      ].join("\r\n")) },
    ];
    if (outline) {
      monitor.step(83, "检查字体并生成 1:1 转曲稿");
      const {buildOutlineDelivery} = await import("../utils/outline-delivery.js");
      const result = await buildOutlineDelivery({project: createProjectSnapshot(), layout, printPdf: plates.printPdf, markedPdf: plates.markedPdf});
      if (result.overview.status === "review-only") throw new Error(result.overview.reason || "此原稿的图形效果无法保真转曲，请从原设计软件输出转曲 PDF 后重新导入。");
      files.push(...result.files);
      job.outline = result.overview;
      files.find(file => file.name === "job.json").bytes = textToBytes(JSON.stringify(job, null, 2));
      const readme = files.find(file => file.name === "README.txt");
      readme.bytes = textToBytes([
        "项目 " + projectName + " · 免字体印刷交付",
        rasterNote, "曲线路径按 1:1 尺寸置版。",
        result.overview.status === "raster-only" ? "此工单的源画面为像素或旧版项目预览，未检测到可还原的活字。"
          : "原稿文字已转为轮廓，原有像素图保持位图。",
        "无刀线印刷 PDF：" + (result.overview.productionFile || "print/artwork-cmyk.pdf"),
        "带裁切线及套准标记的印刷 PDF：" + (result.overview.markedProductionFile || "print/artwork-cmyk-marked.pdf"),
        "两份印刷 PDF 择一制版。纸张条件 ISO Coated v2 300%。按 TrimBox 拼版并保留至少 3 mm 出血。",
        "die 内为模切/压痕文件，proof 内为套位和 3D 参考图。转曲与原件信息见 job.json。",
        ...finishingNotes,
        ...opts.warnings.map(item=>"已确认的预检提示 · "+item.message),
        ...(finishFaces.length ? ["本单仅交四色与刀模，所用烫印或光油工艺版另交。"] : []),
      ].join("\r\n"));
    }
    monitor.step(90, "整理制版文件并打包");
    const zip = await assembleArchive(files, fraction => monitor.step(90 + 5 * fraction, "整理制版文件并打包"), monitor.signal());
    const filename = safeFileName(projectName) + (outline ? "-outlined.zip" : "-press.zip");
    await monitor.save(zip, filename);
    setDesktopMessage("商业印刷交付包已导出：" + filename);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: zip.size };
  }

  function appendColorSuffix(filename, suffix) {
    return filename.replace(/(\.[^.]+)$/, `-${suffix}$1`);
  }

  async function exportStudioPng(transparent=false) {
    if (!previewApi) throw new Error("3D 预览尚未就绪");
    monitor.step(4,"准备 4K 效果图");
    const captured=await previewApi.capturePng({studioPng:true,background:transparent?"transparent":"solid",
      studioColor:renderSettings.studioColor,signal:monitor.signal(),onProgress:fraction=>{
        monitor.step(5+83*fraction,fraction<1?"分块渲染当前视角":"抗锯齿合成与 PNG 编码");
      }});
    if (!captured?.blob?.size) throw new Error("未得到有效的 PNG 画面，请检查显卡或降低模型复杂度。");
    const filename=safeFileName(projectName)+"-"+(transparent?"transparent":"studio")+"-"+captured.width+"x"+captured.height+".png";
    await monitor.save(captured.blob,filename);
    if(desktopApi) rememberDownloadsFolder();
    setDesktopMessage("已导出高清效果图 · "+filename);
    return {filename,size:captured.blob.size};
  }

  async function exportSinglePng() {
    monitor.step(12, "渲染 3D 参考图");
    const captured = await previewApi?.capturePng({ ...pngExportOptions, download: false });
    if (!captured?.dataUrl) return captured;
    const processedUrl = await processDataUrlForExportColor(captured.dataUrl, render3dColorCfg);
    const bytes = dataUrlToBytes(processedUrl);
    const suffix = render3dColorCfg.mode === "cmyk" ? "cmyk-softproof" : render3dColorCfg.rgbSpace;
    const filename = appendColorSuffix(captured.filename || "packaging-render.png", suffix);
    await monitor.save(new Blob([bytes], { type: "image/png" }), filename);
    const modeNote = render3dColorCfg.mode === "cmyk"
      ? "CMYK 印刷色域软打样预览（RGB PNG）"
      : `全 RGB（${render3dColorCfg.rgbSpace.toUpperCase()}）`;
    setDesktopMessage(`3D 参考图 PNG（${modeNote}）已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: bytes.length };
  }

  async function exportSingleCmykTiff() {
    monitor.step(12, "渲染 3D 参考图");
    if (!previewApi) throw new Error("3D 预览尚未就绪");
    const captured = await previewApi.capturePng({ ...pngExportOptions, background: "studio", download: false });
    if (!captured?.dataUrl) throw new Error("3D 画面捕获失败");
    monitor.step(48, "分色并编码 TIFF");
    const { cmykBytes, width, height, iccProfile } = await dataUrlToCmykBytes(captured.dataUrl, colorCfg);
    const tiffBytes = encodeCmykTiff(cmykBytes, width, height, {
      dpi: 300,
      iccProfile,
      software: `WangWang Packaging Studio 3D reference | ISO Coated v2 300% (basICColor) | TAC ${colorCfg.tacLimit}%`,
    });
    const blob = new Blob([tiffBytes], { type: "image/tiff" });
    const filename = `${safeFileName(projectName)}-3d-cmyk.tif`;
    await monitor.save(blob, filename);
    setDesktopMessage(`3D 四色效果参考图 TIFF 已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportMultiViewPng() {
    if (!previewApi) return null;
    let totalSize = 0;
    const suffix = render3dColorCfg.mode === "cmyk" ? "cmyk-softproof" : render3dColorCfg.rgbSpace;
    for (const [index, view] of viewPresets.entries()) {
      monitor.step(index * 95 / viewPresets.length, "渲染视角 " + (index + 1) + " / " + viewPresets.length);
      const captured = await previewApi.capturePng({ ...pngExportOptions, view: view.id, download: false });
      if (!captured?.dataUrl) throw new Error("无法捕获视角 " + view.id);
      const processedUrl = await processDataUrlForExportColor(captured.dataUrl, render3dColorCfg);
      const bytes = dataUrlToBytes(processedUrl);
      totalSize += bytes.length;
      const filename = appendColorSuffix(captured.filename || `packaging-render-${view.id}.png`, suffix);
      await monitor.save(new Blob([bytes], { type: "image/png" }), filename, (index + 1) * 95 / viewPresets.length);
    }
    const modeNote = render3dColorCfg.mode === "cmyk" ? "CMYK 软打样预览·RGB" : "全 RGB";
    setDesktopMessage(`已导出 ${viewPresets.length} 张多视角 3D 参考图（${modeNote}）`);
    if (desktopApi) rememberDownloadsFolder();
    return { count: viewPresets.length, filename: `${viewPresets.length} 张多视角 PNG（${modeNote}）`, size: totalSize };
  }

  async function exportGlb() {
    monitor.step(15, "生成 GLB 模型与纹理");
    const result = await previewApi?.captureGlb();
    if (!result?.blob) throw new Error(result?.error || "GLB 模型生成失败");
    await monitor.save(result.blob, result.filename);
    if (result?.filename) {
      setDesktopMessage(`${result.filename} 已导出。推荐用 Windows 3D Viewer、Blender 或在线 glTF Viewer 打开。`);
      if (desktopApi) rememberDownloadsFolder();
    }
    return { filename: result.filename, size: result.blob.size };
  }

  async function exportDeliveryZip() {
    if (!previewApi) throw new Error("3D 预览尚未就绪");
    setDesktopMessage("正在整理客户交付包素材...");
    monitor.step(5, "整理项目素材");
    const snapshot = createProjectSnapshot();
    const materializedTextures = await materializeLayerAssets(snapshot.textures);
    const materializedCraftLayers = await materializeLayerAssets(snapshot.craftLayers);
    const deliveryProject = { ...snapshot, textures: materializedTextures, craftLayers: materializedCraftLayers };
    setDesktopMessage("正在生成 3D 客户参考图...");
    monitor.step(16, "生成 3D 客户参考图");
    const heroRaw = await previewApi.capturePng({ size: exportPixels, background: "studio", filename: "hero.png", download: false });
    const transparentRaw = await previewApi.capturePng({ size: exportPixels, background: "transparent", filename: "transparent.png", download: false });
    const hero = { ...heroRaw, dataUrl: await processDataUrlForExportColor(heroRaw.dataUrl, render3dColorCfg) };
    const transparent = { ...transparentRaw, dataUrl: await processDataUrlForExportColor(transparentRaw.dataUrl, render3dColorCfg) };
    const viewCaptures = [];
    for (const view of viewPresets) {
      monitor.step(22 + 35 * viewCaptures.length / viewPresets.length, "渲染多视角参考图");
      const captureRaw = await previewApi.capturePng({ size: exportPixels, background: exportBackground, view: view.id, filename: `view-${view.id}.png`, download: false });
      viewCaptures.push({
        view,
        capture: { ...captureRaw, dataUrl: await processDataUrlForExportColor(captureRaw.dataUrl, render3dColorCfg) },
      });
    }
    setDesktopMessage("正在生成 3D 模型 GLB...");
    monitor.step(60, "生成 GLB 模型与纹理");
    const glb = await previewApi.captureGlb();
    if (!glb?.blob) {
      throw new Error(glb?.error || "GLB 生成失败");
    }
    setDesktopMessage("正在生成客户核对图…");
    monitor.step(76, "生成客户核对图");
    const layout = currentDielineLayout();
    const renderOpts = {
      ...currentDielineRenderOpts(),
      textures: materializedTextures,
      craftLayers: materializedCraftLayers,
    };
    const [dielineSvg, dielinePngBlob] = await Promise.all([
      generatePrintDielineSvg(layout, renderOpts),
      generatePrintDielinePng(layout, renderOpts),
    ]);
    const proof = new jsPDF({unit: "mm", format: [layout.sheetWidth, layout.sheetHeight],
      orientation: layout.sheetWidth >= layout.sheetHeight ? "landscape" : "portrait", compress: true});
    proof.addImage(await blobToBytes(dielinePngBlob), "PNG", 0, 0, layout.sheetWidth, layout.sheetHeight);
    const dielinePdfBlob = proof.output("blob");
    const dielineDxf = generateDielineDxf(layout, {includeBleed: false});
    const colorReadmeExtra = "\n\n客户校样含刀线和预览颜色。生产文件请从「商业印刷交付包」导出。";
    const pdfEntryName = "proof/overlay.pdf";
    const pngEntryName = "proof/overlay.png";

    const files = [
      { name: "index.html", bytes: textToBytes(createDeliveryIndexHtml(deliveryProject, exportSizeLabel, viewPresets)) },
      { name: "README.txt", bytes: textToBytes(createDeliveryReadme(deliveryProject, exportSizeLabel, viewPresets.length) + colorReadmeExtra) },
      { name: "project/project.json", bytes: textToBytes(serializeProject(deliveryProject)) },
      { name: "project/ai-prompts.md", bytes: textToBytes(createAiPromptPack(deliveryProject, selectedBoxType.label, loadedCount, craftCount)) },
      { name: "views/hero.png", bytes: dataUrlToBytes(hero.dataUrl) },
      { name: "views/transparent.png", bytes: dataUrlToBytes(transparent.dataUrl) },
      { name: "model/packaging-model.glb", bytes: await blobToBytes(glb.blob) },
      { name: "model/glb-preview.html", bytes: textToBytes(createGlbPreviewHtml()) },
      { name: pdfEntryName, bytes: await blobToBytes(dielinePdfBlob) },
      { name: "dieline/print-dieline.svg", bytes: textToBytes(dielineSvg) },
      { name: "dieline/cad-dieline.dxf", bytes: textToBytes(dielineDxf) },
    ];

    if (dielinePngBlob) {
      files.push({ name: pngEntryName, bytes: await blobToBytes(dielinePngBlob) });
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
    const zip = await assembleArchive(files, fraction => monitor.step(90 + 5 * fraction, "打包客户交付文件"), monitor.signal());
    const filename = `${safeFileName(snapshot.name)}-delivery.zip`;
    await monitor.save(zip, filename);
    setDesktopMessage(`完整客户交付包（含 3D + 2D 带图刀模）已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: zip.size };
  }

  async function exportAiPromptPack() {
    const snapshot = createProjectSnapshot();
    const content = createAiPromptPack(snapshot, selectedBoxType.label, loadedCount, craftCount);
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const filename = `${safeFileName(snapshot.name)}-ai-prompts.md`;
    await monitor.save(blob, filename);
    setDesktopMessage(`AI 方案提示词包已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielineSvg() {
    monitor.step(15, "组装 SVG 图层");
    const layout = currentDielineLayout();
    const content = await generatePrintDielineSvg(layout, currentDielineRenderOpts());
    const blob = new Blob([content], { type: "image/svg+xml;charset=utf-8" });
    const suffix = dielineOptions?.includeArtwork ? "print-dieline" : "dieline";
    const colorTag = isCmykMode ? "cmyk-softproof" : colorCfg.rgbSpace;
    const filename = `${safeFileName(projectName)}-${suffix}-${colorTag}.svg`;
    await monitor.save(blob, filename);
    setDesktopMessage(`2D 印刷刀模 SVG（${isCmykMode ? "CMYK 软打样预览" : "全 RGB"}）已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielinePdf(kind = "clean") {
    const {layout, opts} = kind === "die"
      ? {layout:currentDielineLayout(true), opts:{signal: monitor.signal()}}
      : await productionJob();
    const blob = await renderPressOutput(layout, opts, kind);
    const filename = safeFileName(projectName) + ({clean:"-artwork-cmyk.pdf",proof:"-proof-overlay.pdf",die:"-die-cut-crease.pdf"})[kind];
    await monitor.save(blob, filename);
    setDesktopMessage("已导出 " + ({clean:"四色净稿",proof:"带刀线对位版",die:"矢量刀模"})[kind] + "：" + filename);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielineTiff() {
    const {layout, opts} = await productionJob();
    const blob = await renderPressOutput(layout, opts, "tiff");
    const filename = safeFileName(projectName) + "-artwork-cmyk.tif";
    await monitor.save(blob, filename);
    setDesktopMessage("已导出原生四色净稿 TIFF：" + filename);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielinePng() {
    monitor.step(15, "渲染展开图");
    const layout = currentDielineLayout();
    const blob = await generatePrintDielinePng(layout, currentDielineRenderOpts());
    if (!blob) throw new Error("刀模 PNG 生成失败");
    const suffix = dielineOptions?.includeArtwork ? "print-dieline" : "dieline";
    const colorTag = isCmykMode ? "cmyk-softproof" : colorCfg.rgbSpace;
    const filename = `${safeFileName(projectName)}-${suffix}-${colorTag}.png`;
    await monitor.save(blob, filename);
    setDesktopMessage(
      isCmykMode
        ? `2D 刀模 PNG（CMYK 印刷色域软打样预览·RGB）已导出：${filename}（原生 CMYK 位图请导 CMYK TIFF）`
        : `2D 全 RGB 高清刀模 PNG 已导出：${filename}`,
    );
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function exportDielineDxf() {
    monitor.step(15, "编码 DXF 刀线与压痕");
    const layout = currentDielineLayout(true);
    const content = generateDielineDxf(layout, { includeBleed: false });
    const blob = new Blob([content], { type: "application/dxf;charset=utf-8" });
    const filename = `${safeFileName(projectName)}-cad-dieline.dxf`;
    await monitor.save(blob, filename);
    setDesktopMessage(`CAD 刀模 DXF（CUT/FOLD 毫米图层）已导出：${filename}`);
    if (desktopApi) rememberDownloadsFolder();
    return { filename, size: blob.size };
  }

  async function runExportAction(action, label = "导出", {checkPreflight = true} = {}) {
    if (exportBusy || !monitor.begin(label)) return;
    setExportMenuOpen(false);
    setExportReceipt(null);
    setExportBusy(label);
    setDesktopMessage(`正在${label}...`);
    const startedAt = performance.now();
    try {
      if (checkPreflight && exportPreflight.errors.length) throw new Error(exportPreflight.errors[0].message);
      const result = await action();
      if (!result || result.error) throw new Error(result?.error || "3D 预览尚未就绪，请稍后重试");
      const size = Number(result.size) || 0;
      setExportReceipt({
        type: label,
        fileName: result.count > 1 ? result.filename : monitor.lastPath.current || result.filePath || result.filename,
        sizeLabel: size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : size > 0 ? `${Math.ceil(size / 1024)} KB` : "大小由系统管理",
        durationLabel: `${((performance.now() - startedAt) / 1000).toFixed(1)} 秒`,
      });
      monitor.finish();
    } catch (error) {
      if (error.name === "AbortError") {
        monitor.cancel(error.message);
        return;
      }
      monitor.fail(error.message || String(error));
      setDesktopMessage(`${label}失败：${error.message}`);
      setActiveStep("export");
      pushToast?.(error.message, "error");
    } finally {
      setExportBusy("");
    }
  }

  return {
    rememberDownloadsFolder,
    exportStudioPng,
    exportSinglePng,
    exportSingleCmykTiff,
    exportMultiViewPng,
    exportGlb,
    exportDeliveryZip,
    exportPressZip,
    exportEditableZip,
    exportAiPromptPack,
    exportDielineSvg,
    exportDielinePdf,
    exportDielineTiff,
    exportDielinePng,
    exportDielineDxf,
    runExportAction,
  };
}
