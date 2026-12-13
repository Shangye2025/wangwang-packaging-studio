import assert from "node:assert/strict";
import {confirmPressReview} from "./press_review_helper.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const projectRoot = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const evidence = path.resolve(process.env.PRESS_EVIDENCE || "test-downloads/press");
const packaged = Boolean(process.env.PRESS_EXE);
const requestedExecutable = packaged ? path.resolve(process.env.PRESS_EXE) : path.join(projectRoot, "node_modules/electron/dist/electron.exe");
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "ww-export-monitor-"));
let executable=requestedExecutable, profile=scratch;
if (packaged) {
  const originalFolder=path.dirname(executable);
  const filenames=await fs.readdir(originalFolder);
  if (filenames.includes("portable.mode") || filenames.includes("data")) {
    // Portable mode takes precedence over --user-data-dir. Copy only the program and
    // start it with a fresh adjacent data folder, without accessing the existing library.
    const isolatedFolder=path.join(scratch,"application");
    await fs.cp(originalFolder,isolatedFolder,{recursive:true,filter:source=>path.relative(originalFolder,source).split(path.sep)[0]!=="data"});
    executable=path.join(isolatedFolder,path.basename(executable));
    profile=path.join(isolatedFolder,"data");
    await fs.mkdir(profile);
  }
}
const downloads = path.join(profile, "downloads");
const logPath = path.join(profile, "logs/export-diagnostics.jsonl");
await Promise.all([fs.mkdir(downloads), fs.mkdir(evidence, {recursive: true})]);
const report = { runtime: packaged ? "packaged Electron" : "Electron with production dist", executable:requestedExecutable, isolatedProfile: profile, sessions: 0, cases: [] };
if (packaged) {
  const archive=path.join(path.dirname(executable),"resources","app.asar");
  report.appAsarSha256=createHash("sha256").update(await fs.readFile(archive)).digest("hex");
}
const errors = [];
let app, page;

async function launch() {
  app = await electron.launch({executablePath:executable, args:[...(packaged ? [] : [projectRoot]), "--user-data-dir=" + profile, "--enable-unsafe-swiftshader"]});
  page = await app.firstWindow();
  const actual = await app.evaluate(({app}) => app.getPath("userData"));
  assert.equal(path.resolve(actual).toLowerCase(), profile.toLowerCase(), "Refuse to access a real project library");
  await app.evaluate(({dialog, BrowserWindow, shell}, downloads) => {
    dialog.showOpenDialog = async () => ({canceled:false,filePaths:[globalThis.__exportMonitorNative.fixturePath]});
    globalThis.__exportMonitorNative = {downloads:[], reveal:[]};
    const trace = globalThis.__exportMonitorNative;
    // Use a fixed destination instead of showing a native file picker. Electron still handles writes and completion.
    BrowserWindow.getAllWindows()[0].webContents.session.on("will-download", (_event, item) => {
      const destination = downloads + "/" + item.getFilename();
      item.setSavePath(destination);
      const entry = {filename:item.getFilename(), path:destination, state:"started"};
      trace.downloads.push(entry);
      item.once("done", (_event, status) => {entry.state = status;});
      if (trace.cancelNext) {
        trace.cancelNext=false;
        item.pause();
        // Electron dispatches done synchronously on cancellation. Allow the application's
        // own will-download subscriber to receive the item before simulating a user cancel.
        setImmediate(() => item.cancel());
      }
    });
    shell.showItemInFolder = file => {trace.reveal.push(file); return true;};
  }, downloads);
  page.setDefaultTimeout(20000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", dialog => dialog.accept());
  await page.locator(".step-list button").first().waitFor();
  await page.evaluate(() => {
    window.monitorSnapshots = [];
    new MutationObserver(() => {
      const view = document.querySelector("[data-export-state]");
      if (!view) return;
      const sample = {state:view.dataset.exportState, percent:view.querySelector("progress").value, stage:view.querySelector("small").textContent,
        elapsedMs:Math.round(performance.now()-window.monitorStart)};
      const last = window.monitorSnapshots.at(-1);
      if (!last || last.state !== sample.state || last.percent !== sample.percent || last.stage !== sample.stage) window.monitorSnapshots.push(sample);
    }).observe(document.body, {childList:true, attributes:true, characterData:true, subtree:true});
  });
  report.sessions++;
}
async function close() {
  if (!app) return;
  await app.evaluate(({app, BrowserWindow}) => {
    for (const win of BrowserWindow.getAllWindows()) win.__forceClosing = true;
    setTimeout(() => app.quit(), 30);
  }).catch(() => {});
  await app.close().catch(() => {});
  app = null;
}
async function inspector() {
  await page.locator(".step-list button").filter({hasText:"导出"}).click();
  return page.getByRole("checkbox",{name:"记录导出日志"});
}
async function importProject(name, pixels) {
  const data = await page.evaluate(pixels => {
    const canvas = document.createElement("canvas");
    canvas.width = pixels; canvas.height = pixels;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle="#ff892a";ctx.fillRect(0,0,pixels,pixels);
    ctx.fillStyle="#000000"; ctx.font="bold " + Math.max(12, pixels/9) + "px sans-serif";ctx.fillText("PRESS 100",pixels*.12,pixels*.53);
    return canvas.toDataURL();
  },pixels);
  const fixturePath=path.join(profile,name+".json");
  await fs.writeFile(fixturePath, JSON.stringify({name,id:name, dimensions:{length:80,width:52,height:34},
    boxType:"foldingCarton",dielineTemplate:"tuck-straight",boardThickness:.4,dimMode:"mfg",boardFillColor:"#f18c2b",
    textures:{front:{name:"press.png",url:data,pixelWidth:pixels,pixelHeight:pixels,scale:1,fit:"cover"}},
    craftLayers:{},exportColor:{mode:"cmyk",tacLimit:300},printSettings:{bleedMm:3},stageView:"split",renderSettings:{}}));
  await app.evaluate((_electron,file)=>{globalThis.__exportMonitorNative.fixturePath=file;},fixturePath);
  await page.locator(".step-list button").filter({hasText:"项目"}).first().click();
  await page.getByRole("button",{name:"导入项目 JSON"}).click();
  await page.waitForFunction(name => [...document.querySelectorAll("input")].some(el=>el.value===name),name);
  await inspector();
}
async function native() { return app.evaluate(() => globalThis.__exportMonitorNative); }
async function runCase(id, name, status, signature) {
  const panel=page.locator("[data-export-state]");
  if (await panel.count()) await page.getByRole("button",{name:"关闭导出进度"}).click();
  await page.evaluate(()=> {window.monitorStart=performance.now();window.monitorSnapshots=[];});
  const previous=(await native()).downloads.length;
  await page.getByRole("button",{name}).click();
  if (name===press) {
    const review=await confirmPressReview(page,{returnToEditor:status==="cancelled",onReview:async(text,panel)=>{
      if(id.startsWith("low-")) {
        assert.match(text,/分辨率.*38 DPI/s);
        await panel.screenshot({path:path.join(evidence,"low-resolution.png")});
      }
    }});
    if(id.startsWith("low-")) assert.ok(review);
  }
  await page.locator('[data-export-state="' + status + '"]').waitFor({timeout:180000});
  const trace=await page.evaluate(()=>window.monitorSnapshots);
  assert.ok(trace.length);
  assert.equal(trace.at(-1).state,status);
  assert.ok(trace.every((s,i)=>s.percent>=0 && s.percent<=100 && (!i || s.percent>=trace[i-1].percent)),id + " percentage regressed");
  const files=(await native()).downloads.slice(previous);
  const data={id, trace, files:[]};
  if (status==="completed") {
    assert.equal(trace.at(-1).percent,100);
    assert.match(trace.at(-1).stage,/写入磁盘/);
    assert.equal(files.length,1);
    assert.equal(files[0].state,"completed");
    const bytes=await fs.readFile(files[0].path);
    assert.ok(bytes.length>500);
    if (signature==="dxf") assert.match(bytes.toString("utf8"),/AC1021/);
    if (signature==="zip") assert.equal(bytes.readUInt32LE(0),0x04034b50);
    data.files.push({filename:files[0].filename, bytes:bytes.length, sha256:createHash("sha256").update(bytes).digest("hex"), nativeState:files[0].state});
  } else {
    assert.ok(trace.at(-1).percent<100);
    if (signature==="cancel") {
      assert.equal(files.length,1);
      assert.equal(files[0].state,"cancelled");
      assert.match(trace.at(-1).stage,/下载未完成.*cancelled/);
      await assert.rejects(fs.stat(files[0].path),{code:"ENOENT"});
      data.cancelledFilename=files[0].filename;
    } else {
      assert.equal(files.length,0);
      assert.match(trace.at(-1).stage,/返回调整/);
    }
    const lastRunning=trace.filter(s=>s.state==="running").at(-1);
    if(lastRunning) assert.equal(trace.at(-1).percent,lastRunning.percent);
  }
  report.cases.push(data);
  return data;
}
const logs=async ()=>(await fs.readFile(logPath,"utf8")).trim().split("\n").map(JSON.parse);
const dxf=/^导出 CAD 刀模 DXF（纯刀线）$/;
const press=/^导出商业印刷交付包 ZIP$/;
try {
  await launch();
  assert.equal(await (await inspector()).isChecked(),false);
  await page.getByRole("button",{name:"查看导出日志"}).click();
  await page.getByText(/当前没有记录/).waitFor();
  report.emptyLogView=true;
  await importProject("Monitor-default",1400);
  await runCase("logging-off-default",dxf,"completed","dxf");
  await assert.rejects(fs.stat(logPath),{code:"ENOENT"});
  report.defaultCreatedNoLog=true;
  await (await inspector()).check();
  await close();
  await launch();
  assert.equal(await (await inspector()).isChecked(),true);
  report.enabledAfterRelaunch=true;
  await importProject("Monitor-color",1400);
  const full=await runCase("color-press-job",press,"completed","zip");
  assert.ok(new Set(full.trace.map(s=>s.stage)).size>=4,"color job needs distinct progress visible in the UI");
  await importProject("Monitor-low-dpi",120);
  await runCase("low-resolution",press,"cancelled");
  await inspector();
  await runCase("low-confirmed",press,"completed","zip");
  await page.getByRole("button",{name:"查看导出日志"}).click();
  const {reveal}=await native();
  assert.equal(path.normalize(reveal.at(-1)),path.normalize(logPath));
  report.revealedLogPath=reveal.at(-1);
  const events=await logs();
  const groups=Object.groupBy(events,event=>event.job);
  assert.equal(Object.keys(groups).length,3);
  for(const entries of Object.values(groups)){
    assert.equal(entries[0].state,"running");
    assert.equal(entries[0].percent,0);
    assert.ok(entries.every((entry,i)=>Date.parse(entry.time)>0 && (!i || entry.percent>=entries[i-1].percent)));
  }
  const bad=Object.values(groups).find(group=>group.at(-1).state==="cancelled");
  const good=Object.values(groups).find(group=>group.at(-1).state==="completed");
  assert.match(bad.at(-1).stage,/返回调整/);
  assert.equal(bad.at(-1).percent,bad.at(-2).percent);
  assert.equal(good.at(-1).percent,100);
  for(const stage of ["核对原图分辨率与刀模","分色并写入四色图像","生成矢量刀模","渲染 3D 参考图","整理制版文件并打包","写入下载文件","文件已写入磁盘"]){
    assert.ok(good.some(entry=>entry.stage===stage),stage);
  }
  report.logJobs=Object.values(groups);
  const before=await fs.readFile(logPath);
  await (await inspector()).uncheck();
  await importProject("Monitor-disabled",1400);
  await runCase("logging-disabled-again",dxf,"completed","dxf");
  await importProject("Monitor-cancel-write",1400);
  await app.evaluate(()=> {globalThis.__exportMonitorNative.cancelNext=true;});
  await runCase("native-download-cancelled",dxf,"failed","cancel");
  await close();
  await launch();
  assert.equal(await (await inspector()).isChecked(),false);
  assert.deepEqual(await fs.readFile(logPath),before);
  report.disabledAfterRelaunch=true;
  report.disabledAddedBytes=0;
  report.pageErrors=errors;
  assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(evidence,"export-monitor.json"),JSON.stringify(report,null,2));
  console.log("PASS export progress, native writes, diagnostics opt-in, review cancellation and approval, reveal and persistence:",path.join(evidence,"export-monitor.json"));
} finally { await close(); }
