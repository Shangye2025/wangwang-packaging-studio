import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  args: ["--enable-unsafe-swiftshader"],
});

function fits(outer, inner) {
  return inner.width > 0 && inner.height > 0 && inner.x >= outer.x - 1 && inner.y >= outer.y - 1
    && inner.x + inner.width <= outer.x + outer.width + 1
    && inner.y + inner.height <= outer.y + outer.height + 1;
}

try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("packaging-studio-inspector-width", "520");
    window.packagingStudioDesktop = {
      listTabRecoveries: async () => [{tabId:null, record:{ document: { project: { name: "恢复布局测试" } }, savedAt: "2026-01-01" }}],
    };
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5174");
  await page.getByRole("button", { name: "设置盒型" }).click();

  const length = page.getByLabel("长度", { exact: true });
  const original = await length.inputValue();
  await length.focus();
  await length.press("Tab");
  await length.fill("456");
  await length.press("Escape");
  assert.equal(await length.inputValue(), original);
  assert.equal(await page.locator(".titlebar-status").innerText(), "新项目", "cancelling a draft keeps the untitled project pristine");
  await length.fill("35.5");
  await length.press("Enter");
  assert.equal(await length.inputValue(), "35.5");
  for (const raw of ["5000", "6000"]) {
    await length.fill(raw);
    await length.press("Enter");
    assert.equal(await length.inputValue(), "1200");
  }
  const thickness = page.getByLabel("纸板厚度毫米");
  await thickness.fill("0.7");
  await thickness.press("Tab");
  await thickness.fill("");
  await thickness.press("Tab");
  assert.equal(await thickness.inputValue(), "0.7");
  await page.getByRole("radio", { name: "制造尺寸" }).press("ArrowRight");
  assert.equal(await page.getByRole("radio", { name: "内尺寸" }).getAttribute("aria-checked"), "true");

  const template = page.getByRole("combobox", { name: "包装盒型模板" });
  await template.click();
  await template.press("End");
  assert.ok(await template.getAttribute("aria-activedescendant"));
  await template.press("Tab");
  assert.equal(await page.getByRole("listbox").count(), 0);
  await template.press("ArrowDown");
  await template.press("End");
  const lastLabel = await page.getByRole("option").last().locator(".glass-select-option-label").innerText();
  await template.press("Enter");
  assert.equal(await template.innerText(), lastLabel);

  const theme = page.getByRole("button", { name: "切换界面主题" });
  await theme.click();
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator(":focus").getAttribute("role"), "menuitemradio");
  await page.keyboard.press("Escape");
  assert.equal(await theme.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator(":focus").getAttribute("aria-label"), "切换界面主题");

  await page.getByRole("tab", { name: "3D 预览" }).press("End");
  assert.equal(await page.getByRole("tab", { name: "2D+3D 分屏" }).getAttribute("aria-selected"), "true");
  const image = page.getByAltText("2D 印刷平面刀模展开图");
  await image.waitFor();
  for (const width of [1180, 1440]) {
    await page.setViewportSize({ width, height: 760 });
    const viewport = await page.locator(".dieline-2d-viewport").boundingBox();
    assert.ok(fits(viewport, await image.boundingBox()), `2D fit at ${width}px`);
    const stage = await page.locator(".stage-panel").boundingBox();
    assert.ok(fits(stage, await page.locator(".stage-actions").boundingBox()), `stage toolbar at ${width}px`);
    const pane = await page.locator(".stage-layer-3d").boundingBox();
    assert.ok(fits(pane, await page.locator(".stage-open-control").boundingBox()), `3D controls at ${width}px`);
  }
  const drawer = page.getByRole("button", { name: "刀模工具" });
  await drawer.click();
  await page.getByRole("combobox", { name: "选择刀模盒型" }).click();
  await page.keyboard.press("Escape");
  assert.equal(await drawer.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await drawer.getAttribute("aria-expanded"), "false");
  const recovery = await page.locator(".recovery-banner").boundingBox();
  const toolbar = await page.locator(".top-bar").boundingBox();
  assert.ok(toolbar.y + toolbar.height <= recovery.y);
  assert.deepEqual(errors, []);
  console.log("PASS numeric editing, keyboard menus, view switching and split-view bounds");
} finally {
  await browser.close();
}
