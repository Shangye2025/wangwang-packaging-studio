import assert from "node:assert/strict";
import {confirmPressReview} from "./press_review_helper.mjs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import { buildDielineLayout } from "../src/domain/dieline-engine.js";

const output = path.resolve(process.env.PRESS_EVIDENCE || "test-downloads/press");
const baseline = process.env.PRESS_BASELINE === "1";
const executable = path.resolve(process.env.PRESS_EXE || "release/win-unpacked/汪汪队包装生成.exe");
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "wangwang-press-check-"));
await fs.mkdir(output, { recursive: true });
const app = await electron.launch({ executablePath: executable, args: ["--user-data-dir=" + profile, "--enable-unsafe-swiftshader"] });
try {
  const userData = await app.evaluate(({app}) => app.getPath("userData"));
  assert.equal(path.resolve(userData).toLowerCase(), path.resolve(profile).toLowerCase());
  const page = await app.firstWindow();
  console.log("Desktop page", page.url());
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "设置盒型" }).waitFor();
  const templateCases = [
    ["tuck-straight", 80, 52, 34, 0.4],
    ["mailer-0427", 140, 96, 38, 1.5],
    ["lid-base", 100, 75, 36, 1.2],
  ];
  const cases = baseline ? templateCases.slice(0, 1) : templateCases;
  // Four asymmetric corner markers and a K-only glyph distinguish orientation, color polarity and ink placement.
  const texture = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1800; canvas.height = 1400;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#f18c2b"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const swatches = ["#ffffff", "#00ffff", "#ff00ff", "#ffff00", "#000000"];
    swatches.forEach((color, i) => {ctx.fillStyle = color; ctx.fillRect((i + 0.25) * 320, 380, 240, 540);});
    ctx.fillStyle = "#000000"; ctx.font = "bold 150px sans-serif"; ctx.fillText("PRESS  F ↑", 420, 1250);
    return canvas.toDataURL("image/png");
  });
  let fixtureIndex = 0;
  async function importFixture(fixture) {
    const projectFile = path.join(profile, "fixture-" + (++fixtureIndex) + ".wwpkg.json");
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, projectFile);
    await fs.writeFile(projectFile, JSON.stringify(fixture));
    if (!(await page.getByRole("button", {name:"导入项目 JSON"}).isVisible())) {
      const nav = page.locator(".step-list button").filter({hasText:"项目"});
      if (await nav.count()) await nav.first().click();
    }
    await page.getByRole("button",{name:"导入项目 JSON"}).click();
    await page.waitForFunction(n => Array.from(document.querySelectorAll("input")).some(el => el.value === n), fixture.name);
    console.log("Imported", fixture.name);
  }
  async function menuExport(label, file) {
    await page.getByRole("button",{name:"导出 ▾",exact:true}).click();
    const button = page.locator(".export-menu-list").getByRole("button",{name:label});
    const target = path.join(output, file);
    const transfer = app.evaluate(({ BrowserWindow }, destination) => new Promise((resolve, reject) => {
      const session = BrowserWindow.getAllWindows()[0].webContents.session;
      const timer = setTimeout(() => { session.removeListener("will-download", onDownload); reject(Error("Timed out waiting for file")); }, 160000);
      function onDownload(event, item) {
        item.setSavePath(destination);
        item.once("done", (_event, state) => { clearTimeout(timer); resolve(state); });
      }
      session.once("will-download", onDownload);
    }), target);
    transfer.catch(() => {});
    await button.click();
    if (!baseline) await confirmPressReview(page);
    console.log("Clicked", String(label));
    const fail = page.locator(".desktop-message, .toast").filter({hasText:/失败|导出前需要修复/}).first()
      .waitFor({state:"visible",timeout:165000}).then(async () => {throw Error(await page.locator("body").innerText());});
    assert.equal(await Promise.race([transfer, fail]), "completed");
    if (!baseline) {
      await page.locator('[data-export-state="completed"]').waitFor();
      await page.getByRole("button",{name:"关闭导出进度"}).click();
    }
    console.log(file, (await fs.stat(path.join(output,file))).size);
  }
  for (const [id, length, width, height, thickness] of cases) {
    const dimensions = {length,width,height};
    const layout = buildDielineLayout({templateId:id, dimensions, boardThickness:thickness, bleedMm:3});
    await fs.writeFile(path.join(output,id+"-layout.json"),JSON.stringify(layout,null,2));
    const textures = Object.fromEntries(["front","back","left","right","top","bottom"].map(face =>
      [face,{url:texture, name:face+".png",pixelWidth:1800,pixelHeight:1400,scale:1,fit:"cover"}]));
    const project = {id:"press-"+id,name:"Press "+id,dimensions,boardThickness:thickness,boardFillColor:"#f18c2b",
      dimMode:"mfg",dielineTemplate:id,boxType:layout.boxType,textures,craftLayers:{},renderSettings:{},printSettings:{bleedMm:3,safeMm:5},
      exportColor:{ mode:"cmyk",tacLimit:300,pureBlackInk:true },exportSize:"current",
      stageView:"split",boxOpenAmount:0.38};
    await importFixture(project);
    if (baseline) {
      await menuExport(/2D 印刷刀模 PDF/,id+".pdf");
      await menuExport(/2D 原生 CMYK/,id+".tif");
    } else {
      assert.equal(await page.getByRole("tab",{name:"2D+3D 分屏"}).getAttribute("aria-selected"),"true");
      assert.equal(await page.locator(".stage-open-slider").inputValue(),"38");
      await page.getByRole("tab",{name:"2D 刀模",exact:true}).click();
      await page.getByRole("tab",{name:"3D 预览",exact:true}).click();
      assert.equal(await page.locator(".stage-open-slider").inputValue(),"38");
      await menuExport(/商业印刷交付包/,id+"-press.zip");
      await menuExport(/2D 原生 CMYK/,id+".tif");
      assert.equal(await page.locator(".stage-open-slider").inputValue(),"38");
      if (id === "tuck-straight") {
        await page.getByRole("tab",{name:"2D+3D 分屏"}).click();
        await page.locator(".stage-open-slider").press("End");
        await page.getByRole("button",{name:"保存",exact:true}).click();
        await page.waitForFunction(() => document.querySelector(".titlebar-status")?.textContent.includes("已保存"));
        await page.locator(".step-list button").filter({hasText:"项目"}).click();
        const savedFile = path.join(profile, "saved-project.json");
        await app.evaluate(({dialog}, file) => {dialog.showSaveDialog = async () => ({canceled:false,filePath:file});}, savedFile);
        await page.getByRole("button",{name:"导出项目 JSON",exact:true}).click();
        await page.getByText(/项目 JSON 已导出|已导出.*saved-project/).first().waitFor();
        const saved = JSON.parse(await fs.readFile(savedFile,"utf8"));
        assert.equal(saved.project.stageView,"split");
        assert.equal(saved.project.boxOpenAmount,1);
        await page.getByRole("button",{name:"新建",exact:true}).click();
        await importFixture(saved.project);
        assert.equal(await page.getByRole("tab",{name:"2D+3D 分屏"}).getAttribute("aria-selected"),"true");
        assert.equal(await page.locator(".stage-open-slider").inputValue(),"100");
        await fs.writeFile(path.join(output,"desktop-roundtrip.json"), JSON.stringify({view:"split",openPercent:100, result:"saved and reopened"},null,2));
      }
    }
  }
  if (!baseline) {
    const results = [];
    async function expectNoDownload(project, message, warning=false) {
      await importFixture(project);
      let downloads = 0;
      const count = () => downloads++;
      page.on("download", count);
      try {
        await page.getByRole("button",{name:"导出 ▾",exact:true}).click();
        await page.locator(".export-menu-list").getByRole("button",{name:/商业印刷交付包/}).click();
        const review = warning && await confirmPressReview(page,{returnToEditor:true});
        const state = warning ? "cancelled" : "failed";
        const panel = page.locator('[data-export-state="'+state+'"]');
        await panel.waitFor();
        const text = review || await panel.innerText();
        assert.match(text,message);
        assert.equal(downloads, 0);
        results.push({fixture:project.name, message:text, state, downloads});
        await page.getByRole("button",{name:"关闭导出进度"}).click();
      } finally { page.off("download", count); }
    }
    const project = {id:"preflight-test", name:"", dimensions:{length:100,width:80,height:40},dielineTemplate:"tuck-straight",
      renderSettings:{}, textures:{front:{url:texture, pixelWidth:9999, pixelHeight:9999,scale:4}}, craftLayers:{}};
    await expectNoDownload({...project,name:"Under 300 DPI"}, /有效分辨率/,true);
    await expectNoDownload({...project,name:"Misregistered sheet",textures:{},sheetArtworkUrl:texture,sheetArtworkSignature:"stale"}, /重新对齐/);
    await expectNoDownload({...project,name:"Unseparated finishing",textures:{},craftLayers:{front:{url:texture,kind:"mask"}}}, /工艺版另交/);
    await fs.writeFile(path.join(output,"preflight-refusals.json"),JSON.stringify(results,null,2));
  }
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await app.evaluate(({app, BrowserWindow}) => {
    for (const win of BrowserWindow.getAllWindows()) win.__forceClosing = true;
    setTimeout(() => app.exit(0), 50);
  }).catch(() => {});
  await app.close().catch(() => {});
}
