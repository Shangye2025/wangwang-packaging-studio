import { useEffect, useState } from "react";
import { createProjectDocument, createRecoveryRecord, parseProjectDocument } from "../domain/project-document.js";
import {
  faces,
  isProjectLike,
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
  boxType, setBoxType,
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
    if (!projectsHydrated || desktopApi?.projectLibrary) return;
    localStorage.setItem(storageKey, JSON.stringify(projects));
  }, [desktopApi, projects, projectsHydrated]);

  useEffect(() => {
    if (!desktopApi?.readRecovery) return;
    desktopApi.readRecovery().then((record) => {
      if (record?.document?.project && !record.error) setRecoveryRecord(record);
    }).catch(() => {});
  }, [desktopApi, setRecoveryRecord]);

  useEffect(() => {
    if (!desktopApi?.writeRecovery || !projectsHydrated || !isDirty) return;
    const timer = window.setTimeout(() => {
      desktopApi.writeRecovery(createRecoveryRecord(createProjectSnapshot())).catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [desktopApi, projectsHydrated, isDirty, projectName, boxType, dimensions, textures, craftLayers, renderSettings, printSettings, exportSize, customExportSize, exportBackground, aiPrompt, assistantResult, aiResult]);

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
      dimensions,
      textures: normalizeTextures(textures),
      craftLayers: normalizeCraftLayers(craftLayers),
      renderSettings,
      exportSize,
      customExportSize,
      exportBackground,
      printSettings,
      aiMetadata: {
        prompt: aiPrompt,
        assistantResult,
        provider: aiSettings?.imageProvider || "",
        model: aiSettings?.imageProvider === "openai-compatible" ? aiSettings?.customImage?.model || "" : aiSettings?.seedream?.model || "",
      },
    };
  }

  function saveProject(forceNew = false) {
    const snapshot = createProjectSnapshot(forceNew ? crypto.randomUUID() : activeProjectId || crypto.randomUUID());
    setProjects((current) => [snapshot, ...current.filter((project) => project.id !== snapshot.id)]);
    setActiveProjectId(snapshot.id);
    setIsDirty(false);
    desktopApi?.clearRecovery?.().catch(() => {});
  }

  async function exportProjectFile() {
    if (!desktopApi) return;
    const result = await desktopApi.saveProjectFile(createProjectDocument(createProjectSnapshot()));
    if (result?.canceled) return;
    setDesktopMessage(result?.filePath ? `已导出：${result.filePath}` : "项目 JSON 已导出");
    setIsDirty(false);
    desktopApi?.clearRecovery?.().catch(() => {});
  }

  async function importProjectFile() {
    if (!desktopApi || !confirmDiscardUnsaved("导入项目")) return;
    const result = await desktopApi.openProjectFile();
    if (result?.canceled) return;
    if (result?.error) {
      setDesktopMessage(`导入失败：${result.error}`);
      return;
    }
    let parsed;
    try {
      parsed = parseProjectDocument(result?.project);
    } catch {
      setDesktopMessage("导入失败：不是有效的汪汪队包装生成项目");
      return;
    }
    const importedProject = {
      ...parsed.project,
      id: parsed.project.id || crypto.randomUUID(),
      updatedAt: parsed.project.updatedAt || new Date().toLocaleString("zh-CN", { hour12: false }),
    };
    setProjects((current) => [importedProject, ...current.filter((project) => project.id !== importedProject.id)]);
    loadProject(importedProject, true);
    setDesktopMessage(result?.filePath ? `已导入：${result.filePath}` : "项目 JSON 已导入");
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
        setIsDirty(false);
        desktopApi?.clearRecovery?.().catch(() => {});
      }
    } catch (error) {
      setDesktopMessage(`项目文件夹保存失败：${error.message}`);
    }
  }

  async function importProjectFolder() {
    if (!desktopApi || !confirmDiscardUnsaved("打开项目文件夹")) return;
    const result = await desktopApi.openProjectFolder();
    if (result?.canceled) return;
    if (result?.error) {
      setDesktopMessage(`打开项目文件夹失败：${result.error}`);
      return;
    }
    if (!isProjectLike(result?.project)) {
      setDesktopMessage("打开项目文件夹失败：未找到有效项目");
      return;
    }
    const importedProject = {
      ...result.project,
      id: result.project.id || crypto.randomUUID(),
      updatedAt: result.project.updatedAt || new Date().toLocaleString("zh-CN", { hour12: false }),
    };
    setProjects((current) => [importedProject, ...current.filter((project) => project.id !== importedProject.id)]);
    loadProject(importedProject, true);
    const missing = result?.missingAssets?.length ? `，缺失素材：${result.missingAssets.slice(0, 4).join("、")}` : "";
    setDesktopMessage(result?.folderPath ? `项目文件夹已打开：${result.folderPath}${missing}` : "项目文件夹已打开");
  }

  function resetProjectState() {
    setActiveProjectId(null);
    setProjectName("未命名包装");
    setBoxType("foldingCarton");
    setDimensions({ length: 480, width: 330, height: 120 });
    setTextures(starterTextures);
    setCraftLayers(starterCraftLayers);
    setRenderSettings(defaultRenderSettings);
    setPrintSettings(defaultPrintSettings);
    setExportSize("current");
    setCustomExportSize({ width: 2400, height: 1800 });
    setExportBackground("studio");
    setSelectedFaceId("front");
    setIsDirty(false);
  }

  function createProject() {
    if (!confirmDiscardUnsaved("新建项目")) return;
    projectHistory.clear();
    resetProjectState();
  }

  function loadSampleProject() {
    if (!confirmDiscardUnsaved("载入示例包装")) return;
    projectHistory.clear();
    setActiveProjectId(null);
    setProjectName("苹果包装测试样机");
    setBoxType("foldingCarton");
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
    setActiveLayerMode("print");
    setActiveStep("print");
    setSelectedFaceId("front");
    setIsDirty(true);
  }

  function loadProject(project, skipConfirm = false) {
    if (!skipConfirm && !confirmDiscardUnsaved("切换项目")) return false;
    projectHistory.clear();
    setActiveProjectId(project.id);
    setProjectName(project.name);
    setBoxType(project.boxType || "foldingCarton");
    setDimensions(project.dimensions);
    setTextures(normalizeTextures(project.textures));
    setCraftLayers(normalizeCraftLayers(project.craftLayers));
    setRenderSettings(project.renderSettings || defaultRenderSettings);
    setPrintSettings(project.printSettings || defaultPrintSettings);
    setExportSize(project.exportSize || "current");
    setCustomExportSize(project.customExportSize || { width: 2400, height: 1800 });
    setExportBackground(project.exportBackground || "studio");
    setAiPrompt(project.aiMetadata?.prompt || "");
    setAssistantResult(project.aiMetadata?.assistantResult || "");
    setIsDirty(false);
    return true;
  }

  function restoreRecovery() {
    try {
      const parsed = parseProjectDocument(recoveryRecord?.document);
      loadProject({ ...parsed.project, id: parsed.project.id || crypto.randomUUID() }, true);
      setIsDirty(true);
      setRecoveryRecord(null);
      desktopApi?.clearRecovery?.().catch(() => {});
      pushToast("已恢复未保存项目");
    } catch (error) {
      setDesktopMessage(`恢复失败：${error.message}`);
    }
  }

  function discardRecovery() {
    setRecoveryRecord(null);
    desktopApi?.clearRecovery?.().catch(() => {});
  }

  function deleteProject(projectId = activeProjectId) {
    if (!projectId) return;
    const target = projects.find((project) => project.id === projectId);
    const label = target?.name ? `「${target.name}」` : "当前项目";
    if (!window.confirm(`确定删除${label}吗？此操作不能撤销。`)) return;
    setProjects((current) => current.filter((project) => project.id !== projectId));
    if (projectId === activeProjectId) resetProjectState();
  }

  function openOutputFolder(folderPath) {
    if (desktopApi && folderPath) desktopApi.openPath(folderPath);
  }

  return {
    createProjectSnapshot,
    saveProject,
    exportProjectFile,
    importProjectFile,
    exportProjectFolder,
    importProjectFolder,
    createProject,
    loadSampleProject,
    loadProject,
    resetProjectState,
    restoreRecovery,
    discardRecovery,
    deleteProject,
    openOutputFolder,
  };
}
