import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true,
});
const url = process.env.APP_URL || "http://127.0.0.1:5174/";
const viewport = { width: 1440, height: 900 };
const errors = [];

async function checkBanner(page, workspace) {
  const toolbar = await page.locator(".top-bar").boundingBox();
  const banner = await page.locator(".recovery-banner").boundingBox();
  const view = await page.locator(workspace).boundingBox();
  assert.ok(toolbar.y + toolbar.height <= banner.y, "recovery leaves toolbar actions accessible");
  assert.ok(banner.y + banner.height <= view.y, "recovery leaves workspace controls accessible");
}

try {
  const page = await browser.newPage({ viewport });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.getByRole("button", { name: "设置盒型" }).click();
  const template = page.getByRole("combobox", { name: "包装盒型模板" });
  await template.click();
  await page.getByRole("option", { name: /普通平口箱/ }).click();
  await page.getByRole("radio", { name: "内尺寸" }).click();
  await page.getByLabel("项目名称").fill("结构回归");
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("packaging-studio-projects"))?.[0]?.dimMode === "inner");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("packaging-studio-projects"))[0]);
  assert.equal(saved.dielineTemplate, "rsc-0201");
  assert.equal(saved.boardThickness, 3);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  assert.match(await template.textContent(), /直插盒/);
  await page.getByRole("navigation", { name: "工作流程" }).getByRole("button", { name: /项目/ }).click();
  await page.locator(".project-item").filter({ hasText: "结构回归" }).click();
  await page.getByRole("button", { name: "设置盒型" }).click();
  assert.match(await template.textContent(), /普通平口箱/);
  assert.equal(await page.getByRole("radio", { name: "内尺寸" }).getAttribute("aria-checked"), "true");
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "packaging-studio-projects") throw new DOMException("Storage full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  await page.getByLabel("项目名称").fill("尚未保存");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByText(/保存失败：浏览器存储空间不足/).waitFor();
  assert.match(await page.locator(".titlebar-status").textContent(), /未保存/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("packaging-studio-projects"))[0].name), "结构回归");
  await page.close();

  const desktop = await browser.newPage({ viewport });
  desktop.on("pageerror", (error) => errors.push(error.message));
  await desktop.addInitScript((project) => {
    const ok = (data) => Promise.resolve({ ok: true, data });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 3;
    project.textures.front = { name: "front.jpg", url: canvas.toDataURL("image/jpeg") };
    const recovery = { savedAt: new Date().toISOString(), document: { kind: "wangwang-packaging-project", project } };
    window.packagingStudioDesktop = {
      projectLibrary: {
        list: () => ok([]),
        listTrash: () => ok([]),
        save: async ({ project: value }) => {
          window.savingProject = value;
          await new Promise((resolve) => { window.releaseSave = resolve; });
          return ok({ project: value });
        },
      },
      readRecovery: () => Promise.resolve(recovery),
      writeRecovery: (record) => { window.lastRecovery = record; return ok(); },
      clearRecovery: () => { window.lastRecovery = null; return ok(); },
      saveProjectFile: () => Promise.resolve({ error: "模拟磁盘写入失败" }),
      onSaveAndCloseRequest: (listener) => {
        window.requestCloseAction = listener;
        return () => { delete window.requestCloseAction; };
      },
      forceCloseWindow: () => { window.forceCloseCount = (window.forceCloseCount || 0) + 1; return ok(); },
    };
  }, saved);
  await desktop.goto(url);
  await desktop.getByRole("button", { name: "恢复未保存项目" }).waitFor();
  await checkBanner(desktop, ".stage-panel");
  await desktop.getByRole("button", { name: "项目中心", exact: true }).click();
  await checkBanner(desktop, ".library-workspace");
  await desktop.getByRole("button", { name: /返回工作台|返回设计/ }).click();
  await desktop.getByRole("button", { name: "专注预览", exact: true }).click();
  await checkBanner(desktop, ".stage-panel");
  await desktop.getByRole("button", { name: /退出专注/ }).click();
  await desktop.getByLabel("项目名称").fill("准备恢复");
  await desktop.waitForFunction(() => window.lastRecovery?.document.project.name === "准备恢复");
  await desktop.evaluate(() => window.requestCloseAction("discard"));
  await desktop.waitForFunction(() => window.forceCloseCount === 1);
  assert.equal(await desktop.evaluate(() => window.lastRecovery.document.project.name), "结构回归", "discarding current work keeps a pending recovery");
  desktop.once("dialog", (dialog) => dialog.dismiss());
  await desktop.getByRole("button", { name: "恢复未保存项目" }).click();
  assert.equal(await desktop.getByLabel("项目名称").inputValue(), "准备恢复");
  desktop.once("dialog", (dialog) => dialog.accept());
  await desktop.getByRole("button", { name: "恢复未保存项目" }).click();
  assert.equal(await desktop.getByLabel("项目名称").inputValue(), "结构回归");
  await desktop.getByRole("button", { name: "导出项目 JSON" }).click();
  await desktop.locator(".desktop-message").filter({ hasText: "模拟磁盘写入失败" }).waitFor();
  assert.match(await desktop.locator(".titlebar-status").textContent(), /未保存/);
  await desktop.getByRole("button", { name: "保存", exact: true }).click();
  await desktop.waitForFunction(() => Boolean(window.releaseSave));
  await desktop.getByLabel("项目名称").fill("保存过程中编辑");
  await desktop.evaluate(() => window.releaseSave());
  await desktop.getByText("项目已保存到软件内", { exact: true }).waitFor();
  assert.match(await desktop.locator(".titlebar-status").textContent(), /未保存/);
  await desktop.waitForFunction(() => window.lastRecovery?.document.project.name === "保存过程中编辑");
  await desktop.getByLabel("项目名称").fill("包装 <春季>");
  await desktop.getByRole("navigation", { name: "工作流程" }).getByRole("button", { name: /导出/ }).click();
  const download = desktop.waitForEvent("download", { timeout: 90000 });
  await desktop.getByRole("button", { name: /导出完整交付包 ZIP/ }).click();
  const bytes = await readFile(await (await download).path());
  const entries = new Map();
  // Local file headers in the studio's STORE-mode ZIP.
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18);
    const nameEnd = offset + 30 + bytes.readUInt16LE(offset + 26);
    const contentStart = nameEnd + bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, nameEnd).toString();
    entries.set(name, bytes.subarray(contentStart, contentStart + size));
    offset = contentStart + size;
  }
  assert.equal(entries.get("assets/print/front.jpg").readUInt16BE(0), 0xffd8);
  assert.equal(entries.get("model/packaging-model.glb").subarray(0, 4).toString(), "glTF");
  assert.equal(entries.get("proof/overlay.pdf").subarray(0, 5).toString(), "%PDF-");
  assert.equal(entries.get("proof/overlay.png").subarray(1, 4).toString(), "PNG");
  assert.match(entries.get("index.html").toString(), /包装 &lt;春季&gt;/);
  assert.equal(JSON.parse(entries.get("project/project.json")).project.dielineTemplate, "rsc-0201");
  const views = [...entries].filter(([name]) => name.startsWith("views/"));
  assert.equal(views.length, 6);
  for (const [, png] of views) assert.equal(png.subarray(1, 4).toString(), "PNG");
  await desktop.evaluate(() => window.requestCloseAction("discard"));
  await desktop.waitForFunction(() => window.forceCloseCount === 2);
  assert.equal(await desktop.evaluate(() => window.lastRecovery), null, "discarded work is cleared before closing");
  assert.deepEqual(errors, []);
  console.log("PASS project structure round trip, quota failure, recovery layout/confirmation, edits during save, export errors and delivery ZIP contents");
} finally {
  await browser.close();
}
