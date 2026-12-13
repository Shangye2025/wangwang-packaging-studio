import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {chromium} from "playwright-core";
import {DIELINE_TEMPLATES} from "../src/domain/dieline-engine.js";

const out=path.resolve(process.argv[2]||"test-downloads/preview");
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH,args:["--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1336,height:834},acceptDownloads:true});
const errors=[],report={errors,changes:[],cycles:[]};
const step=name=>page.locator(".step-list button").filter({hasText:name}).first().click();
const tab=name=>page.getByRole("tab",{name,exact:true}).click();
const pause=ms=>page.waitForTimeout(ms);
const health=async()=>page.evaluate(()=>structuredClone(window.gpuCounts));
page.setDefaultTimeout(16000);
page.on("pageerror",e=>errors.push(e.message));
page.on("dialog",d=>d.accept());
page.on("console",m=>{if(m.type()==="error" || m.text().includes("GL_INVALID")) errors.push(m.text().slice(0,220));});
await page.addInitScript(()=>{
  window.gpuCounts={contexts:0,losses:0};
  const kinds=["Buffer","Texture","Program","Framebuffer","Renderbuffer","VertexArray"];
  const proto=WebGL2RenderingContext.prototype;
  for(const name of kinds) {
    const make=proto["create"+name], remove=proto["delete"+name];
    const live=new WeakSet();
    window.gpuCounts[name]={created:0,removed:0,live:0};
    const item=window.gpuCounts[name];
    proto["create"+name]=function(...args){
      const obj=make.apply(this,args);
      if(obj) {live.add(obj); item.created++; item.live++;}
      return obj;
    };
    proto["delete"+name]=function(obj){
      if(live.delete(obj)) {item.removed++;item.live--;}
      return remove.call(this,obj);
    };
  }
  const contexts=new WeakSet();
  const original=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(...args){
    const context=original.apply(this,args);
    if(args[0]==="webgl2" && context && !contexts.has(context)){
      contexts.add(context);
      window.gpuCounts.contexts++;
      this.addEventListener("webglcontextlost",()=>window.gpuCounts.losses++);
    }
    return context;
  };
});
try {
  await page.goto(process.env.APP_URL||"http://127.0.0.1:5173/",{waitUntil:"networkidle",timeout:60000});
  await page.locator('.preview-host[data-context="ready"]').waitFor();
  await step("印刷图");
  for (let i=0;i<5;i++) {
    const source=await page.evaluate(i=>{
      const c=document.createElement("canvas");c.width=2560;c.height=1900;
      const ctx=c.getContext("2d");
      ctx.fillStyle=["#174443","#34569a","#946042","#187968","#5c577c"][i];
      ctx.fillRect(0,0,c.width,c.height);
      ctx.font="120px sans-serif";ctx.fillStyle="#fff";
      ctx.fillText("原稿 "+i,980,960);
      return c.toDataURL().split(",")[1];
    },i);
    await page.locator(".quick-fill-drop input").setInputFiles({name:"art-"+i+".png",mimeType:"image/png",buffer:Buffer.from(source,"base64")});
    await page.locator(".workflow-summary").filter({hasText:"已载入 6/6"}).waitFor();
    await pause(350);
  }
  await step("盒型");
  for(let cycle=0;cycle<2;cycle++) {
    for(const template of DIELINE_TEMPLATES) {
      await page.getByLabel("包装盒型模板",{exact:true}).click();
      await page.getByRole("option").filter({hasText:template.label}).first().click();
      await page.locator('.preview-host[data-model="'+template.id+'"]').waitFor();
      const slider=page.locator(".stage-open-slider");
      for (const amount of [0,17,36,52,71,93,100,0]) {
        await slider.evaluate((el,amount)=>{
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,String(amount));
          el.dispatchEvent(new Event("input",{bubbles:true}));
        },amount);
      }
      await pause(170);
      const count=await health();
      const state={cycle,template:template.id,buffers:count.Buffer.live,textures:count.Texture.live,programs:count.Program.live};
      report.changes.push(state);
      console.log("MODEL",JSON.stringify(state));
      if(cycle===1) {
        const old=report.changes.find(entry=>entry.template===template.id);
        assert.ok(state.textures<=old.textures+4 && state.buffers<=old.buffers+20 && state.programs<=old.programs+6,"GPU objects grow between identical model cycles");
      }
    }
  }
  report.beforeClose=await health();
  assert.ok(report.beforeClose.Texture.removed>=60 && report.beforeClose.Buffer.removed>=150);
  for(let i=0;i<3;i++) {
    const previous=await health();
    await tab("2D 刀模");
    await page.waitForFunction(count=>window.gpuCounts.losses>count,previous.losses);
    await page.locator(".preview-host canvas").waitFor({state:"detached"});
    const after=await health();
    assert.equal(after.contexts,after.losses);
    assert.ok(after.Texture.live<=(i+1)*8 && after.Buffer.live<=(i+1)*10,JSON.stringify(after));
    report.cycles.push(after);
    if(i<2) {
      await tab("3D 预览");
      await page.locator('.preview-host[data-model="paper-bag"]').waitFor();
    }
  }
  await step("导出");
  const downloaded=page.waitForEvent("download",{timeout:60000});
  await page.getByRole("button",{name:"导出透明 PNG",exact:true}).click();
  const file=await downloaded;
  const filePath=await file.path();
  const bytes=await fs.readFile(filePath);
  assert.equal(Math.max(bytes.readUInt32BE(16),bytes.readUInt32BE(20)),3840);
  await page.waitForFunction(()=>window.gpuCounts.losses===window.gpuCounts.contexts);
  report.afterCapture=await health();
  assert.equal(report.afterCapture.contexts,4);
  assert.deepEqual(errors,[]);
  console.log("PASS 5 replacements, 16 models, 128 hinge updates, 3 preview closes and 4K capture from 2D");
} catch(error) {
  await page.screenshot({path:path.join(out,"failure.png")}).catch(()=>{});
  report.failure=error.message.slice(0,650);
  console.log("FAILED",JSON.stringify(await health()));
  throw error;
} finally {
  await fs.writeFile(path.join(out,"gpu.json"),JSON.stringify(report,null,2));
  await browser.close();
}
