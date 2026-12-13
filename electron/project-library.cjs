const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const PROJECTS_DIRECTORY = "projects";
const TRASH_DIRECTORY = "trash";
const INDEX_FILE = "index.json";
const TRASH_INDEX_FILE = "trash-index.json";
const TRANSIENT_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const RENAME_RETRY_DELAYS_MS = [12, 24, 48];
const ID_GENERATION_ATTEMPTS = 5;
const DATA_IMAGE_PATTERN = /^data:([\w.+-]+\/[\w.+-]+);base64,([a-zA-Z0-9+/]+={0,2})$/i;
const OWNED_IMAGE_PATTERN = /^assets\/([a-f0-9]{64}\.(png|jpg|webp|svg|pdf|tif|psd|gif|bmp|avif|bin))$/i;
const MIME_EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg",
  "application/pdf": "pdf", "image/tiff": "tif", "image/vnd.adobe.photoshop": "psd",
  "image/gif": "gif", "image/bmp": "bmp", "image/avif": "avif", "application/octet-stream": "bin" };
const EXTENSION_MIMES = Object.fromEntries(Object.entries(MIME_EXTENSIONS).map(([mime, ext]) => [ext, mime]));
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function createProjectLibrary({ rootPath, now = () => Date.now(), createId = () => crypto.randomUUID() }) {
  if (typeof rootPath !== "string" || !rootPath.trim()) throw new TypeError("rootPath is required");
  const root = path.resolve(rootPath);
  const domainPromise = import(pathToFileURL(path.join(__dirname, "..", "src", "domain", "project-library.js")).href);

  function assertId(value, label = "project") {
    if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new Error(`Invalid ${label} ID`);
    return value;
  }

  function rawPath(...segments) {
    const resolved = path.resolve(root, ...segments);
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error("Path escapes project library root");
    return resolved;
  }

  function timestamp() {
    const value = typeof now === "function" ? now() : now;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  }

  async function domain() {
    return domainPromise;
  }

  async function lstatOrNull(filePath) {
    try {
      return await fs.lstat(filePath);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  function isWithin(parent, child) {
    return child === parent || child.startsWith(`${parent}${path.sep}`);
  }

  async function assertSafeExistingPath(filePath) {
    const relative = path.relative(root, filePath);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Path escapes project library root");
    const rootStats = await lstatOrNull(root);
    if (!rootStats) return;
    if (rootStats.isSymbolicLink()) throw new Error("Project library root cannot be a symbolic link");
    const rootReal = await fs.realpath(root);
    let current = root;
    for (const segment of relative ? relative.split(path.sep) : []) {
      current = path.join(current, segment);
      const stats = await lstatOrNull(current);
      if (!stats) break;
      if (stats.isSymbolicLink()) throw new Error(`Symbolic link escape rejected: ${current}`);
      const currentReal = await fs.realpath(current);
      if (!isWithin(rootReal, currentReal)) throw new Error(`Path escapes project library root: ${current}`);
    }
  }

  async function checkedPath(...segments) {
    const filePath = rawPath(...segments);
    await assertSafeExistingPath(filePath);
    return filePath;
  }

  async function assertSafeTree(directory) {
    const stats = await lstatOrNull(directory);
    if (!stats) return;
    await assertSafeExistingPath(directory);
    if (stats.isSymbolicLink()) throw new Error(`Symbolic link escape rejected: ${directory}`);
    if (!stats.isDirectory()) return;
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const child = path.join(directory, entry.name);
      const childStats = await fs.lstat(child);
      if (childStats.isSymbolicLink()) throw new Error(`Symbolic link escape rejected: ${child}`);
      if (childStats.isDirectory()) await assertSafeTree(child);
    }
  }

  async function safeRemove(directory) {
    await assertSafeTree(directory);
    await fs.rm(directory, { recursive: true, force: true });
  }

  async function sleep(milliseconds) {
    await new Promise((resolve) => setTimeout(resolve, milliseconds));
  }

  async function safeRename(source, destination) {
    await assertSafeExistingPath(source);
    await assertSafeExistingPath(destination);
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await fs.rename(source, destination);
      } catch (error) {
        if (!TRANSIENT_RENAME_CODES.has(error?.code) || attempt >= RENAME_RETRY_DELAYS_MS.length) throw error;
        await sleep(RENAME_RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  async function exists(filePath) {
    return Boolean(await lstatOrNull(filePath));
  }

  async function ensureLayout() {
    const rootStats = await lstatOrNull(root);
    if (rootStats?.isSymbolicLink()) throw new Error("Project library root cannot be a symbolic link");
    await fs.mkdir(root, { recursive: true });
    await assertSafeExistingPath(root);
    for (const directory of [PROJECTS_DIRECTORY, TRASH_DIRECTORY]) {
      const directoryPath = await checkedPath(directory);
      await fs.mkdir(directoryPath, { recursive: true });
      await assertSafeExistingPath(directoryPath);
    }
    for (const fileName of [INDEX_FILE, TRASH_INDEX_FILE]) {
      const indexPath = await checkedPath(fileName);
      if (!await exists(indexPath)) await atomicJson(indexPath, []);
    }
  }

  async function atomicJson(filePath, value) {
    const { sanitizeLibraryRecord } = await domain();
    await assertSafeExistingPath(filePath);
    const temporaryPath = `${filePath}.tmp-${crypto.randomUUID()}`;
    try {
      await fs.writeFile(temporaryPath, `${JSON.stringify(sanitizeLibraryRecord(value), null, 2)}\n`, "utf8");
      await assertSafeExistingPath(filePath);
      await safeRename(temporaryPath, filePath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async function readJson(filePath, fallback) {
    await assertSafeExistingPath(filePath);
    try {
      return JSON.parse(await fs.readFile(filePath, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT" && fallback !== undefined) return fallback;
      throw error;
    }
  }

  async function readIndex(fileName) {
    const records = await readJson(await checkedPath(fileName), []);
    if (!Array.isArray(records)) throw new Error(`${fileName} is not a valid index`);
    return records;
  }

  async function writeIndexes(projects, trash) {
    await atomicJson(await checkedPath(INDEX_FILE), projects);
    await atomicJson(await checkedPath(TRASH_INDEX_FILE), trash);
  }

  async function projectDirectory(projectId, location = PROJECTS_DIRECTORY) {
    return checkedPath(location, assertId(projectId));
  }

  async function readProjectFiles(projectId, location = PROJECTS_DIRECTORY) {
    const directory = await projectDirectory(projectId, location);
    try {
      const [project, metadata] = await Promise.all([
        readJson(path.join(directory, "project.json")),
        readJson(path.join(directory, "metadata.json")),
      ]);
      return { project, metadata, directory };
    } catch (error) {
      if (error.code === "ENOENT") throw new Error(`Project not found: ${projectId}`);
      throw error;
    }
  }

  async function directorySize(directory) {
    await assertSafeTree(directory);
    const entries = await fs.readdir(directory, { withFileTypes: true });
    let size = 0;
    for (const entry of entries) {
      const item = path.join(directory, entry.name);
      if (entry.isDirectory()) size += await directorySize(item);
      else if (entry.isFile()) size += (await fs.stat(item)).size;
    }
    return size;
  }

  function canonicalValue(value) {
    if (Array.isArray(value)) return value.map(canonicalValue);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]));
  }

  function stableProject(value) {
    const copy = structuredClone(value || {});
    for (const key of ["id", "createdAt", "updatedAt", "lastSavedAt", "sizeBytes", "thumbnailPath", "trashedAt"]) delete copy[key];
    return copy;
  }

  function contentChanged(before, after) {
    return JSON.stringify(canonicalValue(stableProject(before))) !== JSON.stringify(canonicalValue(stableProject(after)));
  }

  function generatedId(label) {
    const value = typeof createId === "function" ? createId() : createId;
    return assertId(String(value), label);
  }

  async function newProjectId() {
    for (let attempt = 0; attempt < ID_GENERATION_ATTEMPTS; attempt += 1) {
      const projectId = generatedId("project");
      if (!await exists(await projectDirectory(projectId)) && !await exists(await projectDirectory(projectId, TRASH_DIRECTORY))) return projectId;
    }
    throw new Error(`Unable to generate a unique project ID after ${ID_GENERATION_ATTEMPTS} attempts`);
  }

  async function newVersionId(directory) {
    for (let attempt = 0; attempt < ID_GENERATION_ATTEMPTS; attempt += 1) {
      const versionId = generatedId("version");
      if (!await exists(path.join(directory, "versions", versionId))) return versionId;
    }
    throw new Error(`Unable to generate a unique version ID after ${ID_GENERATION_ATTEMPTS} attempts`);
  }

  async function writeThumbnail(directory, thumbnailDataUrl) {
    if (typeof thumbnailDataUrl !== "string") return false;
    const match = /^data:image\/png;base64,([a-zA-Z0-9+/]+={0,2})$/.exec(thumbnailDataUrl.trim());
    if (!match || match[1].length % 4 === 1) return false;
    const buffer = Buffer.from(match[1], "base64");
    if (!buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return false;
    try {
      await fs.writeFile(path.join(directory, "thumbnail.png"), buffer);
      return true;
    } catch {
      return false;
    }
  }

  async function readThumbnail(projectId) {
    projectId = assertId(projectId);
    for (const location of [PROJECTS_DIRECTORY, TRASH_DIRECTORY]) {
      const directory = await projectDirectory(projectId, location);
      const filePath = path.join(directory, "thumbnail.png");
      await assertSafeExistingPath(filePath);
      const stats = await lstatOrNull(filePath);
      if (!stats) continue;
      if (!stats.isFile() || stats.size > MAX_THUMBNAIL_BYTES) return null;
      const buffer = await fs.readFile(filePath);
      if (!buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return null;
      return { dataUrl: `data:image/png;base64,${buffer.toString("base64")}`, byteLength: buffer.length };
    }
    return null;
  }

  async function materializeDataUrlAssets(value, directory, pending = new Map()) {
    if (Array.isArray(value)) return Promise.all(value.map((child) => materializeDataUrlAssets(child, directory, pending)));
    if (value && typeof value === "object") {
      const entries = await Promise.all(Object.entries(value).map(async ([key, child]) => [key, await materializeDataUrlAssets(child, directory, pending)]));
      return Object.fromEntries(entries);
    }
    if (typeof value !== "string") return value;
    if (!value.startsWith("data:")) return value;
    if (!pending.has(value)) pending.set(value, storeAsset(value,directory));
    return pending.get(value);
  }

  async function storeAsset(value, directory) {
    const match = DATA_IMAGE_PATTERN.exec(value.trim());
    if (!match || match[2].length % 4 === 1) return value;
    const mime = match[1].toLowerCase();
    const extension = MIME_EXTENSIONS[mime];
    if (!extension) return value;
    const buffer = Buffer.from(match[2], "base64");
    const fileName = `${crypto.createHash("sha256").update(buffer).digest("hex")}.${extension}`;
    const assetDirectory = path.join(directory, "assets");
    const assetPath = path.join(assetDirectory, fileName);
    await fs.mkdir(assetDirectory, { recursive: true });
    if (!await exists(assetPath)) await fs.writeFile(assetPath, buffer);
    return `assets/${fileName}`;
  }

  async function hydrateAssetReferences(value, directory, pending = new Map()) {
    if (Array.isArray(value)) return Promise.all(value.map((child) => hydrateAssetReferences(child, directory, pending)));
    if (value && typeof value === "object") {
      const entries = await Promise.all(Object.entries(value).map(async ([key, child]) => [key, await hydrateAssetReferences(child, directory, pending)]));
      return Object.fromEntries(entries);
    }
    if (typeof value !== "string") return value;
    const match = OWNED_IMAGE_PATTERN.exec(value);
    if (!match) return value;
    if (!pending.has(value)) pending.set(value, readAsset(value, match, directory));
    return pending.get(value);
  }

  async function readAsset(value, match, directory) {
    const filePath = path.join(directory, "assets", match[1]);
    if (!await ownedAssetExists(directory, filePath)) return value;
    const extension = path.extname(match[1]).slice(1).toLowerCase();
    const mime = EXTENSION_MIMES[extension];
    if (!mime) return value;
    return `data:${mime};base64,${(await fs.readFile(filePath)).toString("base64")}`;
  }

  async function versionsInDirectory(directory) {
    const versionRoot = path.join(directory, "versions");
    await assertSafeExistingPath(versionRoot);
    const entries = await fs.readdir(versionRoot, { withFileTypes: true }).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const records = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue;
      const versionDirectory = path.join(versionRoot, entry.name);
      try {
        await assertSafeTree(versionDirectory);
        const metadata = await readJson(path.join(versionDirectory, "metadata.json"));
        if (metadata && metadata.id === entry.name) records.push(metadata);
      } catch (error) {
        if (/Symbolic link escape|Path escapes/.test(error.message)) throw error;
      }
    }
    return records;
  }

  async function applyRetentionInDirectory(directory) {
    const helpers = await domain();
    const versions = await versionsInDirectory(directory);
    const retained = helpers.applyVersionRetention(versions);
    const keep = new Set(retained.map((version) => version.id));
    for (const version of versions) {
      if (!keep.has(version.id)) await safeRemove(path.join(directory, "versions", version.id));
    }
    return retained;
  }

  async function createVersionInDirectory(projectId, directory, project, before, options) {
    const helpers = await domain();
    const versionId = await newVersionId(directory);
    const versionDirectory = path.join(directory, "versions", versionId);
    const metadata = helpers.createVersionMetadata(project, {
      id: versionId,
      projectId,
      now,
      source: options.source || "manual",
      name: options.name,
      note: options.note,
      pinned: Boolean(options.pinned),
      before,
    });
    await fs.mkdir(versionDirectory, { recursive: true });
    await atomicJson(path.join(versionDirectory, "project.json"), project);
    await atomicJson(path.join(versionDirectory, "metadata.json"), metadata);
    const thumbnail = path.join(directory, "thumbnail.png");
    if (await exists(thumbnail)) await fs.copyFile(thumbnail, path.join(versionDirectory, "thumbnail.png"));
    return metadata;
  }

  async function writeMetadata(directory, projectId, project, existingMetadata = {}, options = {}) {
    const helpers = await domain();
    const clearTrashedAt = options.trashedAt === null;
    const metadata = helpers.createLibraryMetadata(
      clearTrashedAt ? { ...project, trashedAt: null } : project,
      {
        id: projectId,
        now,
        createdAt: existingMetadata.createdAt || project.createdAt,
        updatedAt: options.updatedAt || timestamp(),
        lastSavedAt: options.lastSavedAt || timestamp(),
        thumbnailPath: options.thumbnailPath || null,
        trashedAt: clearTrashedAt ? undefined : options.trashedAt,
        sizeBytes: 0,
      },
    );
    if (clearTrashedAt) metadata.trashedAt = null;
    await atomicJson(path.join(directory, "metadata.json"), metadata);
    metadata.sizeBytes = await directorySize(directory);
    await atomicJson(path.join(directory, "metadata.json"), metadata);
    return metadata;
  }

  async function copyOwnedProjectFiles(sourceDirectory, destinationDirectory) {
    const assets = path.join(sourceDirectory, "assets");
    if (await exists(assets)) {
      await assertSafeTree(assets);
      await fs.cp(assets, path.join(destinationDirectory, "assets"), { recursive: true, force: true });
    }
    const thumbnail = path.join(sourceDirectory, "thumbnail.png");
    if (await exists(thumbnail)) {
      await assertSafeExistingPath(thumbnail);
      await fs.copyFile(thumbnail, path.join(destinationDirectory, "thumbnail.png"));
    }
  }

  async function cleanupStage(stageDirectory) {
    await safeRemove(stageDirectory).catch(() => {});
  }

  async function commitProject({ project, source, thumbnailDataUrl, versionName, versionNote, pinned, ownedSourceDirectory }) {
    const helpers = await domain();
    const projectId = project.id == null ? await newProjectId() : assertId(project.id);
    const liveDirectory = await projectDirectory(projectId);
    const trashedDirectory = await projectDirectory(projectId, TRASH_DIRECTORY);
    if (await exists(trashedDirectory)) {
      throw new Error(`Project ${projectId} is in trash; restore it or delete it permanently before saving`);
    }
    let existing = null;
    try {
      existing = await readProjectFiles(projectId);
    } catch (error) {
      if (!/Project not found/.test(error.message)) throw error;
    }
    const stageDirectory = await checkedPath(PROJECTS_DIRECTORY, `.stage-${crypto.randomUUID()}`);
    const backupDirectory = await checkedPath(PROJECTS_DIRECTORY, `.replace-${crypto.randomUUID()}`);
    try {
      if (existing) {
        await assertSafeTree(liveDirectory);
        await fs.cp(liveDirectory, stageDirectory, { recursive: true, force: true });
      } else {
        await fs.mkdir(path.join(stageDirectory, "assets"), { recursive: true });
        await fs.mkdir(path.join(stageDirectory, "versions"), { recursive: true });
      }
      if (ownedSourceDirectory) await copyOwnedProjectFiles(ownedSourceDirectory, stageDirectory);
      await fs.mkdir(path.join(stageDirectory, "assets"), { recursive: true });
      await fs.mkdir(path.join(stageDirectory, "versions"), { recursive: true });
      const sanitized = JSON.parse(JSON.stringify(helpers.sanitizeLibraryRecord(project)));
      const materialized = await materializeDataUrlAssets(sanitized, stageDirectory);
      const current = {
        ...materialized,
        id: projectId,
        createdAt: existing?.project.createdAt || materialized.createdAt || timestamp(),
        updatedAt: timestamp(),
        lastSavedAt: timestamp(),
        trashedAt: null,
      };
      const changed = !existing || contentChanged(existing.project, current);
      await atomicJson(path.join(stageDirectory, "project.json"), current);
      await writeThumbnail(stageDirectory, thumbnailDataUrl);
      if (changed) await createVersionInDirectory(projectId, stageDirectory, current, existing?.project, {
        source,
        name: versionName,
        note: versionNote,
        pinned,
      });
      await applyRetentionInDirectory(stageDirectory);
      const metadata = await writeMetadata(stageDirectory, projectId, current, existing?.metadata, {
        updatedAt: current.updatedAt,
        lastSavedAt: current.lastSavedAt,
        trashedAt: null,
        thumbnailPath: await exists(path.join(stageDirectory, "thumbnail.png")) ? "thumbnail.png" : null,
      });
      if (existing) await safeRename(liveDirectory, backupDirectory);
      try {
        await safeRename(stageDirectory, liveDirectory);
      } catch (error) {
        if (existing && await exists(backupDirectory) && !await exists(liveDirectory)) await safeRename(backupDirectory, liveDirectory);
        throw error;
      }
      return {
        project: current,
        metadata,
        finalize: async () => {
          if (existing && await exists(backupDirectory)) await safeRemove(backupDirectory).catch(() => {});
        },
        rollback: async () => {
          if (existing) {
            if (await exists(liveDirectory)) await safeRemove(liveDirectory);
            if (await exists(backupDirectory)) await safeRename(backupDirectory, liveDirectory);
          } else if (await exists(liveDirectory)) {
            await safeRemove(liveDirectory);
          }
        },
      };
    } catch (error) {
      await cleanupStage(stageDirectory);
      throw error;
    }
  }

  async function scanLocation(location) {
    const base = await checkedPath(location);
    const entries = await fs.readdir(base, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue;
      try {
        const stored = await readProjectFiles(entry.name, location);
        if (stored.metadata?.id === entry.name) records.push(stored.metadata);
      } catch (error) {
        if (/Symbolic link escape|Path escapes/.test(error.message)) throw error;
      }
    }
    return records;
  }

  async function ownedAssetExists(directory, filePath) {
    if (!isWithin(directory, filePath)) return false;
    const relative = path.relative(directory, filePath);
    let current = directory;
    for (const segment of relative.split(path.sep)) {
      current = path.join(current, segment);
      const stats = await lstatOrNull(current);
      if (!stats || stats.isSymbolicLink()) return false;
    }
    return true;
  }

  async function collectMissingAssets(value, directory, key = "", missing = new Set()) {
    if (Array.isArray(value)) {
      for (const child of value) await collectMissingAssets(child, directory, key, missing);
    } else if (value && typeof value === "object") {
      for (const [childKey, child] of Object.entries(value)) await collectMissingAssets(child, directory, childKey, missing);
    } else if (typeof value === "string" && value && !/^data:|^https?:\/\//i.test(value) &&
        (OWNED_IMAGE_PATTERN.test(value) || /^(?:path|file|asset|url)$/i.test(key) || /(?:Path|File|Asset|Url|URL)$/.test(key))) {
      const filePath = value.startsWith("file://") ? new URL(value).pathname : path.resolve(directory, value);
      const present = isWithin(directory, filePath) ? await ownedAssetExists(directory, filePath) : false;
      if (!present) missing.add(value);
    }
    return [...missing].sort();
  }

  async function initialize() {
    await ensureLayout();
    const helpers = await domain();
    const projects = await scanLocation(PROJECTS_DIRECTORY);
    const activeIds = new Set(projects.map((project) => project.id));
    const trash = (await scanLocation(TRASH_DIRECTORY)).filter((record) => !activeIds.has(record.id));
    for (const project of projects) await applyRetentionInDirectory(await projectDirectory(project.id));
    const retainedTrash = [];
    for (const record of trash) {
      if (helpers.isTrashExpired(record, now)) await safeRemove(await projectDirectory(record.id, TRASH_DIRECTORY));
      else retainedTrash.push(record);
    }
    await writeIndexes(projects, retainedTrash);
    return { projects: await listProjects(), trash: await listTrash() };
  }

  async function listProjects() {
    await ensureLayout();
    return (await readIndex(INDEX_FILE)).filter((record) => record?.id && ID_PATTERN.test(record.id))
      .sort((left, right) => Date.parse(right.updatedAt || 0) - Date.parse(left.updatedAt || 0));
  }

  async function readProject(projectId) {
    const stored = await readProjectFiles(assertId(projectId));
    return {
      project: await hydrateAssetReferences(stored.project, stored.directory),
      metadata: stored.metadata,
      missingAssets: await collectMissingAssets(stored.project, stored.directory),
    };
  }

  async function saveProject({ project, source = "manual", thumbnailDataUrl = null, versionName = "", versionNote = "", pinned = false } = {}) {
    if (!project || typeof project !== "object" || Array.isArray(project)) throw new TypeError("project is required");
    await ensureLayout();
    const previousProjects = await readIndex(INDEX_FILE);
    const previousTrash = await readIndex(TRASH_INDEX_FILE);
    const saved = await commitProject({ project, source, thumbnailDataUrl, versionName, versionNote, pinned });
    try {
      await writeIndexes([...previousProjects.filter((record) => record?.id !== saved.project.id), saved.metadata], previousTrash.filter((record) => record?.id !== saved.project.id));
      await saved.finalize();
      return { project: saved.project, metadata: saved.metadata };
    } catch (error) {
      await saved.rollback().catch(() => {});
      await writeIndexes(previousProjects, previousTrash).catch(() => {});
      throw error;
    }
  }

  async function duplicateProject(projectId, { name } = {}) {
    const original = await readProjectFiles(assertId(projectId));
    await ensureLayout();
    const duplicateId = await newProjectId();
    const previousProjects = await readIndex(INDEX_FILE);
    const previousTrash = await readIndex(TRASH_INDEX_FILE);
    const saved = await commitProject({
      project: { ...original.project, id: duplicateId, name: name || `${original.project.name || ""} \u526f\u672c` },
      source: "duplicate",
      thumbnailDataUrl: null,
      versionName: "",
      versionNote: "",
      pinned: false,
      ownedSourceDirectory: original.directory,
    });
    try {
      await writeIndexes([...previousProjects.filter((record) => record?.id !== duplicateId), saved.metadata], previousTrash.filter((record) => record?.id !== duplicateId));
      await saved.finalize();
      return { project: saved.project, metadata: saved.metadata };
    } catch (error) {
      await saved.rollback().catch(() => {});
      await writeIndexes(previousProjects, previousTrash).catch(() => {});
      throw error;
    }
  }

  async function renameProject(projectId, name) {
    if (typeof name !== "string") throw new TypeError("name is required");
    const stored = await readProjectFiles(assertId(projectId));
    return saveProject({ project: { ...stored.project, name }, source: "manual" });
  }

  async function trashProject(projectId) {
    projectId = assertId(projectId);
    await ensureLayout();
    const stored = await readProjectFiles(projectId);
    const source = stored.directory;
    const destination = await projectDirectory(projectId, TRASH_DIRECTORY);
    if (await exists(destination)) throw new Error(`Project already in trash: ${projectId}`);
    const previousProjects = await readIndex(INDEX_FILE);
    const previousTrash = await readIndex(TRASH_INDEX_FILE);
    const trashedAt = timestamp();
    const trashedProject = { ...stored.project, trashedAt };
    try {
      await assertSafeTree(source);
      await safeRename(source, destination);
      await atomicJson(path.join(destination, "project.json"), trashedProject);
      const metadata = await writeMetadata(destination, projectId, trashedProject, stored.metadata, { trashedAt, thumbnailPath: stored.metadata.thumbnailPath });
      await writeIndexes(previousProjects.filter((record) => record?.id !== projectId), [...previousTrash.filter((record) => record?.id !== projectId), metadata]);
      return metadata;
    } catch (error) {
      if (await exists(destination) && !await exists(source)) {
        await atomicJson(path.join(destination, "project.json"), stored.project).catch(() => {});
        await atomicJson(path.join(destination, "metadata.json"), stored.metadata).catch(() => {});
        await safeRename(destination, source).catch(() => {});
      }
      await writeIndexes(previousProjects, previousTrash).catch(() => {});
      throw error;
    }
  }

  async function listTrash() {
    await ensureLayout();
    return (await readIndex(TRASH_INDEX_FILE)).filter((record) => record?.id && ID_PATTERN.test(record.id))
      .sort((left, right) => Date.parse(right.trashedAt || 0) - Date.parse(left.trashedAt || 0));
  }

  async function restoreTrash(projectId) {
    projectId = assertId(projectId);
    await ensureLayout();
    const stored = await readProjectFiles(projectId, TRASH_DIRECTORY);
    const source = stored.directory;
    const destination = await projectDirectory(projectId);
    if (await exists(destination)) throw new Error(`Project ID already exists: ${projectId}`);
    const previousProjects = await readIndex(INDEX_FILE);
    const previousTrash = await readIndex(TRASH_INDEX_FILE);
    const restoredProject = { ...stored.project, trashedAt: null };
    try {
      await assertSafeTree(source);
      await safeRename(source, destination);
      await atomicJson(path.join(destination, "project.json"), restoredProject);
      const metadata = await writeMetadata(destination, projectId, restoredProject, stored.metadata, { trashedAt: null, thumbnailPath: stored.metadata.thumbnailPath });
      await writeIndexes([...previousProjects.filter((record) => record?.id !== projectId), metadata], previousTrash.filter((record) => record?.id !== projectId));
      return { project: restoredProject, metadata };
    } catch (error) {
      if (await exists(destination) && !await exists(source)) {
        await atomicJson(path.join(destination, "project.json"), stored.project).catch(() => {});
        await atomicJson(path.join(destination, "metadata.json"), stored.metadata).catch(() => {});
        await safeRename(destination, source).catch(() => {});
      }
      await writeIndexes(previousProjects, previousTrash).catch(() => {});
      throw error;
    }
  }

  async function deleteForever(projectId) {
    projectId = assertId(projectId);
    await ensureLayout();
    const stored = await readProjectFiles(projectId, TRASH_DIRECTORY);
    await safeRemove(stored.directory);
    const projects = await readIndex(INDEX_FILE);
    const trash = await readIndex(TRASH_INDEX_FILE);
    await writeIndexes(projects, trash.filter((record) => record?.id !== projectId));
  }

  async function listVersions(projectId) {
    const directory = await projectDirectory(assertId(projectId));
    const helpers = await domain();
    return helpers.applyVersionRetention(await versionsInDirectory(directory));
  }

  async function readVersion(projectId, versionId) {
    const directory = await projectDirectory(assertId(projectId));
    versionId = assertId(versionId, "version");
    const versionDirectory = await checkedPath(PROJECTS_DIRECTORY, projectId, "versions", versionId);
    try {
      const [project, metadata] = await Promise.all([
        readJson(path.join(versionDirectory, "project.json")),
        readJson(path.join(versionDirectory, "metadata.json")),
      ]);
      return { project: await hydrateAssetReferences(project, directory), metadata };
    } catch (error) {
      if (error.code === "ENOENT") throw new Error(`Version not found: ${versionId}`);
      throw error;
    }
  }

  async function updateVersion(projectId, versionId, updates = {}) {
    projectId = assertId(projectId);
    versionId = assertId(versionId, "version");
    if (!updates || typeof updates !== "object" || Object.keys(updates).some((key) => !["name", "note", "pinned"].includes(key))) {
      throw new Error("Only name, note, and pinned may be updated");
    }
    const version = await readVersion(projectId, versionId);
    const metadata = { ...version.metadata };
    if ("name" in updates) metadata.name = String(updates.name);
    if ("note" in updates) metadata.note = String(updates.note);
    if ("pinned" in updates) metadata.pinned = Boolean(updates.pinned);
    await atomicJson(await checkedPath(PROJECTS_DIRECTORY, projectId, "versions", versionId, "metadata.json"), metadata);
    if ("pinned" in updates && !metadata.pinned) await applyRetentionInDirectory(await projectDirectory(projectId));
    return { project: version.project, metadata };
  }

  async function deleteVersion(projectId, versionId) {
    projectId = assertId(projectId);
    versionId = assertId(versionId, "version");
    const version = await readVersion(projectId, versionId);
    if (version.metadata.pinned) throw new Error("Pinned versions must be unpinned before deletion");
    await safeRemove(await checkedPath(PROJECTS_DIRECTORY, projectId, "versions", versionId));
  }

  async function restoreVersion(projectId, versionId, { asNew = false, name = "" } = {}) {
    projectId = assertId(projectId);
    const version = await readVersion(projectId, versionId);
    const saved = asNew
      ? await saveProject({ project: { ...version.project, id: await newProjectId(), name: name || version.project.name }, source: "restore-as-new" })
      : await saveProject({ project: { ...version.project, id: projectId, name: name || version.project.name }, source: "restore" });
    return readProject(saved.project.id);
  }

  async function rebuildIndex() {
    await ensureLayout();
    const indexPath = await checkedPath(INDEX_FILE);
    let corrupt = false;
    try {
      const records = await readJson(indexPath);
      corrupt = !Array.isArray(records);
    } catch {
      corrupt = true;
    }
    if (corrupt) {
      const backupPath = await checkedPath(`index.corrupt-${Date.now()}.json`);
      await fs.copyFile(indexPath, backupPath);
    }
    const projects = await scanLocation(PROJECTS_DIRECTORY);
    await atomicJson(indexPath, projects);
    return listProjects();
  }

  return {
    initialize,
    listProjects,
    readThumbnail,
    readProject,
    saveProject,
    duplicateProject,
    renameProject,
    trashProject,
    listTrash,
    restoreTrash,
    deleteForever,
    listVersions,
    readVersion,
    updateVersion,
    deleteVersion,
    restoreVersion,
    rebuildIndex,
  };
}

module.exports = { createProjectLibrary };
