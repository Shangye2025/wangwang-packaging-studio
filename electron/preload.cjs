const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("packagingStudioDesktop", {
  prepareExportDownload: name => ipcRenderer.invoke("export:prepare-download", name),
  awaitExportDownload: id => ipcRenderer.invoke("export:await-download", id),
  enableExportLog: value => ipcRenderer.invoke("export:diagnostics-enable", value),
  appendExportLog: entry => ipcRenderer.invoke("export:diagnostics-append", entry),
  showExportLog: () => ipcRenderer.invoke("export:diagnostics-show"),
  outlinePdf: (bytes) => ipcRenderer.invoke("print:outline-pdf", bytes),
  getPressEngineStatus: () => ipcRenderer.invoke("print:engine-status"),
  saveProjectFile: (project) => ipcRenderer.invoke("project:save-file", project),
  openProjectFile: () => ipcRenderer.invoke("project:open-file"),
  saveProjectFolder: (project) => ipcRenderer.invoke("project:save-folder", project),
  openProjectFolder: () => ipcRenderer.invoke("project:open-folder"),
  readBundledSample: name => ipcRenderer.invoke("project:sample", name),
  relinkProjectAssets: names => ipcRenderer.invoke("project:relink", names),
  readRecovery: tabId => ipcRenderer.invoke("project:recovery-read", tabId),
  writeRecovery: (record, tabId) => ipcRenderer.invoke("project:recovery-write", record, tabId),
  clearRecovery: tabId => ipcRenderer.invoke("project:recovery-clear", tabId),
  listTabRecoveries: () => ipcRenderer.invoke("project:recovery-list"),
  projectLibrary: {
    list: () => ipcRenderer.invoke("project-library:list"),
    readThumbnail: (projectId) => ipcRenderer.invoke("project-library:read-thumbnail", projectId),
    read: (projectId) => ipcRenderer.invoke("project-library:read", projectId),
    save: (payload) => ipcRenderer.invoke("project-library:save", payload),
    duplicate: (projectId, options) => ipcRenderer.invoke("project-library:duplicate", projectId, options),
    rename: (projectId, name) => ipcRenderer.invoke("project-library:rename", projectId, name),
    trash: (projectId) => ipcRenderer.invoke("project-library:trash", projectId),
    listTrash: () => ipcRenderer.invoke("project-library:list-trash"),
    restoreTrash: (projectId) => ipcRenderer.invoke("project-library:restore-trash", projectId),
    deleteForever: (projectId) => ipcRenderer.invoke("project-library:delete-forever", projectId),
    listVersions: (projectId) => ipcRenderer.invoke("project-library:list-versions", projectId),
    readVersion: (projectId, versionId) => ipcRenderer.invoke("project-library:read-version", projectId, versionId),
    updateVersion: (projectId, versionId, updates) => ipcRenderer.invoke("project-library:update-version", projectId, versionId, updates),
    deleteVersion: (projectId, versionId) => ipcRenderer.invoke("project-library:delete-version", projectId, versionId),
    restoreVersion: (projectId, versionId, options) => ipcRenderer.invoke("project-library:restore-version", projectId, versionId, options),
  },
  openPath: (targetPath) => ipcRenderer.invoke("system:open-path", targetPath),
  openDownloadsFolder: () => ipcRenderer.invoke("system:open-downloads-folder"),
  getDownloadsFolder: () => ipcRenderer.invoke("system:get-downloads-folder"),
  getAiSettings: () => ipcRenderer.invoke("ai:get-settings"),
  saveAiSettings: (settings) => ipcRenderer.invoke("ai:save-settings", settings),
  clearAiSettings: () => ipcRenderer.invoke("ai:clear-settings"),
  testAiConnection: (provider) => ipcRenderer.invoke("ai:test-connection", provider),
  optimizeAiPrompt: (input) => ipcRenderer.invoke("ai:optimize-prompt", input),
  generateAiImage: (payload) => ipcRenderer.invoke("ai:generate-image", payload),
  runPackagingAssistant: (payload) => ipcRenderer.invoke("ai:run-packaging-assistant", payload),
  cancelAiTask: (taskId) => ipcRenderer.invoke("ai:cancel-task", taskId),
  minimizeWindow: () => ipcRenderer.invoke("window:minimize"),
  toggleMaximizeWindow: () => ipcRenderer.invoke("window:toggle-maximize"),
  isWindowMaximized: () => ipcRenderer.invoke("window:is-maximized"),
  closeWindow: () => ipcRenderer.invoke("window:close"),
  forceCloseWindow: () => ipcRenderer.invoke("window:force-close"),
  onWindowMaximizedChange: (listener) => {
    const wrapped = (_event, maximized) => listener(Boolean(maximized));
    ipcRenderer.on("window:maximized-change", wrapped);
    return () => ipcRenderer.removeListener("window:maximized-change", wrapped);
  },
  onSaveAndCloseRequest: (listener) => {
    const wrapped = (_event, action) => listener(action);
    ipcRenderer.on("window:save-and-close", wrapped);
    return () => ipcRenderer.removeListener("window:save-and-close", wrapped);
  },
});
