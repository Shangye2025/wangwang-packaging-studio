import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { jsPDF } from "jspdf";
import { buildDielineLayout, DIELINE_TEMPLATES, FACE_IDS } from "../src/domain/dieline-engine.js";

const output = path.resolve(process.env.ORIENTATION_OUTPUT || "reports/press-orientation");
const url = process.env.APP_URL || "http://127.0.0.1:5174";
const labels = { front: "正面", back: "背面", left: "左侧", right: "右侧", top: "顶面", bottom: "底面" };
const dimensions = { length: 72, width: 50, height: 40 };
const points = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]];

// Expectations from the physical fold viewed on its printed side, independent of the
// renderer's artworkRotate/artworkRegion and of the importer's inverse mappings.
function specification(layout) {
  return layout.panels.filter(p => p.faceId).map(p => {
    let angle = 0, start = 0, end = 1;
    if (["mailer-0427","lid-base"].includes(layout.templateId)) {
      angle = ({ front: 180, bottom: 180, left: 90, right: -90 })[p.id] || 0;
      if (p.id === "top" && layout.templateId === "mailer-0427") angle = 180;
    }
    if (layout.templateId === "tuck-reverse" && p.id === "bottom") angle = 180;
    if (layout.templateId === "rsc-0201" && ["top","bottom"].includes(p.faceId)) {
      const rear = p.id === "rsc-top-b" || p.id === "rsc-bot-b";
      angle = rear ? 180 : 0;
      start = ((p.faceId === "bottom") === rear) ? 0.5 : 0;
      end = start + 0.5;
    }
    return { panel: p, angle, start, end };
  });
}

function check(rgb, expected, where, tolerance = 30) {
  assert.ok(rgb && expected.every((v, i) => Math.abs(v - rgb[i]) <= tolerance),
    where + " expected " + expected + ", sampled " + rgb);
}
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  args: ["--enable-unsafe-swiftshader"],
});
await fs.mkdir(output, { recursive: true });
const summary = [];

async function verifyCase(template, mode) {
  const page = await browser.newPage({ viewport: { width: 1420, height: 920 }, acceptDownloads: true, reducedMotion: "reduce" });
  const id = template.id + "-" + mode;
  const layout = buildDielineLayout({ dimensions, templateId: template.id, boardThickness: template.defaultThickness });
  const spec = specification(layout);
  const files = path.join(output, id);
  await fs.mkdir(files, { recursive: true });
  try {
    page.on("dialog", d => d.accept());
    await page.goto(url);
    await page.locator(".step-list button").filter({hasText:"盒型"}).click();
    const box = page.getByRole("combobox",{name:"包装盒型模板"});
    await box.click();
    await page.getByRole("option").filter({hasText:template.label}).click();
    for (const [label, val] of [["长度",72],["宽度",50],["高度",40],["纸板厚度毫米",template.defaultThickness]]) {
      const field = page.getByLabel(label, { exact:true }); await field.fill(String(val)); await field.press("Enter");
    }
    const art = await page.evaluate(({ ids, spec, layout, dimensions }) => {
      const faces = {}, colors = {};
      function canvas(w,h) { const el = document.createElement("canvas"); el.width = Math.round(w); el.height = Math.round(h); return el; }
      for (const [index, face] of ids.entries()) {
        const topBottom = ["top","bottom"].includes(face);
        const side = ["left","right"].includes(face);
        const target = canvas((side ? dimensions.width : dimensions.length)*12, (topBottom ? dimensions.width : dimensions.height)*12);
        const c = target.getContext("2d"); colors[face] = [];
        for (const [corner, [x,y]] of [[0,0],[1,0],[1,1],[0,1]].entries()) {
          c.fillStyle = "hsl("+((index*43+corner*91)%360)+" 80% "+(37+index*3)+"%)";
          c.fillRect(x*target.width/2,y*target.height/2,target.width/2,target.height/2);
          colors[face].push(Array.from(c.getImageData((x+.5)*target.width/2,(y+.5)*target.height/2,1,1).data).slice(0,3));
        }
        c.fillStyle="white"; c.font="bold "+Math.round(target.height*.11)+"px sans-serif"; c.textAlign="center";
        c.fillText("↑ "+face.toUpperCase()+" R→",target.width*.5,target.height*.54);
        faces[face] = target;
      }
      const sheet = canvas(layout.contentWidth*12,layout.contentHeight*12);
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = "white"; ctx.fillRect(0,0,sheet.width,sheet.height);
      ctx.scale(sheet.width/layout.contentWidth,sheet.height/layout.contentHeight); ctx.translate(-layout.contentX,-layout.contentY);
      for (const { panel:p, angle, start, end } of spec) {
        const target=faces[p.faceId], turn=Math.abs(angle)===90, dw=turn?p.height:p.width, dh=turn?p.width:p.height;
        ctx.save(); ctx.translate(p.x+p.width/2,p.y+p.height/2); ctx.rotate(angle*Math.PI/180);
        ctx.drawImage(target,0,start*target.height,target.width,(end-start)*target.height,-dw/2,-dh/2,dw,dh); ctx.restore();
      }
      if(layout.templateId==="lid-base"){
        for(const p of layout.panels.filter(p=>/^lid-(front|back|left|right)$/.test(p.id))){
          ctx.fillStyle="#963deb";ctx.fillRect(p.x,p.y,p.width,p.height);
        }
      }
      return { faces:Object.fromEntries(Object.entries(faces).map(([k,v])=>[k,v.toDataURL("image/png").split(",")[1]])), colors, jpg:sheet.toDataURL("image/jpeg",.98).split(",")[1] };
    },{ids:FACE_IDS,spec,layout,dimensions});

    await page.locator(".step-list button").filter({hasText:"印刷图"}).click();
    if(mode==="faces"){
      for(const face of [...new Set(spec.map(s=>s.panel.faceId))]){
        await page.locator(".face-tile").filter({hasText:labels[face]}).click();
        await page.locator(".print-craft-inspector .file-button input").setInputFiles({name:face+".png",mimeType:"image/png",buffer:Buffer.from(art.faces[face],"base64")});
        await page.locator(".face-tile").filter({hasText:labels[face]}).locator("img").waitFor();
      }
    } else {
      let buffer=Buffer.from(art.jpg,"base64"), mimeType="image/jpeg";
      if(mode==="pdf"){
        const pdf=new jsPDF({unit:"mm",format:[layout.contentWidth,layout.contentHeight],orientation:layout.contentWidth>layout.contentHeight?"landscape":"portrait",floatPrecision:16});
        pdf.addImage(buffer,"JPEG",0,0,layout.contentWidth,layout.contentHeight);
        buffer=Buffer.from(pdf.output("arraybuffer")); mimeType="application/pdf";
      }
      await fs.writeFile(path.join(files,"source."+mode),buffer);
      await page.locator(".sheet-import-hero input").setInputFiles({name:"orientation."+mode,mimeType,buffer});
      await page.getByRole("button",{name:mode==="pdf"?"PDF 1:1 实际尺寸":"整图适配"}).click();
      await page.getByRole("button",{name:"确认切分并应用到六面"}).click();
      await page.getByRole("dialog").waitFor({state:"hidden"});
    }
    await page.getByRole("tab",{name:"2D+3D 分屏"}).click();
    if(template.id==="paper-bag"){await page.locator(".stage-open-control button").filter({hasText:"撑开"}).click();}
    const preview=page.getByAltText("2D 印刷平面刀模展开图");
    await preview.waitFor();
    const read2d=async()=>await preview.evaluate(async(img,{spec,layout,points})=>{
      await img.decode(); const canvas=document.createElement("canvas"); canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      const c=canvas.getContext("2d",{willReadFrequently:true}); c.drawImage(img,0,0);
      const rows=[];
      for(const { panel:p,angle,start,end } of spec){
        for(const [i,[u,v]] of points.entries()){
          if(v<start||v>end) continue;
          const x=u-.5,y=(v-start)/(end-start)-.5, rad=angle*Math.PI/180;
          const sx=p.x+p.width*(.5+x*Math.cos(rad)-y*Math.sin(rad)), sy=p.y+p.height*(.5+x*Math.sin(rad)+y*Math.cos(rad));
          const rgb=Array.from(c.getImageData(Math.round(sx/layout.sheetWidth*canvas.width),Math.round(sy/layout.sheetHeight*canvas.height),1,1).data).slice(0,3);
          rows.push({face:p.faceId,i,rgb});
        }
      }
      return {rows,png:canvas.toDataURL().split(",")[1]};
    },{spec,layout,points});
    let flat;
    for(let tries=0;tries<15;tries++){
      flat=await read2d();
      if(flat.rows.every(r=>r.rgb.every((v,i)=>Math.abs(v-art.colors[r.face][r.i][i])<35))) break;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    await fs.writeFile(path.join(files,"flat.png"),Buffer.from(flat.png,"base64"));
    for(const row of flat.rows)check(row.rgb,art.colors[row.face][row.i],id+" 2D "+row.face+" "+row.i,35);

    await page.locator(".export-menu > button").click();
    const download=page.waitForEvent("download",{timeout:60000});
    await page.getByRole("button",{name:"导出 GLB",exact:true}).click();
    const glbPath=path.join(files,"folded.glb");await (await download).saveAs(glbPath);
    const glb=await fs.readFile(glbPath);
    const results=await page.evaluate(inspectGlb,{base64:glb.toString("base64"),points,faces:[...new Set(spec.map(s=>s.panel.faceId))],template:template.id});
    for(const r of results.faces)check(r.rgb,art.colors[r.face][r.i],id+" GLB "+r.face+" "+r.i);
    if(template.id==="lid-base" && mode!=="faces"){
      for(const r of results.skirts)check(r,[150,61,235],id+" independent lid skirt");
      assert.equal(results.skirts.length,4,"each skirt has independent artwork");
    }
    assert.ok(results.minY >= -.00101 && results.minY < .0001, "the folded model rests on ground");
    await page.screenshot({path:path.join(files,"workbench.png")});
    const record={id,flatSamples:flat.rows.length,glbSamples:results.faces.length,skirtSamples:results.skirts.length,minimumY:results.minY,glbBytes:glb.length};
    console.log(JSON.stringify(record));summary.push(record);await fs.writeFile(path.join(output,"results.json"),JSON.stringify(summary,null,2));
    await fs.rm(path.join(files,"failure.png"),{force:true});
  }catch(error){await page.screenshot({path:path.join(files,"failure.png")}).catch(()=>{});console.error((await page.locator(".toast-stack").allTextContents()).join(" "));throw error;}
  finally{await page.close();}
}

// Reopen the actual exported GLB. Intersect from the outside in fixed physical
// front/back/left/right and lid/base frames and read its embedded texture at the hit UV.
async function inspectGlb({base64,points,faces,template}){
  const T=await import("/node_modules/three/build/three.module.js");
  const {GLTFLoader}=await import("/node_modules/three/examples/jsm/loaders/GLTFLoader.js");
  const bytes=Uint8Array.from(atob(base64),s=>s.charCodeAt(0));
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer,"");
  const holder=scene.getObjectByName("package-model") || scene.children[0];holder.rotation.set(0,0,0);scene.updateMatrixWorld(true);
  const body=scene.getObjectByName("package-body"); const bbox=new T.Box3().setFromObject(body,true);
  const basis={
    front:[[0,0,1],[1,0,0],[0,1,0]],back:[[0,0,-1],[-1,0,0],[0,1,0]],
    left:[[-1,0,0],[0,0,1],[0,1,0]],right:[[1,0,0],[0,0,-1],[0,1,0]],
    top:[[0,1,0],[1,0,0],[0,0,-1]],bottom:[[0,-1,0],[1,0,0],[0,0,1]],
  };
  const facesOut=[],skirts=[],pixels=new Map();
  for(const face of faces){
    const v=basis[face].map(a=>new T.Vector3(...a));const [normal,right,up]=v;
    const meshes=[];let extents=[Infinity,-Infinity,Infinity,-Infinity];
    body.traverse(m=>{
      if(!m.isMesh || !m.material?.map || m.material?.userData.faceId!==face) return;
      let walk=m,isSkirt=false;while(walk&&walk!==body){if(walk.name.includes("lid-skirt"))isSkirt=true;walk=walk.parent;}
      const image=m.material.map.image;
      if(!pixels.has(image)){const c=document.createElement("canvas");c.width=image.width;c.height=image.height;const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(image,0,0);pixels.set(image,ctx);}
      const ctx=pixels.get(image);
      if(isSkirt){skirts.push(Array.from(ctx.getImageData(image.width/2,image.height/2,1,1).data).slice(0,3));return;}
      meshes.push(m);
      const attr=m.geometry.attributes.position, index=m.geometry.index;
      for(let i=0;i<(index?.count??attr.count);i++){
        const pos=new T.Vector3().fromBufferAttribute(attr,index?index.getX(i):i).applyMatrix4(m.matrixWorld);
        const x=pos.dot(right),y=pos.dot(up);
        extents=[Math.min(extents[0],x),Math.max(extents[1],x),Math.min(extents[2],y),Math.max(extents[3],y)];
      }
    });
    if(!meshes.length)throw Error(template+" GLB missing "+face+" texture; exported materials "+JSON.stringify(body.children.map(o=>o.name)));
    for(const [i,[u,vv]] of points.entries()){
      const [l,r,b,t]=extents;
      const origin=normal.clone().multiplyScalar(20).addScaledVector(right,l+u*(r-l)).addScaledVector(up,t-vv*(t-b));
      const hit=new T.Raycaster(origin,normal.clone().negate()).intersectObjects(meshes,false)[0];
      if(!hit)throw Error(template+" ray missed "+face+" corner "+i);
      const texture=hit.object.material.map;const uv=texture.transformUv(hit.uv.clone());
      const ctx=pixels.get(texture.image);
      const rgb=Array.from(ctx.getImageData(Math.min(ctx.canvas.width-1,uv.x*ctx.canvas.width),Math.min(ctx.canvas.height-1,uv.y*ctx.canvas.height),1,1).data).slice(0,3);
      facesOut.push({face,i,rgb});
    }
  }
  return {faces:facesOut,skirts,minY:bbox.min.y};
}

try{
  const selected=(process.env.ORIENTATION_CASES||"tuck-straight,mailer-0427,lid-base,rsc-0201,tuck-reverse,auto-lock-bottom,hang-tab,paper-bag").split(",");
  for(const id of selected){
    const template=DIELINE_TEMPLATES.find(t=>t.id===id);
    const modes=process.env.ORIENTATION_MODES?.split(",") || ["faces","jpg","pdf"];
    for(const mode of modes)await verifyCase(template,mode);
  }
}finally{await browser.close();}
