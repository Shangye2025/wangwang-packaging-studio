import fs from "node:fs/promises";
import path from "node:path";
import electronPath from "electron";

const root = process.cwd();
const outputDir = path.join(root, "release", "WangWangPackagingStudio-win32-x64");
const appDir = path.join(outputDir, "resources", "app");
const electronRuntimeDir = path.dirname(electronPath);

await fs.rm(outputDir, { recursive: true, force: true });
await fs.mkdir(appDir, { recursive: true });

await fs.cp(electronRuntimeDir, outputDir, { recursive: true });
await fs.copyFile(path.join(root, "LICENSE"), path.join(outputDir, "LICENSE.txt"));
await fs.copyFile(path.join(root, "docs", "作者与许可.txt"), path.join(outputDir, "作者与许可.txt"));
await fs.copyFile(path.join(root, "docs", "使用说明书.md"), path.join(outputDir, "使用说明.md"));
await fs.cp(path.join(root, "dist"), path.join(appDir, "dist"), { recursive: true });
await fs.cp(path.join(root, "electron"), path.join(appDir, "electron"), { recursive: true });
await fs.cp(path.join(root, "build"), path.join(appDir, "build"), { recursive: true });
await fs.mkdir(path.join(appDir, "src", "domain"), { recursive: true });
await fs.copyFile(
  path.join(root, "src", "domain", "project-library.js"),
  path.join(appDir, "src", "domain", "project-library.js"),
);

const appPackage = {
  name: "packaging-studio-mvp",
  productName: "汪汪队包装生成",
  version: "0.1.0",
  type: "module",
  main: "electron/main.cjs",
};

await fs.writeFile(path.join(appDir, "package.json"), JSON.stringify(appPackage, null, 2), "utf8");

const defaultExe = path.join(outputDir, "electron.exe");
const appExe = path.join(outputDir, "WangWangPackagingStudio.exe");
await fs.rm(appExe, { force: true });
await fs.rename(defaultExe, appExe);

console.log(`Created portable Windows package: ${outputDir}`);
