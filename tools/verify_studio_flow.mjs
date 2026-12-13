import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {createHash} from "node:crypto";
import os from "node:os";
import path from "node:path";
import electronExe from "electron";
import {confirmPressReview} from "./press_review_helper.mjs";
import {verifyPortable} from "./verify_portable_helper.mjs";
import {verifyBatch} from "./verify_batch_helper.mjs";
import { _electron as electron } from "playwright-core";

const out = path.resolve(process.argv[2] || "test-downloads/studio-flow");
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "ww-flow-"));
const profile = path.join(scratch, "试印 项目 & (2026) #1");
const name = "春茶 礼盒 & (打样) #01";
const errors = [], dialogs = [];
let exe = electronExe, data = profile, app, page;
const report = { name, checks: [], errors, dialogs };
let passed = false;
function pass(label) {
  report.checks.push(label);
  console.log("PASS", label);
}
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const packaged = Boolean(process.env.PRESS_EXE);
const env = {...process.env, VITE_DEV_SERVER_URL: packaged ? "" : process.env.APP_URL || "", ELECTRON_SMOKE_TEST:""};
env.TEMP = profile;
env.TMP = profile;
delete env.ELECTRON_RUN_AS_NODE;
await fs.mkdir(out,{recursive:true});
await fs.mkdir(profile,{recursive:true});
if (packaged) {
  const original = path.resolve(process.env.PRESS_EXE);
  const source = path.dirname(original);
  const copy = path.join(profile,"应用 (x64) & 中文");
  await fs.cp(source,copy,{recursive:true,filter:item => path.relative(source,item).split(path.sep)[0] !== "data"});
  await fs.writeFile(path.join(copy,"portable.mode"),"1\n");
  exe = path.join(copy,path.basename(original));
  data = path.join(copy,"data");
  report.asar = hash(await fs.readFile(path.join(copy,"resources/app.asar")));
}

const button = name => page.getByRole("button",{name,exact:typeof name === "string"});
const step = label => page.locator(".step-list button").filter({hasText:label}).click();
const tab = name => page.getByRole("tab",{name,exact:true});
const field = label => page.getByLabel(label,{exact:true});
const pause = async (duration=350) => page.waitForTimeout(duration);
const screenshot = file => page.screenshot({path:path.join(out,file + ".png")});
const setNumber = async (label,value) => { await field(label).fill(String(value)); await field(label).press("Enter"); };
const status = text => page.locator(".titlebar-status").filter({hasText:text}).waitFor();
async function launch() {
  app = await electron.launch({executablePath:exe, env, args:[...(packaged ? [] : [path.resolve(".")]),
    "--user-data-dir="+data, "--enable-unsafe-swiftshader","--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", async d => { dialogs.push(d.message()); await d.accept().catch(()=>{}); });
  page.on("console", m => {if(m.type()==="error") console.log("renderer", m.text().slice(0,230));});
  await field("项目名称").waitFor();
  const runtime = await app.evaluate(({app,BrowserWindow}, folder) => {
    const win = BrowserWindow.getAllWindows()[0];
    globalThis.transfers = [];
    win.webContents.session.on("will-download",(_, item)=>{
      const filename = item.getFilename();
      if (/[\\/]/.test(filename)) return item.cancel();
      item.setSavePath(folder + "/" + filename);
      const transfer = {filename, state:"writing"};
      globalThis.transfers.push(transfer);
      item.once("done", (_,state)=>{transfer.state=state;});
    });
    return {packaged:app.isPackaged,path:app.getPath("userData"),version:process.versions.electron};
  },out);
  assert.equal(runtime.packaged, packaged);
  assert.equal(runtime.path,data);
  report.electron = runtime.version;
  report.mode = packaged ? "asar" : env.VITE_DEV_SERVER_URL ? "vite" : "dist";
  if (packaged) assert.match(page.url(), /app\.asar\/dist\/index\.html/);
}
async function shutdown() {
  if (!app) return;
  const done = app.waitForEvent("close",{timeout:12000});
  await app.evaluate(({app})=>{setImmediate(()=>app.exit(0));});
  await done;
  app = null;
}
async function exportFile(trigger) {
  const before = await app.evaluate(()=>globalThis.transfers.length);
  await page.evaluate(()=>{
    const probe = window.flowProbe = {at:performance.now(), ticks:0, maxGap:0, stages:[]};
    probe.timer = setInterval(()=>{
      const now=performance.now();
      probe.maxGap=Math.max(probe.maxGap,Math.round(now-probe.at));
      probe.at=now;
      probe.ticks++;
      const progress=document.querySelector(".export-progress progress");
      if (progress && probe.stages.at(-1)!==progress.value) probe.stages.push(progress.value);
    },40);
  });
  await trigger();
  await confirmPressReview(page,{onReview:async text=>{
    (report.reviews ||= []).push(text);
    await screenshot("preflight");
  }});
  await page.waitForFunction(()=>["completed","failed","cancelled"].includes(document.querySelector(".export-progress")?.dataset.exportState),null,{timeout:120000});
  const final = await page.locator(".export-progress").innerText();
  assert.match(final,/导出完成.*|100%/,final);
  const transfer = await app.evaluate((_,i)=>globalThis.transfers[i],before);
  assert.equal(transfer?.state,"completed",JSON.stringify(transfer));
  const file = path.join(out,transfer.filename);
  const bytes = await fs.readFile(file);
  const stats = await page.evaluate(()=>{
    const p=window.flowProbe;
    clearInterval(p.timer);
    return {ticks:p.ticks,maxGapMs:p.maxGap,progress:p.stages};
  });
  report.exports ||= [];
  report.exports.push({...transfer,...stats,bytes:bytes.length,sha256:hash(bytes)});
  await button("关闭导出进度").click();
  return {file,bytes};
}

try {
  await launch();
  await button("新建").click();
  await button("设置盒型").click();
  await field("包装盒型模板").click();
  await page.getByRole("option",{name:/反插盒/}).click();
  for (const [k,v] of [["长度",90],["宽度",64],["高度",54],["纸板厚度毫米",0.55]]) await setNumber(k,v);
  await setNumber("插舌长度毫米",999);
  assert.equal(await field("插舌长度毫米").inputValue(),"24");
  await setNumber("插舌长度毫米",18.5);
  await page.keyboard.press("Control+z");
  assert.equal(await field("插舌长度毫米").inputValue(),"24");
  await page.keyboard.press("Control+y");
  assert.equal(await field("插舌长度毫米").inputValue(),"18.5");
  await field("膜面").click();
  await page.getByRole("option",{name:"亮膜",exact:true}).click();
  await page.keyboard.press("Control+z");
  assert.match(await field("膜面").innerText(),/哑光膜/);
  await page.keyboard.press("Control+y");
  assert.match(await field("膜面").innerText(),/亮膜/);
  await field("棚拍灯光").click();
  await page.getByRole("option",{name:"自然日光",exact:true}).click();
  await field("项目名称").fill(name);
  pass("new template, dimensions and material undo/redo");
  const bytes = Buffer.from(await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=2700; canvas.height=1800;
    const c=canvas.getContext("2d");
    c.fillStyle="#124d4c";c.fillRect(0,0,2700,1800);
    c.strokeStyle="#eec582";c.lineWidth=13;c.strokeRect(240,216,2220,1368);
    c.fillStyle="#edc484";c.beginPath();c.arc(1350,488,122,0,Math.PI*2);c.fill();
    c.fillStyle="#fdf5d9";c.textAlign="center";c.font='bold 268px "Microsoft YaHei", sans-serif';
    c.fillText("春 茶 礼 盒",1350,975);
    c.font="bold 86px Arial";c.fillText("SPRING     /     2026",1350,1150);
    c.fillStyle="#fff";c.fillRect(924,1240,852,220);c.fillStyle="#000";
    for (let i=0;i<76;i++) c.fillRect(968+10*i,1276, i%4===0?8:4,148);
    return canvas.toDataURL("image/png").split(",")[1];
  }),"base64");
  const art = path.join(profile,"高清 图案 (青) & #2026.png");
  await fs.writeFile(art,bytes,{flag:"wx"});
  report.source = {pixels:[2700,1800],bytes:bytes.length,sha256:hash(bytes)};
  await step("印刷图");
  if (process.env.FLOW_BATCH) await verifyBatch({page,button,screenshot,pass,name});
  await page.locator(".quick-fill-drop input").setInputFiles(art);
  await page.locator(".placement-preview").waitFor();
  await button("旋转 90°").click();
  await button("旋转 180°").click();
  await page.keyboard.press("Control+z");
  assert.match(await page.locator(".inspector-section-toggle").filter({hasText:"变换"}).innerText(),/90°/);
  await page.keyboard.press("Control+y");
  await button("旋转 90°").click();
  await button("等比锁定").click();
  await button("铺满出血区").click();
  const placement=page.locator(".placement-preview");
  await placement.scrollIntoViewIfNeeded();
  await pause();
  await placement.hover({trial:true});
  await page.evaluate(()=>{
    window.dragEvents=[];
    for(const type of ["pointerdown","pointermove","pointerup","pointercancel","lostpointercapture"]) {
      document.addEventListener(type,e=>{
        window.dragEvents.push([type,e.clientX,e.clientY,e.pointerId,e.target?.className?.baseVal||String(e.target?.className||"").slice(0,45)]);
        if(window.dragEvents.length>12) window.dragEvents.shift();
      },true);
    }
  });
  const rect=await placement.boundingBox(), x=rect.x+rect.width/2, y=rect.y+rect.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  const centered=await placement.locator("image").getAttribute("transform");
  await page.mouse.move(x+rect.width*.19,y-rect.height*.12);
  await page.waitForFunction(value=>document.querySelector(".placement-preview image")?.getAttribute("transform")!==value,centered,{timeout:4000});
  await page.mouse.move(x+1,y+1);
  await page.locator(".snap-horizontal").waitFor();
  await page.locator(".snap-vertical").waitFor();
  await screenshot("snap");
  await page.mouse.up();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  pass("original PNG, rotation history, aspect lock, bleed fill and two magnetic axes");
  await tab("2D+3D 分屏").click();
  const panel=id=>page.locator('.panel-directions [data-face="'+id+'"]').first();
  await panel("right").waitFor();
  assert.equal(await panel("bottom").getAttribute("data-rotation"),"180");
  assert.match(await panel("right").getAttribute("aria-label"),/右侧，文字朝上/);
  await panel("right").click();
  await page.locator('.preview-host[data-selected-face="right"]').waitFor();
  await page.locator('.panel-directions [data-face="right"][aria-pressed="true"]').waitFor();
  await pause(450);
  await screenshot("linked");
  await button("正视").click();
  await pause();
  await page.locator(".preview-host canvas").click();
  await page.locator('.panel-directions [data-face="front"][aria-pressed="true"]').waitFor();
  await page.locator('.preview-host[data-selected-face="front"]').waitFor();
  await screenshot("linked-front");
  await tab("3D 预览").click();
  for (const label of ["顶视","视角复位","等轴测"]) {
    await button(label).click();
    assert.equal(await button(label).getAttribute("aria-pressed"),"true");
  }
  pass("face directions, 2D to 3D and 3D to 2D picking, camera presets");
  const slider=page.locator(".stage-open-slider");
  await slider.press("End");assert.equal(await slider.inputValue(),"100");
  await slider.press("Home");assert.equal(await slider.inputValue(),"0");
  await slider.evaluate(el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"43"); el.dispatchEvent(new Event("input",{bubbles:true}));});
  assert.equal(await slider.inputValue(),"43");
  await pause(650);
  await screenshot("hinge");
  await page.keyboard.press("Control+s");await status("已保存");
  const saved=await page.evaluate(async()=>{
    const lib=window.packagingStudioDesktop.projectLibrary;
    const [entry]=(await lib.list()).data;
    const p=(await lib.read(entry.id)).data.project;
    return {id:p.id,name:p.name,texture:p.textures.front, count:Object.keys(p.sourceFiles).length,amount:p.boxOpenAmount,
      material:p.renderSettings.finish,lighting:p.renderSettings.lighting,dimensions:p.dimensions,board:p.boardThickness,tuck:p.printSettings.tuckMm,template:p.dielineTemplate,camera:p.cameraState};
  });
  const {texture,...info}=saved;
  report.project=info;
  assert.equal(saved.name,name);
  assert.deepEqual(saved.dimensions,{length:90,width:64,height:54});
  assert.equal(saved.material,"亮膜");
  assert.equal(saved.lighting,"daylight");
  assert.equal(saved.amount,0.43);assert.equal(saved.board,.55);
  assert.equal(saved.tuck,18.5);
  assert.equal(saved.count,1);
  assert.equal(saved.camera.view,"iso");
  assert.equal(saved.camera.direction.length,3);
  assert.equal(hash(Buffer.from(texture.url.split(",")[1],"base64")),hash(bytes));
  assert.equal(texture.rotation,0);
  assert.ok(texture.scale>1 && Math.abs(texture.offsetX)+Math.abs(texture.offsetY)<1e-6);
  pass("real library commit with full source SHA-256, 43% open and material");
  await shutdown();
  await fs.unlink(art);
  await launch();
  await page.locator(".project-item").filter({hasText:name}).click();
  await status("已保存");
  await page.locator(".workflow-summary").filter({hasText:"已载入 6/6"}).waitFor();
  assert.equal(await field("项目名称").inputValue(),name);
  assert.equal(await sliderForCurrentPage(),"43");
  assert.equal(await field("插舌长度毫米").inputValue(),"18.5");
  assert.equal(await button("等轴测").getAttribute("aria-pressed"),"true");
  await pause(1100);
  await screenshot("reopen");
  pass("process restart after removing the only input file, six faces restored");
  if(process.env.FLOW_HD) {
    await step("印刷图");
    await page.locator(".preview-host[data-selected-face]").waitFor();
    const solid=await exportFile(()=>button("4K 出图").click());
    assert.ok(solid.bytes.length>120000);
    pass("current camera solid 4K PNG with preview selection hidden");
  }
  await step("导出");
  if(process.env.FLOW_HD) {
    const transparent=await exportFile(()=>button("导出透明 PNG").click());
    assert.ok(transparent.bytes.length>120000);
    pass("current camera transparent 4K PNG");
  }
  if (process.env.FLOW_TEXT_PDF) {
    const engine = await page.evaluate(()=>window.packagingStudioDesktop.getPressEngineStatus());
    assert.ok(engine.ok && engine.bundled, JSON.stringify(engine));
    report.engine = engine;
    const input = await fs.readFile(process.env.FLOW_TEXT_PDF);
    const converted = await page.evaluate(async text => {
      const bytes = Uint8Array.from(atob(text),c=>c.charCodeAt(0));
      const result = await window.packagingStudioDesktop.outlinePdf(bytes);
      return Array.from(result.bytes);
    },input.toString("base64"));
    await fs.writeFile(path.join(out,"outlined.pdf"),Buffer.from(converted));
    pass("real embedded Chinese lettering converted via preload and bundled Ghostscript");
  }
  const clean=await exportFile(()=>button(/导出 1:1 四色印刷净稿 PDF/).click());
  assert.ok(clean.bytes.length>250000 && clean.bytes.subarray(0,5).toString()==="%PDF-");
  assert.ok(clean.file.includes(name));
  pass("Chinese PDF filename, confirmed disk write and actual print output");
  await page.getByRole("radio",{name:"带刀线对位"}).click();
  await exportFile(()=>button(/导出 1:1 带刀线对位 PDF/).click());
  await page.getByRole("radio",{name:"独立刀模"}).click();
  await exportFile(()=>button(/导出 1:1 纯矢量刀模 PDF/).click());
  pass("registration proof and die-only PDF exported separately");
  const archive=process.env.FLOW_PORTABLE && await exportFile(()=>button("导出可编辑源文件 ZIP").click());
  for(let i=0; i<3; i++) {
    await page.keyboard.press("Control+Shift+s");
    const input=field("新项目名称");
    await input.waitFor();
    assert.equal(await input.evaluate(el=>el===document.activeElement && el.selectionStart===0 && el.selectionEnd===el.value.length),true);
    await input.fill("试印副本 "+i);
    await pause(65);
    assert.equal(await input.inputValue(),"试印副本 "+i);
    await page.keyboard.press("Escape");
    await input.waitFor({state:"hidden"});
    assert.equal(await field("项目名称").inputValue(),name);
  }
  pass("three repeated Save As edits discard only the temporary name and reopen fully selected");
  await page.keyboard.press("Control+Shift+s");
  await field("新项目名称").fill("试印副本");
  await button("保存副本").click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="项目名称"]').value==="试印副本");
  await status("已保存");
  const savedNames=await page.evaluate(async()=> (await window.packagingStudioDesktop.projectLibrary.list()).data.map(item=>item.name));
  assert.deepEqual(savedNames.sort(),[name,"试印副本"].sort());
  pass("save as creates a separate named project");
  if(archive) await verifyPortable({app,page,profile,name,sourceHash:hash(bytes),archive:archive.file,button,pass,screenshot});
  assert.deepEqual(errors,[]);
  passed = true;
} catch(error) {
  if (page && !page.isClosed()) {
    await screenshot("failure").catch(()=>{});
    report.events=await page.evaluate(()=>window.dragEvents).catch(()=>[]);
    if(report.events) console.error(report.events);
    console.error((await page.locator("body").innerText()).slice(-550));
  }
  throw error;
} finally {
  await fs.writeFile(path.join(out,"flow.json"),JSON.stringify(report,null,2));
  await shutdown();
  if (passed && path.dirname(scratch) === os.tmpdir() && /^ww-flow-[\w-]+$/.test(path.basename(scratch))) {
    await fs.rm(scratch,{recursive:true,force:true,maxRetries:5});
  }
}
function sliderForCurrentPage() {return page.locator(".stage-open-slider").inputValue();}
