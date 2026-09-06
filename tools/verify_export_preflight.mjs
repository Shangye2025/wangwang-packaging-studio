import assert from "node:assert/strict";
import { runExportPreflight } from "../src/domain/export-preflight.js";

const faces = ["top", "front", "right", "left", "back", "bottom"];
const base = {
  dimensions: { length: 480, width: 330, height: 120 },
  textures: Object.fromEntries(faces.map((face) => [face, { name: `${face}.png`, url: "data:image/png;base64,dGVzdA==", pixelWidth: 6000, pixelHeight: 4000 }])),
  craftLayers: Object.fromEntries(faces.map((face) => [face, null])),
};

assert.equal(runExportPreflight(base).errors.length, 0);
assert.equal(runExportPreflight(base).warnings.length, 0);

const invalid = runExportPreflight({ ...base, dimensions: { length: 0, width: 330, height: 120 } });
assert.ok(invalid.errors.some((item) => item.id === "invalid-dimensions"));

const missing = runExportPreflight({ ...base, textures: { ...base.textures, front: null } });
assert.ok(missing.warnings.some((item) => item.id === "missing-print-faces" && item.step === "print"));

const legacy = runExportPreflight({ ...base, craftLayers: { ...base.craftLayers, front: { kind: "legacy", url: "data:image/png;base64,x" } } });
assert.ok(legacy.warnings.some((item) => item.id === "legacy-craft"));

const lowResolution = runExportPreflight({ ...base, textures: { ...base.textures, front: { ...base.textures.front, pixelWidth: 200, pixelHeight: 100 } } });
assert.ok(lowResolution.warnings.some((item) => item.id === "low-resolution"));
const workflowWarnings = runExportPreflight({ ...base, isDirty: true, aiResult: { dataUrl: "data:image/png;base64,new" } });
assert.ok(workflowWarnings.warnings.some((item) => item.id === "unsaved-project"));
assert.ok(workflowWarnings.warnings.some((item) => item.id === "unapplied-ai-result"));

console.log("PASS export preflight covers dimensions, faces, legacy craft, resolution and valid projects");
