import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true,
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    const ok = (data) => Promise.resolve({ ok: true, data });
    window.packagingStudioDesktop = { projectLibrary: { list: () => ok([]), listTrash: () => ok([]) } };
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5174/", { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.removeItem("packaging-studio-autosave-settings"));
  await page.reload({ waitUntil: "networkidle" });

  if (await page.locator(".autosave-section").count() !== 1) throw new Error("自动保存设置未显示");
  const toggle = page.locator(".autosave-section input[type=checkbox]");
  const interval = page.locator(".autosave-section .glass-select-trigger");
  if (!(await toggle.isChecked())) throw new Error("自动保存没有默认开启");
  if (!(await interval.textContent()).includes("3")) throw new Error("默认间隔不是 3 分钟");

  await toggle.uncheck();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("packaging-studio-autosave-settings")).enabled === false);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("packaging-studio-autosave-settings")));
  if (saved.intervalMinutes !== 3) throw new Error(`自动保存设置没有完整持久化：${JSON.stringify(saved)}`);
  if (!(await interval.isDisabled())) throw new Error("关闭后仍可修改自动保存间隔");

  await page.reload({ waitUntil: "networkidle" });
  if (await page.locator(".autosave-section input[type=checkbox]").isChecked()) throw new Error("重载后没有恢复关闭状态");
  console.log("PASS autosave controls render, persist, disable, and restore in a desktop API environment");
} finally {
  await browser.close();
}
