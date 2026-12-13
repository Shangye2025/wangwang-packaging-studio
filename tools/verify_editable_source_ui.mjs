import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { _electron as electron } from "playwright-core";
import { jsPDF } from "jspdf";
import { writePsd } from "ag-psd";
import UTIF from "utif2";
import { buildDielineLayout, getPressFrame } from "../src/domain/dieline-engine.js";
import { resolveOriginal } from "../src/utils/source-assets.js";
import { parseProjectDocument } from "../src/domain/project-document.js";

const root = path.resolve(process.env.EDITABLE_OUTPUT || "reports/editable-source");
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "ww-editable-ui-"));
const dev = process.env.APP_URL, executable = process.env.PRESS_EXE || (dev ?
  path.resolve("node_modules/electron/dist/electron.exe") : path.resolve("release/win-unpacked/汪汪队包装生成.exe"));
const args = [...(dev ? [path.resolve(".")] : []), "--user-data-dir=" + profile, "--enable-unsafe-swiftshader"];
const app = await electron.launch({executablePath: executable, args, env:{...process.env, VITE_DEV_SERVER_URL:dev || ""}});
const errors = [], expected = new Map();
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
await fs.mkdir(root, {recursive:true});

async function unpack(zip, directory) {
  await fs.mkdir(directory,{recursive:true});
  execFileSync("tar", ["-xf",zip,"-C",directory]);
}

try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(25000); page.on("pageerror", e=>errors.push(e.message)); page.on("dialog", d=>d.accept().catch(()=>{}));
  assert.equal(path.resolve(await app.evaluate(({app})=>app.getPath("userData"))).toLowerCase(),profile.toLowerCase());
  await page.getByRole("button",{name:"设置盒型"}).click();
  console.log("Desktop project opened");
  const dimensions={length:64,width:48,height:32};
  for(const [field, value] of [["长度",64],["宽度",48],["高度",32]]) {
    const input=page.getByLabel(field,{exact:true});await input.fill(String(value));await input.press("Enter");
  }
  await page.getByLabel("项目名称").fill("Editable source QA");
  await page.locator(".step-list button").filter({hasText:"印刷图"}).click();
  const width=96,height=72;
  const rgba=new Uint8ClampedArray(width*height*4);
  const colors=[[225,35,63],[23,110,215],[226,154,35],[30,190,90]];
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) rgba.set([...colors[(y>=height/2?2:0)+(x>=width/2?1:0)],255],(y*width+x)*4);
  const bytes=await page.evaluate(({width,height,rgba})=>{
    const el=document.createElement("canvas");el.width=width;el.height=height;
    el.getContext("2d").putImageData(new ImageData(Uint8ClampedArray.from(rgba),width,height),0,0);
    return [el.toDataURL("image/png"),el.toDataURL("image/jpeg",.98)].map(s=>s.split(",")[1]);
  },{width,height,rgba:Array.from(rgba)});
  const doc = new jsPDF({unit:"mm",format:[160,110],orientation:"landscape",floatPrecision:16});
  doc.setFillColor(20,150,110);doc.rect(0,0,160,110,"F");doc.setFontSize(28);doc.text("SOURCE vectors / 42",9,34);
  const pdf=Buffer.from(doc.output("arraybuffer"));
  const pdfName="文字图形原件.pdf";
  await page.locator(".sheet-import-hero input").setInputFiles({name:pdfName,mimeType:"application/pdf",buffer:pdf});
  await page.getByRole("button",{name:"旋转 90°",exact:true}).click();
  await page.getByRole("button",{name:"整图适配",exact:true}).click();
  await page.getByRole("button",{name:"确认切分并应用到六面"}).click();
  await page.getByRole("dialog").waitFor({state:"hidden"});expected.set(pdfName,pdf);
  console.log("Aligned and split vector PDF");
  const sidePdf=new jsPDF({unit:"mm",format:[64,32],orientation:"landscape"});
  sidePdf.text("FACE TEXT 123",3,12);sidePdf.rect(3,15,9,5,"F");
  const psd=Buffer.from(writePsd({width,height,imageData:{width,height,data:rgba},
    children:[{name:"Editable swatches",imageData:{width,height,data:rgba}},{name:"Background"}]}));
  const fixtures=[["正面","front.png","image/png",Buffer.from(bytes[0],"base64")],["背面","back.jpg","image/jpeg",Buffer.from(bytes[1],"base64")],
    ["左侧","左侧设计.psd","image/vnd.adobe.photoshop",psd],["右侧","right.tiff","image/tiff",Buffer.from(UTIF.encodeImage(rgba.buffer,width,height))],
    ["底面","bottom.pdf","application/pdf",Buffer.from(sidePdf.output("arraybuffer"))]];
  for(const [face,name,mimeType,buffer] of fixtures){
    await page.locator(".face-tile").filter({hasText:face}).click();
    await page.locator(".print-craft-inspector .file-button input").setInputFiles({name,mimeType,buffer});
    await page.locator(".selected-face-card small").filter({hasText:name}).waitFor();
    expected.set(name,buffer);
    console.log("Loaded",name);
  }
  await page.locator(".face-tile").filter({hasText:"正面"}).click();
  const rotation=page.getByRole("button",{name:"旋转 90°",exact:true});
  if(!await rotation.isVisible()) await page.getByRole("button",{name:/变换/}).click();
  await rotation.click();
  await page.getByRole("button",{name:"水平翻转",exact:true}).click();
  await page.getByRole("button",{name:"右移",exact:true}).click();
  await page.locator(".step-list button").filter({hasText:"工艺"}).click();
  await page.locator(".face-tile").filter({hasText:"正面"}).click();
  const mask=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="72"><rect x="14" y="18" width="35" height="30" fill="black"/></svg>');
  await page.locator(".print-craft-inspector .file-button input").setInputFiles({name:"foil-mask.svg",mimeType:"image/svg+xml",buffer:mask});
  await page.locator(".selected-face-card small").filter({hasText:"foil-mask.svg"}).waitFor();
  expected.set("foil-mask.svg",mask);
  await page.getByRole("button",{name:"自由编辑蒙版"}).click();
  await page.locator(".mask-canvas-shell canvas").click({position:{x:20,y:20}});
  await page.getByRole("button",{name:"保存蒙版"}).click();
  await page.locator(".selected-face-card small").filter({hasText:"自定义工艺蒙版"}).waitFor();
  await page.getByRole("button",{name:"保存",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector(".titlebar-status")?.textContent?.includes("已保存"));
  const savedInLibrary=await page.evaluate(async()=>{
    const api=window.packagingStudioDesktop.projectLibrary;
    const entry=(await api.list()).data.find(project=>project.name==="Editable source QA");
    const record=(await api.read(entry.id)).data;
    return {id:entry.id,project:record.project,missing:record.missingAssets};
  });
  assert.deepEqual(savedInLibrary.missing,[]);
  for(const [name,buffer] of expected){
    const restored=resolveOriginal(savedInLibrary.project,sha(buffer));
    assert.ok(restored && Buffer.from(restored.url.split(",")[1],"base64").equals(buffer),"library restored "+name);
  }
  const libraryFile=path.join(profile,"project-library","projects",savedInLibrary.id,"project.json");
  const stored=JSON.parse(await fs.readFile(libraryFile,"utf8"));
  assert.ok(Object.values(stored.sourceFiles).every(entry=>entry.layerRef || /^assets\/[0-9a-f]{64}\./.test(entry.url)));

  async function exportZip(name) {
    await page.getByRole("button",{name:"导出 ▾",exact:true}).click();
    const zip=path.join(root,name+".zip");
    const transfer=app.evaluate(({BrowserWindow},file)=>new Promise((resolve,reject)=>{
      const session=BrowserWindow.getAllWindows()[0].webContents.session;
      const timer=setTimeout(()=>{session.removeListener("will-download",onDownload);reject(Error("editable download timed out"));},60000);
      function onDownload(_event,item){item.setSavePath(file);item.once("done",(_e,state)=>{clearTimeout(timer);resolve(state);});}
      session.once("will-download",onDownload);
    }),zip);
    transfer.catch(()=>{});
    await page.locator(".export-menu-list").getByRole("button",{name:/可编辑源文件/}).click();
    console.log("Requested",zip);
    assert.equal(await transfer,"completed");
    await page.locator('.export-progress[data-export-state="completed"]').waitFor();
    await page.getByRole("button",{name:"关闭导出进度"}).click();
    const target=path.join(root,name);
    await unpack(zip,target);
    return target;
  }
  const first=await exportZip("editable-source");
  const readJson=async file=>JSON.parse(await fs.readFile(file,"utf8"));
  const manifest=await readJson(path.join(first,"editable/sources.json"));
  const project= parseProjectDocument(await readJson(path.join(first,"project/project.json"))).project;
  assert.equal(project.name,"Editable source QA");
  assert.equal(project.sheetSource.rotation,90); assert.equal(project.sheetSource.page,1);
  assert.ok(Math.abs(project.sheetSource.originalPdfWidthMm-160)<1e-5);assert.ok(Math.abs(project.sheetSource.originalPdfHeightMm-110)<1e-5);
  assert.equal(project.textures.front.rotation,90); assert.equal(project.textures.front.flipX,true);assert.equal(project.textures.front.offsetX,.02);
  assert.equal(project.textures.bottom.sourcePage,1);
  assert.equal(manifest.originals.length,expected.size);
  const originHashes={};
  for(const {name,file,sha256} of manifest.originals){
    const data=await fs.readFile(path.join(first,file));assert.ok(data.equals(expected.get(name)),name+" archived bytes");
    const orig=resolveOriginal(project,sha256);assert.ok(Buffer.from(orig.url.split(",")[1],"base64").equals(data),name+" self-contained project bytes");
    originHashes[name]=sha(data);
  }
  const svg=await page.evaluate(text=>{
    const doc=new DOMParser().parseFromString(text,"image/svg+xml");
    if(doc.querySelector("parsererror")) throw Error(doc.documentElement.textContent);
    const layers=[...doc.querySelectorAll("g[id]")].map(g=>({id:g.id,hidden:g.style.display==="none"}));
    const hrefs=[...doc.querySelectorAll("image")].map(i=>i.getAttributeNS("http://www.w3.org/1999/xlink","href"));
    const bounds=doc.documentElement.viewBox.baseVal;
    return {layers,hrefs,size:[bounds.x,bounds.y,bounds.width,bounds.height],width:doc.documentElement.getAttribute("width"),height:doc.documentElement.getAttribute("height")};
  },await fs.readFile(path.join(first,"editable/artwork.svg"),"utf8"));
  for(const href of svg.hrefs) assert.ok((await fs.stat(path.resolve(first,"editable",decodeURIComponent(href)))).size>0);
  for(const face of ["top","front","left","right","back","bottom"]) assert.ok(svg.layers.find(l=>l.id==="print-"+face && !l.hidden));
  for(const cut of ["die-cut","die-fold"]) assert.ok(svg.layers.find(l=>l.id===cut && l.hidden));
  assert.ok(svg.layers.find(l=>l.id==="craft-front" && l.hidden));
  const imageFiles=manifest.layers.filter(l=>["front","left","right"].includes(l.face) && l.type==="print").map(l=>l.file);
  assert.equal(new Set(imageFiles).size,3,"independent originals keep independent editable links");
  const layout=buildDielineLayout({dimensions,templateId:project.dielineTemplate,boardThickness:project.boardThickness,bleedMm:3});
  const frame=getPressFrame(layout);
  for(const [index,key] of ["x","y","width","height"].entries()) assert.ok(Math.abs(svg.size[index]-frame[key])<.0001);
  assert.deepEqual([svg.width,svg.height],[frame.width+"mm",frame.height+"mm"]);

  // Exercise the app's native open dialog, restore the source registry, edit and export it a second time.
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},path.join(first,"project/project.json"));
  await page.getByLabel("项目名称",{exact:true}).fill("Still open in the original tab");
  await page.getByRole("button",{name:"打开",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="项目名称"]')?.value==="Editable source QA");
  await page.getByLabel("项目名称").fill("Editable project reopened and updated");
  const second=await exportZip("editable-reopened");
  const reopened=parseProjectDocument(await readJson(path.join(second,"project/project.json"))).project;
  assert.ok(reopened.name.endsWith("updated"));
  assert.deepEqual(reopened.sheetSource,project.sheetSource);
  assert.deepEqual(reopened.textures,project.textures);
  assert.deepEqual(reopened.sourceFiles,project.sourceFiles);

  // An older project owns only its pixels. Exercise the same native open/save path and
  // confirm its source package describes that provenance and has no manufactured originals.
  const legacy=structuredClone(project);
  legacy.name="Legacy image-only project";delete legacy.sourceFiles;delete legacy.sheetSource;
  legacy.sheetArtworkUrl="";legacy.sheetArtworkSignature="";legacy.craftLayers={};
  for(const [face,layer] of Object.entries(legacy.textures)){
    if(face!=="front"){legacy.textures[face]=null;continue;}
    delete layer.sourceFileId;delete layer.sourceKind;
  }
  const legacyFile=path.join(profile,"legacy-test.json");await fs.writeFile(legacyFile,JSON.stringify(legacy));
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},legacyFile);
  await page.getByRole("button",{name:"打开",exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('input')].some(el=>el.value==="Legacy image-only project"));
  const legacyOutput=await exportZip("editable-legacy");
  const legacyManifest=await readJson(path.join(legacyOutput,"editable/sources.json"));
  assert.equal(legacyManifest.originals.length,0);assert.equal(legacyManifest.layers.length,1);
  assert.equal(legacyManifest.layers[0].original,null);
  assert.ok(legacyManifest.layers[0].provenance.includes("独立原件未记录"));

  let render=null;
  if(process.env.RESVG_MODULE){
    const require=createRequire(import.meta.url);
    const {Resvg}=require(path.resolve(process.env.RESVG_MODULE));
    const work=path.join(first,"editable");
    const file=await fs.readFile(path.join(work,"artwork.svg"),"utf8");
    // resvg resolves SVG file references from its working directory.
    const oldCwd=process.cwd();
    process.chdir(work);
    const options={fitTo:{mode:"width",value:1200},font:{loadSystemFonts:false}};
    const original=new Resvg(file,options).render();
    await fs.writeFile(path.join(root,"editable-resvg.png"),original.asPng());
    const noFace=new Resvg(file.replace('id="print-front"','style="display:none" id="print-front"'),options).render();
    const resized=new Resvg(file.replace('id="print-front"','transform="translate(8 0)" id="print-front"'),options).render();
    process.chdir(oldCwd);
    function changed(a,b){let count=0;for(let i=0;i<a.length;i+=4) if([0,1,2,3].some(k=>Math.abs(a[i+k]-b[i+k])>10))count++;return count;}
    const hidden=changed(original.pixels,noFace.pixels),moved=changed(original.pixels,resized.pixels);
    assert.ok(hidden>5000 && moved>1000,JSON.stringify({hidden,moved}));
    const front=layout.panels.find(p=>p.faceId==="front");
    // A 90° turn followed by the source's horizontal flip maps its original TL to the flat BR.
    const x=Math.round((front.x+front.width*.75-frame.x)/frame.width*original.width);
    const y=Math.round((front.y+front.height*.75-frame.y)/frame.height*original.height);
    const offset=(y*original.width+x)*4, sampled=[...original.pixels.subarray(offset,offset+3)];
    assert.ok(sampled.every((v,i)=>Math.abs(v-colors[0][i])<=3),JSON.stringify({sampled,expected:colors[0]}));
    render={engine:"resvg",pixels:[original.width,original.height],sampledFrontAfterRotationFlip:sampled,hiddenLayerChangedPixels:hidden,movedLayerChangedPixels:moved};
  }
  assert.deepEqual(errors,[]);
  const report={executable,devUrl:dev||null,hashes:originHashes,sizeMm:[frame.width,frame.height],layerIds:svg.layers.map(l=>l.id),
    sourceDocumentRoundTrip:true,projectLibraryContentAddressedSources:true,editedCraftPreservesOriginal:true,
    legacyProjectWithoutOriginals:true,linkedImages:svg.hrefs,frontTransform:{rotation:90,flipX:true,offsetX:.02},alignedPdfRotation:90,crossSoftwareRender:render,pageErrors:errors};
  await fs.writeFile(path.join(root,"editable-source.json"),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
} finally {
  await app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows()) window.destroy();}).catch(()=>{});
  await app.close().catch(()=>{});
}
