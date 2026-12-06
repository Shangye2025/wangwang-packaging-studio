import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createServer } from "vite";
import { _electron as electron } from "playwright-core";
import electronExe from "electron";
import assert from "node:assert/strict";

const out = path.resolve(process.argv[2] || "reports/outlines");
const source = await fs.readFile(path.join(out,"color-lettering.pdf"));
const profile = await fs.mkdtemp(path.join(os.tmpdir(),"ww-outline-test-"));
const server = await createServer({ cacheDir:path.join(profile,"vite-cache"), server:{host:"127.0.0.1",port:0,hmr:false},
  optimizeDeps:{include:["pdf-lib","jspdf","clipper-lib","@tarikjabiri/dxf","lcms-wasm","utif2","ag-psd","pdfjs-dist"]},
  plugins:[{name:"outline-verification",configureServer(s){
    s.middlewares.use("/verify-outlines",(_,res)=>{res.setHeader("Content-Type","text/html");res.end("<title>Vector verification</title>");});
  }}],logLevel:"error"});
await server.listen();
const env = {...process.env,VITE_DEV_SERVER_URL:"http://127.0.0.1:"+server.httpServer.address().port+"/verify-outlines"};
delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath:electronExe,env,args:["electron/main.cjs","--user-data-dir="+profile]});
try {
  await app.firstWindow();
  let page;
  for (let i=0;i<100 && !page;i++) {
    page=app.windows().find(p=>p.url().startsWith(env.VITE_DEV_SERVER_URL));
    if (!page) await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!page) throw Error("测试应用窗口未加载："+app.windows().map(p=>p.url()).join(","));
  page.on("console",msg=>{ if(msg.type()==="error") console.error(msg.text()); });
  for(const file of ["domain/dieline-engine.js","utils/sheet-import.js","utils/dieline-render.js","utils/outline-delivery.js"]){
    await page.evaluate(file=>import("/src/"+file).then(()=>true),file).catch(e=>{throw Error(file+": "+e.message);});
  }
  const result=await page.evaluate(async (source)=>{
    const {buildDielineLayout,getPressFrame}=await import("/src/domain/dieline-engine.js");
    const {decodeSheetFile}=await import("/src/utils/sheet-import.js");
    const {generatePrintDielinePdf}=await import("/src/utils/dieline-render.js");
    const {buildOutlineDelivery}=await import("/src/utils/outline-delivery.js");
    const url="data:application/pdf;base64,"+source, pdf=new File([await(await fetch(url)).blob()],"color-lettering.pdf",{type:"application/pdf"});
    const image=await decodeSheetFile(pdf);
    const layout=buildDielineLayout({templateId:"tuck-straight", dimensions:{length:85,width:55,height:41},boardThickness:.45,bleedMm:3,safeMm:5,includeFlaps:true});
    const project={textures:{front:{url:image.source.toDataURL(),sourceFileId:"a12",sourceKind:"face",rotation:180,flipX:true,fit:"contain",scale:.91,offsetX:.04}},
      boardFillColor:"#fef6d9", sourceFiles:{a12:{url,mime:"application/pdf",name:"color-lettering.pdf"}},exportColor:{tacLimit:300,pureBlackInk:true}};
    const base=await generatePrintDielinePdf(layout,project);
    const marks=await generatePrintDielinePdf(layout,{...project,kind:"marked"});
    const delivery=await buildOutlineDelivery({project,layout,printPdf:base,markedPdf:marks});
    const b64=async b=>new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(",")[1]);r.readAsDataURL(new Blob([b]));});
    return {overview:delivery.overview,layout,frame:getPressFrame(layout),base:await b64(base),
      files:await Promise.all(delivery.files.map(async f=>({name:f.name,base64:await b64(f.bytes)})))};
  },source.toString("base64"));
  assert.equal(result.overview.status,"outlined-production",JSON.stringify(result.overview));
  await fs.writeFile(path.join(out,"plate-raster.pdf"),Buffer.from(result.base,"base64"));
  for(const f of result.files) {
    const filename=path.join(out,f.name);
    await fs.mkdir(path.dirname(filename),{recursive:true});
    await fs.writeFile(filename,Buffer.from(f.base64,"base64"));
  }
  await fs.writeFile(path.join(out,"vector-job.json"),JSON.stringify({overview:result.overview,layout:result.layout,frame:result.frame},null,2));
  const rejected = await page.evaluate(async ([base,missing,blend])=>{
    const {outlineSourcePdf}=await import("/src/utils/pdf-outlines.js");
    const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    let fontError;
    try { await outlineSourcePdf(bytes(missing)); } catch(e) { fontError=e.message; }
    const {buildOutlineDelivery}=await import("/src/utils/outline-delivery.js");
    const {buildDielineLayout}=await import("/src/domain/dieline-engine.js");
    const layout=buildDielineLayout({templateId:"tuck-straight",dimensions:{length:85,width:55,height:41},boardThickness:.45,bleedMm:3,safeMm:5,includeFlaps:true});
    const url="data:application/pdf;base64,"+blend;
    const project={textures:{front:{sourceFileId:"blend",sourceKind:"face",url}},sourceFiles:{blend:{url,name:"blend.pdf",mime:"application/pdf"}}};
    const {overview}=await buildOutlineDelivery({project,layout,printPdf:bytes(base)});
    return {fontError,transparentPlateRejected:overview.status==="review-only"};
  },[result.base,...await Promise.all(["unembedded.pdf","transparent.pdf"].map(f=>fs.readFile(path.join(out,f),"base64")))]);
  assert.match(rejected.fontError,/Helvetica.*未嵌入/);
  assert.equal(rejected.transparentPlateRejected,true);
  await fs.writeFile(path.join(out,"rejected-jobs.json"),JSON.stringify(rejected,null,2));
  console.log("PASS",result.overview);
} finally {
  await app.evaluate(({app,BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.__forceClosing=true;setTimeout(()=>app.exit(0),50);}).catch(()=>{});
  await app.close().catch(()=>{}); await server.close();
}
