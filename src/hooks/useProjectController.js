import { useEffect, useMemo, useRef, useState } from "react";
import { createProjectDocument, createRecoveryRecord, parseProjectDocument } from "../domain/project-document.js";
import {dimensionsMm,normalizedPrintSettings,boundedMm} from "../domain/physical-limits.js";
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
  tabId, openTab, sourceIdentity,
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
  setDesktopMessage,
  setLastOutputFolder,
}) {
  const [projectsHydrated, setProjectsHydrated] = useState(false);
  const [openingFile, setOpeningFile] = useState(false);
  const openingFileRef = useRef(false);
  const sessionRef = useRef(0);
  const recoveryQueue = useRef(Promise.resolve());
  const recoveryTimer = useRef(null);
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
    if (desktopApi?.clearRecovery) return queueRecovery(() => desktopApi.clearRecovery(tabId));
  }

  function flushRecovery() {
    window.clearTimeout(recoveryTimer.current);
    if (!isDirty || !desktopApi?.writeRecovery) return recoveryQueue.current;
    const record = currentRecoveryRecord();
    return queueRecovery(() => desktopApi.writeRecovery(record, tabId));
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
    if (!desktopApi?.writeRecovery || !projectsHydrated || !isDirty) return;
    recoveryTimer.current = window.setTimeout(() => {
      flushRecovery().catch(error => pushToast(`草稿恢复记录写入失败：${error.message}`, "error"));
    }, 1200);
    return () => window.clearTimeout(recoveryTimer.current);
  }, [desktopApi, tabId, projectsHydrated, isDirty, revision, activeProjectId]);

  useEffect(() => () => { sessionRef.current++; }, []);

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

  function beginProjectSave(forceNew = false, copyName) {
    const session = sessionRef.current;
    const isCurrent = () => session === sessionRef.current && revision === latestRevision.current;
    const snapshot = createProjectSnapshot(forceNew ? crypto.randomUUID() : undefined);
    if (forceNew && copyName?.trim()) snapshot.name = copyName.trim();
    return {
      snapshot,
      isCurrent,
      finish(projectId) {
        if (session !== sessionRef.current) return;
        setActiveProjectId(projectId);
        if (isCurrent()) {
          setProjectName(snapshot.name);
          setIsDirty(false);
          clearCurrentRecovery()?.catch(error => pushToast(`项目已保存，清理旧草稿失败：${error.message}`, "error"));
        }
      },
    };
  }

  function currentRecoveryRecord() {
    return { ...createRecoveryRecord(createProjectSnapshot()), activeProjectId, identity: sourceIdentity };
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

  function saveProject(forceNew = false, copyName) {
    const { snapshot, finish } = beginProjectSave(forceNew, copyName);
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
      let identity;
      if (file) {
        const {readEditableProjectFile} = await import("../utils/open-project-file.js");
        raw = await readEditableProjectFile(file);
      } else {
        const result = await desktopApi.openProjectFile();
        if (result?.canceled) return false;
        if (result?.error) throw new Error(result.error);
        raw = result?.project;
        if (result?.filePath) identity = "file:" + result.filePath.toLowerCase();
      }
      const {project} = parseProjectDocument(raw);
      if (session !== sessionRef.current) return false;
      return await openTab(project, {identity, projectId:null, ui:{activeStep:"box"}});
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
    if (!desktopApi) return;
    const session = sessionRef.current;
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
    if (session !== sessionRef.current) return;
    const missing = result.missingAssets?.length ? `缺失素材：${result.missingAssets.slice(0, 4).join("、")}` : "";
    await openTab(parsed.project, {identity:"file:" + (result.folderPath + "\\project.json").toLowerCase(),
      projectId:null, ui:{activeStep:"box", desktopMessage:missing}});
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

  function loadSampleProject() {
    const textures = Object.fromEntries(faces.map(({id}) => [id, {
      name: sampleFaceFiles[id], url: assetPath(`samples/${sampleFaceFiles[id]}`),
      rotation: 0, flipX: false, flipY: false, fit: "cover", scale: 1, offsetX: 0, offsetY: 0,
    }]));
    const craftLayers = Object.fromEntries(faces.map(({id}) => [id, sampleCraftFiles[id] ? {
      name: sampleCraftFiles[id], url: assetPath(`samples/${sampleCraftFiles[id]}`), kind: "mask",
      rotation: 0, flipX: false, flipY: false, fit: "cover", scale: 1, offsetX: 0, offsetY: 0,
    } : null]));
    return openTab({
      name:"苹果包装测试样机", boxType:"foldingCarton", dimensions:{length:484, width:354, height:99},
      textures, craftLayers, renderSettings:{...defaultRenderSettings, exposure:0.82, finish:"亮膜", showGuides:true},
      exportSize:"large",
    }, {dirty:true, projectId:null, ui:{activeStep:"print"}});
  }

  function hydrateProject(project) {
    applyProjectStructure(project);
    setProjectName(typeof project.name === "string" && project.name.trim() ? project.name : "未命名包装");
    const dims=dimensionsMm(project.dimensions);
    if (Object.keys(dims).some(key=>dims[key]!==Number(project.dimensions[key]))) pushToast("原项目尺寸超出有效范围，已按 20 至 1200 mm 修正，请核对尺寸。","busy");
    setDimensions(dims);
    setTextures(normalizeTextures(project.textures));
    setCraftLayers(normalizeCraftLayers(project.craftLayers));
    setRenderSettings({ ...defaultRenderSettings, ...project.renderSettings });
    const print=normalizedPrintSettings(project.printSettings);
    if (project.printSettings?.bleedMm!=null && Number(project.printSettings.bleedMm)!==print.bleedMm) pushToast("已将出血修正为 "+print.bleedMm+" mm，请核对出血范围。","busy");
    setPrintSettings(print);
    setExportSize(project.exportSize || "current");
    setCustomExportSize({width:Math.round(boundedMm(project.customExportSize?.width,320,8000,2400)),
      height:Math.round(boundedMm(project.customExportSize?.height,320,8000,1800))});
    setExportBackground(project.exportBackground || "studio");
    setExportColor(normalizeExportColorSettings(project.exportColor));
    setAiPrompt(project.aiMetadata?.prompt || "");
    setAssistantResult(project.aiMetadata?.assistantResult || "");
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
    loadSampleProject,
    hydrateProject,
    resetProjectState,
    flushRecovery,
    discardChangesOnClose,
    deleteProject,
    openOutputFolder,
  };
}
