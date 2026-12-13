import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BoxInspector } from "./components/BoxInspector.jsx";
import { CraftMaskEditor } from "./components/CraftMaskEditor.jsx";
import { AiInspector } from "./components/AiInspector.jsx";
import { FaceGrid as FaceGridPanel } from "./components/FaceGrid.jsx";
import { ExportInspector } from "./components/ExportInspector.jsx";
import { HelpModal } from "./components/HelpModal.jsx";
import { ProjectWorkspace } from "./components/ProjectWorkspace.jsx";
import { ProjectTabBar } from "./components/ProjectTabBar.jsx";
import { ReleaseNotes } from "./components/ReleaseNotes.jsx";
import { SheetAlignDialog } from "./components/SheetAlignDialog.jsx";
import { decodeFaceFile, decodeSheetFile, splitSheetToFaces } from "./utils/sheet-import.js";
import { ProjectInspector } from "./components/ProjectInspector.jsx";
import { ProjectLibraryView } from "./components/ProjectLibraryView.jsx";
import { VersionHistoryView } from "./components/VersionHistoryView.jsx";
import { RecoveryPrompt } from "./components/RecoveryPrompt.jsx";
import { PrintCraftInspector } from "./components/PrintCraftInspector.jsx";
import { ProjectToolbar } from "./components/ProjectToolbar.jsx";
import { TextInputDialog } from "./components/TextInputDialog.jsx";
import PressReviewDialog from "./components/PressReviewDialog.jsx";
import { StagePanel } from "./components/StagePanel.jsx";
import { ToastStack as ToastStackPanel } from "./components/ToastStack.jsx";
import { WorkflowRail } from "./components/WorkflowRail.jsx";
import { deriveWorkflowStatuses } from "./domain/workflow-status.js";
import { runExportPreflight } from "./domain/export-preflight.js";
import { applyDimensionPreset, evaluatePrintPreflight, updateDimensionWithRatio } from "./domain/print-preflight.js";
import { computeDimensionTriple, defaultTemplateForBoxType, getDielineTemplate, getFaceSizeMm } from "./domain/dieline-engine.js";
import { snapArtwork } from "./domain/artwork-placement.js";
import { applyThemeToDocument, getThemeById, readSavedThemeId } from "./domain/themes.js";
import { captureOriginal, referencedOriginals, restoreOriginals } from "./utils/source-assets.js";
import { planAssignments } from "./domain/face-assignment.js";
import { FaceImportDialog } from "./components/FaceImportDialog.jsx";
import { DEFAULT_EXPORT_COLOR, normalizeExportColorSettings } from "./utils/color-profile.js";
import { AI_TASK_STORAGE_KEY, restoreAiTaskHistory } from "./domain/ai-task-history.js";
import { useProjectHistory } from "./hooks/useProjectHistory.js";
import { usePanelLayout } from "./hooks/usePanelLayout.js";
import { useProjectController } from "./hooks/useProjectController.js";
import { useProjectLibrary } from "./hooks/useProjectLibrary.js";
import { useAutosave } from "./hooks/useAutosave.js";
import { useAiController } from "./hooks/useAiController.js";
import { useExportController } from "./hooks/useExportController.js";
import { recommendedBleedMm } from "./domain/press-margins.js";
import { useExportMonitor } from "./hooks/useExportMonitor.js";
import { releaseArtworkCache } from "./utils/press-artwork.js";
import { boundedMm, dimensionsMm, maximumBoard } from "./domain/physical-limits.js";
import { tuckDepth,tuckTemplates } from "./domain/tuck-profile.js";
import { ExportProgress } from "./components/ExportProgress.jsx";
import {
  boxTypes,
  createCraftMaskDataUrl,
  createCraftPresetDataUrl,
  faces,
  fileToDataUrl,
  normalizeCraftLayers,
  normalizeTextures,
  starterCraftLayers,
  starterTextures,
  steps,
} from "./utils/studio.js";
import "./styles.css";
import "./project-toolbar.css";
import "./help-modal.css";
import "./workflow-hardening.css";
import "./project-library.css";
import "./themes.css";
import "./workspace-layout.css";

const defaultDielineOptions = {
  includeArtwork: true, includeFlaps: true, includeGuides: true,
  includeDimensions: true, includeCraftOverlay: false,
};

const initialThemeId = readSavedThemeId();
applyThemeToDocument(initialThemeId);

const assetPath = (filePath) => `${import.meta.env.BASE_URL}${filePath}`.replace(/\/{2,}/g, "/");

function App({ workspace, initialTab }) {
  useEffect(()=>releaseArtworkCache,[]);
  const previousUi = initialTab.ui || {};
  const assetReads = useRef(0);
  const [facePlan, setFacePlan] = useState(null);
  const dragRef = useRef(null);
  const [snapGuides, setSnapGuides] = useState(null);
  const [projectName, setProjectName] = useState("未命名包装");
  const [dimensions, setDimensions] = useState({ length: 480, width: 330, height: 120 });
  const [previewDimensions, setPreviewDimensions] = useState({ length: 480, width: 330, height: 120 });
  const [textures, setTextures] = useState(starterTextures);
  const [craftLayers, setCraftLayers] = useState(starterCraftLayers);
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [sourceIdentity, setSourceIdentity] = useState(initialTab.identity);
  const [copyName, setCopyName] = useState(null);
  const [boxType, setBoxType] = useState("foldingCarton");
  const [exportSize, setExportSize] = useState("current");
  const [customExportSize, setCustomExportSize] = useState({ width: 2400, height: 1800 });
  const [exportBackground, setExportBackground] = useState("studio");
  const [exportColor, setExportColor] = useState(DEFAULT_EXPORT_COLOR);
  const [activeStep, setActiveStep] = useState("project");
  const [workspaceView, setWorkspaceView] = useState("design");
  const [activeLayerMode, setActiveLayerMode] = useState("print");
  const [selectedFaceId, setSelectedFaceId] = useState("front");
  const [isDirty, setIsDirty] = useState(false);
  const [renderSettings, setRenderSettings] = useState({
    shadow: 0.62,
    exposure: 0.78,
    paper: "白卡纸 / SBS",
    finish: "哑光膜",
    craftType: "gold",
    craftIntensity: 0.78,
    showGuides: false,
  });
  const [printSettings, setPrintSettings] = useState({ bleedMm: 3, safeMm: 5, unit: "mm", lockRatio: false });
  const [previewApi, setPreviewApi] = useState(null);
  const [maskEditor, setMaskEditor] = useState(null);
  const [desktopMessage, setDesktopMessage] = useState("");
  const [lastOutputFolder, setLastOutputFolder] = useState("");
  const [aiSettings, setAiSettings] = useState(null);
  const [aiWorkspaceMode, setAiWorkspaceMode] = useState("assistant");
  const [aiForm, setAiForm] = useState({
    productName: "",
    productType: "",
    style: "高端商业包装",
    mainColor: "",
    keywords: "",
    requirements: "",
  });
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiResult, setAiResult] = useState(null);
  const [aiApplyFaceId, setAiApplyFaceId] = useState("front");
  const [aiApplyLayerMode, setAiApplyLayerMode] = useState("print");
  const [assistantResult, setAssistantResult] = useState("");
  const [assistantTask, setAssistantTask] = useState("");
  const [aiMessage, setAiMessage] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiWaitSeconds, setAiWaitSeconds] = useState(0);
  const [aiTasks, setAiTasks] = useState(() => restoreAiTaskHistory(localStorage.getItem(AI_TASK_STORAGE_KEY)));
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState("");
  const [exportReceipt, setExportReceipt] = useState(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [themeId, setThemeId] = useState(readSavedThemeId);
  const [stageView, setStageView] = useState("3d");
  const [boxOpenAmount, setBoxOpenAmount] = useState(0);
  const [cameraState,setCameraState] = useState(()=>initialTab.project?.cameraState || null);
  const boxOpenAnimRef = useRef(0);
  const boxOpenValueRef = useRef(0);
  boxOpenValueRef.current = boxOpenAmount;
  const [dielineTemplate, setDielineTemplate] = useState("tuck-straight");
  const [dimMode, setDimMode] = useState("mfg");
  const [boardThickness, setBoardThickness] = useState(0.4);
  const [boardFillColor, setBoardFillColor] = useState("#f5efe4");
  const [sheetArtworkUrl, setSheetArtworkUrl] = useState("");
  const [sheetArtworkSignature, setSheetArtworkSignature] = useState("");
  const [sourceFiles, setSourceFiles] = useState({});
  const [sheetSource, setSheetSource] = useState(null);
  const retainedSources = useMemo(() => referencedOriginals(sourceFiles, sheetSource, textures, craftLayers),
    [sourceFiles, sheetSource, textures, craftLayers]);
  useEffect(() => {
    const ids = Object.keys(retainedSources);
    if (ids.length < Object.keys(sourceFiles).length) {
      setSourceFiles(current => current === sourceFiles ? Object.fromEntries(ids.map(id => [id, current[id]])) : current);
    }
  }, [retainedSources, sourceFiles]);
  const [sheetImport, setSheetImport] = useState(null);
  const [sheetImportBusy, setSheetImportBusy] = useState(false);
  const [dielineOptions, setDielineOptions] = useState(defaultDielineOptions);
  const projectStructure = useMemo(() => ({
    dielineTemplate, dimMode, boardThickness, boardFillColor, sheetArtworkUrl, sheetArtworkSignature, dielineOptions,
    stageView, boxOpenAmount, cameraState, sheetSource, sourceFiles: retainedSources,
  }), [dielineTemplate, dimMode, boardThickness, boardFillColor, sheetArtworkUrl, sheetArtworkSignature, dielineOptions, stageView, boxOpenAmount, cameraState, sheetSource, retainedSources]);
  const stageSettings = useMemo(() => ({ ...renderSettings, ...printSettings, boardFillColor }), [renderSettings, printSettings, boardFillColor]);
  const sheetLayoutParams = useMemo(() => ({
    boxType, templateId: dielineTemplate, dimensions, dimMode, boardThickness,
    bleedMm: printSettings.bleedMm, safeMm: printSettings.safeMm,tuckMm:printSettings.tuckMm, includeFlaps: dielineOptions.includeFlaps,
  }), [boxType, dielineTemplate, dimensions, dimMode, boardThickness, printSettings.bleedMm, printSettings.safeMm,printSettings.tuckMm,dielineOptions.includeFlaps]);
  const saveShortcutRef = useRef(null);
  const openShortcutRef = useRef(null);
  const projectFileInputRef = useRef(null);
  const desktopApi = window.packagingStudioDesktop || null;
  const currentTheme = useMemo(() => getThemeById(themeId), [themeId]);
  const projectHistory = useProjectHistory({ capture: captureHistorySnapshot, restore: restoreHistorySnapshot, limit: 30, initialStore:initialTab.history });
  const panelLayout = usePanelLayout();

  const loadedCount = useMemo(() => Object.values(textures).filter(Boolean).length, [textures]);
  const craftCount = useMemo(() => Object.values(craftLayers).filter(Boolean).length, [craftLayers]);
  const projectState = activeProjectId ? "" : initialTab.blank ? "新项目" : "未存入项目库";
  const workflowStatuses = useMemo(() => deriveWorkflowStatuses({
    dimensions,
    textures,
    craftLayers,
    aiPrompt,
    assistantResult,
    aiResult,
    isDirty,
    projectState,
  }), [dimensions, textures, craftLayers, aiPrompt, assistantResult, aiResult, isDirty, projectState]);
  const exportPreflight = useMemo(() => runExportPreflight({ dimensions: computeDimensionTriple(sheetLayoutParams).mfg, textures, craftLayers, isDirty, aiResult, printSettings, dielineTemplate, boardThickness }), [sheetLayoutParams, textures, craftLayers, isDirty, aiResult, printSettings, dielineTemplate, boardThickness]);
  const printResult = useMemo(() => evaluatePrintPreflight({
    ...printSettings, dimensions: computeDimensionTriple(sheetLayoutParams).mfg, textures, templateId: sheetLayoutParams.templateId,
  }), [sheetLayoutParams, textures, printSettings]);
  const selectedBoxType = boxTypes.find((type) => type.id === boxType) || boxTypes[0];
  const selectedFace = faces.find((face) => face.id === selectedFaceId) || faces[1];
  const faceSize = getFaceSizeMm({dimensions:computeDimensionTriple(sheetLayoutParams).mfg}, selectedFaceId);
  const selectedLayer = activeLayerMode === "craft" ? craftLayers[selectedFaceId] : textures[selectedFaceId];
  const selectedUpdater = activeLayerMode === "craft" ? updateCraftOption : updateTextureOption;
  const exportPixels = exportSize === "large"
    ? { width: 3600, height: 2700 }
    : exportSize === "medium"
      ? { width: 1800, height: 1350 }
      : exportSize === "custom"
        ? customExportSize
        : null;
  const pngExportOptions = { size: exportPixels, background: exportBackground };
  const exportSizeLabel = exportPixels
    ? `${exportPixels.width} x ${exportPixels.height} px`
    : "当前画布";

  const projectController = useProjectController({
    projectStructure, applyProjectStructure, desktopApi, previewApi, pngExportOptions, assetPath, projectHistory, tabId:initialTab.id, openTab:workspace.openProject, sourceIdentity, pushToast,
    projectName, setProjectName, boxType, setBoxType, dimensions, setDimensions, textures, setTextures,
    craftLayers, setCraftLayers, projects, setProjects, activeProjectId, setActiveProjectId,
    renderSettings, setRenderSettings, printSettings, setPrintSettings, exportSize, setExportSize,
    customExportSize, setCustomExportSize, exportBackground, setExportBackground, exportColor, setExportColor, selectedFaceId,
    setSelectedFaceId, setActiveLayerMode, setActiveStep, isDirty, setIsDirty, aiPrompt, setAiPrompt,
    assistantResult, setAssistantResult, aiResult, aiSettings,
    setDesktopMessage, setLastOutputFolder,
  });
  const {
    createProjectSnapshot, saveProject, exportProjectFile, importProjectFile, exportProjectFolder,
    importProjectFolder, loadSampleProject, hydrateProject, resetProjectState, deleteProject, openOutputFolder,
  } = projectController;

  const projectLibrary = useProjectLibrary({
    desktopApi,
    previewApi,
    pngExportOptions,
    beginProjectSave: projectController.beginProjectSave,
    openInWorkspace: (project, options) => workspace.openProject(project, {projectId:project.id, ...options}),
    setProjects,
    onRename:workspace.libraryRenamed, onRemove:workspace.libraryRemoved,
    activeProjectId,
    setProjectName,
    resetProjectState,
    pushToast,
  });

  const autosave = useAutosave({
    available: projectLibrary.available,
    activeProjectId,
    isDirty,
    projectBusy: projectLibrary.busy || workspace.pending || copyName !== null || sheetImportBusy || sheetImport || maskEditor || facePlan,
    aiBusy,
    exportBusy,
    saveCurrent: projectLibrary.saveCurrent,
  });

  saveShortcutRef.current = asCopy => asCopy ? requestSaveAs() : handleSaveProject();
  openShortcutRef.current = chooseProjectFile;

  const exportMonitor = useExportMonitor(desktopApi);
  const [pressReview,setPressReview]=useState(null);
  const exportController = useExportController({
    monitor: exportMonitor,
    setPressReview,
    desktopApi, previewApi, createProjectSnapshot, exportPixels, exportBackground, exportSizeLabel, exportColor,
    pngExportOptions, exportPreflight, exportBusy, setExportBusy, setExportReceipt, setExportMenuOpen,
    setDesktopMessage, pushToast, setLastOutputFolder, setActiveStep, selectedBoxType, boxType,
    dielineTemplate, dimMode, boardThickness, boardFillColor, sheetArtworkUrl, sheetArtworkSignature, textures,
    craftLayers, renderSettings, dielineOptions, loadedCount, craftCount,
    dimensions, printSettings, projectName,
  });
  const {
    rememberDownloadsFolder, exportSinglePng, exportSingleCmykTiff, exportMultiViewPng, exportGlb, exportDeliveryZip, exportPressZip,
    exportAiPromptPack, exportDielineSvg, exportDielinePdf, exportDielineTiff, exportDielinePng, exportDielineDxf,
    runExportAction, exportEditableZip,exportStudioPng,
  } = exportController;
  const runStudioExport=transparent=>runExportAction(()=>exportStudioPng(transparent),"导出 4K 高清效果图",{checkPreflight:false});

  const aiController = useAiController({
    desktopApi, projectHistory, markDirty, rememberDownloadsFolder, projectName, selectedFace,
    selectedBoxType, aiSettings, setAiSettings, aiWorkspaceMode, setAiWorkspaceMode, aiForm, setAiForm,
    aiPrompt, setAiPrompt, aiResult, setAiResult, aiApplyFaceId, aiApplyLayerMode, assistantResult,
    setAssistantResult, setAssistantTask, setAiMessage, setAiBusy, setAiWaitSeconds, aiTasks,
    setAiTasks, setTextures,
  });
  const {
    currentAiTask, updateAiSetting, updateAiProvider, updateAiForm, saveAiSettings, optimizeAiPrompt,
    runPackagingAssistant, applyAssistantResultToPrompt, generateAiImage, cancelAiTask, retryAiTask,
    selectAiTask, applyAiResultToFace, saveAiResultImage,
  } = aiController;

  useEffect(() => {
    applyThemeToDocument(themeId);
  }, [themeId]);

  useEffect(() => () => {
    if (boxOpenAnimRef.current) cancelAnimationFrame(boxOpenAnimRef.current);
  }, []);

  function setBoxOpenDirect(nextAmount) {
    if (boxOpenAnimRef.current) {
      cancelAnimationFrame(boxOpenAnimRef.current);
      boxOpenAnimRef.current = 0;
    }
    setBoxOpenAmount(Math.max(0, Math.min(1, Number(nextAmount) || 0)));
  }

  function animateBoxOpenTo(target) {
    if (boxOpenAnimRef.current) {
      cancelAnimationFrame(boxOpenAnimRef.current);
      boxOpenAnimRef.current = 0;
    }
    const goal = Math.max(0, Math.min(1, Number(target) || 0));
    const startVal = boxOpenValueRef.current;
    const distance = Math.abs(goal - startVal);
    if (distance < 0.004 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setBoxOpenAmount(goal);
      return;
    }
    const duration = Math.max(220, Math.round(520 * Math.sqrt(distance)));
    const startTime = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - startTime) / duration);
      setBoxOpenAmount(startVal + (goal - startVal) * p);
      if (p < 1) {
        boxOpenAnimRef.current = requestAnimationFrame(step);
      } else {
        boxOpenAnimRef.current = 0;
      }
    };
    boxOpenAnimRef.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewDimensions(dimensions), 120);
    return () => window.clearTimeout(timer);
  }, [dimensions]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      if (document.querySelector(".project-editor-host[inert]") || dragRef.current || assetReads.current) {
        if ((event.ctrlKey || event.metaKey) && /^(s|o|z|y|w|n)$/i.test(event.key)) event.preventDefault();
        return;
      }
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) {
        if ((event.ctrlKey || event.metaKey) && /^(s|o|n|w)$/i.test(event.key)) event.preventDefault();
        if (event.key === "Escape") setHelpOpen(false);
        return;
      }
      const key = event.key.toLowerCase();
      const isTyping = event.target?.matches?.('textarea, select, input:not([type="range"]):not([type="checkbox"]), [contenteditable="true"]');
      if (desktopApi && (event.ctrlKey || event.metaKey) && !event.shiftKey && (key === "n" || key === "w")) {
        event.preventDefault();
        if (event.repeat) return;
        if (isTyping) flushSync(() => event.target.blur());
        if (key === "n") workspace.newTab();
        else workspace.close(initialTab.id);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && key === "o") {
        event.preventDefault();
        if (event.repeat) return;
        if (isTyping) flushSync(() => event.target.blur());
        openShortcutRef.current?.();
        return;
      }
      if (!isTyping && (event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        if (event.repeat) return;
        if (event.shiftKey) redoProject();
        else undoProject();
        return;
      }
      if (!isTyping && (event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        if (event.repeat) return;
        redoProject();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && key === "s") {
        event.preventDefault();
        if (event.repeat) return;
        if (isTyping) flushSync(() => event.target.blur());
        saveShortcutRef.current?.(event.shiftKey);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === "e") {
        event.preventDefault();
        switchStep("export");
      }
      if (!isTyping && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === "?") {
        event.preventDefault();
        setHelpOpen(true);
      }
      if (event.key === "Escape") {
        setHelpOpen(false);
        setExportMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!desktopApi) return undefined;
    desktopApi.isWindowMaximized?.().then((maximized) => setIsMaximized(Boolean(maximized))).catch(() => {});
    const unsubMax = desktopApi.onWindowMaximizedChange?.((maximized) => setIsMaximized(Boolean(maximized)));
    return () => {
      unsubMax?.();
    };
  }, [desktopApi]);

  useEffect(() => {
    if (!desktopMessage) return;
    pushToast(desktopMessage, desktopMessage.includes("失败") ? "error" : desktopMessage.includes("正在") ? "busy" : "success");
  }, [desktopMessage]);

  function markDirty() {
    setIsDirty(true);
  }

  function captureHistorySnapshot() {
    return {
      ...projectStructure, projectName, boxType, dimensions, textures: normalizeTextures(textures),
      craftLayers: normalizeCraftLayers(craftLayers), renderSettings, exportSize,
      customExportSize, exportBackground, exportColor, selectedFaceId, activeLayerMode, printSettings,
    };
  }

  function applyProjectStructure(snapshot, resetPose = true) {
    const fallbackId = defaultTemplateForBoxType(snapshot.boxType);
    const template = getDielineTemplate(snapshot.dielineTemplate || fallbackId);
    const resolved = template.id === snapshot.dielineTemplate ? template : getDielineTemplate(fallbackId);
    setBoxType(resolved.boxType);
    setDielineTemplate(resolved.id);
    setDimMode(["inner", "outer"].includes(snapshot.dimMode) ? snapshot.dimMode : "mfg");
    const thickness = Number(snapshot.boardThickness);
    const corrected=boundedMm(thickness,.2,maximumBoard(snapshot.dimensions,snapshot.dimMode),resolved.defaultThickness);
    setBoardThickness(corrected);
    if (snapshot.boardThickness!=null && thickness!==corrected) pushToast("原纸厚超出当前尺寸可用范围，已调整为 "+corrected+" mm，请核对后再制版。","busy");
    setBoardFillColor(/^#[0-9a-f]{6}$/i.test(snapshot.boardFillColor) ? snapshot.boardFillColor : "#f5efe4");
    setSheetArtworkUrl(snapshot.sheetArtworkUrl || "");
    setSheetArtworkSignature(snapshot.sheetArtworkSignature || "");
    setSourceFiles(restoreOriginals(snapshot));
    setSheetSource(snapshot.sheetSource || null);
    setDielineOptions({ ...defaultDielineOptions, ...snapshot.dielineOptions });
    if (resetPose) {
      setStageView(["2d", "split"].includes(snapshot.stageView) ? snapshot.stageView : "3d");
      setBoxOpenDirect(snapshot.boxOpenAmount ?? 0);
      setCameraState(snapshot.cameraState || null);
    }
  }

  function changeStructureSetting(label, current, next, setter) {
    if (current === next) return;
    projectHistory.checkpoint(label, 400);
    setter(next);
    markDirty();
  }

  function changeDielineOptions(next) {
    changeStructureSetting("刀模选项", dielineOptions, next, setDielineOptions);
  }

  function restoreHistorySnapshot(snapshot) {
    setProjectName(snapshot.projectName);
    applyProjectStructure(snapshot, false);
    setDimensions(snapshot.dimensions);
    setTextures(normalizeTextures(snapshot.textures));
    setCraftLayers(normalizeCraftLayers(snapshot.craftLayers));
    setRenderSettings(snapshot.renderSettings);
    setPrintSettings(snapshot.printSettings || { bleedMm: 3, safeMm: 5, unit: "mm", lockRatio: false });
    setExportSize(snapshot.exportSize);
    setCustomExportSize(snapshot.customExportSize);
    setExportBackground(snapshot.exportBackground);
    setExportColor(normalizeExportColorSettings(snapshot.exportColor));
    setSelectedFaceId(snapshot.selectedFaceId);
    setActiveLayerMode(snapshot.activeLayerMode);
    setIsDirty(true);
  }

  function undoProject() {
    if (assetReads.current || dragRef.current) return;
    const entry = projectHistory.undo();
    if (entry) pushToast(`已撤销：${entry.label}`);
  }

  function redoProject() {
    if (assetReads.current || dragRef.current) return;
    const entry = projectHistory.redo();
    if (entry) pushToast(`已重做：${entry.label}`);
  }

  function updateGlassPointer(event) {
    const surface = event.target.closest("button, .top-bar, .workflow-panel, .inspector-panel, .stage-panel, .face-tile, .selected-face-card");
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    surface.style.setProperty("--glass-x", `${((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100}%`);
    surface.style.setProperty("--glass-y", `${((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100}%`);
  }

  function pushToast(message, kind = "success", replaceKey = "") {
    const id = replaceKey || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((current) => [...current.filter((toast) => !replaceKey || toast.id !== replaceKey).slice(-3), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, kind === "busy" ? 2600 : replaceKey ? 2200 : 4200);
  }

  function dismissToast(id) {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }

  function switchStep(stepId) {
    setWorkspaceView("design");
    setActiveStep(stepId);
    if (stepId === "craft") setActiveLayerMode("craft");
    if (stepId === "print") setActiveLayerMode("print");
  }

  function requestSaveAs() {
    if (projectLibrary.busy || assetReads.current) {
      pushToast("请等待当前操作完成再另存。", "busy");
      return;
    }
    const base = (projectName.trim() || "未命名包装").slice(0, 68);
    const names = new Set(projects.map(project => project.name));
    let name = base + " 副本";
    for (let n = 2; names.has(name); n++) name = base + " 副本 " + n;
    setCopyName(name);
  }

  async function handleSaveProject(forceNew = false, name) {
    if (assetReads.current || sheetImportBusy) {
      pushToast("正在载入图片，请稍后保存。", "busy");
      return null;
    }
    const saved = projectLibrary.available
      ? await projectLibrary.saveCurrent(forceNew, "manual", name).catch(() => null)
      : saveProject(forceNew, name);
    if (saved && forceNew) setSourceIdentity(null);
    return saved;
  }

  function requestRemoval(projectId) {
    return workspace.changeLibrary(async () => {
      if (workspace.hasUnsavedProject(projectId)) {
        pushToast("这个项目还有未保存的修改。请先保存，或关闭对应标签并放弃修改，再删除。", "error");
        return;
      }
      if (!projectLibrary.available) return deleteProject(projectId);
      if (window.confirm("确定将此项目移入回收站吗？")) {
        await projectLibrary.trashProject(projectId);
        if (projectId === activeProjectId) setSourceIdentity(null);
      }
    });
  }

  function requestRestore(versionId) {
    const projectId = projectLibrary.historyProjectId;
    if (workspace.hasUnsavedProject(projectId)) {
      pushToast("原项目还有未保存的修改。请先保存，或选择「恢复为新项目」并排查看。", "error");
      return;
    }
    if (window.confirm("恢复后当前项目会切换到所选版本，确定继续吗？")) {
      return projectLibrary.restoreVersion(projectId, versionId, false).catch(() => {});
    }
  }

  async function openProjectFileForEditing(file) {
    await importProjectFile(file);
  }

  function chooseProjectFile() {
    if (projectController.openingFile || exportBusy) return;
    if (desktopApi?.openProjectFile) openProjectFileForEditing();
    else projectFileInputRef.current?.click();
  }

  async function openProjectCenter() {
    setWorkspaceView("library");
    if (projectLibrary.available) await projectLibrary.refresh().catch(() => {});
  }

  async function openVersionHistory(projectId = activeProjectId) {
    setWorkspaceView("history");
    await projectLibrary.loadVersions(projectId).catch(() => {});
  }

  function applyPhysicalLimits(dims,board=boardThickness,mode=dimMode,template=dielineTemplate) {
    const t=boundedMm(board,.2,maximumBoard(dims,mode),boardThickness);
    if(t!==board) pushToast("纸厚已按盒身尺寸限制为 "+t+" mm，请确认选材。","busy");
    setBoardThickness(t);
    if(printSettings.tuckMm!=null && tuckTemplates.includes(template)) {
      const {mfg}=computeDimensionTriple({dimensions:dims,boardThickness:t,dimMode:mode,templateId:template});
      const depth=tuckDepth(mfg.width,mfg.height,template==="mailer-0427",t,printSettings.tuckMm);
      if (depth!==printSettings.tuckMm) {
        setPrintSettings(current=>({...current,tuckMm:depth}));
        pushToast("插舌已根据折叠空间调整为 "+depth+" mm。","busy");
      }
    }
  }

  function updateDimension(key, value) {
    const numeric = boundedMm(value,20,1200,dimensions[key]);
    if (dimensions[key] === numeric) return;
    projectHistory.checkpoint("盒型尺寸");
    const next=dimensionsMm(updateDimensionWithRatio(dimensions,key,numeric,printSettings.lockRatio));
    applyPhysicalLimits(next);
    setDimensions(next);
    markDirty();
  }

  function updateBoxType(value) {
    handleSelectDielineTemplate(defaultTemplateForBoxType(value));
  }

  function handleSelectDielineTemplate(templateId) {
    const tpl = getDielineTemplate(templateId);
    if (tpl.id === dielineTemplate) return;
    if (sheetArtworkUrl && !window.confirm("切换盒型后需要重新对齐整版图。现有贴图会保留，可以撤销。本次继续切换吗？")) return;
    if (isDirty) pushToast("项目尚未保存。已保留切换前的设计，可按 Ctrl+Z 撤销。", "busy", "template");
    projectHistory.checkpoint("盒型模板");
    setDielineTemplate(tpl.id);
    setBoxType(tpl.boxType);
    applyPhysicalLimits(dimensions,tpl.defaultThickness,dimMode,tpl.id);
    if (printSettings.tuckMm!=null) setPrintSettings(current=>({...current,tuckMm:null}));
    if (dielineTemplate !== tpl.id && recommendedBleedMm(tpl.id, tpl.defaultThickness) === 5 && printSettings.bleedMm < 5) {
      pushToast("此盒型建议 5 mm 出血，可在「盒型 → 印刷参数」中采用。");
    }
    markDirty();
  }

  async function decodeWithOriginal(file) {
    const decoded = await decodeFaceFile(file, printResult.pressDpi);
    const original = await captureOriginal(file, decoded.convertedFrom ? undefined : decoded.url);
    const { originalPdfWidthMm, originalPdfHeightMm, sourcePage, sourcePixelWidth, sourcePixelHeight } = decoded;
    return { ...decoded, original, source: { sourceFileId: original.id, sourceKind: "face",
      originalPdfWidthMm, originalPdfHeightMm, sourcePage, sourcePixelWidth, sourcePixelHeight } };
  }

  function rememberOriginal(original) {
    setSourceFiles(current => current[original.id] ? current : { ...current, [original.id]: original });
  }

  async function quickFillAllFaces(file) {
    if (!file) return;
    if (assetReads.current || sheetImportBusy) return pushToast("请先完成当前导入。","busy");
    assetReads.current++;
    try {
      let decoded;
      try {
        decoded = await decodeWithOriginal(file);
      } catch (error) {
        pushToast(error.message || "图片解析失败", "error");
        return;
      }
      projectHistory.checkpoint("单图一键铺满六面");
      rememberOriginal(decoded.original);
      setTextures((current) =>
        Object.fromEntries(
          faces.map((face) => [
            face.id,
            {
              name: file.name,
              url: decoded.url,
              ...decoded.source,
              rotation: current[face.id]?.rotation || 0,
              flipX: false,
              flipY: false,
              fit: "cover",
              scale: 1,
              offsetX: 0,
              offsetY: 0,
              pixelWidth: decoded.pixelWidth,
              pixelHeight: decoded.pixelHeight,
            },
          ]),
        ),
      );
      markDirty();
      const fmt = decoded.convertedFrom ? `（已自动解码 ${decoded.convertedFrom}）` : "";
      pushToast(`已将主图一键铺满六面${fmt}，可直接预览 3D 效果或导出 1:1 印刷刀模`);
    } finally {
      assetReads.current--;
    }
  }

  // 一键导入整张展开图: decode (JPG / PNG / TIFF / PSD / PDF) then open the dieline alignment dialog.
  async function uploadSheetArtwork(file) {
    if (!file) return;
    if (assetReads.current || sheetImportBusy) return pushToast("请先完成当前导入。","busy");
    setSheetImportBusy(true);
    pushToast("正在解析展开图，请稍候...", "busy");
    try {
      const sheet = await decodeSheetFile(file, printResult.pressDpi);
      const original = await captureOriginal(file, sheet.kind === "图片" ? sheet.source.src : undefined);
      setSheetImport({ ...sheet, original, rotation: 0,
        originalPdfWidthMm: sheet.physicalWidthMm, originalPdfHeightMm: sheet.physicalHeightMm });
      if (sheet.pageCount > 1) pushToast(`PDF 共 ${sheet.pageCount} 页，已使用第 1 页进行对齐`, "busy");
    } catch (error) {
      pushToast(error.message || "展开图解析失败", "error");
    } finally {
      setSheetImportBusy(false);
    }
  }

  async function applySheetImport({ sheet, placement, includeFlaps, keepSheet, layout }) {
    setSheetImportBusy(true);
    // Yield a frame so the "正在切分" state paints before the heavy canvas work starts.
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
    try {
      const result = splitSheetToFaces(sheet, layout, placement, { keepSheet, pressDpi: printResult.pressDpi });
      projectHistory.checkpoint("导入整张展开图");
      rememberOriginal(sheet.original);
      setSheetSource({ id: sheet.original.id, page: 1, rotation: sheet.rotation || 0,
        x: placement.x, y: placement.y, w: placement.w, sourceWidth: sheet.width, sourceHeight: sheet.height,
        originalPdfWidthMm: sheet.originalPdfWidthMm, originalPdfHeightMm: sheet.originalPdfHeightMm,
        layoutSignature: result.signature, keepSheet });
      setTextures((current) => {
        const next = { ...current };
        for (const [faceId, tex] of Object.entries(result.textures)) {
          next[faceId] = {
            name: `${sheet.name} · ${faces.find((f) => f.id === faceId)?.label || faceId}`,
            ...tex,
            sourceFileId: sheet.original.id,
            sourceKind: "sheet",
            rotation: 0,
            flipX: false,
            flipY: false,
            fit: "cover",
            scale: 1,
            offsetX: 0,
            offsetY: 0,
          };
        }
        return next;
      });
      if (keepSheet && result.alignedSheetUrl) {
        setSheetArtworkUrl(result.alignedSheetUrl);
        setSheetArtworkSignature(result.signature);
      } else {
        setSheetArtworkUrl("");
        setSheetArtworkSignature("");
      }
      setDielineOptions((current) => ({ ...current, includeFlaps, includeArtwork: true }));
      setSheetImport(null);
      setStageView("split");
      markDirty();
      const count = Object.keys(result.textures).length;
      pushToast(`已从展开图自动切分 ${count} 个面并贴到 3D 盒子（约 ${Math.round(result.sourcePxPerMm * 25.4)} DPI）`);
    } catch (error) {
      pushToast(`切分失败：${error.message || error}`, "error");
    } finally {
      setSheetImportBusy(false);
    }
  }

  function clearSheetArtwork() {
    projectHistory.checkpoint("清除整版图");
    setSheetSource(current => current ? { ...current, keepSheet: false } : null);
    markDirty();
    setSheetArtworkUrl("");
    setSheetArtworkSignature("");
    setTextures(current => Object.fromEntries(Object.entries(current).map(([id, layer]) => {
      if (!layer?.lidSkirt && !layer?.sheetSourceDpi) return [id, layer];
      const { lidSkirt, sheetSourceDpi, ...face } = layer;
      return [id, face];
    })));
  }

  function updateRenderSettings(updates) {
    const key = Object.keys(updates)[0];
    projectHistory.checkpoint("材质与渲染", typeof updates[key] === "number" || key==="studioColor" ? 500 : 0, key);
    setRenderSettings((current) => ({ ...current, ...updates }));
    markDirty();
  }

  function updatePrintSettings(updates) {
    projectHistory.checkpoint("印刷参数");
    setPrintSettings((current) => ({ ...current, ...updates }));
    markDirty();
  }

  function applyBoxDimensionPreset(presetId) {
    const preset = applyDimensionPreset(presetId);
    if (!preset) return;
    projectHistory.checkpoint("尺寸预设");
    applyPhysicalLimits(preset);
    setDimensions(preset);
    markDirty();
  }

  function updateExportSize(value) {
    projectHistory.checkpoint("导出设置");
    setExportSize(value);
    markDirty();
  }

  function updateExportBackground(value) {
    projectHistory.checkpoint("导出设置");
    setExportBackground(value);
    markDirty();
  }

  function updateExportColor(next) {
    projectHistory.checkpoint("导出色彩设置", 400);
    setExportColor(normalizeExportColorSettings(next));
    markDirty();
  }

  function updateCustomExportSize(key, value) {
    const numeric = Math.max(320, Math.min(8000, Number(value) || 320));
    projectHistory.checkpoint("导出尺寸", 600);
    setCustomExportSize((current) => ({ ...current, [key]: numeric }));
    markDirty();
  }

  function faceArtwork(file, decoded, previous) {
    return {
      name:file.name, url:decoded.url, ...decoded.source,
      rotation:previous?.rotation || 0,
      ...(sheetArtworkUrl && previous?.lidSkirt ? {lidSkirt:previous.lidSkirt} : {}),
      ...(sheetArtworkUrl && previous?.sheetSourceDpi ? {sheetSourceDpi:previous.sheetSourceDpi} : {}),
      flipX:previous?.flipX || false, flipY:previous?.flipY || false, fit:previous?.fit || "cover",
      scale:previous?.scale || 1, offsetX:previous?.offsetX || 0, offsetY:previous?.offsetY || 0,
      pixelWidth:decoded.pixelWidth, pixelHeight:decoded.pixelHeight,
    };
  }

  async function importFaces(rows, progress) {
    if (assetReads.current || sheetImportBusy) throw new Error("正在载入图片，请稍后重试。");
    assetReads.current++;
    try {
      const decoded = [];
      for (const {file} of rows) {
        progress?.(decoded.length + 1);
        try {
          decoded.push(await decodeWithOriginal(file));
        } catch (error) {
          throw new Error(file.name + " 读取失败，原有贴图已保留。" + (error.message || "请检查图片格式。"));
        }
      }
      projectHistory.checkpoint(rows.length > 1 ? "批量导入印刷图" : "印刷图");
      for (const item of decoded) rememberOriginal(item.original);
      setTextures(current => {
        const next = {...current};
        rows.forEach(({faceId,file},index) => {
          next[faceId] = faceArtwork(file, decoded[index], current[faceId]);
        });
        return next;
      });
      setSelectedFaceId(rows[0].faceId);
      markDirty();
      if (rows.length > 1) {
        pushToast("已更新 " + rows.length + " 个面，可按 Ctrl+Z 整批撤销。");
      } else if (decoded[0].convertedFrom) {
        pushToast("已自动解码 " + decoded[0].convertedFrom + " 并载入到" + faces.find(f=>f.id===rows[0].faceId).label);
      }
    } finally {
      assetReads.current--;
    }
  }

  function assignFileToFace(faceId, file) {
    if (file) return importFaces([{faceId,file}]).catch(error=>pushToast(error.message,"error"));
  }

  async function assignCraftToFace(faceId, file) {
    if (!file) return;
    if (assetReads.current || sheetImportBusy) return pushToast("请先完成当前导入。","busy");
    assetReads.current++;
    try {
      let decoded;
      try {
        decoded = await decodeWithOriginal(file);
      } catch (error) {
        pushToast(error.message || "工艺图解析失败", "error");
        return;
      }
      let url;
      try {
        url = await createCraftMaskDataUrl(decoded.url);
        projectHistory.checkpoint("工艺蒙版");
        rememberOriginal(decoded.original);
      } catch (error) {
        setDesktopMessage(`工艺蒙版转换失败：${error.message}`);
        return;
      }
      setCraftLayers((current) => ({
        ...current,
        [faceId]: {
          name: `${file.name}-mask.png`,
          ...decoded.source,
          url,
          kind: "mask",
          pixelWidth: decoded.pixelWidth,
          pixelHeight: decoded.pixelHeight,
          rotation: current[faceId]?.rotation || 0,
          flipX: current[faceId]?.flipX || false,
          flipY: current[faceId]?.flipY || false,
          fit: current[faceId]?.fit || "cover",
          scale: current[faceId]?.scale || 1,
          offsetX: current[faceId]?.offsetX || 0,
          offsetY: current[faceId]?.offsetY || 0,
        },
      }));
      markDirty();
    } finally {
      assetReads.current--;
    }
  }

  function createCraftPreset(faceId, preset) {
    if (!textures[faceId]?.url) {
      setDesktopMessage("请先为该面设置印刷图，再添加工艺效果");
      return;
    }
    projectHistory.checkpoint("工艺蒙版");
    setCraftLayers((current) => ({
      ...current,
      [faceId]: {
        name: preset === "border" ? "工艺边框蒙版.png" : "局部高光蒙版.png",
        url: createCraftPresetDataUrl(preset, faceId, dimensions),
        kind: "mask",
        rotation: 0,
        flipX: false,
        flipY: false,
        fit: "cover",
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      },
    }));
    markDirty();
  }

  function openCraftMaskEditor(faceId) {
    if (!textures[faceId]?.url) {
      setDesktopMessage("请先为该面设置印刷图，再编辑工艺蒙版");
      return;
    }
    setMaskEditor({ faceId, initialDataUrl: craftLayers[faceId]?.kind === "mask" ? craftLayers[faceId].url : "" });
  }

  function saveCraftMaskEditor(dataUrl) {
    if (!maskEditor) return;
    projectHistory.checkpoint("工艺蒙版");
    const { faceId } = maskEditor;
    setCraftLayers((current) => ({
      ...current,
      [faceId]: {
        name: "自定义工艺蒙版.png",
        sourceFileId: current[faceId]?.sourceFileId,
        sourceKind: current[faceId]?.sourceKind,
        url: dataUrl,
        kind: "mask",
        rotation: current[faceId]?.rotation || 0,
        flipX: !!current[faceId]?.flipX,
        flipY: !!current[faceId]?.flipY,
        fit: current[faceId]?.fit || "cover",
        scale: current[faceId]?.scale || 1,
        offsetX: current[faceId]?.offsetX || 0,
        offsetY: current[faceId]?.offsetY || 0,
      },
    }));
    markDirty();
    setMaskEditor(null);
  }

  function updateTextureOption(faceId, updates, recordHistory = true, continuous = false) {
    if (recordHistory) projectHistory.checkpoint("印刷图变换", continuous ? 500 : 0, faceId + Object.keys(updates).join());
    setTextures((current) => ({
      ...current,
      [faceId]: current[faceId] ? { ...current[faceId], ...updates } : current[faceId],
    }));
    markDirty();
  }

  function updateCraftOption(faceId, updates, recordHistory = true, continuous = false) {
    if (recordHistory) projectHistory.checkpoint("工艺层变换", continuous ? 500 : 0, faceId + Object.keys(updates).join());
    setCraftLayers((current) => ({
      ...current,
      [faceId]: current[faceId] ? { ...current[faceId], ...updates } : current[faceId],
    }));
    markDirty();
  }

  function beginLayerDrag(event) {
    if (!selectedLayer || event.button !== 0 || dragRef.current) return;
    event.preventDefault();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: selectedLayer.offsetX || 0,
      offsetY: selectedLayer.offsetY || 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveLayerDrag(event) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const deltaX = (event.clientX - drag.startX) / Math.max(1, rect.width);
    const deltaY = (event.clientY - drag.startY) / Math.max(1, rect.height);
    const {offsets, guides} = snapArtwork(selectedLayer, faceSize, rect, drag.offsetX + deltaX, drag.offsetY - deltaY, !event.altKey);
    setSnapGuides(guides);
    if (offsets.offsetX === selectedLayer.offsetX && offsets.offsetY === selectedLayer.offsetY) return;
    if (!drag.moved) {
      projectHistory.checkpoint(activeLayerMode === "craft" ? "工艺层拖动" : "印刷图拖动");
      drag.moved = true;
    }
    selectedUpdater(selectedFaceId, offsets, false);
  }

  function endLayerDrag(event) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setSnapGuides(null);
  }

  function clearFaceLayer(faceId) {
    projectHistory.checkpoint(activeLayerMode === "craft" ? "清除工艺层" : "清除印刷图");
    if (activeLayerMode === "craft") {
      setCraftLayers((current) => ({ ...current, [faceId]: null }));
      markDirty();
      return;
    }
    setTextures((current) => ({ ...current, [faceId]: null }));
    markDirty();
  }

  function handleMultiUpload(files) {
    if (!files?.length) return;
    if (assetReads.current || sheetImportBusy || facePlan) {
      pushToast("请先完成当前导入。","busy");
      return;
    }
    try {
      setFacePlan(planAssignments(files,textures));
    } catch (error) {
      pushToast(error.message,"error");
    }
  }

  function dropOnFace(faceId, files) {
    if (!files?.length) return;
    if (activeLayerMode !== "craft") {
      if (files.length > 1) handleMultiUpload(files);
      else assignFileToFace(faceId,files[0]);
      return;
    }
    if (!textures[faceId]?.url || files.length !== 1) {
      pushToast("请在有印刷底图的包装面上放入一张工艺蒙版。","error");
      return;
    }
    setSelectedFaceId(faceId);
    assignCraftToFace(faceId,files[0]);
  }

  // Park only project data and editor state; each active tab owns one 3D renderer.
  useLayoutEffect(() => {
    if (!initialTab.project) return;
    hydrateProject(initialTab.project);
    setActiveProjectId(initialTab.projectId ?? null);
    setIsDirty(Boolean(initialTab.dirty));
    setPreviewDimensions(dimensionsMm(initialTab.project.dimensions));
    setActiveStep(previousUi.activeStep || "box");
    setActiveLayerMode(previousUi.activeLayerMode || "print");
    setSelectedFaceId(previousUi.selectedFaceId || "front");
    setWorkspaceView(previousUi.workspaceView || "design");
    setDesktopMessage(previousUi.desktopMessage || "");
    setAiForm(current => previousUi.aiForm || current);
    setAiResult(previousUi.aiResult || null);
    setAiMessage(previousUi.aiMessage || "");
    setAiWorkspaceMode(previousUi.aiWorkspaceMode || "assistant");
    setAiApplyFaceId(previousUi.aiApplyFaceId || "front");
    setAiApplyLayerMode(previousUi.aiApplyLayerMode || "print");
    setAssistantTask(previousUi.assistantTask || "");
    setExportReceipt(previousUi.exportReceipt || null);
    setLastOutputFolder(previousUi.lastOutputFolder || "");
    panelLayout.setFocusPreview(Boolean(previousUi.focusPreview));
    if (previousUi.workspaceView === "history") openVersionHistory(previousUi.historyProjectId);
  }, []);

  workspace.editorRef.current = {
    capture: () => ({
      project:createProjectSnapshot(activeProjectId || initialTab.id), projectId:activeProjectId,
      name:projectName, dirty:isDirty, history:projectHistory.store, identity:sourceIdentity,
      ui:{activeStep, activeLayerMode, selectedFaceId, workspaceView, aiForm, aiResult, aiMessage,
        aiWorkspaceMode, aiApplyFaceId, aiApplyLayerMode, assistantTask, exportReceipt, lastOutputFolder,
        historyProjectId:projectLibrary.historyProjectId, focusPreview:panelLayout.focusPreview},
    }),
    save: async () => Boolean(await handleSaveProject()),
    discard: projectController.discardChangesOnClose,
    flushRecovery: projectController.flushRecovery,
    get busy() {
      return Boolean(assetReads.current || exportBusy || aiBusy || sheetImportBusy || sheetImport || facePlan || maskEditor || copyName !== null ||
        autosave.saving || (projectLibrary.busy && !["正在读取项目","正在打开项目","正在恢复版本"].includes(projectLibrary.busy)));
    },
    showDesign: () => setWorkspaceView("design"),
    notice: (message, kind = "error") => pushToast(message, kind),
  };

  const windowApi = {
    minimize: () => desktopApi?.minimizeWindow?.(),
    toggleMaximize: async () => {
      const res = await desktopApi?.toggleMaximizeWindow?.();
      if (typeof res?.maximized === "boolean") setIsMaximized(res.maximized);
    },
    close: () => desktopApi?.closeWindow?.(),
  };

  return (
    <main className={`app-shell ${panelLayout.focusPreview ? "focus-preview" : ""}`} style={{ "--inspector-width": `${panelLayout.inspectorWidth}px` }} onPointerMove={updateGlassPointer}>
      <header className="app-titlebar">
        <div className="brand">
          <div className="logo-mark" aria-hidden="true">
            <img src={assetPath("app-icon.png")} alt="" />
          </div>
          <div>
            <h1>汪汪队包装生成</h1>
            <span>WangWang Packaging Studio</span>
          </div>
          <ReleaseNotes />
        </div>
        <div className="titlebar-projects">
          <ProjectTabBar workspace={workspace} name={projectName} dirty={isDirty} />
          <div className={`titlebar-status ${isDirty ? "is-dirty" : activeProjectId ? "is-saved" : "is-new"}`} role="status">
            {projectLibrary.busy === "正在保存" || autosave.saving ? "保存中…" : isDirty ? "有未保存修改" : projectState || "已保存"}
          </div>
        </div>
        {desktopApi && (
          <div className="window-controls">
            <button type="button" onClick={windowApi.minimize} aria-label="最小化" title="最小化">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M1 5h8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </button>
            <button type="button" onClick={windowApi.toggleMaximize} aria-label={isMaximized ? "还原窗口" : "最大化"} title={isMaximized ? "还原窗口" : "最大化"}>
              {isMaximized ? (
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M3 1.5h5.5V7M1.5 3h5.5v5.5H1.5z" fill="none" stroke="currentColor" strokeWidth="1.1" />
                </svg>
              ) : (
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1.1" />
                </svg>
              )}
            </button>
            <button type="button" className="window-close-btn" onClick={windowApi.close} aria-label="关闭" title="关闭">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        )}
      </header>

      <input hidden ref={projectFileInputRef} type="file" accept=".zip,.json" aria-label="选择可编辑项目文件"
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) openProjectFileForEditing(file);
        }} />
      <ProjectToolbar
        projectName={projectName}
        themeId={themeId}
        onChangeTheme={(nextId) => {
          const next = getThemeById(nextId);
          setThemeId(next.id);
          pushToast(`已切换主题：${next.name}`, "success", "theme-switch");
        }}
        exportColor={exportColor}
        exportBusy={exportBusy}
        exportMenuOpen={exportMenuOpen}
        onProjectNameChange={(value) => { projectHistory.checkpoint("项目名称", 800); setProjectName(value); markDirty(); }}
        onCreateProject={workspace.newTab}
        onOpenProjectFile={chooseProjectFile}
        openingFile={projectController.openingFile}
        onSaveProject={() => handleSaveProject()}
        onSaveProjectAs={requestSaveAs}
        onSavePortable={desktopApi?.saveProjectFile ? exportProjectFile : undefined}
        onUndo={undoProject}
        onRedo={redoProject}
        canUndo={projectHistory.canUndo}
        canRedo={projectHistory.canRedo}
        onLoadSampleProject={loadSampleProject}
        onOpenProjectLibrary={openProjectCenter}
        onOpenVersionHistory={() => openVersionHistory()}
        onOpenHelp={() => setHelpOpen(true)}
        onToggleExportMenu={() => setExportMenuOpen((open) => !open)}
        onCloseExportMenu={() => setExportMenuOpen(false)}
        onExportPng={() => runExportAction(exportSinglePng, "导出 PNG")}
        onExportCmykTiff3d={() => runExportAction(exportSingleCmykTiff, "导出 3D 原生 CMYK TIFF")}
        onExportMultiViewPng={() => runExportAction(exportMultiViewPng, "导出多视角 PNG")}
        onExportDeliveryZip={() => runExportAction(exportDeliveryZip, "导出客户交付包")}
        onExportPressZip={() => runExportAction(exportPressZip, "导出商业印刷交付包")}
        onExportEditable={() => runExportAction(exportEditableZip, "导出可编辑源文件", {checkPreflight: false})}
        onExportOutlined={() => runExportAction(() => exportPressZip({outline:true}), "导出转曲印刷版")}
        onExportGlb={() => runExportAction(exportGlb, "导出 GLB")}
        onExportDielinePdf={() => runExportAction(exportDielinePdf, "导出 1:1 印刷刀模 PDF")}
        onExportDielineTiff={() => runExportAction(exportDielineTiff, "导出 2D 原生 CMYK TIFF")}
        onExportDielineSvg={() => runExportAction(exportDielineSvg, "导出带图刀模 SVG")}
        onExportDielinePng={() => runExportAction(exportDielinePng, "导出带图刀模 PNG")}
        onExportDielineDxf={() => runExportAction(exportDielineDxf, "导出 CAD 刀模 DXF")}
        onExportAiPromptPack={() => runExportAction(exportAiPromptPack, "导出 AI 提示词")}
      />
      {facePlan && <FaceImportDialog plan={facePlan} textures={textures} onApply={importFaces} onClose={()=>setFacePlan(null)}/>}
      <TextInputDialog open={copyName !== null} title="另存项目" label="新项目名称" initialValue={copyName ?? ""}
        confirmLabel="保存副本" onCancel={() => setCopyName(null)} onConfirm={name => {
          flushSync(() => setCopyName(null));
          workspace.changeLibrary(() => handleSaveProject(true, name));
        }} />
      <RecoveryPrompt record={workspace.recovery} count={workspace.recoveryCount} onRestore={workspace.restoreRecovery} onDiscard={workspace.discardRecovery} />

      {workspaceView === "library" && (
        <ProjectLibraryView
          available={projectLibrary.available}
          projects={projects}
          trash={projectLibrary.trash}
          activeProjectId={activeProjectId}
          busy={projectLibrary.busy}
          error={projectLibrary.error}
          onBack={() => setWorkspaceView("design")}
          onRefresh={() => projectLibrary.refresh()}
          onReadThumbnail={projectLibrary.readThumbnail}
          onOpen={async (projectId) => {
            const opened = await projectLibrary.openProject(projectId);
            if (opened) setWorkspaceView("design");
          }}
          onHistory={openVersionHistory}
          onDuplicate={projectLibrary.duplicateProject}
          onRename={projectLibrary.renameProject}
          onTrash={requestRemoval}
          onRestore={projectLibrary.restoreTrash}
          onDeleteForever={(projectId) => window.confirm("永久删除后无法恢复，确定继续吗？") && projectLibrary.deleteForever(projectId)}
        />
      )}

      {workspaceView === "history" && (
        <VersionHistoryView
          project={projects.find((project) => project.id === projectLibrary.historyProjectId) || null}
          versions={projectLibrary.versions}
          busy={projectLibrary.busy}
          error={projectLibrary.error}
          onBack={() => setWorkspaceView("design")}
          onOpenLibrary={openProjectCenter}
          onRestore={requestRestore}
          onRestoreAsNew={(versionId) => projectLibrary.restoreVersion(projectLibrary.historyProjectId, versionId, true)}
          onTogglePin={(version) => projectLibrary.toggleVersionPin(projectLibrary.historyProjectId, version)}
          onDelete={(versionId) => window.confirm("确定删除这个历史版本吗？") && projectLibrary.deleteVersion(projectLibrary.historyProjectId, versionId)}
        />
      )}

      {workspaceView === "design" && <WorkflowRail
        steps={steps}
        activeStep={activeStep}
        loadedCount={loadedCount}
        craftCount={craftCount}
        dimensions={previewDimensions}
        statuses={workflowStatuses}
        onSwitchStep={switchStep}
      />}

      {workspaceView === "design" && <StagePanel
        projectName={projectName}
        boxType={boxType}
        dielineTemplate={dielineTemplate}
        onSelectDielineTemplate={handleSelectDielineTemplate}
        dimensions={dimensions}
        dimMode={dimMode}
        boardThickness={boardThickness}
        boardFillColor={boardFillColor}
        onChangeBoardFillColor={(next) => changeStructureSetting("包装底色", boardFillColor, next, setBoardFillColor)}
        sheetArtworkUrl={sheetArtworkUrl}
        sheetArtworkSignature={sheetArtworkSignature}
        onUploadSheetArtwork={uploadSheetArtwork}
        onClearSheetArtwork={clearSheetArtwork}
        onQuickFillAllFaces={quickFillAllFaces}
        textures={textures}
        craftLayers={craftLayers}
        renderSettings={stageSettings}
        printSettings={printSettings}
        exportBackground={exportBackground}
        exportColor={exportColor}
        activeStep={activeStep}
        activeLayerMode={activeLayerMode}
        selectedFaceId={selectedFaceId}
        selectedFaceLabel={selectedFace.label}
        onSelectFace={face=>{
          setSelectedFaceId(face);
          if (activeStep!=="craft" && activeStep!=="print") switchStep("print");
        }}
        stageView={stageView}
        onChangeStageView={setStageView}
        stageBackdrop={currentTheme.stageBackdrop}
        openAmount={boxOpenAmount}
        onChangeOpenAmount={value=>{if(value!==boxOpenAmount) markDirty();setBoxOpenDirect(value);}}
        onAnimateOpenAmount={value=>{if(value!==boxOpenAmount) markDirty();animateBoxOpenTo(value);}}
        cameraState={cameraState}
        onCameraChange={state=>{setCameraState(state);markDirty();}}
        onSetView={view=>previewApi?.setView(view)}
        onExportStudio={()=>runStudioExport(false)}
        exporting={Boolean(exportBusy)}
        onLookAtFace={id=>previewApi?.showFace(id)}
        dielineOptions={dielineOptions}
        onChangeDielineOptions={changeDielineOptions}
        onPreviewReady={setPreviewApi}
        onSwitchPrint={() => { setActiveLayerMode("print"); setActiveStep("print"); }}
        onSwitchCraft={() => { setActiveLayerMode("craft"); setActiveStep("craft"); }}
        focusPreview={panelLayout.focusPreview}
        onToggleFocusPreview={() => panelLayout.setFocusPreview((current) => !current)}
      />}

      {workspaceView === "design" && <aside className="inspector-panel">
        <div className="inspector-resizer" role="separator" aria-label="调整检查器宽度" aria-orientation="vertical" aria-valuemin="300" aria-valuemax="520" aria-valuenow={Math.round(panelLayout.inspectorWidth)} onPointerDown={panelLayout.startResize} />
        {activeStep === "project" && (
          <ProjectInspector
            projects={projects}
            desktopApi={desktopApi}
            lastOutputFolder={lastOutputFolder}
            desktopMessage={desktopMessage}
            onDeleteProject={requestRemoval}
            onOpenBox={() => switchStep("box")}
            onLoadSampleProject={loadSampleProject}
            onExportProjectFolder={exportProjectFolder}
            onImportProjectFolder={importProjectFolder}
            onExportProjectFile={exportProjectFile}
            onImportProjectFile={chooseProjectFile}
            onOpenOutputFolder={openOutputFolder}
            onLoadProject={(project) => projectLibrary.available ? projectLibrary.openProject(project.id) : workspace.openProject(project, {projectId:project.id})}
            autosave={autosave}
          />
        )}

        {activeStep === "box" && (
          <BoxInspector
            boxType={boxType}
            boxTypes={boxTypes}
            dielineTemplate={dielineTemplate}
            onSelectDielineTemplate={handleSelectDielineTemplate}
            dimensions={dimensions}
            dimMode={dimMode}
            onChangeDimMode={(next) => changeStructureSetting("尺寸模式",dimMode,next,mode=>{setDimMode(mode);applyPhysicalLimits(dimensions,boardThickness,mode);})}
            boardThickness={boardThickness}
            onChangeBoardThickness={(next) => changeStructureSetting("纸板厚度",boardThickness,next,t=>applyPhysicalLimits(dimensions,t))}
            renderSettings={renderSettings}
            printSettings={printSettings}
            printResult={printResult}
            onBoxTypeChange={updateBoxType}
            onDimensionChange={updateDimension}
            onRenderSettingChange={updateRenderSettings}
            onPrintSettingsChange={updatePrintSettings}
            onApplyDimensionPreset={applyBoxDimensionPreset}
          />
        )}

        {activeStep === "ai" && (
          <AiInspector
            desktopApi={desktopApi}
            aiSettings={aiSettings}
            aiBusy={aiBusy}
            workspaceMode={aiWorkspaceMode}
            aiForm={aiForm}
            aiPrompt={aiPrompt}
            aiResult={aiResult}
            assistantResult={assistantResult}
            assistantTask={assistantTask}
            aiMessage={aiMessage}
            aiWaitSeconds={aiWaitSeconds}
            projectName={projectName}
            selectedFace={selectedFace}
            faces={faces}
            aiApplyFaceId={aiApplyFaceId}
            aiApplyLayerMode={aiApplyLayerMode}
            onUpdateAiSetting={updateAiSetting}
            onUpdateAiProvider={updateAiProvider}
            onSaveAiSettings={saveAiSettings}
            onWorkspaceModeChange={setAiWorkspaceMode}
            onUpdateAiForm={updateAiForm}
            onOptimizePrompt={optimizeAiPrompt}
            onGenerateImage={generateAiImage}
            onRunPackagingAssistant={runPackagingAssistant}
            onApplyAssistantResult={applyAssistantResultToPrompt}
            onPromptChange={setAiPrompt}
            onApplyResult={applyAiResultToFace}
            onAiApplyFaceChange={setAiApplyFaceId}
            onAiApplyLayerModeChange={setAiApplyLayerMode}
            onSaveAiResult={saveAiResultImage}
            aiTasks={aiTasks}
            currentAiTask={currentAiTask}
            onCancelAiTask={cancelAiTask}
            onRetryAiTask={retryAiTask}
            onSelectAiTask={selectAiTask}
          />
        )}
        {(activeStep === "print" || activeStep === "craft") && (
          <PrintCraftInspector
            activeLayerMode={activeLayerMode}
            faces={faces}
            textures={textures}
            craftLayers={craftLayers}
            selectedFaceId={selectedFaceId}
            selectedFace={selectedFace}
            selectedLayer={selectedLayer}
            faceSize={faceSize}
            bleedMm={printSettings.bleedMm}
            snapGuides={snapGuides}
            printCheck={printResult.faces[selectedFaceId]}
            renderSettings={renderSettings}
            onSelectFace={setSelectedFaceId}
            onMultiUpload={handleMultiUpload}
            onDropFace={dropOnFace}
            onQuickFillAllFaces={quickFillAllFaces}
            onImportSheet={uploadSheetArtwork}
            sheetImportBusy={sheetImportBusy}
            onLayerPointerDown={beginLayerDrag}
            onLayerPointerMove={moveLayerDrag}
            onLayerPointerEnd={endLayerDrag}
            onAssignPrint={assignFileToFace}
            onAssignCraft={assignCraftToFace}
            onCreateCraftPreset={createCraftPreset}
            onOpenCraftMaskEditor={openCraftMaskEditor}
            onOpenPrintEditor={() => { setActiveLayerMode("print"); setActiveStep("print"); }}
            onUpdateLayer={selectedUpdater}
            onClearLayer={clearFaceLayer}
            onRenderSettingChange={updateRenderSettings}
          />
        )}
        {maskEditor && <CraftMaskEditor faceLabel={faces.find((face) => face.id === maskEditor.faceId)?.label || "当前面"} aspect={({ top: dimensions.length / dimensions.width, bottom: dimensions.length / dimensions.width, front: dimensions.length / dimensions.height, back: dimensions.length / dimensions.height, right: dimensions.width / dimensions.height, left: dimensions.width / dimensions.height })[maskEditor.faceId] || 1} initialDataUrl={maskEditor.initialDataUrl} onSave={saveCraftMaskEditor} onClose={() => setMaskEditor(null)} />}
        {activeStep === "export" && (
          <ExportInspector
            onExportStudio={runStudioExport}
            studioColor={/^#[0-9a-f]{6}$/i.test(renderSettings.studioColor)?renderSettings.studioColor:"#f3f1ed"}
            onStudioColorChange={studioColor=>updateRenderSettings({studioColor})}
            pressDpi={printResult.pressDpi}
            monitor={exportMonitor}
            exportSize={exportSize}
            customExportSize={customExportSize}
            exportBackground={exportBackground}
            exportSizeLabel={exportSizeLabel}
            exportColor={exportColor}
            onExportColorChange={updateExportColor}
            selectedBoxTypeLabel={selectedBoxType.label}
            dimensions={dimensions}
            loadedCount={loadedCount}
            craftCount={craftCount}
            desktopApi={desktopApi}
            lastOutputFolder={lastOutputFolder}
            desktopMessage={desktopMessage}
            exportBusy={exportBusy}
            dielineOptions={dielineOptions}
            onChangeDielineOptions={changeDielineOptions}
            onOpen2dDielinePreview={() => setStageView("2d")}
            preflight={exportPreflight}
            exportReceipt={exportReceipt}
            onNavigateToIssue={(step,face)=>{if(face) setSelectedFaceId(face); switchStep(step);}}
            onExportSizeChange={updateExportSize}
            onCustomExportSizeChange={updateCustomExportSize}
            onExportBackgroundChange={updateExportBackground}
            onExportPng={() => runExportAction(exportSinglePng, "导出 PNG")}
            onExportCmykTiff3d={() => runExportAction(exportSingleCmykTiff, "导出 3D 原生 CMYK TIFF")}
            onExportMultiViewPng={() => runExportAction(exportMultiViewPng, "导出多视角 PNG")}
            onExportDeliveryZip={() => runExportAction(exportDeliveryZip, "导出客户交付包")}
            onExportPressZip={(options) => runExportAction(() => exportPressZip(options), "导出商业印刷交付包")}
            onExportEditable={() => runExportAction(exportEditableZip, "导出可编辑源文件", {checkPreflight: false})}
            onExportOutlined={(options) => runExportAction(() => exportPressZip({...options, outline:true}), "导出转曲印刷版")}
            onExportAiPromptPack={() => runExportAction(exportAiPromptPack, "导出 AI 方案提示词")}
            onExportGlb={() => runExportAction(exportGlb, "导出 3D 模型 GLB")}
            onExportDielinePdf={kind => runExportAction(() => exportDielinePdf(kind), "导出 1:1 印刷刀模 PDF")}
            onExportDielineTiff={() => runExportAction(exportDielineTiff, "导出 2D 原生 CMYK TIFF")}
            onExportDielineSvg={() => runExportAction(exportDielineSvg, "导出带图刀模 SVG")}
            onExportDielinePng={() => runExportAction(exportDielinePng, "导出带图刀模 PNG")}
            onExportDielineDxf={() => runExportAction(exportDielineDxf, "导出 CAD 刀模 DXF")}
            onOpenOutputFolder={openOutputFolder}
          />
        )}
      </aside>}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {sheetImport && (
        <SheetAlignDialog
          sheet={sheetImport}
          busy={sheetImportBusy}
          layoutParams={sheetLayoutParams}
          onCancel={() => setSheetImport(null)}
          onConfirm={applySheetImport}
        />
      )}
      <ToastStackPanel toasts={toasts} onDismiss={dismissToast} />
      <ExportProgress monitor={exportMonitor} />
      {pressReview && <PressReviewDialog review={pressReview} onLocate={face=>{
        if (face) setSelectedFaceId(face);
        setStageView("split");
        switchStep("print");
      }} />}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<ProjectWorkspace Editor={App} />);
