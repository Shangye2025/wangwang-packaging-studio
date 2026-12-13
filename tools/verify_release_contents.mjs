import assert from "node:assert/strict";
import fs from "node:fs";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";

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
const root = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL("../release/win-unpacked/",import.meta.url));
const archive = path.join(root,"resources","app.asar");
if (fs.existsSync(archive)) {
  const {listPackage, extractFile}=createRequire(import.meta.resolve("@electron/packager"))("@electron/asar");
  const entries = listPackage(archive).map(name=>name.replaceAll("\\","/").replace(/^\//,""));
  for (const name of ["electron/main.cjs","electron/preload.cjs","electron/project-transfer.cjs",
    "electron/pdf-outlines.cjs","src/domain/project-library.js","dist/index.html","dist/project-reader.js",
    "dist/samples/top.png","dist/samples/front-craft.png"]) {
    assert.ok(entries.includes(name),name+" is absent from the packed runtime");
    assert.ok(extractFile(archive,path.normalize(name)).byteLength>0,name);
  }
  assert.ok(!entries.some(name=>/^(?:node_modules|data|\.git|test-downloads|reports)\//.test(name)));
  const assets = path.join(root,"resources","press-tools","ghostscript");
  for (const name of ["bin/gswin64c.exe","bin/gsdll64.dll","doc/COPYING","ghostscript-10.08.0.tar.gz"]) {
    assert.ok(fs.statSync(path.join(assets,name)).size>0,"Missing external resource "+name);
  }
  console.log("PASS packaged ASAR, preload, project reader, samples and external Ghostscript resources");
} else {
  assert.equal(fs.existsSync(packagedDomainPath), true, "the generated portable package must contain the project library domain module");
}

console.log("PASS release packages contain Electron project-library runtime dependencies");
