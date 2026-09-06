import { useCallback, useEffect, useRef, useState } from "react";

function unwrap(result) {
  if (result?.ok) return result.data;
  throw new Error(result?.error || "项目库操作失败");
}

export function useProjectLibrary({
  desktopApi,
  previewApi,
  pngExportOptions,
  createProjectSnapshot,
  loadProject,
  setProjects,
  activeProjectId,
  setActiveProjectId,
  setProjectName,
  resetProjectState,
  setIsDirty,
  pushToast,
}) {
  const api = desktopApi?.projectLibrary;
  const [trash, setTrash] = useState([]);
  const [versions, setVersions] = useState([]);
  const [historyProjectId, setHistoryProjectId] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const saveInFlightRef = useRef(null);
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const run = useCallback(async (label, operation, { silentError = false } = {}) => {
    setBusy(label);
    setError("");
    try {
      return await operation();
    } catch (operationError) {
      const message = operationError?.message || "项目库操作失败";
      setError(message);
      if (!silentError) pushToastRef.current(message, "error");
      throw operationError;
    } finally {
      setBusy("");
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!api) return;
    const [projectList, trashList] = await Promise.all([api.list(), api.listTrash()]);
    setProjects(unwrap(projectList));
    setTrash(unwrap(trashList));
  }, [api, setProjects]);

  useEffect(() => {
    if (!api) return;
    run("正在读取项目", refresh).catch(() => {});
  }, [api, refresh, run]);

  async function saveCurrent(forceNew = false, source = "manual") {
    if (!api) return null;
    if (saveInFlightRef.current) return saveInFlightRef.current;
    const saveTask = run(source === "autosave" ? "正在自动保存" : "正在保存", async () => {
      const snapshot = createProjectSnapshot(forceNew ? crypto.randomUUID() : undefined);
      let thumbnailDataUrl = null;
      try {
        const preview = await previewApi?.capturePng?.({ ...pngExportOptions, width: 640, height: 420, download: false });
        thumbnailDataUrl = preview?.dataUrl || null;
      } catch {
        // A preview is optional; project data remains the source of truth.
      }
      const saved = unwrap(await api.save({
        project: snapshot,
        source: forceNew ? "save-as" : source,
        thumbnailDataUrl,
      }));
      setActiveProjectId(saved.project.id);
      setIsDirty(false);
      await desktopApi?.clearRecovery?.().catch(() => {});
      await refresh();
      if (forceNew) pushToast("已另存为新项目");
      else if (source === "manual") pushToast("项目已保存到软件内");
      return saved.project;
    }, { silentError: source === "autosave" });
    saveInFlightRef.current = saveTask;
    try {
      return await saveTask;
    } finally {
      if (saveInFlightRef.current === saveTask) saveInFlightRef.current = null;
    }
  }

  async function openProject(projectId) {
    if (!api) return;
    return run("正在打开项目", async () => {
      const stored = unwrap(await api.read(projectId));
      const opened = loadProject(stored.project);
      if (!opened) return null;
      setActiveProjectId(stored.project.id);
      pushToast("项目已打开");
      return stored.project;
    });
  }

  const readThumbnail = useCallback(async (projectId) => {
    if (!api?.readThumbnail) return null;
    try {
      return unwrap(await api.readThumbnail(projectId))?.dataUrl || null;
    } catch {
      return null;
    }
  }, [api]);

  async function duplicateProject(projectId) {
    return run("正在复制项目", async () => {
      const saved = unwrap(await api.duplicate(projectId, {}));
      await refresh();
      pushToast(`已创建「${saved.project.name}」`);
      return saved.project;
    });
  }

  async function renameProject(projectId, name) {
    return run("正在重命名", async () => {
      unwrap(await api.rename(projectId, name));
      if (projectId === activeProjectId) setProjectName(name);
      await refresh();
      pushToast("项目已重命名");
    });
  }

  async function trashProject(projectId) {
    return run("正在移入回收站", async () => {
      unwrap(await api.trash(projectId));
      if (projectId === activeProjectId) resetProjectState();
      await refresh();
      pushToast("项目已移入回收站");
    });
  }

  async function restoreTrash(projectId) {
    return run("正在恢复项目", async () => {
      unwrap(await api.restoreTrash(projectId));
      await refresh();
      pushToast("项目已恢复");
    });
  }

  async function deleteForever(projectId) {
    return run("正在永久删除", async () => {
      unwrap(await api.deleteForever(projectId));
      await refresh();
      pushToast("项目已永久删除");
    });
  }

  async function loadVersions(projectId) {
    if (!api || !projectId) {
      setVersions([]);
      setHistoryProjectId(null);
      return [];
    }
    return run("正在读取历史", async () => {
      const list = unwrap(await api.listVersions(projectId));
      setVersions(list);
      setHistoryProjectId(projectId);
      return list;
    });
  }

  async function restoreVersion(projectId, versionId, asNew = false) {
    return run("正在恢复版本", async () => {
      const saved = unwrap(await api.restoreVersion(projectId, versionId, { asNew }));
      loadProject(saved.project, true);
      setActiveProjectId(saved.project.id);
      setIsDirty(false);
      await refresh();
      await loadVersions(saved.project.id);
      pushToast(asNew ? "历史版本已恢复为新项目" : "已恢复到所选版本");
      return saved.project;
    });
  }

  async function toggleVersionPin(projectId, version) {
    return run("正在更新版本", async () => {
      unwrap(await api.updateVersion(projectId, version.id, { pinned: !version.pinned }));
      await loadVersions(projectId);
    });
  }

  async function deleteVersion(projectId, versionId) {
    return run("正在删除版本", async () => {
      unwrap(await api.deleteVersion(projectId, versionId));
      await loadVersions(projectId);
      pushToast("历史版本已删除");
    });
  }

  return {
    available: Boolean(api),
    trash,
    versions,
    historyProjectId,
    busy,
    error,
    refresh: () => run("正在刷新", refresh),
    saveCurrent,
    readThumbnail,
    openProject,
    duplicateProject,
    renameProject,
    trashProject,
    restoreTrash,
    deleteForever,
    loadVersions,
    restoreVersion,
    toggleVersionPin,
    deleteVersion,
  };
}
