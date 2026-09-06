import assert from "node:assert/strict";
import fs from "node:fs";

const packageJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const manualPackSource = fs.readFileSync(new URL("./create_manual_win_package.mjs", import.meta.url), "utf8");
const packagedDomainPath = new URL("../release/WangWangPackagingStudio-win32-x64/resources/app/src/domain/project-library.js", import.meta.url);

assert.equal(
  packageJson.build.files.includes("src/domain/project-library.js"),
  true,
  "electron-builder must include the project library domain module",
);
assert.equal(
  manualPackSource.includes('path.join(root, "src", "domain", "project-library.js")'),
  true,
  "the portable package script must copy the project library domain module",
);
assert.equal(fs.existsSync(packagedDomainPath), true, "the generated portable package must contain the project library domain module");

console.log("PASS release packages contain Electron project-library runtime dependencies");
