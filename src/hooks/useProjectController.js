import { useEffect, useMemo, useRef, useState } from "react";
import { createProjectDocument, createRecoveryRecord, parseProjectDocument } from "../domain/project-document.js";
import { DEFAULT_EXPORT_COLOR, normalizeExportColorSettings } from "../utils/color-profile.js";
import {
  faces,
  materializeLayerAssets,
  normalizeCraftLayers,
  normalizeTextures,
  readProjects,
  sampleCraftFiles,
  sampleFaceFiles,
  starterCraftLayers,
  starterTextures,
  storageKey,
} from "../utils/studio.js";

const defaultRenderSettings = {
  shadow: 0.62,
  exposure: 0.78,
  paper: "白卡纸 / SBS",
  finish: "哑光膜",
  craftType: "gold",
  craftIntensity: 0.78,
  showGuides: false,
};

const defaultPrintSettings = { bleedMm: 3, safeMm: 5, unit: "mm", lockRatio: false };

export function useProjectController({
  desktopApi,
  previewApi,
  pngExportOptions,
  assetPath,
  projectHistory,
  confirmDiscardUnsaved,
  pushToast,
  projectName, setProjectName,
  boxType,
  projectStructure, applyProjectStructure,
  dimensions, setDimensions,
  textures, setTextures,
  craftLayers, setCraftLayers,
  projects, setProjects,
  activeProjectId, setActiveProjectId,
  renderSettings, setRenderSettings,
  printSettings, setPrintSettings,
  exportSize, setExportSize,
  customExportSize, setCustomExportSize,
  exportBackground, setExportBackground,
  exportColor, setExportColor,
  selectedFaceId, setSelectedFaceId,
  setActiveLayerMode,
  setActiveStep,
  isDirty, setIsDirty,
  aiPrompt, setAiPrompt,
  assistantResult, setAssistantResult,
  aiResult,
  aiSettings,
  recoveryRecord, setRecoveryRecord,
  setDesktopMessage,
  setLastOutputFolder,
}) {
  const [projectsHydrated, setProjectsHydrated] = useState(false);
  const [openingFile, setOpeningFile] = useState(false);
  const openingFileRef = useRef(false);
  const confirmOpen = useRef(confirmDiscardUnsaved);
  confirmOpen.current = confirmDiscardUnsaved;
  const sessionRef = useRef(0);
  const recoveryQueue = useRef(Promise.resolve());
  const recoveryTimer = useRef(null);
  const pendingRecovery = useRef(recoveryRecord);
  pendingRecovery.current = recoveryRecord;
  const revision = useMemo(() => Symbol(), [
    projectName, boxType, projectStructure, dimensions, textures, craftLayers, renderSettings,
    printSettings, exportSize, customExportSize, exportBackground, exportColor, aiPrompt, assistantResult,
  ]);
  const latestRevision = useRef(revision);
  latestRevision.current = revision;

  function queueRecovery(operation) {
    const result = recoveryQueue.current.then(operation);
    recoveryQueue.current = result.catch(() => {});
    return result;
  }

  function clearCurrentRecovery() {
    window.clearTimeout(recoveryTimer.current);
    const pending = pendingRecovery.current;
    if (pending && desktopApi?.writeRecovery) return queueRecovery(() => desktopApi.writeRecovery(pending));
    if (desktopApi?.clearRecovery) return queueRecovery(() => desktopApi.clearRecovery());
  }

  async function discardChangesOnClose() {
    try {
      sessionRef.current++;
      await clearCurrentRecovery();
    } catch (error) {
      pushToast(`清理恢复记录失败：${error.message}`, "error");
      throw error;
    }
  }

  useEffect(() => {
    if (desktopApi?.projectLibrary) {
      setProjectsHydrated(true);
      return undefined;
    }
    const frame = window.requestAnimationFrame(() => {
      setProjects(readProjects());
      setProjectsHydrated(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [desktopApi, setProjects]);

  useEffect(() => {
    if (!desktopApi?.readRecovery) return;
    desktopApi.readRecovery().then((record) => {
      if (record?.document?.project && !record.error) setRecoveryRecord(record);
    }).catch(() => {});
  }, [desktopApi, setRecoveryRecord]);

  useEffect(() => {
    if (!desktopApi?.writeRecovery || !projectsHydrated || !isDirty) return;
    recoveryTimer.current = window.setTimeout(() => {
      const record = currentRecoveryRecord();
      queueRecovery(() => desktopApi.writeRecovery(record));
    }, 1200);
    return () => window.clearTimeout(recoveryTimer.current);
  }, [desktopApi, projectsHydrated, isDirty, revision, activeProjectId]);

  useEffect(() => {
    const handleBeforeUnload = (event) => {
      if (!isDirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  function createProjectSnapshot(id = activeProjectId || crypto.randomUUID()) {
    return {
      id,
      name: projectName.trim() || "未命名包装",
      updatedAt: new Date().toLocaleString("zh-CN", { hour12: false }),
      boxType,
      ...projectStructure,
      dimensions,
      textures: normalizeTextures(textures),
      craftLayers: normalizeCraftLayers(craftLayers),
      renderSettings,
      exportSize,
      customExportSize,
      exportBackground,
      exportColor: normalizeExportColorSettings(exportColor),
      printSettings,
      aiMetadata: {
        prompt: aiPrompt,
        assistantResult,
        provider: aiSettings?.imageProvider || "",
        model: aiSettings?.imageProvider === "openai-compatible" ? aiSettings?.customImage?.model || "" : aiSettings?.seedream?.model || "",
      },
    };
  }

  function beginProjectSave(forceNew = false) {
    const session = sessionRef.current;
    const isCurrent = () => session === sessionRef.current && revision === latestRevision.current;
    return {
      snapshot: createProjectSnapshot(forceNew ? crypto.randomUUID() : undefined),
      isCurrent,
      finish(projectId) {
        if (session !== sessionRef.current) return;
        setActiveProjectId(projectId);
        if (isCurrent()) {
          setIsDirty(false);
          clearCurrentRecovery();
        }
      },
    };
  }

  function currentRecoveryRecord() {
    return { ...createRecoveryRecord(createProjectSnapshot()), activeProjectId };
  }

  function persistBrowserProjects(nextProjects) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextProjects));
      setProjects(nextProjects);
      return true;
    } catch (error) {
      pushToast(error?.name === "QuotaExceededError" ? "保存失败：浏览器存储空间不足，请减小图片或使用桌面版" : "保存失败：无法写入浏览器存储", "error");
      return false;
    }
  }

  function saveProject(forceNew = false) {
    const { snapshot, finish } = beginProjectSave(forceNew);
    const remaining = readProjects().filter((project) => project.id !== snapshot.id);
    if (!persistBrowserProjects([snapshot, ...remaining])) return null;
    finish(snapshot.id);
    pushToast("项目已保存在当前浏览器中");
    return snapshot;
  }

  async function exportProjectFile() {
    if (!desktopApi) return;
    try {
      const result = await desktopApi.saveProjectFile(createProjectDocument(createProjectSnapshot()));
      if (result?.canceled) return;
      if (!result?.filePath || result.error) throw new Error(result?.error || "未能写入文件");
      setDesktopMessage(`已导出：${result.filePath}`);
    } catch (error) {
      setDesktopMessage(`项目 JSON 导出失败：${error.message}`);
    }
  }

  async function importProjectFile(file) {
    if (openingFileRef.current) return false;
    openingFileRef.current = true;
    setOpeningFile(true);
    setDesktopMessage("");
    const session = sessionRef.current;
    try {
      let raw;
      if (file) {
        const {readEditableProjectFile} = await import("../utils/open-project-file.js");
        raw = await readEditableProjectFile(file);
      } else {
        const result = await desktopApi.openProjectFile();
        if (result?.canceled) return false;
        if (result?.error) throw new Error(result.error);
        raw = result?.project;
      }
      const {project} = parseProjectDocument(raw);
      if (session !== sessionRef.current || !confirmOpen.current("打开其他项目")) return false;
      if (!loadProject({ ...project, id: null }, true)) return false;
      const location = desktopApi?.projectLibrary ? "项目中心" : "项目 → 最近项目";
      setDesktopMessage(`已打开「${project.name || "未命名包装"}」。修改后点「保存」，下次可从「${location}」继续编辑。`);
      return true;
    } catch (error) {
      const message = "打开项目失败：" + (error?.message || "无法读取项目文件");
      setDesktopMessage(message);
      return false;
    } finally {
      openingFileRef.current = false;
      setOpeningFile(false);
    }
  }

  async function exportProjectFolder() {
    if (!desktopApi) return;
    try {
      setDesktopMessage("正在整理项目素材...");
      const snapshot = createProjectSnapshot();
      const preview = await previewApi?.capturePng?.({ ...pngExportOptions, filename: "preview.png", download: false });
      const folderProject = {
        ...snapshot,
        textures: await materializeLayerAssets(snapshot.textures),
        craftLayers: await materializeLayerAssets(snapshot.craftLayers),
        previewPng: preview?.dataUrl || null,
      };
      const result = await desktopApi.saveProjectFolder(folderProject);
      if (result?.canceled) {
        setDesktopMessage("");
        return;
      }
      if (result?.error) {
        setDesktopMessage(`项目文件夹保存失败：${result.error}`);
        return;
      }
      setDesktopMessage(result?.folderPath ? `项目文件夹已保存：${result.folderPath}` : "项目文件夹已保存");
      if (result?.folderPath) {
        setLastOutputFolder(result.folderPath);
      }
    } catch (error) {
      setDesktopMessage(`项目文件夹保存失败：${error.message}`);
    }
  }

  async function importProjectFolder() {
    if (!desktopApi || !confirmDiscardUnsaved("打开项目文件夹")) return;
    const result = await desktopApi.openProjectFolder().catch((error) => ({ error: error.message }));
    if (result?.canceled) return;
    if (result?.error) {
      setDesktopMessage(`打开项目文件夹失败：${result.error}`);
      return;
    }
    let parsed;
    try {
      parsed = parseProjectDocument(result?.project);
    } catch {
      setDesktopMessage("打开项目文件夹失败：未找到有效项目");
      return;
    }
    if (!openImportedProject(parsed.project)) return;
    const missing = result?.missingAssets?.length ? `，缺失素材：${result.missingAssets.slice(0, 4).join("、")}` : "";
    setDesktopMessage(result?.folderPath ? `项目文件夹已打开：${result.folderPath}${missing}` : "项目文件夹已打开");
  }

  function openImportedProject(project) {
    if (desktopApi.projectLibrary) {
      return loadProject({ ...project, id: null }, true);
    }
    const imported = { ...project, id: project.id || crypto.randomUUID() };
    imported.updatedAt ||= new Date().toLocaleString("zh-CN", { hour12: false });
    const remaining = readProjects().filter((entry) => entry.id !== imported.id);
    if (!persistBrowserProjects([imported, ...remaining])) return false;
    return loadProject(imported, true);
  }

  function resetProjectState() {
    sessionRef.current++;
    clearCurrentRecovery();
    projectHistory.clear();
    applyProjectStructure({ boxType: "foldingCarton" });
    setAiPrompt("");
    setAssistantResult("");
    setActiveProjectId(null);
    setProjectName("未命名包装");
    setDimensions({ length: 480, width: 330, height: 120 });
    setTextures(starterTextures);
    setCraftLayers(starterCraftLayers);
    setRenderSettings(defaultRenderSettings);
    setPrintSettings(defaultPrintSettings);
    setExportSize("current");
    setCustomExportSize({ width: 2400, height: 1800 });
    setExportBackground("studio");
    setExportColor(DEFAULT_EXPORT_COLOR);
    setSelectedFaceId("front");
    setIsDirty(false);
  }

  function createProject() {
    if (!confirmDiscardUnsaved("新建项目")) return;
    resetProjectState();
  }

  function loadSampleProject() {
    if (!confirmDiscardUnsaved("载入示例包装")) return;
    sessionRef.current++;
    clearCurrentRecovery();
    projectHistory.clear();
    applyProjectStructure({ boxType: "foldingCarton" });
    setAiPrompt("");
    setAssistantResult("");
    setActiveProjectId(null);
    setProjectName("苹果包装测试样机");
    setDimensions({ length: 484, width: 354, height: 99 });
    setTextures(Object.fromEntries(faces.map((face) => [face.id, {
      name: sampleFaceFiles[face.id], url: assetPath(`samples/${sampleFaceFiles[face.id]}`),
      rotation: 0, flipX: false, flipY: false, fit: "cover", scale: 1, offsetX: 0, offsetY: 0,
    }])));
    setCraftLayers(Object.fromEntries(faces.map((face) => [face.id, sampleCraftFiles[face.id] ? {
      name: sampleCraftFiles[face.id], url: assetPath(`samples/${sampleCraftFiles[face.id]}`), kind: "mask",
      rotation: 0, flipX: false, flipY: false, fit: "cover", scale: 1, offsetX: 0, offsetY: 0,
    } : null])));
    setRenderSettings({ ...defaultRenderSettings, exposure: 0.82, finish: "亮膜", craftIntensity: 0.82, showGuides: true });
    setPrintSettings(defaultPrintSettings);
    setExportSize("large");
    setCustomExportSize({ width: 2400, height: 1800 });
    setExportBackground("studio");
    setExportColor(DEFAULT_EXPORT_COLOR);
    setActiveLayerMode("print");
    setActiveStep("print");
    setSelectedFaceId("front");
    setIsDirty(true);
  }

  function loadProject(project, skipConfirm = false) {
    if (!skipConfirm && !confirmDiscardUnsaved("切换项目")) return false;
    sessionRef.current++;
    clearCurrentRecovery();
    projectHistory.clear();
    applyProjectStructure(project);
    setActiveProjectId(project.id);
    setProjectName(typeof project.name === "string" && project.name.trim() ? project.name : "未命名包装");
    setDimensions(Object.fromEntries(["length", "width", "height"].map((key) => [key, Number(project.dimensions[key])])));
    setTextures(normalizeTextures(project.textures));
    setCraftLayers(normalizeCraftLayers(project.craftLayers));
    setRenderSettings({ ...defaultRenderSettings, ...project.renderSettings });
    setPrintSettings({ ...defaultPrintSettings, ...project.printSettings });
    setExportSize(project.exportSize || "current");
    setCustomExportSize(project.customExportSize || { width: 2400, height: 1800 });
    setExportBackground(project.exportBackground || "studio");
    setExportColor(normalizeExportColorSettings(project.exportColor));
    setAiPrompt(project.aiMetadata?.prompt || "");
    setAssistantResult(project.aiMetadata?.assistantResult || "");
    setIsDirty(false);
    return true;
  }

  function restoreRecovery() {
    if (!confirmDiscardUnsaved("恢复未保存项目")) return;
    try {
      const parsed = parseProjectDocument(recoveryRecord?.document);
      loadProject({ ...parsed.project, id: parsed.project.id || crypto.randomUUID() }, true);
      if (Object.hasOwn(recoveryRecord, "activeProjectId")) setActiveProjectId(recoveryRecord.activeProjectId);
      setIsDirty(true);
      setRecoveryRecord(null);
      pushToast("已恢复未保存项目");
    } catch (error) {
      setDesktopMessage(`恢复失败：${error.message}`);
    }
  }

  function discardRecovery() {
    setRecoveryRecord(null);
    if (isDirty && desktopApi?.writeRecovery) {
      const record = currentRecoveryRecord();
      queueRecovery(() => desktopApi.writeRecovery(record));
    } else if (desktopApi?.clearRecovery) {
      queueRecovery(() => desktopApi.clearRecovery());
    }
  }

  function deleteProject(projectId = activeProjectId) {
    if (!projectId) return;
    const target = projects.find((project) => project.id === projectId);
    const label = target?.name ? `「${target.name}」` : "当前项目";
    if (!window.confirm(`确定删除${label}吗？此操作不能撤销。`)) return;
    if (!persistBrowserProjects(readProjects().filter((project) => project.id !== projectId))) return;
    if (projectId === activeProjectId) resetProjectState();
  }

  function openOutputFolder(folderPath) {
    if (desktopApi && folderPath) desktopApi.openPath(folderPath);
  }

  return {
    createProjectSnapshot,
    beginProjectSave,
    saveProject,
    exportProjectFile,
    importProjectFile,
    openingFile,
    exportProjectFolder,
    importProjectFolder,
    createProject,
    loadSampleProject,
    loadProject,
    resetProjectState,
    restoreRecovery,
    discardRecovery,
    discardChangesOnClose,
    deleteProject,
    openOutputFolder,
  };
}
