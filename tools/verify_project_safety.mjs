import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");

const libraryHook = read("../src/hooks/useProjectLibrary.js");
const projectController = read("../src/hooks/useProjectController.js");
const mainView = read("../src/main.jsx");
const electronMain = read("../electron/main.cjs");
const libraryStyles = read("../src/project-library.css");

assert.doesNotMatch(
  libraryHook,
  /loadProject\(stored\.project,\s*true\)/,
  "opening a library project must not bypass the unsaved-changes guard",
);
assert.match(
  projectController,
  /if \(!skipConfirm && !confirmDiscardUnsaved\("切换项目"\)\) return false;/,
  "loadProject must report a canceled switch",
);
assert.match(
  mainView,
  /const opened = await projectLibrary\.openProject\(projectId\);[\s\S]*?if \(opened\) setWorkspaceView\("design"\);/,
  "the project center must stay open when switching is canceled",
);
assert.match(
  libraryHook,
  /projectId === activeProjectId[\s\S]*?setProjectName\(name\)/,
  "renaming the active library project must update the editor name",
);
assert.match(
  libraryHook,
  /projectId === activeProjectId[\s\S]*?resetProjectState\(\)/,
  "trashing the active library project must reset the editor state",
);
assert.match(electronMain, /app\.requestSingleInstanceLock\(\)/, "Electron must use a single-instance lock");
assert.match(electronMain, /app\.on\("second-instance"/, "the existing window must handle a second launch");
assert.match(
  libraryStyles,
  /\.library-heading h2\s*\{[^}]*color:\s*#(?:f|e|d|c)/i,
  "project center and history headings need an explicit light text color",
);

console.log("PASS project switching, active state, single-instance, and library contrast safeguards");
