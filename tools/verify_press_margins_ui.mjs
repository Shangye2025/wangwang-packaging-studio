import assert from "node:assert/strict";
import {confirmPressReview} from "./press_review_helper.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js/index-native.js";
import { PDFDocument, rgb } from "pdf-lib";
import { _electron as electron } from "playwright-core";
import { createServer } from "vite";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const out = path.resolve(process.env.PRESS_EVIDENCE || "test-downloads/margins");
const packaged = Boolean(process.env.PRESS_EXE);
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "ww-margin-check-"));
const originalExe = path.resolve(process.env.PRESS_EXE || path.join(root, "node_modules/electron/dist/electron.exe"));
const report = {runtime: packaged ? "packaged" : "source", executable:originalExe, cases:[], packages:[]};
let exe = originalExe, profile = scratch, app, server, closing=false;

// Compare physical edges independently of the production layout and mark generators.
async function measureBleed(bytes, expected) {
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  const page = pdf.getPages()[0];
  const trim = page.getTrimBox(), bleed = page.getBleedBox();
  const margins = [trim.x-bleed.x, trim.y-bleed.y, bleed.x+bleed.width-trim.x-trim.width,
    bleed.y+bleed.height-trim.y-trim.height].map(n => n*25.4/72);
  for (const mm of margins) assert.ok(Math.abs(mm-expected) < .002, JSON.stringify(margins));
  return {trimPt:trim, bleedPt:bleed, mediaPt:page.getMediaBox(), leftBottomRightTopMm:margins};
}

async function inspectZip(file, check) {
  const zip = new ZipReader(new Uint8ArrayReader(await fs.readFile(file)), {useWebWorkers:false, checkCrc32:true});
  try {
    const entries = new Map((await zip.getEntries()).map(entry => [entry.filename,entry]));
    const read = async name => {
      assert.ok(entries.has(name), "Missing ZIP entry " + name);
      return Buffer.from(await entries.get(name).getData(new Uint8ArrayWriter()));
    };
    return await check(read);
  } finally { await zip.close(); }
}

async function checkProduction(file, {safe, bleed, film, outlined}) {
  await inspectZip(file, async read => {
    const job = JSON.parse(await read("job.json"));
    const notes = job.finishingNotes.join("\n");
    const readme = (await read("README.txt")).toString("utf8");
    assert.equal(job.safeMm,safe);
    assert.equal(job.bleedMm,bleed);
    for (const text of [notes,readme]) {
      assert.ok(text.includes("安全区 " + safe + " mm"));
      assert.ok(text.includes("出血 " + bleed + " mm"));
      for (const instruction of [/糊口.*开窗避膜/, /打磨/, /试粘/]) {
        if (film) assert.match(text,instruction); else assert.doesNotMatch(text,instruction);
      }
    }
    const filenames = ["print/artwork-cmyk.pdf","print/artwork-cmyk-marked.pdf"];
    if (outlined) {
      assert.equal(job.outline.status,"outlined-production");
      filenames.push(job.outline.productionFile,job.outline.markedProductionFile);
    }
    const boxes = {};
    for (const name of filenames) boxes[name] = await measureBleed(await read(name),bleed);
    report.packages.push({file:path.basename(file),template:job.template,safe,bleed,film,outlined:!!outlined,notes:job.finishingNotes,boxes});
  });
}

try {
  await fs.mkdir(out,{recursive:true});
  const env = {...process.env,VITE_DEV_SERVER_URL:"",ELECTRON_SMOKE_TEST:""};
  delete env.ELECTRON_RUN_AS_NODE;
  if (packaged) {
    const originalFolder = path.dirname(exe);
    const contents = await fs.readdir(originalFolder);
    if (contents.includes("portable.mode") || contents.includes("data")) {
      // Portable builds override --user-data-dir. Test a copy, excluding the user's project library.
      const copy = path.join(scratch,"application");
      await fs.cp(originalFolder,copy,{recursive:true,filter:src=>path.relative(originalFolder,src).split(path.sep)[0] !== "data"});
      exe = path.join(copy,path.basename(exe));
      profile = path.join(copy,"data");
      await fs.mkdir(profile,{recursive:true});
    }
    report.appAsarSha256 = createHash("sha256").update(await fs.readFile(path.join(path.dirname(exe),"resources/app.asar"))).digest("hex");
  } else {
    server = await createServer({root,cacheDir:path.join(scratch,"vite"),server:{host:"127.0.0.1",port:0,hmr:false},
      optimizeDeps:{include:["pdf-lib","jspdf","clipper-lib","@tarikjabiri/dxf","lcms-wasm","utif2","ag-psd","pdfjs-dist","@zip.js/zip.js/index-native.js"]},logLevel:"error"});
    await server.listen();
    env.VITE_DEV_SERVER_URL = "http://127.0.0.1:" + server.httpServer.address().port;
  }
  app = await electron.launch({executablePath:exe,env,args:[...(packaged ? [] : [root]), "--user-data-dir="+profile,"--enable-unsafe-swiftshader"]});
  assert.equal(path.resolve(await app.evaluate(({app})=>app.getPath("userData"))).toLowerCase(), profile.toLowerCase());
  const first = await app.firstWindow();
  const match = p => packaged ? p.url().startsWith("file:") : p.url().startsWith(env.VITE_DEV_SERVER_URL);
  let page;
  for (let i=0; i<120 && !page; i++) {
    page = app.windows().find(match);
    if (!page) await first.waitForTimeout(100);
  }
  assert.ok(page,"Application window missing: "+app.windows().map(p=>p.url()).join(", "));
  page.on("console",msg=>{ if(msg.type()==="error") console.error(msg.text()); });
  const errors = [];
  const confirmations = [];
  let approveNarrow = false;
  page.setDefaultTimeout(40000);
  page.on("pageerror",error=>errors.push(error.message));
  page.on("dialog", async d => {
    try {
      if (d.message().includes("当前安全区")) {
        confirmations.push({message:d.message(),accepted:approveNarrow});
        if (!approveNarrow) { await d.dismiss(); return; }
      }
      await d.accept();
    } catch (error) { if (!closing) errors.push(error.message); }
  });
  const bar = page.locator(".top-bar");
  await bar.getByRole("button",{name:"打开",exact:true}).waitFor();
  await app.evaluate(({BrowserWindow,dialog})=>{
    dialog.showOpenDialog = async () => ({canceled:false,filePaths:[globalThis.marginFixture]});
    globalThis.marginTransfers = [];
    BrowserWindow.getAllWindows().find(win=>!win.webContents.getURL().startsWith("devtools:")).webContents.session.on("will-download",(_,item)=>{
      item.setSavePath(globalThis.marginDestination);
      const transfer = {filename:item.getFilename(),state:"started"};
      globalThis.marginTransfers.push(transfer);
      item.once("done",(_event,state)=>{transfer.state=state;});
    });
  });
  // A path-only PDF with a matching raster preview exercises an actual vector production package.
  const vector = await PDFDocument.create();
  vector.addPage([135,90]).drawRectangle({x:0,y:0,width:135,height:90,color:rgb(.2,.4,.6)});
  const original = Buffer.from(await vector.save());
  const sourceId = createHash("sha256").update(original).digest("hex");
  const pdfUrl = "data:application/pdf;base64," + original.toString("base64");
  const preview = await page.evaluate(()=>{
    const c = document.createElement("canvas"); c.width=900; c.height=600;
    const ctx=c.getContext("2d"); ctx.fillStyle="#336699"; ctx.fillRect(0,0,c.width,c.height);
    return c.toDataURL();
  });
  async function openFixture(name,template,thickness,safe,finish) {
    const project = {name, id:name, dimensions:{length:45,width:34,height:30},boardThickness:thickness,boxType:"foldingCarton",
      dielineTemplate:template,dimMode:"mfg",boardFillColor:"#f3e6bd",stageView:"split",renderSettings:{finish},
      printSettings:{safeMm:safe,bleedMm:3},exportColor:{mode:"cmyk",tacLimit:300,pureBlackInk:true},
      textures:{front:{name:"block.pdf",url:preview,pixelWidth:900,pixelHeight:600,scale:1,fit:"cover",sourceFileId:sourceId,sourceKind:"face"}},
      sourceFiles:{[sourceId]:{name:"block.pdf",url:pdfUrl,mime:"application/pdf"}},craftLayers:{}};
    const fixtureFile=path.join(scratch,name+".json");
    await fs.writeFile(fixtureFile,JSON.stringify(project));
    await app.evaluate((_electron,file)=>{globalThis.marginFixture=file;},fixtureFile);
    await bar.getByRole("button",{name:"打开",exact:true}).click();
    await page.waitForFunction(value=>document.querySelector('[aria-label="项目名称"]').value === value,name);
    const toggle = page.getByRole("button",{name:/^印刷参数/});
    if (await toggle.getAttribute("aria-expanded")==="false") await toggle.click();
    assert.equal(Number(await page.getByRole("spinbutton",{name:"安全区",exact:true}).inputValue()),safe);
  }
  async function runExport(name,label,state) {
    const close = page.getByRole("button",{name:"关闭导出进度"});
    if (await close.count()) await close.click();
    const destination = path.join(out,name+".zip");
    const startCount = await app.evaluate((_electron,dest)=>{
      globalThis.marginDestination = dest;
      return globalThis.marginTransfers.length;
    },destination);
    await bar.getByRole("button",{name:"导出 ▾",exact:true}).click();
    await page.locator(".export-menu-list").getByRole("button",{name:label}).click();
    await confirmPressReview(page);
    const finished = page.locator('[data-export-state]:not([data-export-state="running"])');
    await finished.waitFor({timeout:180000});
    const message = await finished.innerText();
    assert.equal(await finished.getAttribute("data-export-state"),state,message);
    const transfers = await app.evaluate((_electron,index)=>globalThis.marginTransfers.slice(index),startCount);
    assert.equal(transfers.length,state==="completed" ? 1 : 0);
    if (state==="completed") {
      assert.equal(transfers[0].state,"completed");
      assert.ok((await fs.stat(destination)).size>0);
      assert.match(message,/100%/);
    }
    report.cases.push({name,state,message,transfers});
    console.log(name,state);
    return {destination,message};
  }
  async function useThickBleed() {
    const bleed = page.getByRole("spinbutton",{name:"出血",exact:true});
    assert.equal(Number(await bleed.inputValue()),3,"Opening a project must preserve its saved bleed");
    const action = page.getByRole("button",{name:"采用 5 mm 出血"});
    await action.click();
    assert.equal(Number(await bleed.inputValue()),5);
    await action.waitFor({state:"hidden"});
  }

  await openFixture("ZeroSafe","tuck-straight",.4,0,"亮膜");
  const refused = await runExport("zero-production",/商业印刷交付包/,"failed");
  assert.match(refused.message,/安全区必须大于 0/);
  const editable = await runExport("zero-editable",/可编辑源文件/,"completed");
  await inspectZip(editable.destination, async read => {
    const document = JSON.parse(await read("project/project.json"));
    assert.equal(document.project.printSettings.safeMm,0);
    assert.equal(document.project.name,"ZeroSafe");
  });

  await openFixture("ThickFold","tuck-straight",2,2,"哑光膜");
  await useThickBleed();
  const cancelled = await runExport("narrow-cancel",/商业印刷交付包/,"cancelled");
  assert.match(cancelled.message,/已取消/);
  approveNarrow=true;
  for (const outlined of [false,true]) {
    const {destination} = await runExport(outlined ? "thick-outlined" : "thick-standard",
      outlined ? /转曲印刷版/ : /商业印刷交付包/,"completed");
    await checkProduction(destination,{safe:2,bleed:5,film:true,outlined});
  }

  await openFixture("RscNoFilm","rsc-0201",1.5,5,"纸质还原");
  await useThickBleed();
  const uncoated = await runExport("rsc-uncoated",/商业印刷交付包/,"completed");
  await checkProduction(uncoated.destination,{safe:5,bleed:5,film:false});
  assert.deepEqual(confirmations.map(d=>d.accepted),[false,true,true]);
  assert.ok(confirmations.every(d=>d.message.includes("2 mm")));
  assert.deepEqual(errors,[]);
  report.confirmations = confirmations;
  await fs.writeFile(path.join(out,"margin-verification.json"),JSON.stringify(report,null,2));
  console.log("Passed",path.join(out,"margin-verification.json"));
} finally {
  closing=true;
  if (app) {
    await app.evaluate(({app,BrowserWindow})=>{
      for (const win of BrowserWindow.getAllWindows()) win.__forceClosing=true;
      setTimeout(()=>app.exit(0),25);
    }).catch(()=>{});
    await app.close().catch(()=>{});
  }
  if (server) await server.close();
  await fs.rm(scratch,{recursive:true,force:true,maxRetries:4,retryDelay:200});
}
