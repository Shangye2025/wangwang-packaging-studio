import assert from "node:assert/strict";
import {
  MAX_ORDINARY_VERSIONS,
  TRASH_RETENTION_DAYS,
  applyVersionRetention,
  createLibraryMetadata,
  createVersionMetadata,
  isTrashExpired,
  sanitizeLibraryRecord,
  summarizeProjectChanges,
} from "../src/domain/project-library.js";

const faces = ["top", "front", "right", "left", "back", "bottom"];
const fixedNow = "2026-07-13T12:00:00.000Z";
const layer = (face, kind = "print") => ({
  name: `${face}-${kind}.png`,
  url: `data:image/png;base64,${face}-${kind}`,
});

function makeProject(overrides = {}) {
  return {
    id: "project-1",
    name: "初始项目",
    boxType: "foldingCarton",
    dimensions: { length: 480, width: 330, height: 120 },
    textures: { top: layer("top"), front: layer("front"), right: null, left: null, back: null, bottom: null },
    craftLayers: { top: null, front: null, right: layer("right", "craft"), left: null, back: null, bottom: null },
    ...overrides,
  };
}

assert.equal(MAX_ORDINARY_VERSIONS, 50);
assert.equal(TRASH_RETENTION_DAYS, 30);

const project = makeProject({
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-12T00:00:00.000Z",
  lastSavedAt: "2026-07-12T01:00:00.000Z",
});
const libraryMetadata = createLibraryMetadata(project, {
  id: "library-1",
  now: () => fixedNow,
  thumbnailPath: "thumbnail.png",
  sizeBytes: 1234,
});
assert.deepEqual(libraryMetadata, {
  id: "library-1",
  name: "初始项目",
  boxType: "foldingCarton",
  dimensions: { length: 480, width: 330, height: 120 },
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-12T00:00:00.000Z",
  lastSavedAt: "2026-07-12T01:00:00.000Z",
  printCount: 2,
  craftCount: 1,
  sizeBytes: 1234,
  thumbnailPath: "thumbnail.png",
  trashedAt: null,
});

const versionMetadata = createVersionMetadata(project, {
  id: "version-1",
  projectId: "project-override",
  createdAt: "2026-07-13T11:00:00.000Z",
  source: "manual",
  name: "印刷定稿",
  note: "客户确认",
  pinned: true,
  summary: ["尺寸已更新"],
});
assert.deepEqual(versionMetadata, {
  id: "version-1",
  projectId: "project-override",
  createdAt: "2026-07-13T11:00:00.000Z",
  source: "manual",
  name: "印刷定稿",
  note: "客户确认",
  pinned: true,
  summary: ["尺寸已更新"],
  printCount: 2,
  craftCount: 1,
  dimensions: { length: 480, width: 330, height: 120 },
  boxType: "foldingCarton",
});

const unchanged = makeProject();
assert.deepEqual(summarizeProjectChanges(unchanged, makeProject()), [], "unchanged projects have an empty summary");

const before = makeProject();
const after = makeProject({
  name: "更新项目",
  boxType: "lidBox",
  dimensions: { length: 520, width: 330, height: 120 },
  textures: { ...before.textures, front: layer("front", "updated"), right: layer("right") },
  craftLayers: { ...before.craftLayers, right: null, left: layer("left", "craft") },
});
assert.deepEqual(summarizeProjectChanges(before, after), [
  "项目名称由「初始项目」改为「更新项目」",
  "盒型由 foldingCarton 改为 lidBox",
  "尺寸由 480 × 330 × 120 mm 改为 520 × 330 × 120 mm",
  "印刷面 front 已更换",
  "印刷面 right 已更换",
  "工艺面 right 已更换",
  "工艺面 left 已更换",
]);

const emptyFaces = Object.fromEntries(faces.map((face) => [face, null]));
const everyFaceChange = summarizeProjectChanges(
  makeProject({ textures: emptyFaces, craftLayers: emptyFaces }),
  makeProject({
    textures: Object.fromEntries(faces.map((face) => [face, layer(face)])),
    craftLayers: Object.fromEntries(faces.map((face) => [face, layer(face, "craft")])),
  }),
);
faces.forEach((face) => {
  assert.equal(everyFaceChange.includes(`印刷面 ${face} 已更换`), true, `print face ${face} is summarized`);
  assert.equal(everyFaceChange.includes(`工艺面 ${face} 已更换`), true, `craft face ${face} is summarized`);
});

const versions = Array.from({ length: 55 }, (_, index) => ({
  id: `ordinary-${index}`,
  createdAt: new Date(Date.parse(fixedNow) - index * 1000).toISOString(),
  pinned: false,
}));
versions.push({ id: "pinned-old", createdAt: "2020-01-01T00:00:00.000Z", pinned: true });
const retained = applyVersionRetention(versions);
assert.equal(retained.filter((item) => !item.pinned).length, MAX_ORDINARY_VERSIONS);
assert.equal(retained.find((item) => item.id === "pinned-old").pinned, true);
assert.equal(retained[0].id, "ordinary-0", "retained versions are ordered newest first");
assert.equal(new Set(retained.map((item) => item.id)).size, retained.length);

const overLimitRetained = applyVersionRetention(versions, MAX_ORDINARY_VERSIONS + 1);
assert.equal(overLimitRetained.filter((item) => !item.pinned).length, MAX_ORDINARY_VERSIONS, "caller limits cannot exceed the ordinary retention cap");

const retentionLimit = applyVersionRetention(versions, 0);
assert.deepEqual(retentionLimit.filter((item) => !item.pinned), []);

const day = 24 * 60 * 60 * 1000;
const trashNow = Date.parse(fixedNow);
assert.equal(isTrashExpired({ trashedAt: new Date(trashNow - (TRASH_RETENTION_DAYS * day - 1)).toISOString() }, trashNow), false);
assert.equal(isTrashExpired({ trashedAt: new Date(trashNow - TRASH_RETENTION_DAYS * day).toISOString() }, trashNow), true);
assert.equal(isTrashExpired({ trashedAt: new Date(trashNow + day).toISOString() }, trashNow), false);
assert.equal(isTrashExpired({ trashedAt: "not-a-date" }, trashNow), false);
assert.equal(isTrashExpired({}, trashNow), false);

const sensitive = {
  name: "保留",
  image: "data:image/png;base64,abc",
  apiKey: "top-level-secret",
  nested: {
    token: "nested-secret",
    authorization: "Bearer nested-secret",
    keep: "ordinary value",
    items: [{ secretKey: "array-secret", value: "ok" }, "Bearer array-secret"],
  },
};
const sensitiveCopy = structuredClone(sensitive);
const sanitized = sanitizeLibraryRecord(sensitive);
assert.equal(JSON.stringify(sanitized).includes("secret"), false);
assert.equal(sanitized.image, sensitive.image, "data URLs are ordinary project values");
assert.equal(sanitized.nested.keep, "ordinary value");
assert.equal(sanitized.nested.items[1], undefined, "bearer credentials are removed from arrays");
assert.deepEqual(sensitive, sensitiveCopy, "sanitizing does not mutate input");

console.log("PASS project library metadata, summaries, retention, trash boundary, and recursive sanitization (all assertions passed)");
