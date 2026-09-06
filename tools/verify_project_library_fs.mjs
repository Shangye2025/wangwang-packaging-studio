import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createProjectLibrary } = require("../electron/project-library.cjs");
const fsPromises = require("node:fs/promises");

const projectLibraryBridge = [
  ["list", "project-library:list"],
  ["readThumbnail", "project-library:read-thumbnail"],
  ["read", "project-library:read"],
  ["save", "project-library:save"],
  ["duplicate", "project-library:duplicate"],
  ["rename", "project-library:rename"],
  ["trash", "project-library:trash"],
  ["listTrash", "project-library:list-trash"],
  ["restoreTrash", "project-library:restore-trash"],
  ["deleteForever", "project-library:delete-forever"],
  ["listVersions", "project-library:list-versions"],
  ["readVersion", "project-library:read-version"],
  ["updateVersion", "project-library:update-version"],
  ["deleteVersion", "project-library:delete-version"],
  ["restoreVersion", "project-library:restore-version"],
];

const preloadSource = await readFile(new URL("../electron/preload.cjs", import.meta.url), "utf8");
const mainSource = await readFile(new URL("../electron/main.cjs", import.meta.url), "utf8");
const packageManifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
let smokeRunnerSource = "";
try {
  smokeRunnerSource = await readFile(new URL("./run_electron_smoke.ps1", import.meta.url), "utf8");
} catch (error) {
  assert.fail(`electron smoke runner is available: ${error.code || error.message}`);
}
assert.equal(packageManifest.scripts["desktop:smoke"], "pnpm run build && powershell -NoProfile -ExecutionPolicy Bypass -File tools\\run_electron_smoke.ps1", "desktop smoke uses the verified PowerShell Electron runner");
assert.match(smokeRunnerSource, /ELECTRON_SMOKE_TEST\s*=\s*"1"/, "smoke runner enables the desktop smoke flag");
assert.match(smokeRunnerSource, /node_modules\\electron\\dist\\electron\.exe/, "smoke runner launches the installed Electron executable directly");
assert.match(smokeRunnerSource, /electron\\main\.cjs/, "smoke runner launches the desktop main process");
assert.match(smokeRunnerSource, /exit \$LASTEXITCODE/, "smoke runner returns the Electron exit code");
assert.match(preloadSource, /packagingStudioDesktop[\s\S]*projectLibrary\s*:\s*\{/, "preload exposes the project library namespace");
for (const [method, channel] of projectLibraryBridge) {
  assert.match(
    preloadSource,
    new RegExp(`\\b${method}:\\s*\\([^)]*\\)\\s*=>\\s*ipcRenderer\\.invoke\\("${channel}"`),
    `preload exposes ${method} through ${channel}`,
  );
  assert.match(mainSource, new RegExp(`registerProjectLibraryHandler\\("${channel}"`), `main registers ${channel}`);
  assert.match(mainSource, new RegExp(`window\\.packagingStudioDesktop\\.projectLibrary\\.${method}`), `desktop smoke requires ${method}`);
}
assert.equal((preloadSource.match(/project-library:/g) || []).length, projectLibraryBridge.length, "preload has only the exact project-library channels");
assert.doesNotMatch(preloadSource, /projectLibrary\s*:\s*\{[\s\S]*?\binvoke\s*:/, "preload does not expose a generic invoke method");
assert.doesNotMatch(preloadSource, /\b(?:fs|readFile|writeFile|rootPath)\s*:/, "preload does not expose project-library filesystem access");
assert.match(mainSource, /path\.join\(app\.getPath\("userData"\), "project-library"\)/, "main roots the library in userData");
assert.match(mainSource, /error\?\.code === "ENOSPC"\) return "DISK_FULL"/, "main maps ENOSPC to DISK_FULL");
assert.match(mainSource, /error\?\.code === "ENOENT" \|\| \/not found\/i\.test\(message\)\) return "NOT_FOUND"/, "main maps missing records to NOT_FOUND");
assert.match(mainSource, /already exists\|conflict\|collision[\s\S]*return "CONFLICT"/, "main maps collisions to CONFLICT");
assert.match(mainSource, /error\?\.code === "EINVAL" \|\| \/invalid[\s\S]*return "INVALID_PROJECT"/, "main maps invalid projects to INVALID_PROJECT");
assert.match(mainSource, /return "WRITE_FAILED"/, "main maps remaining failures to WRITE_FAILED");
assert.match(mainSource, /return \{ ok: true, data: await operation\(library, \.\.\.args\) \}/, "project-library handlers use the success envelope");
assert.match(mainSource, /return \{ ok: false, code, error: projectLibraryErrors\[code\] \}/, "project-library handlers use the failure envelope");
const smokeListenerIndex = mainSource.indexOf('window.webContents.once("did-finish-load"');
const firstLoadIndex = mainSource.indexOf("window.loadURL");
assert.ok(smokeListenerIndex >= 0 && smokeListenerIndex < firstLoadIndex, "desktop smoke listener is attached before loading the page");
assert.match(mainSource, /const smokeFallback = setTimeout\([\s\S]*15_000\)/, "desktop smoke has a bounded failure fallback");
assert.match(mainSource, /clearTimeout\(smokeFallback\)/, "desktop smoke clears its fallback when completed");
assert.match(mainSource, /Desktop smoke timed out during \$\{smokeStage\}/, "desktop smoke records the stalled lifecycle stage");

const day = 24 * 60 * 60 * 1000;
let tick = Date.parse("2026-07-13T12:00:00.000Z");
let nextId = 0;

function makeService(rootPath) {
  return createProjectLibrary({
    rootPath,
    now: () => tick,
    createId: () => `generated-${++nextId}`,
  });
}

function makeProject(overrides = {}) {
  return {
    id: "project-1",
    name: "First project",
    boxType: "foldingCarton",
    dimensions: { length: 480, width: 330, height: 120 },
    textures: { top: { path: "C:/missing/texture.png" } },
    craftLayers: {},
    ...overrides,
  };
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function allJsonFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) return allJsonFiles(child);
    return entry.name.endsWith(".json") ? [child] : [];
  }));
  return nested.flat();
}

async function directorySize(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  let size = 0;
  for (const entry of entries) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) size += await directorySize(child);
    else if (entry.isFile()) size += (await stat(child)).size;
  }
  return size;
}

const rootPath = await mkdtemp(path.join(tmpdir(), "project-library-fs-"));
try {
  const library = makeService(rootPath);
  const initialized = await library.initialize();
  assert.deepEqual(initialized, { projects: [], trash: [] });
  for (const directory of ["projects", "trash"]) {
    assert.equal((await stat(path.join(rootPath, directory))).isDirectory(), true, `${directory} is created`);
  }
  assert.deepEqual(await readJson(path.join(rootPath, "index.json")), []);
  assert.deepEqual(await readJson(path.join(rootPath, "trash-index.json")), []);

  tick += 1_000;
  const saved = await library.saveProject({
    project: makeProject({ nested: { apiKey: "must-not-persist", values: [{ token: "nope", keep: "yes" }] } }),
    thumbnailDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    versionName: "Initial version",
    versionNote: "Created",
  });
  assert.equal(saved.project.id, "project-1");
  assert.equal((await library.listVersions("project-1")).length, 1);
  assert.equal((await stat(path.join(rootPath, "projects", "project-1", "thumbnail.png"))).isFile(), true);
  const savedThumbnail = await library.readThumbnail("project-1");
  assert.equal(savedThumbnail.dataUrl, "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(savedThumbnail.byteLength, 8);
  await assert.rejects(library.readThumbnail("../project-1"), /Invalid project ID/);

  const restarted = makeService(rootPath);
  const read = await restarted.readProject("project-1");
  assert.equal(read.project.name, "First project");
  assert.deepEqual(read.missingAssets, ["C:/missing/texture.png"]);
  assert.equal(read.project.nested.apiKey, undefined);
  assert.equal((await restarted.listProjects())[0].id, "project-1");

  const embeddedImage = "data:image/png;base64,iVBORw0KGgo=";
  const assetProject = await restarted.saveProject({
    project: makeProject({
      id: "asset-project",
      name: "Content addressed assets",
      textures: { top: { name: "same.png", url: embeddedImage } },
      craftLayers: { front: { name: "same-mask.png", url: embeddedImage } },
    }),
  });
  const assetDirectory = path.join(rootPath, "projects", assetProject.project.id, "assets");
  const firstAssetFiles = await readdir(assetDirectory);
  assert.equal(firstAssetFiles.length, 1, "identical embedded images are stored once");
  const storedAssetProject = await readJson(path.join(rootPath, "projects", assetProject.project.id, "project.json"));
  assert.match(storedAssetProject.textures.top.url, /^assets\/[a-f0-9]{64}\.png$/);
  assert.equal(storedAssetProject.textures.top.url, storedAssetProject.craftLayers.front.url, "print and craft layers reuse the same asset reference");
  assert.equal(JSON.stringify(storedAssetProject).includes("data:image"), false, "current project JSON excludes embedded image bytes");
  const hydratedAssetProject = await restarted.readProject(assetProject.project.id);
  assert.equal(hydratedAssetProject.project.textures.top.url, embeddedImage, "opening a project restores print image data");
  assert.equal(hydratedAssetProject.project.craftLayers.front.url, embeddedImage, "opening a project restores craft image data");
  tick += 1_000;
  await restarted.saveProject({ project: { ...hydratedAssetProject.project, name: "Second asset version" } });
  assert.equal((await readdir(assetDirectory)).length, 1, "saving another version reuses the existing asset");
  const assetVersions = await restarted.listVersions(assetProject.project.id);
  for (const assetVersion of assetVersions) {
    const versionJson = await readFile(path.join(rootPath, "projects", assetProject.project.id, "versions", assetVersion.id, "project.json"), "utf8");
    assert.equal(versionJson.includes("data:image"), false, "version JSON stores asset references instead of image bytes");
  }

  tick += 1_000;
  await restarted.saveProject({ project: makeProject({ nested: { values: [{ keep: "yes" }] } }) });
  assert.equal((await restarted.listVersions("project-1")).length, 1, "identical save does not add a version");

  const reordered = await restarted.saveProject({
    project: { id: "reordered", name: "Order independent", details: { first: 1, second: 2 } },
  });
  await restarted.saveProject({
    project: { details: { second: 2, first: 1 }, name: "Order independent", id: "reordered" },
  });
  assert.equal((await restarted.listVersions(reordered.project.id)).length, 1, "property order does not create a duplicate version");
  const invalidThumbnail = await restarted.saveProject({
    project: makeProject({ id: "invalid-thumbnail", name: "No thumbnail" }),
    thumbnailDataUrl: "data:image/png;base64,AAAA",
  });
  assert.equal(invalidThumbnail.project.id, "invalid-thumbnail", "invalid thumbnail does not block a save");
  assert.equal(await stat(path.join(rootPath, "projects", "invalid-thumbnail", "thumbnail.png")).then(() => true, () => false), false);
  assert.equal(await restarted.readThumbnail("invalid-thumbnail"), null, "a missing thumbnail returns null");
  const forgedThumbnailPath = path.join(rootPath, "projects", "invalid-thumbnail", "thumbnail.png");
  await writeFile(forgedThumbnailPath, "not a png");
  assert.equal(await restarted.readThumbnail("invalid-thumbnail"), null, "a forged PNG returns null");
  const oversizedThumbnail = Buffer.alloc(5 * 1024 * 1024 + 1);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(oversizedThumbnail);
  await writeFile(forgedThumbnailPath, oversizedThumbnail);
  assert.equal(await restarted.readThumbnail("invalid-thumbnail"), null, "an oversized thumbnail returns null");

  tick += 1_000;
  await restarted.saveProject({ project: makeProject({ name: "Newer project" }) });
  tick += 1_000;
  await restarted.saveProject({ project: makeProject({ id: "project-2", name: "Second project" }) });
  assert.deepEqual((await restarted.listProjects()).slice(0, 2).map((item) => item.id), ["project-2", "project-1"], "newest project is first");

  const projectJson = path.join(rootPath, "projects", "project-1", "project.json");
  const beforeFailedSave = await readFile(projectJson, "utf8");
  const originalRename = fsPromises.rename;
  fsPromises.rename = async (from, to) => {
    if (to.includes(`${path.sep}.stage-`) && to.endsWith(`${path.sep}project.json`) && path.basename(from).includes("project.json.tmp-")) {
      throw new Error("simulated rename failure");
    }
    return originalRename(from, to);
  };
  await assert.rejects(
    restarted.saveProject({ project: makeProject({ name: "Should not replace final JSON" }) }),
    /simulated rename failure/,
  );
  fsPromises.rename = originalRename;
  assert.equal(await readFile(projectJson, "utf8"), beforeFailedSave, "atomic failure preserves prior JSON");
  assert.equal((await readdir(path.dirname(projectJson))).some((name) => name.includes(".tmp-")), false, "temporary JSON is removed");

  const persistedJson = await allJsonFiles(rootPath);
  for (const filePath of persistedJson) {
    assert.equal((await readFile(filePath, "utf8")).match(/apiKey|token|must-not-persist|nope/i), null, `${filePath} excludes secrets`);
  }
  await assert.rejects(restarted.readProject("../project-1"), /Invalid project ID/);
  await assert.rejects(restarted.listVersions(".."), /Invalid project ID/);

  const duplicated = await restarted.duplicateProject("project-1", { name: "Copied project" });
  assert.notEqual(duplicated.project.id, "project-1");
  assert.equal(duplicated.project.name, "Copied project");
  assert.equal((await restarted.listVersions(duplicated.project.id))[0].source, "duplicate");
  tick += 1_000;
  const renamed = await restarted.renameProject(duplicated.project.id, "Renamed project");
  assert.equal(renamed.project.name, "Renamed project");
  assert.equal((await restarted.listVersions(duplicated.project.id))[0].source, "manual");

  await restarted.trashProject(duplicated.project.id);
  assert.equal((await restarted.listProjects()).some((item) => item.id === duplicated.project.id), false);
  assert.equal((await restarted.listTrash()).find((item) => item.id === duplicated.project.id).trashedAt != null, true);
  assert.equal((await restarted.readThumbnail(duplicated.project.id))?.dataUrl, savedThumbnail.dataUrl, "trashed projects retain their thumbnail preview");
  await restarted.restoreTrash(duplicated.project.id);
  assert.equal((await restarted.readProject(duplicated.project.id)).project.name, "Renamed project");
  await restarted.trashProject(duplicated.project.id);
  await restarted.deleteForever(duplicated.project.id);
  await assert.rejects(restarted.readProject(duplicated.project.id), /not found/i);

  const firstVersion = (await restarted.listVersions("project-1")).at(-1);
  const version = await restarted.readVersion("project-1", firstVersion.id);
  assert.equal(version.metadata.id, firstVersion.id);
  const updatedVersion = await restarted.updateVersion("project-1", firstVersion.id, { name: "Pinned baseline", note: "Keep", pinned: true });
  assert.equal(updatedVersion.metadata.pinned, true);
  await assert.rejects(restarted.deleteVersion("project-1", firstVersion.id), /pinned/i);
  await restarted.updateVersion("project-1", firstVersion.id, { pinned: false });
  await restarted.deleteVersion("project-1", firstVersion.id);

  for (let index = 0; index < 53; index += 1) {
    tick += 1_000;
    await restarted.saveProject({ project: makeProject({ name: `Revision ${index}` }) });
  }
  const versions = await restarted.listVersions("project-1");
  assert.equal(versions.filter((item) => !item.pinned).length, 50, "ordinary version retention is applied");
  const pinned = versions.at(-1);
  await restarted.updateVersion("project-1", pinned.id, { pinned: true });
  for (let index = 0; index < 2; index += 1) {
    tick += 1_000;
    await restarted.saveProject({ project: makeProject({ name: `After pin ${index}` }) });
  }
  assert.equal((await restarted.listVersions("project-1")).some((item) => item.id === pinned.id), true, "pinned version survives retention");

  let restorationTarget;
  for (const candidate of await restarted.listVersions("project-1")) {
    const candidateProject = await restarted.readVersion("project-1", candidate.id);
    if (candidate.id !== pinned.id && candidateProject.project.name !== "After pin 1") {
      restorationTarget = candidate;
      break;
    }
  }
  assert.ok(restorationTarget, "an older version is available for restoration");
  tick += 1_000;
  const restored = await restarted.restoreVersion("project-1", restorationTarget.id);
  assert.equal(restored.project.name, (await restarted.readVersion("project-1", restorationTarget.id)).project.name);
  assert.equal((await restarted.listVersions("project-1"))[0].source, "restore");
  const restoredAsNew = await restarted.restoreVersion("project-1", restorationTarget.id, { asNew: true, name: "Restored as new" });
  assert.notEqual(restoredAsNew.project.id, "project-1");
  assert.equal(restoredAsNew.project.name, "Restored as new");
  assert.equal((await restarted.listVersions(restoredAsNew.project.id))[0].source, "restore-as-new");

  const expired = await restarted.saveProject({ project: makeProject({ id: "expired-project", name: "Expired" }) });
  await restarted.trashProject(expired.project.id);
  const trashMetadataPath = path.join(rootPath, "trash", expired.project.id, "metadata.json");
  const expiredMetadata = await readJson(trashMetadataPath);
  expiredMetadata.trashedAt = new Date(tick - 30 * day).toISOString();
  await writeFile(trashMetadataPath, JSON.stringify(expiredMetadata));
  await restarted.initialize();
  assert.equal((await restarted.listTrash()).some((item) => item.id === expired.project.id), false, "trash expires at exactly 30 full days");

  await writeFile(path.join(rootPath, "index.json"), "not valid JSON");
  const rebuilt = await restarted.rebuildIndex();
  assert.equal(rebuilt.some((item) => item.id === "project-1"), true);
  const rootEntries = await readdir(rootPath);
  assert.equal(rootEntries.some((name) => /^index\.corrupt-\d+\.json$/.test(name)), true, "corrupt index is backed up");

  const hardenedRoot = await mkdtemp(path.join(tmpdir(), "project-library-hardened-"));
  try {
    const hardened = makeService(hardenedRoot);
    await hardened.initialize();
    const relativeAsset = await hardened.saveProject({
      project: makeProject({ id: "relative-asset", textures: { top: { path: "assets/missing.png" } } }),
    });
    assert.deepEqual((await hardened.readProject(relativeAsset.project.id)).missingAssets, ["assets/missing.png"], "relative owned assets are resolved under the project directory");

    const transactional = await hardened.saveProject({ project: makeProject({ id: "transactional", name: "Before transaction" }) });
    const beforeTransaction = await hardened.readProject(transactional.project.id);
    const renameBeforeVersionFailure = fsPromises.rename;
    fsPromises.rename = async (from, to) => {
      if (to.includes(`${path.sep}.stage-`) && to.includes(`${path.sep}versions${path.sep}`) && to.endsWith(`${path.sep}metadata.json`)) {
        throw new Error("injected version commit failure");
      }
      return renameBeforeVersionFailure(from, to);
    };
    try {
      await assert.rejects(
        hardened.saveProject({ project: makeProject({ id: "transactional", name: "After transaction" }) }),
        /injected version commit failure/,
      );
    } finally {
      fsPromises.rename = renameBeforeVersionFailure;
    }
    assert.equal((await hardened.readProject(transactional.project.id)).project.name, beforeTransaction.project.name, "failed version commit leaves current project unchanged");
    assert.equal((await hardened.listVersions(transactional.project.id)).length, 1, "failed version commit leaves no orphan version");

    const renameBeforeTransientRetry = fsPromises.rename;
    let transientRenameFailures = 0;
    fsPromises.rename = async (from, to) => {
      if (from === path.join(hardenedRoot, "projects", transactional.project.id) && to.includes(`${path.sep}.replace-`) && transientRenameFailures === 0) {
        transientRenameFailures += 1;
        const error = new Error("injected transient Windows lock");
        error.code = "EPERM";
        throw error;
      }
      return renameBeforeTransientRetry(from, to);
    };
    try {
      tick += 1_000;
      const retried = await hardened.saveProject({ project: makeProject({ id: transactional.project.id, name: "Retry succeeded" }) });
      assert.equal(retried.project.name, "Retry succeeded", "transient directory rename is retried");
      assert.equal(transientRenameFailures, 1, "the injected EPERM was encountered once");
    } finally {
      fsPromises.rename = renameBeforeTransientRetry;
    }

    const sized = await hardened.saveProject({ project: makeProject({ id: "sized-project", name: "Sized" }) });
    const sizedDirectory = path.join(hardenedRoot, "projects", sized.project.id);
    const sizedMetadata = await readJson(path.join(sizedDirectory, "metadata.json"));
    assert.equal(Math.abs(sizedMetadata.sizeBytes - await directorySize(sizedDirectory)) < 256, true, "directory size is calculated after the version is written");

    const rollbackProject = await hardened.saveProject({ project: makeProject({ id: "rollback-project", name: "Rollback" }) });
    const renameBeforeTrashFailure = fsPromises.rename;
    let failIndexRename = true;
    fsPromises.rename = async (from, to) => {
      if (failIndexRename && to === path.join(hardenedRoot, "index.json")) {
        failIndexRename = false;
        throw new Error("injected trash index failure");
      }
      return renameBeforeTrashFailure(from, to);
    };
    try {
      await assert.rejects(hardened.trashProject(rollbackProject.project.id), /injected trash index failure/);
    } finally {
      fsPromises.rename = renameBeforeTrashFailure;
    }
    await hardened.initialize();
    assert.equal((await hardened.listProjects()).some((item) => item.id === rollbackProject.project.id), true, "trash failure rolls the directory and indexes back to active");
    assert.equal((await hardened.listTrash()).some((item) => item.id === rollbackProject.project.id), false);

    await hardened.trashProject(rollbackProject.project.id);
    const staleProjectPath = path.join(hardenedRoot, "trash", rollbackProject.project.id, "project.json");
    const staleProject = await readJson(staleProjectPath);
    staleProject.trashedAt = "2020-01-01T00:00:00.000Z";
    await writeFile(staleProjectPath, JSON.stringify(staleProject));
    const renameBeforeRestoreFailure = fsPromises.rename;
    failIndexRename = true;
    fsPromises.rename = async (from, to) => {
      if (failIndexRename && to === path.join(hardenedRoot, "index.json")) {
        failIndexRename = false;
        throw new Error("injected restore index failure");
      }
      return renameBeforeRestoreFailure(from, to);
    };
    try {
      await assert.rejects(hardened.restoreTrash(rollbackProject.project.id), /injected restore index failure/);
    } finally {
      fsPromises.rename = renameBeforeRestoreFailure;
    }
    await hardened.initialize();
    assert.equal((await hardened.listTrash()).some((item) => item.id === rollbackProject.project.id), true, "restore failure rolls the directory and indexes back to trash");
    const restoredRollback = await hardened.restoreTrash(rollbackProject.project.id);
    assert.equal(restoredRollback.metadata.trashedAt, null, "restore clears stale trashedAt values");

    const unindexedProject = await hardened.saveProject({ project: makeProject({ id: "unindexed-project", name: "Reconciled active" }) });
    const unindexedTrash = await hardened.saveProject({ project: makeProject({ id: "unindexed-trash", name: "Reconciled trash" }) });
    await hardened.trashProject(unindexedTrash.project.id);
    await writeFile(path.join(hardenedRoot, "index.json"), "[]");
    await writeFile(path.join(hardenedRoot, "trash-index.json"), "[]");
    const reconciled = await hardened.initialize();
    assert.equal(reconciled.projects.some((item) => item.id === unindexedProject.project.id), true, "initialize discovers unindexed active directories");
    assert.equal(reconciled.trash.some((item) => item.id === unindexedTrash.project.id), true, "initialize discovers unindexed trash directories");

    const retentionProject = await hardened.saveProject({ project: makeProject({ id: "unpin-retention", name: "Pinned baseline" }) });
    const pinnedVersion = (await hardened.listVersions(retentionProject.project.id))[0];
    await hardened.updateVersion(retentionProject.project.id, pinnedVersion.id, { pinned: true });
    for (let index = 0; index < 50; index += 1) {
      tick += 1_000;
      await hardened.saveProject({ project: makeProject({ id: retentionProject.project.id, name: `Ordinary ${index}` }) });
    }
    const retentionDirectory = path.join(hardenedRoot, "projects", retentionProject.project.id, "versions");
    assert.equal((await readdir(retentionDirectory, { withFileTypes: true })).filter((entry) => entry.isDirectory()).length, 51, "pinned history preserves fifty ordinary versions plus the pinned version");
    await hardened.updateVersion(retentionProject.project.id, pinnedVersion.id, { pinned: false });
    assert.equal((await readdir(retentionDirectory, { withFileTypes: true })).filter((entry) => entry.isDirectory()).length <= 50, true, "unpinning immediately applies on-disk retention");

    const publicationSave = await hardened.saveProject({ project: makeProject({ id: "publication-save", name: "Published baseline" }) });
    const publicationIndexRename = fsPromises.rename;
    let publicationSaveFailure = true;
    fsPromises.rename = async (from, to) => {
      if (publicationSaveFailure && to === path.join(hardenedRoot, "index.json")) {
        publicationSaveFailure = false;
        throw new Error("injected save index publication failure");
      }
      return publicationIndexRename(from, to);
    };
    try {
      await assert.rejects(hardened.saveProject({ project: makeProject({ id: publicationSave.project.id, name: "Must roll back" }) }), /injected save index publication failure/);
    } finally {
      fsPromises.rename = publicationIndexRename;
    }
    assert.equal((await hardened.readProject(publicationSave.project.id)).project.name, "Published baseline", "rejected save rolls back the published directory");
    assert.equal((await hardened.listProjects()).find((item) => item.id === publicationSave.project.id).name, "Published baseline", "rejected save does not leave listProjects stale");

    const duplicatePublicationSource = await hardened.saveProject({ project: makeProject({ id: "publication-duplicate-source", name: "Duplicate source" }) });
    const idsBeforeDuplicatePublication = (await hardened.listProjects()).map((item) => item.id).sort();
    const duplicateIndexRename = fsPromises.rename;
    let duplicatePublicationFailure = true;
    fsPromises.rename = async (from, to) => {
      if (duplicatePublicationFailure && to === path.join(hardenedRoot, "index.json")) {
        duplicatePublicationFailure = false;
        throw new Error("injected duplicate index publication failure");
      }
      return duplicateIndexRename(from, to);
    };
    try {
      await assert.rejects(hardened.duplicateProject(duplicatePublicationSource.project.id), /injected duplicate index publication failure/);
    } finally {
      fsPromises.rename = duplicateIndexRename;
    }
    assert.deepEqual((await hardened.listProjects()).map((item) => item.id).sort(), idsBeforeDuplicatePublication, "rejected duplicate does not publish an unindexed project directory");

    const trashConflict = await hardened.saveProject({ project: makeProject({ id: "trash-id-conflict", name: "Trash conflict" }) });
    await hardened.trashProject(trashConflict.project.id);
    await assert.rejects(
      hardened.saveProject({ project: makeProject({ id: trashConflict.project.id, name: "Must not duplicate trash" }) }),
      /trash.*restore|trash.*permanently/i,
    );
    const conflictReconciled = await hardened.initialize();
    assert.equal(conflictReconciled.projects.some((item) => item.id === trashConflict.project.id), false);
    assert.equal(conflictReconciled.trash.some((item) => item.id === trashConflict.project.id), true, "initialization does not index a trashed ID as active too");

    const outsideAbsoluteAsset = path.join(tmpdir(), "project-library-must-not-lstat", "outside.png");
    const lstatBeforeOutsideAsset = fsPromises.lstat;
    let outsideAbsoluteLstatCalls = 0;
    fsPromises.lstat = async (filePath, options) => {
      if (path.resolve(filePath) === path.resolve(outsideAbsoluteAsset)) {
        outsideAbsoluteLstatCalls += 1;
        throw new Error("outside absolute asset was accessed");
      }
      return lstatBeforeOutsideAsset(filePath, options);
    };
    try {
      const outsideAssetProject = await hardened.saveProject({ project: makeProject({ id: "outside-asset", textures: { top: { path: outsideAbsoluteAsset } } }) });
      assert.deepEqual((await hardened.readProject(outsideAssetProject.project.id)).missingAssets, [outsideAbsoluteAsset], "outside absolute assets are classified missing");
    } finally {
      fsPromises.lstat = lstatBeforeOutsideAsset;
    }
    assert.equal(outsideAbsoluteLstatCalls, 0, "outside absolute asset paths are never lstat'd");

    const cleanupFailure = await hardened.saveProject({ project: makeProject({ id: "cleanup-failure", name: "Before cleanup failure" }) });
    const removeBeforeCleanupFailure = fsPromises.rm;
    let cleanupRemovalInjected = false;
    fsPromises.rm = async (targetPath, options) => {
      if (!cleanupRemovalInjected && targetPath.includes(`${path.sep}.replace-`)) {
        cleanupRemovalInjected = true;
        await removeBeforeCleanupFailure(targetPath, options);
        throw new Error("injected partial backup cleanup failure");
      }
      return removeBeforeCleanupFailure(targetPath, options);
    };
    try {
      const publishedAfterCleanupFailure = await hardened.saveProject({ project: makeProject({ id: cleanupFailure.project.id, name: "Published despite cleanup failure" }) });
      assert.equal(publishedAfterCleanupFailure.project.name, "Published despite cleanup failure");
    } finally {
      fsPromises.rm = removeBeforeCleanupFailure;
    }
    assert.equal(cleanupRemovalInjected, true, "partial backup cleanup failure was injected");
    assert.equal((await hardened.readProject(cleanupFailure.project.id)).project.name, "Published despite cleanup failure", "cleanup failure never rolls back a published project");
    assert.equal((await hardened.listProjects()).find((item) => item.id === cleanupFailure.project.id).name, "Published despite cleanup failure", "cleanup failure leaves the published index consistent");

    const copySource = await hardened.saveProject({
      project: makeProject({ id: "copy-source", name: "Copy source" }),
      thumbnailDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    });
    const sourceAssets = path.join(hardenedRoot, "projects", copySource.project.id, "assets");
    await writeFile(path.join(sourceAssets, "owned.png"), "owned asset");
    const copyBeforeAssetFailure = fsPromises.cp;
    fsPromises.cp = async (from, to, options) => {
      if (from === sourceAssets) throw new Error("injected asset copy failure");
      return copyBeforeAssetFailure(from, to, options);
    };
    try {
      await assert.rejects(hardened.duplicateProject(copySource.project.id), /injected asset copy failure/);
    } finally {
      fsPromises.cp = copyBeforeAssetFailure;
    }
    const sourceThumbnail = path.join(hardenedRoot, "projects", copySource.project.id, "thumbnail.png");
    const copyBeforeThumbnailFailure = fsPromises.copyFile;
    fsPromises.copyFile = async (from, to, flags) => {
      if (from === sourceThumbnail) throw new Error("injected thumbnail copy failure");
      return copyBeforeThumbnailFailure(from, to, flags);
    };
    try {
      await assert.rejects(hardened.duplicateProject(copySource.project.id), /injected thumbnail copy failure/);
    } finally {
      fsPromises.copyFile = copyBeforeThumbnailFailure;
    }

    const corruptIndex = path.join(hardenedRoot, "index.json");
    const corruptContents = "corrupt-index-must-survive";
    await writeFile(corruptIndex, corruptContents);
    const copyBeforeBackupFailure = fsPromises.copyFile;
    fsPromises.copyFile = async (from, to, flags) => {
      if (from === corruptIndex && path.basename(to).startsWith("index.corrupt-")) throw new Error("injected corrupt backup failure");
      return copyBeforeBackupFailure(from, to, flags);
    };
    try {
      await assert.rejects(hardened.rebuildIndex(), /injected corrupt backup failure/);
    } finally {
      fsPromises.copyFile = copyBeforeBackupFailure;
    }
    assert.equal(await readFile(corruptIndex, "utf8"), corruptContents, "failed corrupt-index backup does not overwrite the original index");
    await hardened.rebuildIndex();

    const collisionRoot = await mkdtemp(path.join(tmpdir(), "project-library-id-collision-"));
    try {
      const generatedIds = ["version-initial", "colliding-project", "unique-project", "version-unique"];
      const collisionLibrary = createProjectLibrary({
        rootPath: collisionRoot,
        now: () => tick,
        createId: () => generatedIds.shift() || "exhausted-collision",
      });
      await collisionLibrary.initialize();
      await collisionLibrary.saveProject({ project: makeProject({ id: "colliding-project", name: "Existing project" }) });
      const retriedProjectId = await collisionLibrary.saveProject({ project: { name: "Generated after collision" } });
      assert.equal(retriedProjectId.project.id, "unique-project", "generated project IDs retry active collisions");

      const versionIds = ["version-one", "version-one", "version-two"];
      const versionCollisionLibrary = createProjectLibrary({
        rootPath: path.join(collisionRoot, "version-collisions"),
        now: () => tick,
        createId: () => versionIds.shift() || "version-exhausted",
      });
      await versionCollisionLibrary.initialize();
      await versionCollisionLibrary.saveProject({ project: makeProject({ id: "version-collision-project", name: "First version" }) });
      tick += 1_000;
      await versionCollisionLibrary.saveProject({ project: makeProject({ id: "version-collision-project", name: "Second version" }) });
      assert.deepEqual((await versionCollisionLibrary.listVersions("version-collision-project")).map((item) => item.id).sort(), ["version-one", "version-two"], "generated version IDs retry collisions without overwriting history");

      const exhaustedCollisionLibrary = createProjectLibrary({
        rootPath: path.join(collisionRoot, "exhausted-collisions"),
        now: () => tick,
        createId: () => "always-colliding",
      });
      await exhaustedCollisionLibrary.initialize();
      await exhaustedCollisionLibrary.saveProject({ project: makeProject({ id: "always-colliding", name: "Existing collision" }) });
      await assert.rejects(exhaustedCollisionLibrary.duplicateProject("always-colliding"), /Unable to generate a unique project ID/);
      assert.equal((await exhaustedCollisionLibrary.readProject("always-colliding")).project.name, "Existing collision", "failed duplicate never overwrites an active project");
    } finally {
      await rm(collisionRoot, { recursive: true, force: true });
    }

    const escapeOutside = await mkdtemp(path.join(tmpdir(), "project-library-escape-"));
    let symlinksSupported = true;
    try {
      await fsPromises.symlink(escapeOutside, path.join(hardenedRoot, "projects", "escape-write"), "junction");
      await fsPromises.symlink(escapeOutside, path.join(hardenedRoot, "trash", "escape-delete"), "junction");
    } catch (error) {
      if (!["EPERM", "EACCES", "ENOSYS"].includes(error.code)) throw error;
      symlinksSupported = false;
    }
    if (symlinksSupported) {
      await assert.rejects(hardened.saveProject({ project: makeProject({ id: "escape-write", name: "Escape" }) }), /symbolic link|escapes/i);
      await assert.rejects(hardened.deleteForever("escape-delete"), /symbolic link|escapes/i);
      const nestedAsset = await hardened.saveProject({ project: makeProject({ id: "nested-asset-link", textures: { top: { path: "assets/link/file.png" } } }) });
      await writeFile(path.join(escapeOutside, "file.png"), "outside asset");
      await fsPromises.symlink(escapeOutside, path.join(hardenedRoot, "projects", nestedAsset.project.id, "assets", "link"), "junction");
      assert.deepEqual((await hardened.readProject(nestedAsset.project.id)).missingAssets, ["assets/link/file.png"], "nested owned asset junctions are treated as missing instead of followed");
      assert.equal(await stat(escapeOutside).then((item) => item.isDirectory()), true, "symlink targets are not written or deleted");
    } else {
      console.log("SKIP symlink/junction escape test: OS privileges forbid link creation");
    }
    await rm(escapeOutside, { recursive: true, force: true });
  } finally {
    await rm(hardenedRoot, { recursive: true, force: true });
  }

  console.log("PASS project library filesystem behavior (all assertions passed)");
} finally {
  await rm(rootPath, { recursive: true, force: true });
  assert.equal(await import("node:fs/promises").then(({ access }) => access(rootPath).then(() => false, () => true)), true, "temporary directory cleanup");
}
