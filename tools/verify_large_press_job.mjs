import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium, _electron as electron } from "playwright-core";
import { jsPDF } from "jspdf";
import { buildDielineLayout } from "../src/domain/dieline-engine.js";

const output=path.resolve(process.env.PRESS_EVIDENCE || "test-downloads/large");
const templateId=process.env.PRESS_TEMPLATE || "mailer-0427";
const corrugated=templateId==="rsc-0201";
assert.ok(corrugated || templateId==="mailer-0427");
const dimensions=corrugated ? {length:600,width:450,height:450} : {length:484,width:354,height:99};
const boardThickness=corrugated ? 3 : 1.5, bleedMm=corrugated ? 5 : 3;
await fs.mkdir(output,{recursive:true});
const profile=process.env.PRESS_EXE && await fs.mkdtemp(path.join(os.tmpdir(),"ww-large-press-ui-"));
const desktop=profile && await electron.launch({executablePath:path.resolve(process.env.PRESS_EXE),
  args:["--user-data-dir="+profile,"--enable-unsafe-swiftshader"]});
const browser=desktop || await chromium.launch({executablePath:process.env.BROWSER_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  args:["--enable-unsafe-swiftshader"]});
try {
  const page=desktop ? await desktop.firstWindow() : await browser.newPage({viewport:{width:1420,height:920},acceptDownloads:true});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  page.on("dialog",d=>d.accept().catch(()=>{}));
  if(desktop) assert.equal(path.resolve(await desktop.evaluate(({app})=>app.getPath("userData"))).toLowerCase(),profile.toLowerCase());
  else await page.goto(process.env.APP_URL || "http://127.0.0.1:5174");
  await page.locator(".step-list button").filter({hasText:"盒型"}).click();
  await page.getByRole("combobox",{name:"包装盒型模板"}).click();
  await page.getByRole("option").filter({hasText:corrugated?"普通平口箱":"翻盖飞机盒"}).click();
  for(const [label,value] of [["长度",dimensions.length],["宽度",dimensions.width],["高度",dimensions.height],["纸板厚度毫米",boardThickness]]){
    const field=page.getByLabel(label,{exact:true});await field.fill(String(value));await field.press("Enter");
  }
  const menu=page.locator(".export-menu > button"), commercial=page.locator(".export-menu-list").getByRole("button",{name:/商业印刷交付包/});
  const blocked=[];
  let reopenedDpi=null;
  async function expectRejected(expression){
    await menu.click();await commercial.click();
    const alert=page.getByRole("alert").filter({hasText:expression}).first();
    await alert.waitFor({timeout:30000});blocked.push(await alert.innerText());
    await page.getByRole("button",{name:"关闭导出进度"}).click();
  }
  if(corrugated){
    await page.locator('[aria-controls="print-production-content"]').click();
    const dpi=page.getByLabel("印厂交付分辨率");
    assert.equal(await dpi.inputValue(),"300");
    const bleed=page.getByLabel("出血",{exact:true});await bleed.fill("5");await bleed.press("Enter");
    await expectRejected(/300 DPI 单张输出上限/);
    await page.locator(".step-list button").filter({hasText:"盒型"}).click();
    await dpi.selectOption("200");
    if(!desktop){
      const editable=path.join(output,"rsc-editable.zip");
      const transfer=page.waitForEvent("download");
      await menu.click();
      await page.locator(".export-menu-list").getByRole("button",{name:/可编辑源文件 ZIP/}).click();
      await (await transfer).saveAs(editable);
      await page.locator(".step-list button").filter({hasText:"盒型"}).click();
      await page.getByRole("combobox",{name:"包装盒型模板"}).click();
      await page.getByRole("option").filter({hasText:"翻盖飞机盒"}).click();
      assert.equal(await dpi.count(),0);
      await page.getByText(/当前栅格输出为 300 DPI/).waitFor();
      await page.getByLabel("选择可编辑项目文件").setInputFiles(editable);
      await dpi.waitFor();
      reopenedDpi=Number(await dpi.inputValue());
      assert.equal(reopenedDpi,200);
    }
  }
  const sourceFacePixels=corrugated ? [Math.ceil(600*201/25.4),Math.ceil(450*201/25.4)] : [6100,1260];
  const image=await page.evaluate(([w,h])=>{
    const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d");
    ctx.fillStyle="#fa6824";ctx.fillRect(0,0,c.width,c.height);
    for(const [color,x,y] of [["#ffffff",0,0],["#00ffff",1,0],["#ff00ff",1,1],["#ffff00",0,1]]){
      ctx.fillStyle=color;ctx.fillRect(x*.74*c.width,y*.65*c.height,.26*c.width,.35*c.height);
    }
    ctx.fillStyle="#000000";ctx.font="bold 235px sans-serif";ctx.fillText("PRESS K100 →",c.width*.24,c.height*.57);
    ctx.fillRect(c.width*.34,c.height*.69,c.width*.34,c.height*.045);
    return c.toDataURL("image/png").split(",")[1];
  },sourceFacePixels);
  const fixture=Buffer.from(image,"base64");await fs.writeFile(path.join(output,"source-front.png"),fixture);
  const layout=buildDielineLayout({templateId,dimensions,boardThickness,bleedMm});
  const mode=process.env.PRESS_INPUT_MODE || "faces";
  const exportTimeout=corrugated && mode!=="faces" ? 15*60_000 : 5*60_000;
  await page.locator(".step-list button").filter({hasText:"印刷图"}).click();
  if (mode==="faces") {
    await page.locator(".face-tile").filter({hasText:"正面"}).click();
    if(corrugated){
      const low=await page.evaluate(()=>{
        const c=document.createElement("canvas");c.width=Math.ceil(600*199/25.4);c.height=Math.ceil(450*199/25.4);
        c.getContext("2d").fillRect(0,0,c.width,c.height);return c.toDataURL().split(",")[1];
      });
      await page.locator(".print-craft-inspector .file-button input").setInputFiles({name:"199dpi.png",mimeType:"image/png",buffer:Buffer.from(low,"base64")});
      await page.locator(".face-tile").filter({hasText:"正面"}).locator("img").waitFor();
      await expectRejected(/199 DPI.+200 DPI/);
      await page.locator(".step-list button").filter({hasText:"印刷图"}).click();
    }
    await page.locator(".print-craft-inspector .file-button input").setInputFiles({name:"front.png",mimeType:"image/png",buffer:fixture});
  } else {
    const src=process.env.PRESS_SHEET_JPG;
    assert.ok(src && ["jpg","pdf"].includes(mode));
    let sheetPath=src;
    if (mode==="pdf") {
      const orientation=layout.contentWidth>layout.contentHeight ? "landscape" : "portrait";
      const pdf=new jsPDF({unit:"mm",format:[layout.contentWidth,layout.contentHeight],orientation,floatPrecision:16});
      pdf.addImage(await fs.readFile(src),"JPEG",0,0,layout.contentWidth,layout.contentHeight);
      sheetPath=path.join(output,"source-sheet.pdf");await fs.writeFile(sheetPath,Buffer.from(pdf.output("arraybuffer")));
    }
    await page.locator(".sheet-import-hero input").setInputFiles(sheetPath);
    await page.getByRole("button",{name:mode==="jpg"?"整图适配":"PDF 1:1 实际尺寸"}).click({timeout:120000});
    await page.getByRole("button",{name:"确认切分并应用到六面"}).click();
    await page.getByRole("dialog").waitFor({state:"hidden",timeout:120000});
  }
  await page.locator(".face-tile").filter({hasText:"正面"}).locator("img").waitFor();
  await page.getByRole("tab",{name:"2D+3D 分屏"}).click();
  await page.getByAltText("2D 印刷平面刀模展开图").waitFor();
  await page.screenshot({path:path.join(output,"workbench.png")});
  await page.locator(".export-menu > button").click();
  const started=Date.now(), freeAtStart=os.freemem();let minimumAvailable=freeAtStart;
  const interval=setInterval(()=>{minimumAvailable=Math.min(minimumAvailable,os.freemem());},250);
  try {
    const dest=path.join(output,templateId+"-press.zip");
    const transfer=desktop ? desktop.evaluate(({BrowserWindow},{target,timeout})=>new Promise((resolve,reject)=>{
      const session=BrowserWindow.getAllWindows()[0].webContents.session;
      const timer=setTimeout(()=>{session.removeListener("will-download",save);reject(Error("download timed out"));},timeout);
      function save(_ev,item){item.setSavePath(target);item.once("done",(_e,state)=>{clearTimeout(timer);state==="completed"?resolve(null):reject(Error(state));});}
      session.once("will-download",save);
    }),{target:dest,timeout:exportTimeout}) : page.waitForEvent("download",{timeout:exportTimeout});
    const failed=page.waitForEvent("crash",{timeout:15*60_000}).then(()=>{throw Error("Renderer process crashed");});
    transfer.catch(()=>{});failed.catch(()=>{});
    await page.locator(".export-menu-list").getByRole("button",{name:/商业印刷交付包/}).click();
    console.log("Export started",new Date().toISOString());
    await page.evaluate(()=>{
      globalThis.exportSamples=[];
      const progress=document.querySelector(".export-progress");
      if(!progress) return;
      new MutationObserver(()=>{
        const value=progress.querySelector("progress")?.value;
        if(value!==undefined && globalThis.exportSamples.at(-1)?.percent!==value)
          globalThis.exportSamples.push({percent:value,time:new Date().toISOString()});
      }).observe(progress,{attributes:true,subtree:true,childList:true,characterData:true});
    });
    const warning=page.locator('.export-progress[data-export-state="failed"]');
    const rejected=warning.waitFor({state:"visible",timeout:exportTimeout}).then(async()=>{throw Error(await warning.innerText());});
    rejected.catch(()=>{});
    const download=await Promise.race([transfer,failed,rejected]);
    if(download) await download.saveAs(dest);
    await fs.writeFile(path.join(output,templateId+"-layout.json"),JSON.stringify(layout,null,2));
    assert.deepEqual(errors,[]);
    const result={elapsedSeconds:(Date.now()-started)/1000,bytes:(await fs.stat(dest)).size,
      machineTotalMiB:Math.round(os.totalmem()/1048576),availableAtStartMiB:Math.round(freeAtStart/1048576),
      lowestObservedAvailableMiB:Math.round(minimumAvailable/1048576),browser:desktop?await desktop.evaluate(()=>process.versions.chrome):browser.version(),
      executable:process.env.PRESS_EXE||null,mode,sourceFacePixels:mode==="faces" ? sourceFacePixels : null,
      sheetSource:mode==="faces" ? null : process.env.PRESS_SHEET_JPG,blocked,reopenedDpi,pageErrors:errors};
    await fs.writeFile(path.join(output,"observed-progress.json"),JSON.stringify(await page.evaluate(()=>globalThis.exportSamples),null,2));
    await fs.writeFile(path.join(output,"actual-export.json"),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
  } finally {clearInterval(interval);}
} finally {
  if(desktop) await desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.destroy())).catch(()=>{});
  await browser.close().catch(()=>{});
}
