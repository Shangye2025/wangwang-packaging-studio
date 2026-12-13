// Use a disposable Chromium profile against Vite. A magenta pixel deliberately
// replaces every preview. Production rendering must still recover original art.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const base = process.env.APP_URL || "http://127.0.0.1:5173/";
const sourcePdf = process.env.FLOW_TEXT_PDF && (await fs.readFile(process.env.FLOW_TEXT_PDF)).toString("base64");
const browser = await chromium.launch({executablePath:process.env.BROWSER_PATH});
try {
  const page = await browser.newPage();
  await page.route(base, route=>route.fulfill({contentType:"text/html",body:"<!doctype html><html></html>"}));
  await page.goto(base);
  const records = await page.evaluate(async pdf=>{
    const {buildDielineLayout,getFaceSlots,layoutSignature,getPressFrame} = await import("/src/domain/dieline-engine.js");
    const {prepareOriginals} = await import("/src/utils/production-sources.js");
    const {captureOriginal} = await import("/src/utils/source-assets.js");
    const {preparePressSheet,renderPressTile} = await import("/src/utils/press-artwork.js");
    const {assertPressArtworkResolution} = await import("/src/utils/press-preflight.js");
    const {reviewPressJob} = await import("/src/utils/press-review.js");
    const results = [];
    function check(value, error) { if(!value) throw new Error(error); }
    function paint(w,h) {
      const c=document.createElement("canvas");
      c.width=w; c.height=h;
      const ctx=c.getContext("2d");
      ctx.fillStyle="#ff00ff";ctx.fillRect(0,0,w,h);
      return {c,ctx};
    }
    async function original(c) {
      const bytes = await new Promise(resolve=>c.toBlob(resolve));
      return captureOriginal(new File([bytes],"原稿 & 1.png",{type:"image/png"}));
    }
    const fake=paint(1,1).c.toDataURL();
    const layer=id=>({url:fake,pixelWidth:1,pixelHeight:1,scale:1,fit:"cover",sourceKind:"face",sourceFileId:id});
    const config={templateId:"tuck-reverse",dimensions:{length:70,width:40,height:35},boardThickness:.5};
    const layout=buildDielineLayout(config);
    async function sample(test,opts,face="front") {
      const image=await preparePressSheet(test,opts);
      const frame={...getPressFrame(test),sx:8,sy:8};
      for (const {panel:p} of getFaceSlots(test)[face]) {
        const tile=renderPressTile(image,frame,Math.floor((p.x+p.width/2-frame.x)*8), Math.floor((p.y+p.height/2-frame.y)*8),2,2);
        check(tile.data[0]===18 && tile.data[1]===133 && tile.data[2]===94,"rendered a preview instead of original on "+p.id+": "+tile.data.slice(0,4));
      }
    }
    const art=paint(1500,1000);
    art.ctx.fillStyle="#12855e"; art.ctx.fillRect(0,0,1500,1000);
    const file=await original(art.c);
    const project={sourceFiles:{[file.id]:file},textures:{front:layer(file.id)}};
    const press={pressDpi:300};
    const opts=await prepareOriginals(project,layout,press);
    check(opts.textures.front.pixelWidth===1500 && opts.textures.front.pixelHeight===1000,"original dimensions");
    const dpi=await assertPressArtworkResolution(layout,opts);
    check(dpi.front===544,"wrong DPI "+dpi.front);
    await sample(layout,opts);
    results.push("native 1500 x 1000 face vs 1 x 1 preview and actual DPI "+dpi.front);
    const risk=async (die,front)=> (await reviewPressJob(die,{pressDpi:300,textures:{front}})).issues.map(item=>item.id);
    const base=opts.textures.front;
    const natural=await risk(layout,base);
    const covered=await risk(layout,{...base,scale:1.2});
    const gap=await risk(layout,{...base,scale:.76});
    check(natural.includes("bleed") && !covered.includes("bleed") && !covered.includes("missing") && gap.includes("missing"),"incorrect bleed "+JSON.stringify({natural,covered,gap}));
    art.ctx.clearRect(0,0,1500,28);
    const white=await risk(layout,{...base,url:art.c.toDataURL()});
    check(white.includes("missing"),"transparent rim was not flagged "+JSON.stringify(white));
    results.push("insufficient bleed, filled bleed, exposed substrate, transparent rim");
    art.ctx.fillStyle="#12855e"; art.ctx.fillRect(0,0,1500,1000);
    art.ctx.fillStyle="#c12748"; art.ctx.fillRect(0,0,105,1000);
    const bleedSheet=await preparePressSheet(layout,{textures:{front:{...base,url:art.c.toDataURL(),scale:1.2}}});
    const position=getFaceSlots(layout).front[0].panel;
    const frame={...getPressFrame(layout),sx:10,sy:10};
    const atX=mm=>renderPressTile(bleedSheet,frame,Math.round((position.x-frame.x+mm)*10), Math.round((position.y+position.height/2-frame.y)*10),1,1).data;
    check(atX(-2.5)[0]===193 && atX(.5)[0]===18,"the overscan beyond the cut was replaced by a stretched edge");
    results.push("real artwork preserved 2.5 mm outside the cut while the panel stays unchanged");
    const rsc=buildDielineLayout({...config,templateId:"rsc-0201"});
    const reduced=await reviewPressJob(rsc,{pressDpi:200,textures:{front:{...base,sourcePixelWidth:660}}});
    check(reduced.issues.some(i=>i.id==="resolution") && reduced.sourceDpi.front>=200,"missing 300 DPI warning for a 200 DPI job");
    results.push("200 DPI corrugated job still warns below 300 DPI");
    let rejected=false;
    try { await prepareOriginals({...project,sourceFiles:{[file.id]:{...file,url:fake,byteLength:null}}},layout,press); }
    catch(e) { rejected=/校验失败/.test(e.message); }
    check(rejected,"corrupt source should never silently use a preview");
    results.push("corrupt asset rejected by SHA-256");
    for(const [templateId,rotation,keepSheet,face] of [["tuck-reverse",0,true,"bottom"],["rsc-0201",90,false,"top"],["lid-base",180,true,"right"],["mailer-0427",270,false,"left"]]) {
      const die=buildDielineLayout({...config,templateId});
      const w=Math.ceil(die.sheetWidth*12), h=Math.ceil(die.sheetHeight*12);
      const {c,ctx}=rotation%180 ? paint(h,w):paint(w,h);
      ctx.translate(c.width/2,c.height/2);ctx.rotate(-rotation*Math.PI/180);
      ctx.translate(-w/2,-h/2);
      for(const {panel:p} of getFaceSlots(die)[face]) {
        ctx.fillStyle="#12855e";
        ctx.fillRect((p.x+.25*p.width)*12,(p.y+.25*p.height)*12,p.width*6,p.height*6);
      }
      const item=await original(c);
      const sheetSource={id:item.id,rotation,keepSheet,layoutSignature:layoutSignature(die),x:0,y:0,w:w/12,sourceWidth:w,sourceHeight:h};
      const snapshot={sheetSource,textures:{[face]:{...layer(item.id),sourceKind:"sheet"}},sourceFiles:{[item.id]:item}};
      const settings={...press,sheetArtworkUrl:keepSheet?fake:"",sheetArtworkSignature:keepSheet?layoutSignature(die):""};
      const sheet={...settings,...await prepareOriginals(snapshot,die,settings)};
      const detail=await assertPressArtworkResolution(die,sheet);
      check(detail[face]===304,templateId+" wrong sheet DPI "+JSON.stringify(detail));
      await sample(die,sheet,face);
      results.push(templateId+" "+rotation+" degree sheet, keep="+keepSheet+" face="+face+" true source read");
      c.width=c.height=1;
    }
    if(pdf) {
      const bytes=Uint8Array.from(atob(pdf),v=>v.charCodeAt(0));
      const pdfItem=await captureOriginal(new File([bytes],"中文字 稿件.pdf",{type:"application/pdf"}));
      const pdfLayer={...layer(pdfItem.id),originalPdfWidthMm:90,originalPdfHeightMm:54,scale:1.7};
      const job={textures:{front:pdfLayer},sourceFiles:{[pdfItem.id]:pdfItem}};
      const read=await prepareOriginals(job,layout,press);
      const front=read.textures.front;
      check(front.pixelWidth>1350 && front.textBoxes?.length>=2,"PDF text or output size invalid "+[front.pixelWidth,front.textBoxes?.length]);
      results.push("PDF rendered from source at "+front.pixelWidth+" px, parsed "+front.textBoxes.length+" text runs");
      const face={...front,scale:1};
      const safe=await risk(layout,face);
      const box=front.textBoxes[0];
      const left=Math.min(...box.map(p=>p[0])), right=Math.max(...box.map(p=>p[0]));
      const cut=await risk(layout,{...face,offsetX:-left-.05});
      const crease=await risk(layout,{...face,offsetX:1-right+.05});
      const rotated=await risk(layout,{...face,rotation:90,flipX:true,offsetY:1-right+.05});
      check(!safe.some(id=>id.startsWith("text-")) && cut.includes("text-cut") && crease.includes("text-crease") && rotated.includes("text-crease"),"type test "+JSON.stringify({safe,cut,crease,rotated,box}));
      results.push("embedded Chinese text safe, cut, crease and rotated + mirrored crease");
    }
    return results;
  },sourcePdf);
  assert.ok(records.length>=6);
  for (const label of records) console.log("PASS",label);
} finally {
  await browser.close();
}
