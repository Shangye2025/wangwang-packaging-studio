import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { buildDielineLayout, DIELINE_TEMPLATES, generateDielineDxf } from "../src/domain/dieline-engine.js";

const out = path.resolve(process.env.PRESS_ART_OUTPUT || "test-downloads/press-geometry");
const dev = process.env.APP_URL ? null : await createServer({logLevel:"error",server:{host:"127.0.0.1",port:0,hmr:false}});
if (dev) await dev.listen();
const browser = await chromium.launch({executablePath: process.env.BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"});
try {
  const page = await browser.newPage({acceptDownloads: true});
  await page.goto(process.env.APP_URL || dev.resolvedUrls.local[0]);
  for (const template of (process.argv.includes("--large-only") ? [] : DIELINE_TEMPLATES)) {
    const dir = path.join(out, template.id);
    await fs.mkdir(dir,{recursive:true});
    const layout = buildDielineLayout({templateId: template.id, dimensions: {length:82,width:56,height:34}, boardThickness: template.defaultThickness, bleedMm:3});
    await fs.writeFile(path.join(dir,"layout.json"), JSON.stringify(layout));
    await fs.writeFile(path.join(dir,"knife.dxf"), generateDielineDxf(layout));
    await fs.writeFile(path.join(dir,"reference-bleed.dxf"), generateDielineDxf(layout,{includeBleed:true}));
    const save = async (filename, action) => {
      const pending = page.waitForEvent("download", { timeout: 120_000 });
      await action();
      const download = await pending;
      await download.saveAs(path.join(dir, filename));
    };
    await save("inks.tif",() => page.evaluate(async layout => {
      const {generatePrintDielineTiff} = await import("/src/utils/dieline-render.js");
      const {layoutSignature} = await import("/src/domain/dieline-engine.js");
      const canvas = document.createElement("canvas");
      canvas.width=Math.ceil(12*layout.sheetWidth); canvas.height=Math.ceil(12*layout.sheetHeight);
      const ctx=canvas.getContext("2d");
      for(let x=0;x<canvas.width;x+=200) {
        ctx.fillStyle = (x/200)%2 ? "#f68039" : "#246dc8";
        ctx.fillRect(x,0,200,canvas.height);
      }
      const blob=await generatePrintDielineTiff(layout, {
        sheetArtworkUrl: canvas.toDataURL("image/png"), sheetArtworkSignature:layoutSignature(layout), boardFillColor:"#bfd455",
      });
      const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download="inks.tif";a.click();
    },layout));
    await save("knife.pdf",() => page.evaluate(async layout => {
      const {generatePrintDielinePdf} = await import("/src/utils/dieline-render.js");
      const blob=await generatePrintDielinePdf(layout,{kind:"die"});
      const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="knife.pdf";a.click();
    },layout));
    console.log(template.id + ": TIFF + die PDF + DXF exported");
  }
  // Screenshot regression: this unfolded size exceeded the former 4,000-pixel export cap.
  const large=buildDielineLayout({templateId:"mailer-0427",dimensions:{length:484,width:354,height:99},boardThickness:1.5,bleedMm:3});
  const [largeDownload]=await Promise.all([page.waitForEvent("download",{timeout:180000}),page.evaluate(async layout=>{
    const { generatePrintDielinePdf }=await import("/src/utils/dieline-render.js");
    const blob=await generatePrintDielinePdf(layout,{boardFillColor:"#c73f38",kind:"marked"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="large-marked.pdf";a.click();
  },large)]);
  await largeDownload.saveAs(path.join(out,"mailer-484x354x99-marked.pdf"));
  console.log("Large 484 x 354 x 99 mm mailer: marked CMYK PDF exported");
} finally { await browser.close(); if (dev) await dev.close(); }
