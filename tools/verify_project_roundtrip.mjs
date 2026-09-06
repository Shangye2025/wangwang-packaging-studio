import assert from "node:assert/strict";
import { createRecoveryRecord, parseProjectDocument, serializeProject } from "../src/domain/project-document.js";

const faces = ["top", "front", "right", "left", "back", "bottom"];
const layer = (face) => ({ name: `${face}.png`, url: `data:image/png;base64,${face}`, fit: "cover", scale: 1 });
const project = {
  id: "project-1",
  name: "往返测试",
  boxType: "foldingCarton",
  dimensions: { length: 480, width: 330, height: 120 },
  textures: Object.fromEntries(faces.map((face) => [face, layer(face)])),
  craftLayers: Object.fromEntries(faces.map((face, index) => [face, index < 2 ? { ...layer(face), kind: "mask" } : null])),
  renderSettings: { shadow: 0.4, exposure: 0.6, paper: "SBS", finish: "matte", craftType: "gold", craftIntensity: 0.7 },
  exportSize: "large",
  customExportSize: { width: 2400, height: 1800 },
  exportBackground: "studio",
  aiMetadata: { prompt: "测试提示词", provider: "seedream", model: "demo-model" },
};

const raw = serializeProject(project);
const parsed = parseProjectDocument(raw);
assert.equal(parsed.version, 2);
assert.deepEqual(parsed.project.dimensions, project.dimensions);
assert.deepEqual(parsed.project.textures, project.textures);
assert.deepEqual(parsed.project.craftLayers, project.craftLayers);
assert.deepEqual(parsed.project.renderSettings, project.renderSettings);
assert.deepEqual(parsed.project.aiMetadata, project.aiMetadata);
assert.equal(raw.includes("apiKey"), false, "project documents must not contain API keys");

const legacy = parseProjectDocument(JSON.stringify(project));
assert.equal(legacy.version, 2, "legacy project shapes migrate to the current document version");
assert.equal(legacy.project.name, project.name);

assert.throws(() => parseProjectDocument("{}"), /无效|invalid/i);
assert.throws(() => parseProjectDocument(JSON.stringify({ ...project, dimensions: { length: 0, width: 1, height: 1 } })), /尺寸|dimension/i);

const recovery = createRecoveryRecord(project);
assert.equal(recovery.kind, "packaging-studio-recovery");
assert.ok(Date.parse(recovery.savedAt));
assert.equal(recovery.document.project.name, project.name);

console.log("PASS project JSON round trip, migration, validation and recovery record");
