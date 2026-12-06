import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import { promisify } from "node:util";
import { _electron as electron } from "playwright-core";
import { parseProjectDocument } from "../src/domain/project-document.js";

// Pass a packaged EXE or use --source with the running Vite URL in APP_URL.
// node tools/verify_open_project_ui.mjs <exe|--source> <editable ZIP> <print ZIP> [evidence dir]
const [exeArg, editableArg, pressArg, evidenceArg] = process.argv.slice(2);
assert.ok(exeArg && editableArg && pressArg, "Pass a packaged EXE, a real editable ZIP, and its print ZIP");
const sourceRun = exeArg === "--source";
const root = path.resolve(fileURLToPath(new URL("../",import.meta.url)));
const exe=sourceRun ? path.join(root,"node_modules/electron/dist/electron.exe") : path.resolve(exeArg);
const sourceArgs=sourceRun ? [root] : [];
if (sourceRun) assert.ok(process.env.APP_URL,"Start Vite and set APP_URL before using --source");
const [editable, press] = [editableArg, pressArg].map(file => path.resolve(file));
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "ww-open-project-"));
const portable = await fs.stat(path.join(path.dirname(exe), "portable.mode")).then(() => true, () => false);
if (portable) {
  assert.ok(path.dirname(exe).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase()+path.sep),
    "For portable tests extract into a new temporary directory, separate from the user's projects");
  assert.equal(await fs.stat(path.join(path.dirname(exe), "data")).then(() => true, () => false), false);
}
const evidence = evidenceArg ? path.resolve(evidenceArg) : null;
if (evidence) await fs.mkdir(evidence, {recursive:true});
const hash = data => createHash("sha256").update(data).digest("hex");
const initialZipHash = hash(await fs.readFile(editable));
const raw = execFileSync("tar", ["-xOf", editable, "project/project.json"], {maxBuffer:64*1024*1024});
const source = parseProjectDocument(JSON.parse(raw)).project;
assert.ok(Object.keys(source.sourceFiles || {}).length, "Use an editable package with original artwork");
const savedJson = path.join(profile, "已改稿的包装工程.json");
const editedName = "二次编辑 · 桌面验收";
const editedLength = source.dimensions.length + 6;
const report = {executable:exe, ...(sourceRun ? {runtime:"source"} : {appAsarSha256:hash(await fs.readFile(path.join(path.dirname(exe),"resources/app.asar")))}),
  editableZipSha256:initialZipHash, inputArchive:path.basename(editable), cases:[]};
const env = {...process.env,VITE_DEV_SERVER_URL:sourceRun ? process.env.APP_URL : "",ELECTRON_SMOKE_TEST:""};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({executablePath:exe, args:[...sourceArgs,"--user-data-dir="+profile, "--enable-unsafe-swiftshader"],env});
try {
  const data = await app.evaluate(({app}) => app.getPath("userData"));
  assert.equal(path.resolve(data).toLowerCase(), (portable ? path.join(path.dirname(exe),"data") : profile).toLowerCase());
  const first = await app.firstWindow();
  let page = first;
  if (sourceRun) {
    for (let i=0;i<120 && !page?.url().startsWith(process.env.APP_URL);i++) {
      await first.waitForTimeout(100);
      page=app.windows().find(p=>p.url().startsWith(process.env.APP_URL));
    }
    assert.ok(page);
  }
  const errors = [];
  const confirms = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("dialog", async dialog => {
    if (dialog.type() === "confirm") confirms.push(dialog.message());
    await dialog.accept().catch(()=>{});
  });
  page.setDefaultTimeout(20000);
  const bar = page.locator(".top-bar");
  const tabs = page.getByRole("tablist",{name:/^(?:项目标签|打开的项目)$/}).getByRole("tab");
  const open = bar.getByRole("button",{name:"打开",exact:true});
  const title = bar.getByLabel("项目名称");
  const state = page.locator(".titlebar-status");
  const step = text => page.locator(".step-list button").filter({hasText:text}).first().click();
  const length = page.getByLabel("长度", {exact:true});
  await open.waitFor();
  await app.evaluate(({dialog}) => {
    globalThis.openTestCalls = [];
    dialog.showOpenDialog = async (...args) => {
      const options = args.at(-1);
      globalThis.openTestCalls.push({filters:options.filters, properties:options.properties});
      const next = globalThis.openTestFile;
      return next ? {canceled:false,filePaths:[next]} : {canceled:true,filePaths:[]};
    };
  });
  const choose = file => app.evaluate((_electron, filepath)=>{globalThis.openTestFile = filepath;},file);
  const dialogs = () => app.evaluate(()=>globalThis.openTestCalls);
  const expectDirty = async () => assert.match(await state.innerText(), /未保存/);
  const expectSaved = () => state.filter({hasText:"已保存"}).waitFor();
  const waitName = name => page.waitForFunction(value=>document.querySelector('[aria-label="项目名称"]')?.value===value,name);
  async function checkDimension(value) {
    await step("盒型");
    await length.waitFor();
    assert.equal(Number(await length.inputValue()), value);
  }
  const cases = report.cases;

  const logButton = page.getByRole("button",{name:"更新日志",exact:true});
  await logButton.focus();
  await page.keyboard.press("Enter");
  const log = page.getByRole("dialog",{name:"更新日志"});
  await log.waitFor();
  const notes = log.getByRole("region",{name:"版本记录"});
  const versions = await notes.locator("h4").allTextContents();
  assert.deepEqual(versions.filter(v=>/^v0\.1\.0-portable\.[123]$/.test(v)),
    ["v0.1.0-portable.3","v0.1.0-portable.2","v0.1.0-portable.1"]);
  const changes = await notes.locator("h4").evaluateAll(headings=>headings.map(h=>h.parentElement.querySelectorAll("ol li").length));
  assert.ok(changes.every(count=>count>0));
  const currentNotes = await notes.locator("section").filter({has:page.getByRole("heading",{name:"v0.1.0-portable.3",exact:true})}).last().innerText();
  assert.match(currentNotes,/标签/);
  assert.match(currentNotes,/开发者工具/);
  assert.ok(await log.evaluate(node=>node.contains(document.activeElement)));
  if (evidence) await page.screenshot({path:path.join(evidence,"release-notes.png")});
  await page.keyboard.press("Escape");
  await log.waitFor({state:"hidden"});
  assert.ok(await logButton.evaluate(node=>node===document.activeElement));
  report.releaseNotes={versions,changes};
  cases.push("键盘打开更新日志，逐版核对更新条目，Esc 关闭后焦点回到日志按钮");

  const firstWindow = await app.evaluate(({app,BrowserWindow})=>{
    const wins=BrowserWindow.getAllWindows();
    const win=wins[0];
    globalThis.secondLaunches=0;
    app.on("second-instance",()=>{globalThis.secondLaunches++;});
    win.minimize();
    return {id:win.id,count:wins.length,devToolsOpen:win.webContents.isDevToolsOpened()};
  });
  assert.equal(firstWindow.count,1);
  assert.equal(firstWindow.devToolsOpen,false);
  for (let i=0; i<50 && !await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized()); i++) {
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized()));
  await promisify(execFile)(exe,[...sourceArgs,"--user-data-dir="+profile],{timeout:25000,windowsHide:true,env});
  const deadline = Date.now()+10000;
  let second;
  do {
    second=await app.evaluate(({BrowserWindow})=>{
      const wins=BrowserWindow.getAllWindows();
      return {events:globalThis.secondLaunches,ids:wins.map(w=>w.id),minimized:wins[0]?.isMinimized()};
    });
    if (second.events && !second.minimized) break;
    await new Promise(resolve=>setTimeout(resolve,100));
  } while (Date.now()<deadline);
  assert.equal(second.events,1);
  assert.deepEqual(second.ids,[firstWindow.id]);
  assert.equal(second.minimized,false);
  report.secondLaunch = {...second,exitCode:0,minimizedBeforeLaunch:true,devToolsOpenAtStartup:firstWindow.devToolsOpen};
  cases.push("从同一目录再次运行 EXE，第二进程正常退出、现有窗口恢复且窗口 ID 唯一");

  await step("导出");
  if (evidence) await page.screenshot({path:path.join(evidence,"toolbar-open.png")});
  await choose(editable);
  await open.click();
  await length.waitFor();
  assert.equal(Number(await length.inputValue()),source.dimensions.length);
  const singleFace = Object.keys(source.textures).find(id=>source.textures[id]?.url);
  const faceNames={front:"正面",back:"背面",left:"左侧",right:"右侧",top:"顶面",bottom:"底面"};
  await step("印刷图");
  await page.locator(".face-tile").filter({hasText:faceNames[singleFace]}).click();
  await page.locator(".selected-face-card small").filter({hasText:source.textures[singleFace].name}).waitFor();
  await waitName(source.name);
  await checkDimension(source.dimensions.length);
  const firstCall = (await dialogs())[0];
  const extensions = firstCall.filters.flatMap(f=>f.extensions);
  assert.ok(extensions.includes("zip") && extensions.includes("json"));
  cases.push("从导出面板的顶栏打开 ZIP，恢复原稿名称、尺寸与对应面的印图");

  await title.fill(editedName);
  await length.fill(String(editedLength));
  await length.press("Enter");
  await expectDirty();
  const openTabs = await tabs.count();
  const startConfirms=confirms.length;
  // Reopening this exact path should select the already edited document.
  await choose(editable);
  await open.click();
  await page.waitForFunction(()=>!document.querySelector('[aria-keyshortcuts="Control+O Meta+O"]').disabled);
  await waitName(editedName);
  await checkDimension(editedLength);
  assert.equal(await tabs.count(),openTabs);
  await expectDirty();
  const otherProject=path.join(profile,"另一个项目.json");
  const otherName="独立项目 · 桌面验收";
  await fs.writeFile(otherProject,JSON.stringify({...source,id:"second-document",name:otherName,dimensions:{...source.dimensions,length:source.dimensions.length+3}}));
  await choose(otherProject);
  await open.click();
  await waitName(otherName);
  assert.equal(await tabs.count(),openTabs+1);
  await checkDimension(source.dimensions.length+3);
  await choose(editable);
  await open.click();
  await waitName(editedName);
  assert.equal(await tabs.count(),openTabs+1);
  assert.equal(await tabs.filter({hasText:editedName}).getAttribute("aria-selected"),"true");
  await checkDimension(editedLength);
  await expectDirty();
  assert.equal(confirms.length,startConfirms);
  cases.push("原路径定位已打开的草稿；不同文件新建标签，再选原路径可返回未保存的名称、尺寸");

  await choose(null);
  const beforeCancel = (await dialogs()).length;
  await open.click();
  assert.equal((await dialogs()).length,beforeCancel+1);
  assert.equal(await tabs.count(),openTabs+1);
  await expectDirty();
  assert.equal(await title.inputValue(),editedName);
  await checkDimension(editedLength);
  cases.push("取消系统文件选择后可继续当前编辑");

  await choose(press);
  await open.click();
  await page.locator(".toast-error strong, .desktop-message").filter({hasText:/打开.*失败/}).first().waitFor();
  assert.equal(await title.inputValue(),editedName);
  await checkDimension(editedLength);
  await expectDirty();
  assert.equal(await tabs.count(),openTabs+1);
  cases.push("误选印刷交付包有可见错误，未保存的名称和尺寸仍在");

  await bar.getByRole("button",{name:"撤销",exact:true}).click();
  await checkDimension(source.dimensions.length);
  await bar.getByRole("button",{name:"重做",exact:true}).click();
  await checkDimension(editedLength);
  cases.push("切回原标签后仍可撤销及重做改稿尺寸");
  await bar.getByRole("button",{name:"保存",exact:true}).click();
  await expectSaved();
  const beforeNew=await tabs.count();
  await bar.getByRole("button",{name:"新建",exact:true}).click();
  assert.notEqual(await title.inputValue(),editedName);
  assert.equal(await tabs.count(),beforeNew+1);
  await bar.getByRole("button",{name:"项目中心",exact:true}).click();
  await page.locator(".library-card").filter({has:page.getByRole("heading",{name:editedName,exact:true})})
    .getByRole("button",{name:"打开",exact:true}).click();
  await waitName(editedName);
  await checkDimension(editedLength);
  cases.push("手动保存到项目中心，新建后重新打开已保存项目，二次编辑的内容一致");

  await step("项目");
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},savedJson);
  await page.getByRole("button",{name:"导出项目 JSON",exact:true}).click();
  await page.locator(".desktop-message").filter({hasText:path.basename(savedJson)}).waitFor();
  const saved = parseProjectDocument(JSON.parse(await fs.readFile(savedJson,"utf8"))).project;
  assert.equal(saved.name,editedName);
  assert.equal(saved.dimensions.length,editedLength);
  assert.deepEqual(saved.sourceFiles,source.sourceFiles);
  assert.deepEqual(saved.textures,source.textures);
  await bar.getByRole("button",{name:"新建",exact:true}).click();
  await choose(savedJson);
  const beforeKey = (await dialogs()).length;
  await title.focus();
  await page.keyboard.press("Control+o");
  await waitName(editedName);
  assert.equal((await dialogs()).length,beforeKey+1);
  await checkDimension(editedLength);
  assert.equal(hash(await fs.readFile(editable)),initialZipHash);
  cases.push("Ctrl+O 在项目名称输入框中打开二次编辑后的 JSON，原始 ZIP 字节不变");

  const revisedZip = path.join(profile,"改稿后的可编辑源文件.zip");
  const transfer = app.evaluate(({BrowserWindow},destination)=>new Promise((resolve,reject)=>{
    const session = BrowserWindow.getAllWindows()[0].webContents.session;
    const timeout = setTimeout(()=>{
      session.removeListener("will-download",onDownload);
      reject(new Error("Edited source package did not download"));
    },40000);
    function onDownload(_event,item) {
      item.setSavePath(destination);
      item.once("done",(_done,result)=>{clearTimeout(timeout);resolve(result);});
    }
    session.once("will-download",onDownload);
  }),revisedZip);
  transfer.catch(()=>{});
  await bar.getByRole("button",{name:"导出 ▾",exact:true}).click();
  await page.locator(".export-menu-list").getByRole("button",{name:"可编辑源文件 ZIP",exact:true}).click();
  assert.equal(await transfer,"completed");
  await page.locator('.export-progress[data-export-state="completed"]').waitFor();
  const revisedBytes = await fs.readFile(revisedZip);
  const revisedHash = hash(revisedBytes);
  assert.notEqual(revisedHash,initialZipHash);
  await bar.getByRole("button",{name:"新建",exact:true}).click();
  assert.notEqual(await title.inputValue(),editedName);
  await choose(revisedZip);
  await open.click();
  await waitName(editedName);
  await checkDimension(editedLength);
  await step("印刷图");
  await page.locator(".face-tile").filter({hasText:faceNames[singleFace]}).click();
  await page.locator(".selected-face-card small").filter({hasText:source.textures[singleFace].name}).waitFor();
  const reopenedJson = path.join(profile,"再次打开源包后的工程.json");
  await step("项目");
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},reopenedJson);
  await page.getByRole("button",{name:"导出项目 JSON",exact:true}).click();
  await page.locator(".desktop-message").filter({hasText:path.basename(reopenedJson)}).waitFor();
  const reopened = parseProjectDocument(JSON.parse(await fs.readFile(reopenedJson,"utf8"))).project;
  assert.equal(reopened.name,editedName);
  assert.equal(reopened.dimensions.length,editedLength);
  assert.deepEqual(reopened.sourceFiles,source.sourceFiles);
  assert.deepEqual(reopened.textures,source.textures);
  report.reexportedZip = {bytes:revisedBytes.length,sha256:revisedHash};
  cases.push("将改稿导出为新可编辑 ZIP，新建后直接打开新 ZIP，核实名称、尺寸、正面贴图及全部原始素材字节");

  if (process.env.OPEN_LEGACY_ZIP) {
    const oldFile = path.resolve(process.env.OPEN_LEGACY_ZIP);
    const archivedProject = parseProjectDocument(JSON.parse(execFileSync("tar",
      ["-xOf",oldFile,"project/project.json"],{maxBuffer:64*1024*1024}))).project;
    await choose(oldFile);
    await open.click();
    await waitName(archivedProject.name);
    await checkDimension(Number(archivedProject.dimensions.length));
    const inkFaces = Object.values(archivedProject.textures).filter(layer=>layer?.url).length;
    assert.ok(inkFaces > 0);
    assert.match(await page.locator(".workflow-summary").innerText(),new RegExp("已载入 "+inkFaces+"/6"));
    cases.push("含工程快照的早期客户包可从顶栏直接打开，尺寸及所有已载入印刷面恢复");
    report.legacyDeliveryZip=path.basename(oldFile);
  }

  assert.deepEqual(errors,[]);
  report.savedLengthMm = editedLength;
  report.originalAssetCount = Object.keys(saved.sourceFiles).length;
  report.nativeChooserCalls = (await dialogs()).length;
  if (evidence) await fs.writeFile(path.join(evidence,"open-project-verified.json"),JSON.stringify(report,null,2));
  console.log("PASS",JSON.stringify(report));
} finally {
  await app.evaluate(({app,BrowserWindow})=>{
    for (const win of BrowserWindow.getAllWindows()) win.__forceClosing = true;
    setTimeout(()=>app.exit(0),50);
  }).catch(()=>{});
  await app.close().catch(()=>{});
}
