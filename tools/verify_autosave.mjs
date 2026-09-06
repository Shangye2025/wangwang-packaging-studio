import assert from "node:assert/strict";
import fs from "node:fs";

const domain = await import("../src/domain/autosave.js");
const { DEFAULT_AUTOSAVE_SETTINGS, parseAutosaveSettings, shouldRunAutosave } = domain;

assert.deepEqual(parseAutosaveSettings(null), DEFAULT_AUTOSAVE_SETTINGS);
assert.deepEqual(parseAutosaveSettings("broken"), DEFAULT_AUTOSAVE_SETTINGS);
assert.deepEqual(parseAutosaveSettings('{"enabled":false,"intervalMinutes":10}'), { enabled: false, intervalMinutes: 10 });
assert.deepEqual(parseAutosaveSettings('{"enabled":true,"intervalMinutes":5}'), { enabled: true, intervalMinutes: 5 });
assert.deepEqual(parseAutosaveSettings('{"enabled":true,"intervalMinutes":7}'), DEFAULT_AUTOSAVE_SETTINGS);

const ready = { available: true, activeProjectId: "project-1", isDirty: true, projectBusy: "", aiBusy: false, exportBusy: "" };
assert.equal(shouldRunAutosave(ready), true);
assert.equal(shouldRunAutosave({ ...ready, activeProjectId: null }), false, "temporary projects wait for their first manual save");
assert.equal(shouldRunAutosave({ ...ready, isDirty: false }), false, "clean projects are not written again");
assert.equal(shouldRunAutosave({ ...ready, projectBusy: "正在保存" }), false, "project writes are mutually exclusive");
assert.equal(shouldRunAutosave({ ...ready, aiBusy: true }), false, "AI work skips the current autosave cycle");
assert.equal(shouldRunAutosave({ ...ready, exportBusy: "正在导出" }), false, "exports skip the current autosave cycle");

const hookSource = fs.readFileSync(new URL("../src/hooks/useAutosave.js", import.meta.url), "utf8");
const librarySource = fs.readFileSync(new URL("../src/hooks/useProjectLibrary.js", import.meta.url), "utf8");
const inspectorSource = fs.readFileSync(new URL("../src/components/ProjectInspector.jsx", import.meta.url), "utf8");
const mainSource = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const historySource = fs.readFileSync(new URL("../src/components/VersionHistoryView.jsx", import.meta.url), "utf8");

assert.match(hookSource, /packaging-studio-autosave-settings/);
assert.match(hookSource, /window\.setInterval/);
assert.match(hookSource, /window\.clearInterval/);
assert.match(hookSource, /latestRef\.current/, "timer reads the latest application state");
assert.match(librarySource, /source\s*=\s*"manual"/);
assert.match(librarySource, /source:\s*forceNew\s*\?\s*"save-as"\s*:\s*source/);
assert.match(librarySource, /if \(source === "manual"\)/, "autosave does not show a success toast");
assert.match(librarySource, /saveInFlightRef/, "project saves have an explicit mutex");
assert.match(librarySource, /silentError:\s*source === "autosave"/, "autosave failures remain in the project panel instead of showing a toast");
assert.match(inspectorSource, /自动保存/);
assert.match(inspectorSource, /GlassSelect/);
assert.match(mainSource, /useAutosave/);
assert.match(mainSource, /autosave=\{autosave\}/);
assert.match(historySource, /autosave:\s*"自动保存"/);

console.log("PASS configurable autosave settings, eligibility, scheduling, mutex, source, and UI wiring");
