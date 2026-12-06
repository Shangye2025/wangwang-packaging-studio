const path = require("node:path");
const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { readAiSettings, saveAiSettings, clearAiSettings } = require("./secure-store.cjs");
const aiProviders = require("./ai-providers/index.cjs");
const { outlinePdf } = require("./pdf-outlines.cjs");
const { createProjectLibrary } = require("./project-library.cjs");
require("./export-monitor.cjs").registerExportMonitor({ app, ipcMain, shell });

// Green/portable mode: when packaged and a `portable.mode` marker or `data/` folder
// sits next to the executable, store userData locally in `data/` so projects travel
// with the folder across PCs. Falls back to %APPDATA% if the folder is read-only.
function configurePortableUserData() {
  if (!app.isPackaged) return;
  const exeDir = path.dirname(process.execPath);
  const portableMarker = path.join(exeDir, "portable.mode");
  const portableDataDir = path.join(exeDir, "data");
  if (!fsSync.existsSync(portableMarker) && !fsSync.existsSync(portableDataDir)) {
    return;
  }
  try {
    fsSync.mkdirSync(portableDataDir, { recursive: true });
    const probe = path.join(portableDataDir, ".write-test");
    fsSync.writeFileSync(probe, "ok");
    fsSync.unlinkSync(probe);
    app.setPath("userData", portableDataDir);
  } catch {
    // Keep OS default userData path when executable folder is read-only.
  }
}

configurePortableUserData();
app.commandLine.appendSwitch("lang", "zh-CN");

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const isSmokeTest = process.env.ELECTRON_SMOKE_TEST === "1";

const faceIds = ["top", "front", "right", "left", "back", "bottom"];
const recoveryPath = () => path.join(app.getPath("userData"), "project-recovery.json");
const aiAbortControllers = new Map();
let projectLibrary;
let projectLibraryInitialization;

const projectLibraryErrors = {
  DISK_FULL: "磁盘空间不足，请释放空间后重试",
  INVALID_PROJECT: "项目数据无效",
  NOT_FOUND: "未找到项目或版本",
  CONFLICT: "项目状态冲突，请刷新后重试",
  WRITE_FAILED: "项目库操作失败，请重试",
};

function getProjectLibrary() {
  if (!projectLibraryInitialization) {
    projectLibrary = createProjectLibrary({
      rootPath: path.join(app.getPath("userData"), "project-library"),
    });
    projectLibraryInitialization = projectLibrary.initialize();
  }
  return projectLibraryInitialization.then(() => projectLibrary);
}

function mapProjectLibraryError(error) {
  const message = String(error?.message || "");
  if (error?.code === "ENOSPC") return "DISK_FULL";
  if (error?.code === "ENOENT" || /not found/i.test(message)) return "NOT_FOUND";
  if (/already exists|conflict|collision|in trash|pinned/i.test(message)) return "CONFLICT";
  if (error?.code === "EINVAL" || /invalid|only name, note, and pinned|escapes project library root|symbolic link/i.test(message)) {
    return "INVALID_PROJECT";
  }
  return "WRITE_FAILED";
}

function projectLibraryFailure(operation, error) {
  const code = mapProjectLibraryError(error);
  console.error(`Project library ${operation} failed`, error);
  return { ok: false, code, error: projectLibraryErrors[code] };
}

function registerProjectLibraryHandler(channel, operation) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      const library = await getProjectLibrary();
      return { ok: true, data: await operation(library, ...args) };
    } catch (error) {
      return projectLibraryFailure(channel, error);
    }
  });
}

function safeFileName(value = "packaging-project") {
  return String(value).replace(/[<>:"/\\|?*\u0000-\u001F]+/g, "-").slice(0, 80) || "packaging-project";
}

function extensionFromDataUrl(dataUrl) {
  const match = /^data:([^;,]+)[;,]/.exec(dataUrl || "");
  const mime = match?.[1] || "image/png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("svg")) return "svg";
  return "png";
}

function dataUrlToBuffer(dataUrl) {
  const [, payload = ""] = String(dataUrl).split(",");
  return Buffer.from(payload, "base64");
}

function createProjectReadme(project) {
  const dimensions = project?.dimensions || {};
  const loadedPrint = faceIds.filter((faceId) => project?.textures?.[faceId]?.url).length;
  const loadedCraft = faceIds.filter((faceId) => project?.craftLayers?.[faceId]?.url).length;
  return [
    "汪汪队包装生成 / WangWang Packaging Studio",
    "",
    `项目名称：${project?.name || "未命名包装"}`,
    `盒型：${project?.boxType || "foldingCarton"}`,
    `尺寸：${dimensions.length || "-"} x ${dimensions.width || "-"} x ${dimensions.height || "-"} mm`,
    `印刷面：${loadedPrint}/6`,
    `工艺 mask：${loadedCraft}/6`,
    `导出时间：${new Date().toLocaleString("zh-CN", { hour12: false })}`,
    "",
    "文件说明：",
    "- project.json：项目数据，请用本软件的“打开项目文件夹”功能打开。",
    "- preview.png：当前项目预览图，可直接发给客户查看。",
    "- assets/print：六面印刷图素材。",
    "- assets/craft：工艺 mask 素材。",
    "",
    "建议：",
    "- 需要继续修改时，请在本软件中使用“打开项目文件夹”打开整个文件夹。",
    "- 需要给客户看图时，优先发送 preview.png 或导出的 PNG 效果图。",
    "- 需要 3D 展示时，请导出 GLB，并使用 Windows 3D Viewer、Blender 或在线 glTF Viewer 打开。",
    "",
  ].join("\r\n");
}

async function writeLayerAssets(project, folderPath, groupKey, folderName) {
  const nextLayers = {};
  const assetsDir = path.join(folderPath, "assets", folderName);
  await fs.mkdir(assetsDir, { recursive: true });

  for (const faceId of faceIds) {
    const layer = project?.[groupKey]?.[faceId] || null;
    if (!layer?.url) {
      nextLayers[faceId] = null;
      continue;
    }

    if (!String(layer.url).startsWith("data:")) {
      nextLayers[faceId] = layer;
      continue;
    }

    const ext = extensionFromDataUrl(layer.url);
    const fileName = `${faceId}.${ext}`;
    await fs.writeFile(path.join(assetsDir, fileName), dataUrlToBuffer(layer.url));
    nextLayers[faceId] = {
      ...layer,
      sourceName: layer.name,
      name: layer.name || fileName,
      url: path.posix.join("assets", folderName, fileName),
    };
  }

  return nextLayers;
}

async function writePreviewImage(project, folderPath) {
  if (!project?.previewPng) return null;
  const filePath = path.join(folderPath, "preview.png");
  await fs.writeFile(filePath, dataUrlToBuffer(project.previewPng));
  return "preview.png";
}

async function hydrateLayerUrls(layers = {}, folderPath, embedAssets = false) {
  const nextLayers = {};
  const missingAssets = [];
  for (const faceId of faceIds) {
    const layer = layers[faceId] || null;
    if (!layer?.url || /^(data:|file:|https?:)/.test(layer.url) ||
      (embedAssets && !/^(?:\.\/)?assets[\\/](print|craft)[\\/]/i.test(layer.url))) {
      nextLayers[faceId] = layer;
      continue;
    }
    const assetPath = path.resolve(folderPath, layer.url);
    let embedded;
    try {
      if (embedAssets) {
        const inside = path.relative(await fs.realpath(folderPath), await fs.realpath(assetPath));
        if (inside === ".." || inside.startsWith(".." + path.sep) || path.isAbsolute(inside)) {
          throw new Error("invalid asset path");
        }
        const bytes = await fs.readFile(assetPath);
        const extension = path.extname(assetPath).toLowerCase();
        const mime = ({".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".svg":"image/svg+xml", ".png":"image/png",
          ".webp":"image/webp", ".gif":"image/gif", ".bmp":"image/bmp", ".avif":"image/avif"})[extension] || "application/octet-stream";
        embedded = "data:" + mime + ";base64," + bytes.toString("base64");
      } else await fs.access(assetPath);
    } catch {
      if (embedAssets) throw new Error("找不到项目素材：" + layer.url + "。请把项目 JSON 与完整 assets 文件夹放在一起。");
      missingAssets.push(layer.url);
    }
    nextLayers[faceId] = {
      ...layer,
      url: embedded || pathToFileURL(assetPath).toString(),
    };
  }
  return { layers: nextLayers, missingAssets };
}

function createMainWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1180,
    minHeight: 760,
    title: "汪汪队包装生成",
    icon: path.join(__dirname, "..", "build", "icon.ico"),
    frame: false,
    backgroundColor: "#17191d",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  window.removeMenu();
  window.__forceClosing = false;

  const notifyMaximized = () => {
    if (!window.isDestroyed()) {
      window.webContents.send("window:maximized-change", window.isMaximized());
    }
  };
  window.on("maximize", notifyMaximized);
  window.on("unmaximize", notifyMaximized);

  // Electron silently cancels window.close() when renderer's beforeunload calls
  // preventDefault() unless will-prevent-unload handles it explicitly.
  window.webContents.on("will-prevent-unload", (event) => {
    if (window.__forceClosing || isSmokeTest) {
      event.preventDefault();
      return;
    }
    const choice = dialog.showMessageBoxSync(window, {
      type: "question",
      buttons: ["保存并退出", "不保存直接退出", "取消"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      title: "确认退出",
      message: "当前项目有未保存的修改",
      detail: "请选择保存当前项目后再退出，或直接放弃未保存的修改。",
    });
    if (choice === 0 || choice === 1) {
      window.webContents.send("window:save-and-close", choice === 1 ? "discard" : "save");
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  if (isSmokeTest) {
    let smokeFinished = false;
    let smokeStage = "waiting for page load";
    const finishSmoke = (exitCode) => {
      if (smokeFinished) return;
      smokeFinished = true;
      clearTimeout(smokeFallback);
      app.exit(exitCode);
    };
    const smokeFallback = setTimeout(() => {
      console.error(`Desktop smoke timed out during ${smokeStage}`);
      finishSmoke(1);
    }, 15_000);

    window.webContents.once("did-finish-load", async () => {
      try {
        smokeStage = "checking desktop API";
        const hasDesktopApi = await window.webContents.executeJavaScript(
          "Boolean(window.packagingStudioDesktop && window.packagingStudioDesktop.saveProjectFile && window.packagingStudioDesktop.openProjectFile && window.packagingStudioDesktop.saveProjectFolder && window.packagingStudioDesktop.openProjectFolder && window.packagingStudioDesktop.readRecovery && window.packagingStudioDesktop.writeRecovery && window.packagingStudioDesktop.clearRecovery && window.packagingStudioDesktop.projectLibrary && window.packagingStudioDesktop.projectLibrary.list && window.packagingStudioDesktop.projectLibrary.readThumbnail && window.packagingStudioDesktop.projectLibrary.read && window.packagingStudioDesktop.projectLibrary.save && window.packagingStudioDesktop.projectLibrary.duplicate && window.packagingStudioDesktop.projectLibrary.rename && window.packagingStudioDesktop.projectLibrary.trash && window.packagingStudioDesktop.projectLibrary.listTrash && window.packagingStudioDesktop.projectLibrary.restoreTrash && window.packagingStudioDesktop.projectLibrary.deleteForever && window.packagingStudioDesktop.projectLibrary.listVersions && window.packagingStudioDesktop.projectLibrary.readVersion && window.packagingStudioDesktop.projectLibrary.updateVersion && window.packagingStudioDesktop.projectLibrary.deleteVersion && window.packagingStudioDesktop.projectLibrary.restoreVersion)",
        );
        finishSmoke(hasDesktopApi ? 0 : 1);
      } catch (error) {
        console.error("Desktop smoke API check failed", error);
        finishSmoke(1);
      }
    });
  }

  if (isDev) {
    window.loadURL(process.env.VITE_DEV_SERVER_URL);
    if (!isSmokeTest) {
      window.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    const indexPath = path.join(__dirname, "..", "dist", "index.html");
    window.loadURL(pathToFileURL(indexPath).toString());
  }
}

registerProjectLibraryHandler("project-library:list", (library) => library.listProjects());
registerProjectLibraryHandler("project-library:read-thumbnail", (library, projectId) => library.readThumbnail(projectId));
registerProjectLibraryHandler("project-library:read", (library, projectId) => library.readProject(projectId));
registerProjectLibraryHandler("project-library:save", (library, payload) => library.saveProject(payload));
registerProjectLibraryHandler("project-library:duplicate", (library, projectId, options) => library.duplicateProject(projectId, options));
registerProjectLibraryHandler("project-library:rename", (library, projectId, name) => library.renameProject(projectId, name));
registerProjectLibraryHandler("project-library:trash", (library, projectId) => library.trashProject(projectId));
registerProjectLibraryHandler("project-library:list-trash", (library) => library.listTrash());
registerProjectLibraryHandler("project-library:restore-trash", (library, projectId) => library.restoreTrash(projectId));
registerProjectLibraryHandler("project-library:delete-forever", (library, projectId) => library.deleteForever(projectId));
registerProjectLibraryHandler("project-library:list-versions", (library, projectId) => library.listVersions(projectId));
registerProjectLibraryHandler("project-library:read-version", (library, projectId, versionId) => library.readVersion(projectId, versionId));
registerProjectLibraryHandler("project-library:update-version", (library, projectId, versionId, updates) => library.updateVersion(projectId, versionId, updates));
registerProjectLibraryHandler("project-library:delete-version", (library, projectId, versionId) => library.deleteVersion(projectId, versionId));
registerProjectLibraryHandler("project-library:restore-version", (library, projectId, versionId, options) => library.restoreVersion(projectId, versionId, options));

ipcMain.handle("print:outline-pdf", (_event, bytes) => outlinePdf(bytes));

ipcMain.handle("project:save-file", async (_event, project) => {
  const defaultName = `${safeFileName(project?.project?.name || project?.name)}.json`;
  const result = await dialog.showSaveDialog({
    title: "保存包装项目",
    defaultPath: defaultName,
    filters: [{ name: "包装项目文件 (JSON)", extensions: ["json"] }],
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  await fs.writeFile(result.filePath, JSON.stringify(project, null, 2), "utf8");
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle("project:save-folder", async (_event, project) => {
  const result = await dialog.showOpenDialog({
    title: "选择项目保存文件夹",
    defaultPath: path.join(app.getPath("documents"), safeFileName(project?.name)),
    properties: ["openDirectory", "createDirectory", "promptToCreate"],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const folderPath = result.filePaths[0];
  try {
    await fs.mkdir(folderPath, { recursive: true });
    const folderProject = {
      ...project,
      fileFormat: "packaging-studio-project-folder",
      fileFormatVersion: 1,
      savedAt: new Date().toISOString(),
      textures: await writeLayerAssets(project, folderPath, "textures", "print"),
      craftLayers: await writeLayerAssets(project, folderPath, "craftLayers", "craft"),
    };
    const previewPath = await writePreviewImage(project, folderPath);
    delete folderProject.previewPng;
    if (previewPath) folderProject.previewPath = previewPath;
    await fs.writeFile(path.join(folderPath, "project.json"), JSON.stringify(folderProject, null, 2), "utf8");
    await fs.writeFile(path.join(folderPath, "README.txt"), createProjectReadme(folderProject), "utf8");
    return { canceled: false, folderPath, previewPath: previewPath ? path.join(folderPath, previewPath) : null };
  } catch (error) {
    return { canceled: false, folderPath, error: error.message };
  }
});

ipcMain.handle("project:open-file", async () => {
  const result = await dialog.showOpenDialog({
    title: "打开包装项目",
    properties: ["openFile"],
    filters: [
      { name: "可编辑源文件 ZIP 或项目 JSON", extensions: ["zip", "json"] },
      { name: "源文件 ZIP", extensions: ["zip"] },
      { name: "项目 JSON", extensions: ["json"] },
    ],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const filePath = result.filePaths[0];
  try {
    const readerPath = app.isPackaged ? "../dist/project-reader.js" : "../src/utils/open-project-file.js";
    const { readEditableProjectFile } = await import(pathToFileURL(path.join(__dirname, readerPath)).href);
    const blob = await fsSync.openAsBlob(filePath);
    const folder = path.dirname(filePath);
    const project = await readEditableProjectFile(blob, filePath, {
      resolveFolderAssets: async data => ({
        ...data,
        textures: (await hydrateLayerUrls(data.textures, folder, true)).layers,
        craftLayers: (await hydrateLayerUrls(data.craftLayers, folder, true)).layers,
      }),
    });
    return { canceled: false, filePath, project };
  } catch (error) {
    return { canceled: false, filePath, error: error.message };
  }
});

ipcMain.handle("project:open-folder", async () => {
  const result = await dialog.showOpenDialog({
    title: "打开包装项目文件夹",
    properties: ["openDirectory"],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const folderPath = result.filePaths[0];
  try {
    const raw = await fs.readFile(path.join(folderPath, "project.json"), "utf8");
    const project = JSON.parse(raw);
    const textures = await hydrateLayerUrls(project.textures, folderPath);
    const craftLayers = await hydrateLayerUrls(project.craftLayers, folderPath);
    return {
      canceled: false,
      folderPath,
      missingAssets: [...textures.missingAssets, ...craftLayers.missingAssets],
      project: {
        ...project,
        textures: textures.layers,
        craftLayers: craftLayers.layers,
      },
    };
  } catch (error) {
    return { canceled: false, folderPath, error: error.message };
  }
});

ipcMain.handle("project:recovery-read", async () => {
  try {
    return JSON.parse(await fs.readFile(recoveryPath(), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    return { error: error.message };
  }
});

ipcMain.handle("project:recovery-write", async (_event, record) => {
  const target = recoveryPath();
  const temporary = `${target}.tmp`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(temporary, JSON.stringify(record, null, 2), "utf8");
  await fs.rename(temporary, target);
  return { ok: true, savedAt: record?.savedAt };
});

ipcMain.handle("project:recovery-clear", async () => {
  try {
    await fs.unlink(recoveryPath());
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return { ok: true };
});

ipcMain.handle("system:open-path", async (_event, targetPath) => {
  if (!targetPath) return { ok: false, error: "Missing path" };
  const error = await shell.openPath(targetPath);
  return error ? { ok: false, error } : { ok: true };
});

ipcMain.handle("system:open-downloads-folder", async () => {
  const targetPath = app.getPath("downloads");
  const error = await shell.openPath(targetPath);
  return error ? { ok: false, targetPath, error } : { ok: true, targetPath };
});

ipcMain.handle("system:get-downloads-folder", async () => ({
  ok: true,
  targetPath: app.getPath("downloads"),
}));

ipcMain.handle("window:minimize", (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize();
  return { ok: true };
});

ipcMain.handle("window:toggle-maximize", (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window) return { ok: false };
  if (window.isMaximized()) {
    window.unmaximize();
    return { ok: true, maximized: false };
  }
  window.maximize();
  return { ok: true, maximized: true };
});

ipcMain.handle("window:is-maximized", (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  return Boolean(window && window.isMaximized());
});

ipcMain.handle("window:close", (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isDestroyed()) return { ok: false };
  window.close();
  return { ok: true };
});

ipcMain.handle("window:force-close", (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isDestroyed()) return { ok: false };
  window.__forceClosing = true;
  window.close();
  return { ok: true };
});

ipcMain.handle("ai:get-settings", async () => readAiSettings({ masked: true }));

ipcMain.handle("ai:save-settings", async (_event, settings) => saveAiSettings(settings));

ipcMain.handle("ai:clear-settings", async () => clearAiSettings());

ipcMain.handle("ai:test-connection", async (_event, provider) => {
  const settings = await readAiSettings({ masked: false });
  try {
    return aiProviders.testConnection({ settings, provider });
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle("ai:optimize-prompt", async (_event, input) => {
  const settings = await readAiSettings({ masked: false });
  try {
    return aiProviders.optimizePrompt({ settings, input });
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle("ai:generate-image", async (_event, payload) => {
  const settings = await readAiSettings({ masked: false });
  const taskId = payload?.taskId || crypto.randomUUID();
  const controller = new AbortController();
  aiAbortControllers.set(taskId, controller);
  try {
    return await aiProviders.generateImage({ settings, prompt: payload?.prompt || "", signal: controller.signal });
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    aiAbortControllers.delete(taskId);
  }
});

ipcMain.handle("ai:run-packaging-assistant", async (_event, payload) => {
  const settings = await readAiSettings({ masked: false });
  const taskId = payload?.taskId || crypto.randomUUID();
  const controller = new AbortController();
  aiAbortControllers.set(taskId, controller);
  try {
    return await aiProviders.runPackagingAssistant({ settings, task: payload?.task, brief: payload?.brief || "", signal: controller.signal });
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    aiAbortControllers.delete(taskId);
  }
});

ipcMain.handle("ai:cancel-task", async (_event, taskId) => {
  const controller = aiAbortControllers.get(taskId);
  if (!controller) return { ok: false, error: "任务已结束或不存在" };
  controller.abort();
  return { ok: true };
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });

  app.whenReady().then(() => {
    createMainWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
