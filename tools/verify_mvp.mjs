import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { chromium } from "playwright-core";

const root = path.resolve(process.env.VERIFY_OUTPUT_DIR || process.cwd());
const reportsDir = path.join(root, "reports");
const screenshotsDir = path.join(root, "screenshots");
const downloadsDir = path.join(root, "test-downloads");

for (const dir of [reportsDir, screenshotsDir, downloadsDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const browserPath = process.env.BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const appUrl = process.env.APP_URL || "http://127.0.0.1:5174/";
const results = [];

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
}

function parseGlbJson(filePath) {
  const buffer = fs.readFileSync(filePath);
  const magic = buffer.subarray(0, 4).toString("utf8");
  const version = buffer.readUInt32LE(4);
  const length = buffer.readUInt32LE(8);
  if (magic !== "glTF" || version !== 2 || length !== buffer.length) {
    throw new Error(`Invalid GLB header: magic=${magic} version=${version} length=${length}/${buffer.length}`);
  }
  let offset = 12;
  while (offset < buffer.length) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.subarray(offset + 4, offset + 8).toString("utf8");
    const chunk = buffer.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === "JSON") {
      return JSON.parse(chunk.toString("utf8").trim());
    }
    offset += 8 + chunkLength;
  }
  throw new Error("GLB JSON chunk not found");
}

function parseZipEntries(filePath) {
  const buffer = fs.readFileSync(filePath);
  const names = [];
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) break;
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString("utf8");
    names.push(name);
    offset += 30 + nameLength + extraLength + compressedSize;
  }
  return names;
}

function getPngCornerAlpha(filePath) {
  const buffer = fs.readFileSync(filePath);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  if (bitDepth !== 8 || colorType !== 6) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }

  let offset = 8;
  const idatChunks = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const chunk = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IDAT") idatChunks.push(chunk);
    if (type === "IEND") break;
    offset += 12 + length;
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const rows = [];
  let cursor = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[cursor];
    cursor += 1;
    const row = Buffer.from(inflated.subarray(cursor, cursor + stride));
    cursor += stride;
    const prev = rows[y - 1] || Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bytesPerPixel ? row[x - bytesPerPixel] : 0;
      const up = prev[x] || 0;
      const upLeft = x >= bytesPerPixel ? prev[x - bytesPerPixel] || 0 : 0;
      if (filter === 1) row[x] = (row[x] + left) & 255;
      else if (filter === 2) row[x] = (row[x] + up) & 255;
      else if (filter === 3) row[x] = (row[x] + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        row[x] = (row[x] + predictor) & 255;
      }
    }
    rows.push(row);
  }

  const topLeft = rows[0][3];
  const topRight = rows[0][stride - 1];
  const bottomLeft = rows[height - 1][3];
  const bottomRight = rows[height - 1][stride - 1];
  return { topLeft, topRight, bottomLeft, bottomRight };
}

async function clickAndSaveDownload(page, buttonName, fallbackName) {
  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("button", { name: buttonName }).first().click();
  const download = await downloadPromise;
  const suggested = download.suggestedFilename() || fallbackName;
  const target = path.join(downloadsDir, suggested);
  await download.saveAs(target);
  return target;
}

async function clickExportMenuDownload(page, buttonName, fallbackName) {
  await page.locator(".export-menu > button").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await page.locator(".export-menu-list button").filter({ hasText: buttonName }).click();
  const download = await downloadPromise;
  const suggested = download.suggestedFilename() || fallbackName;
  const target = path.join(downloadsDir, suggested);
  await download.saveAs(target);
  return target;
}

async function clickInspectorPrimaryDownload(page, fallbackName) {
  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("button", { name: /导出 3D (参考图|软打样) PNG/ }).click();
  const download = await downloadPromise;
  const suggested = download.suggestedFilename() || fallbackName;
  const target = path.join(downloadsDir, suggested);
  await download.saveAs(target);
  return target;
}

async function chooseGlassOption(page, label, optionName) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: optionName }).click();
}

const browser = await chromium.launch({
  executablePath: browserPath,
  headless: true,
});

try {
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const failedRequests = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("requestfailed", (request) => {
    failedRequests.push(`${request.url()} ${request.failure()?.errorText || ""}`.trim());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`);
  });

  await page.goto(appUrl, { waitUntil: "networkidle" });
  await page.screenshot({ path: path.join(screenshotsDir, "verify_01_initial.png"), fullPage: true });
  record("page loads", await page.getByText("汪汪队包装生成").isVisible());
  const toolbarLayout = await page.evaluate(() => {
    const rect = (selector) => {
      const bounds = document.querySelector(selector).getBoundingClientRect();
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, bottom: bounds.bottom };
    };
    return {
      bar: rect(".top-bar"),
      input: rect(".project-name-field input"),
      actions: rect(".top-actions"),
      projectStatusCount: document.querySelectorAll(".project-save-state").length,
      titleStatusCount: document.querySelectorAll(".titlebar-status").length,
    };
  });
  record("project toolbar remains compact", toolbarLayout.bar.height <= 54, JSON.stringify(toolbarLayout.bar));
  record("project title and actions share one baseline", Math.abs((toolbarLayout.input.y + toolbarLayout.input.height / 2) - (toolbarLayout.actions.y + toolbarLayout.actions.height / 2)) <= 2, JSON.stringify({ input: toolbarLayout.input, actions: toolbarLayout.actions }));
  record("project title field does not consume the command bar", toolbarLayout.input.width <= 360, `${toolbarLayout.input.width}px`);
  record("save state has one authoritative location", toolbarLayout.projectStatusCount === 0 && toolbarLayout.titleStatusCount === 1, JSON.stringify({ project: toolbarLayout.projectStatusCount, title: toolbarLayout.titleStatusCount }));
  record("save as is not exposed as a primary toolbar action", await page.locator(".top-actions > button", { hasText: "另存" }).count() === 0);
  const desktopOnlyButtons = await page.getByRole("button", { name: /Export JSON|Import JSON|Export Folder|Open Folder/ }).count();
  record("browser build hides desktop-only JSON buttons", desktopOnlyButtons === 0, `${desktopOnlyButtons} buttons`);
  const projectInspector = page.locator(".inspector-panel .inspector-card").first();
  const duplicatedProjectActions = await projectInspector.getByRole("button", { name: /保存当前项目|另存|新建/ }).count();
  record("project inspector does not duplicate toolbar commands", duplicatedProjectActions === 0, `${duplicatedProjectActions} duplicate actions`);
  record("empty project exposes a real box setup action", await projectInspector.getByRole("button", { name: "设置盒型" }).isVisible());
  record("empty project exposes a real sample action", await projectInspector.getByRole("button", { name: "载入示例包装" }).isVisible());
  const workflowStatusLabels = await page.locator(".step-list .step-status").allInnerTexts();
  record("all workflow steps expose readiness status", workflowStatusLabels.length === 6 && workflowStatusLabels.every(Boolean), workflowStatusLabels.join("、"));
  const workflowTitleLayout = await page.locator(".step-list strong").evaluateAll((elements) => elements.map((element) => ({
    text: element.textContent.trim(),
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  })));
  record("workflow step names remain fully visible", workflowTitleLayout.every((item) => item.clientWidth >= item.scrollWidth), JSON.stringify(workflowTitleLayout));
  record("workspace exposes a real inspector resize separator", await page.getByRole("separator", { name: "调整检查器宽度" }).count() === 1);
  record("workspace exposes preview focus mode", await page.getByRole("button", { name: /专注预览/ }).count() === 1);

  await page.keyboard.press("?");
  await page.waitForSelector(".help-modal", { timeout: 5000 });
  const helpTitle = await page.locator("#help-title").innerText();
  await page.screenshot({ path: path.join(screenshotsDir, "verify_00_help_modal.png"), fullPage: true });
  record("help modal opens with shortcut", helpTitle === "帮助与快捷键", helpTitle);
  const helpAudit = await page.evaluate(() => {
    const modal = document.querySelector(".help-modal");
    const body = document.querySelector(".help-modal-body");
    const key = document.querySelector(".help-modal kbd");
    const rgb = (value) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const luminance = (value) => {
      const channels = rgb(value).map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const keyStyle = key ? getComputedStyle(key) : null;
    const keyContrast = keyStyle ? (Math.max(luminance(keyStyle.color), luminance(keyStyle.backgroundColor)) + 0.05) / (Math.min(luminance(keyStyle.color), luminance(keyStyle.backgroundColor)) + 0.05) : 0;
    const modalRect = modal?.getBoundingClientRect();
    return {
      sections: Array.from(document.querySelectorAll(".help-section h3")).map((heading) => heading.textContent.trim()),
      bodyOverflow: body ? getComputedStyle(body).overflowY : "missing",
      bodyScrollHeight: body?.scrollHeight || 0,
      bodyClientHeight: body?.clientHeight || 0,
      modalBottom: modalRect?.bottom || 0,
      viewportHeight: innerHeight,
      keyContrast,
    };
  });
  const requiredHelpSections = ["快速开始", "六步工作流", "3D 预览", "AI 生成", "工艺与蒙版", "导出文件", "快捷键", "常见问题"];
  record("help includes complete product guidance", requiredHelpSections.every((section) => helpAudit.sections.includes(section)), helpAudit.sections.join("、"));
  record("help content has an independent scroll surface", helpAudit.bodyOverflow === "auto" && helpAudit.bodyScrollHeight > helpAudit.bodyClientHeight, JSON.stringify({ overflow: helpAudit.bodyOverflow, scroll: helpAudit.bodyScrollHeight, client: helpAudit.bodyClientHeight }));
  record("help dialog remains inside the viewport", helpAudit.modalBottom <= helpAudit.viewportHeight, `${helpAudit.modalBottom}/${helpAudit.viewportHeight}`);
  record("help keycaps remain readable in dark mode", helpAudit.keyContrast >= 4.5, `contrast=${helpAudit.keyContrast.toFixed(2)}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  record("help modal closes with Escape", await page.locator(".help-modal").count() === 0);

  await page.keyboard.press("Control+Shift+E");
  await page.waitForTimeout(150);
  const exportHeadingAfterShortcut = await page.locator(".inspector-card .card-heading strong").innerText();
  record("export shortcut opens export panel", exportHeadingAfterShortcut.includes("导出") && await page.getByRole("button", { name: "导出 3D 参考图 PNG" }).isVisible(), exportHeadingAfterShortcut);
  const exportCheckSection = page.getByRole("button", { name: /导出检查/ });
  record("export inspector exposes a disclosure preflight section", await exportCheckSection.count() === 1 && await exportCheckSection.getAttribute("aria-expanded") !== null);

  await page.getByRole("button", { name: "更多项目操作" }).click();
  await page.locator(".more-menu-list").getByRole("button", { name: "载入示例包装" }).click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(screenshotsDir, "verify_02_sample_loaded.png"), fullPage: true });
  const loadedText = await page.locator(".workflow-summary").innerText();
  record("sample project loads six faces", loadedText.includes("已载入 6/6 个印刷面"), loadedText.replace(/\s+/g, " "));
  const projectNameValue = await page.locator(".project-name-field input").inputValue();
  record("project name updated", projectNameValue === "苹果包装测试样机", projectNameValue);

  await page.locator(".step-list button").filter({ hasText: "印刷图" }).click();
  const printSectionNames = ["包装面", "图片与蒙版", "变换"];
  const printSectionsReady = await Promise.all(printSectionNames.map(async (name) => {
    const control = page.locator(".print-craft-inspector .inspector-section-toggle").filter({hasText:name});
    return await control.count() === 1 && await control.getAttribute("aria-expanded") !== null;
  }));
  record("print inspector groups face image and transform controls", printSectionsReady.every(Boolean), printSectionNames.join("、"));

  await page.locator(".step-list button").filter({ hasText: "工艺" }).click();
  const craftMaterialSection = page.getByRole("button", { name: /材质与强度/ });
  record("craft inspector groups material controls", await craftMaterialSection.count() === 1 && await craftMaterialSection.getAttribute("aria-expanded") !== null);

  await page.locator(".step-list button").filter({ hasText: "盒型" }).click();
  await page.getByRole("combobox", { name: "盒型", exact: true }).click();
  await page.locator(".glass-select-menu").waitFor({ state: "visible" });
  await page.waitForTimeout(220);
  record("glass box menu opens in app", await page.locator(".glass-select-menu").isVisible());
  await page.screenshot({ path: path.join(screenshotsDir, "verify_03_glass_box_menu.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await chooseGlassOption(page, "盒型", "天地盖");
  await page.waitForTimeout(200);
  record(
    "glass box selector changes package type",
    (await page.getByRole("combobox", { name: "盒型", exact: true }).innerText()) === "天地盖",
    await page.getByRole("combobox", { name: "盒型", exact: true }).innerText(),
  );
  record("native select controls replaced", await page.locator("select").count() === 0, `${await page.locator("select").count()} native selects`);

  const lengthInput = page.locator(".dimension-grid input").first();
  const dimensionBeforeEdit = await page.locator(".workflow-summary").innerText();
  await lengthInput.focus();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("520");
  await page.waitForTimeout(180);
  const dimensionDuringEdit = await page.locator(".workflow-summary").innerText();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(160);
  const dimensionAfterCommit = await page.locator(".workflow-summary").innerText();
  record(
    "dimension editing commits only on Enter or blur",
    dimensionDuringEdit === dimensionBeforeEdit && dimensionAfterCommit.includes("520 x"),
    `${dimensionBeforeEdit} -> ${dimensionDuringEdit} -> ${dimensionAfterCommit}`,
  );
  await lengthInput.blur();
  await page.keyboard.press("Control+Z");
  await page.waitForTimeout(160);
  const dimensionAfterUndo = await page.locator(".workflow-summary").innerText();
  await page.keyboard.press("Control+Shift+Z");
  await page.waitForTimeout(160);
  const dimensionAfterRedo = await page.locator(".workflow-summary").innerText();
  record("global undo and redo restore project dimensions", dimensionAfterUndo.includes("484 x") && dimensionAfterRedo.includes("520 x"), `${dimensionAfterUndo} -> ${dimensionAfterRedo}`);

  const exposureRange = page.locator(".range-label input[type=range]").nth(1);
  await exposureRange.focus();
  await page.keyboard.press("Home");
  await page.waitForTimeout(120);
  const exposureValue = await page.locator(".range-label output").innerText();
  record("exposure control updates its live value", exposureValue === "0.35", exposureValue);

  await page.locator(".step-list button").filter({ hasText: "AI" }).click();
  const aiDisclosureNames = ["连接设置", "生成结果"];
  const aiSectionsReady = await Promise.all(aiDisclosureNames.map(async (name) => {
    const control = page.getByRole("button", { name: new RegExp(name) });
    return await control.count() === 1 && await control.getAttribute("aria-expanded") !== null;
  }));
  record("AI inspector separates connection and results", aiSectionsReady.every(Boolean), aiDisclosureNames.join("、"));
  const aiScrollMetrics = await page.locator(".inspector-panel").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    return { clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop, overflowY: getComputedStyle(element).overflowY };
  });
  await page.screenshot({ path: path.join(screenshotsDir, "verify_04_ai_workflow.png"), fullPage: true });
  record(
    "AI inspector scrolls to assistant actions",
    aiScrollMetrics.overflowY === "auto" && (aiScrollMetrics.scrollHeight <= aiScrollMetrics.clientHeight || aiScrollMetrics.scrollTop > 0) && await page.locator(".agent-task-grid").isVisible(),
    JSON.stringify(aiScrollMetrics),
  );
  await page.getByRole("tab", { name: "生图" }).click();
  await page.getByRole("button", { name: "整理提示词" }).click();
  await page.waitForTimeout(100);
  record(
    "prompt organization keeps image generation action unobstructed",
    await page.locator(".toast-stack").count() === 0 && await page.getByRole("button", { name: /生成图片$/ }).isVisible(),
    `toasts=${await page.locator(".toast-stack").count()}`,
  );

  await page.getByRole("button", { name: "工艺层" }).click();
  await page.waitForTimeout(300);
  const craftButtonCount = await page.getByText("工艺层").count();
  record("craft layer mode has upload controls", craftButtonCount > 0, `${craftButtonCount} craft labels`);
  const craftPreviewModes = ["印刷图", "底色", "蒙版", "合成"];
  const craftPreviewReady = await Promise.all(craftPreviewModes.map((name) => page.getByRole("tab", { name, exact: true }).count()));
  record("craft inspector provides print base mask and composite previews", craftPreviewReady.every((count) => count > 0), craftPreviewModes.join("、"));

  const pngPath = await clickExportMenuDownload(page, "导出 3D PNG", "packaging-render.png");
  const pngSize = fs.statSync(pngPath).size;
  record("PNG export creates file", pngSize > 50_000, `${path.basename(pngPath)} ${pngSize} bytes`);

  const glbPath = await clickExportMenuDownload(page, "导出 GLB", "packaging-model.glb");
  const glbSize = fs.statSync(glbPath).size;
  const glbMagic = fs.readFileSync(glbPath).subarray(0, 4).toString("utf8");
  record("GLB export creates file", glbSize > 10_000, `${path.basename(glbPath)} ${glbSize} bytes`);
  record("GLB file has binary magic", glbMagic === "glTF", `magic=${glbMagic}`);
  const glbJson = parseGlbJson(glbPath);
  const nodeNames = (glbJson.nodes || []).map((node) => node.name).filter(Boolean);
  record("GLB contains package model node", nodeNames.includes("package-model"), nodeNames.join(", "));
  const craftNodes = glbJson.nodes.filter((node) => node.name?.endsWith("-craft") && node.mesh != null);
  record("GLB embeds craft mask textures on moving panels", craftNodes.length >= 3 && craftNodes.every((node) =>
    glbJson.meshes[node.mesh].primitives.some(({ material }) =>
      glbJson.materials[material]?.pbrMetallicRoughness?.baseColorTexture != null)), craftNodes.map((node) => node.name).join(", "));
  record("GLB contains embedded images", (glbJson.images || []).length >= 6, `${(glbJson.images || []).length} images`);
  record("GLB contains materials", (glbJson.materials || []).length >= 6, `${(glbJson.materials || []).length} materials`);

  const deliveryZipPath = await clickExportMenuDownload(page, "客户交付包 ZIP", "delivery.zip");
  const deliveryEntries = parseZipEntries(deliveryZipPath);
  const requiredDeliveryEntries = [
    "index.html",
    "README.txt",
    "project/project.json",
    "project/ai-prompts.md",
    "views/hero.png",
    "views/transparent.png",
    "views/view-hero.png",
    "model/packaging-model.glb",
    "model/glb-preview.html",
    "proof/overlay.pdf",
    "dieline/print-dieline.svg",
    "proof/overlay.png",
    "dieline/cad-dieline.dxf",
  ];
  const missingDeliveryEntries = requiredDeliveryEntries.filter((name) => !deliveryEntries.includes(name));
  record(
    "delivery ZIP contains required files",
    missingDeliveryEntries.length === 0,
    missingDeliveryEntries.length ? `missing: ${missingDeliveryEntries.join(", ")}` : `${deliveryEntries.length} entries`,
  );

  await page.locator(".face-grid .face-tile").filter({hasText:"顶面"}).click();
  const clearCraft=page.getByRole("button",{name:"清除顶面工艺层",exact:true});
  const craftImagesBeforeClear = await page.locator(".face-tile-preview img").count();
  await clearCraft.click();
  await page.waitForTimeout(200);
  const craftImagesAfterClear = await page.locator(".face-tile-preview img").count();
  record(
    "clear current layer button removes one craft mask",
    craftImagesAfterClear === craftImagesBeforeClear - 1,
    `${craftImagesBeforeClear} -> ${craftImagesAfterClear}`,
  );
  const presetBorderButton = page.getByRole("button", { name: "添加工艺边框" });
  record("empty craft face offers real craft presets", await presetBorderButton.isVisible(), `${await presetBorderButton.count()} preset buttons`);
  await presetBorderButton.click();
  await page.waitForTimeout(160);
  record("craft border preset creates a craft mask", await clearCraft.count() === 1, "one clear action for the selected face");
  await page.getByRole("button", { name: "自由编辑蒙版" }).click();
  const maskCanvas = page.locator(".mask-canvas-shell canvas");
  await maskCanvas.waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  record("craft mask editor closes with Escape", await page.locator(".mask-editor-backdrop").count() === 0, `editor=${await page.locator(".mask-editor-backdrop").count()}`);
  await page.getByRole("button", { name: "自由编辑蒙版" }).click();
  await maskCanvas.waitFor({ state: "visible" });
  const maskBackdropBox = await page.locator(".mask-editor-backdrop").boundingBox();
  await page.mouse.click(maskBackdropBox.x + 4, maskBackdropBox.y + 4);
  await page.waitForTimeout(80);
  record("craft mask editor closes from backdrop", await page.locator(".mask-editor-backdrop").count() === 0, `editor=${await page.locator(".mask-editor-backdrop").count()}`);
  await page.getByRole("button", { name: "自由编辑蒙版" }).click();
  await maskCanvas.waitFor({ state: "visible" });
  await maskCanvas.click({ position: { x: 120, y: 120 } });
  await page.getByRole("button", { name: "保存蒙版" }).click();
  await page.waitForTimeout(160);
  record("craft mask editor draws and saves a real mask", await page.locator(".mask-editor-backdrop").count() === 0 && await clearCraft.count() === 1, `editor=${await page.locator(".mask-editor-backdrop").count()}`);

  await page.locator(".step-list button").filter({ hasText: "导出" }).click();
  await chooseGlassOption(page, "PNG 背景", "透明背景");
  const transparentPngPath = await clickInspectorPrimaryDownload(page, "packaging-render-transparent.png");
  const transparentPngSize = fs.statSync(transparentPngPath).size;
  record(
    "transparent PNG export creates file",
    path.basename(transparentPngPath).includes("transparent") && transparentPngSize > 50_000,
    `${path.basename(transparentPngPath)} ${transparentPngSize} bytes`,
  );
  const cornerAlpha = getPngCornerAlpha(transparentPngPath);
  record(
    "transparent PNG has transparent corners",
    Object.values(cornerAlpha).every((alpha) => alpha === 0),
    JSON.stringify(cornerAlpha),
  );
  const unnamedRanges = await page.locator('input[type="range"]').evaluateAll((inputs) => inputs.filter((input) => !input.labels?.length && !input.getAttribute("aria-label") && !input.getAttribute("aria-labelledby")).length);
  record("all range controls have accessible names", unnamedRanges === 0, `${unnamedRanges} unnamed ranges`);
  const undersizedButtons = await page.locator("button:visible").evaluateAll((buttons) => buttons.filter((button) => { const rect = button.getBoundingClientRect(); return rect.width < 32 || rect.height < 32; }).map((button) => button.getAttribute("aria-label") || button.textContent.trim()).slice(0, 8));
  record("visible command targets are at least 32 pixels", undersizedButtons.length === 0, undersizedButtons.join("、"));
  await page.setViewportSize({ width: 720, height: 450 });
  await page.waitForTimeout(250);
  const zoomAudit = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, exportVisible: Boolean(document.querySelector(".export-menu > button")?.getBoundingClientRect().width) }));
  record("workspace reflows at 200 percent zoom", zoomAudit.scrollWidth <= zoomAudit.clientWidth + 2 && zoomAudit.exportVisible, JSON.stringify(zoomAudit));
  await page.setViewportSize({ width: 1440, height: 900 });

  const relevantConsoleErrors = consoleErrors.filter((message) => !message.includes("favicon.ico"));
  const relevantFailedRequests = failedRequests.filter((message) => !message.includes("favicon.ico"));
  record(
    "no browser console errors",
    relevantConsoleErrors.length === 0 && relevantFailedRequests.length === 0,
    [...relevantConsoleErrors, ...relevantFailedRequests].slice(0, 5).join(" | "),
  );

  const passed = results.filter((item) => item.ok).length;
  const failed = results.length - passed;
  const report = [
    "# MVP Verification Report",
    "",
    `Date: ${new Date().toISOString()}`,
    `URL: ${appUrl}`,
    "",
    `Passed: ${passed}`,
    `Failed: ${failed}`,
    "",
    "## Checks",
    "",
    ...results.map((item) => `- ${item.ok ? "[PASS]" : "[FAIL]"} ${item.name}${item.detail ? `: ${item.detail}` : ""}`),
    "",
    "## Artifacts",
    "",
    "- Screenshots: `screenshots/`",
    "- Downloads: local ignored directory `test-downloads/`",
  ].join("\n");
  fs.writeFileSync(path.join(reportsDir, "mvp_verification_report.md"), report, "utf8");
  if (failed > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
