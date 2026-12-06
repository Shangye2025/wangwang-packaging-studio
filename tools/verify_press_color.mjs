import fs from "node:fs/promises";
import path from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const out = path.resolve(process.argv[2] || "reports/press-color");
await fs.mkdir(out, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, hmr: false },
  optimizeDeps: { include: ["jspdf", "lcms-wasm"] },
  plugins: [{ name: "empty-press-test-page", configureServer(vite) {
    vite.middlewares.use("/press-test", (_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><title>Press color verification</title>");
    });
  } }],
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.httpServer.address().port + "/press-test");
  const data = await page.evaluate(async () => {
    const { separatePressRgba } = await import("/src/utils/press-color.js");
    const { encodeCmykTiffBands, embedCmykImageInJsPdf, setPrintPageBoxes } = await import("/src/utils/cmyk-encoders.js");
    const { jsPDF } = await import("/node_modules/.vite/deps/jspdf.js");
    const width = 600, height = 400, widthMm = 50.75, heightMm = 33.85;
    const swatches = [[255,255,255],[0,0,0],[255,0,0],[0,255,0],[0,0,255],[255,255,0],
      [0,255,255],[255,0,255],[128,128,128],[45,20,65],[30,50,20],[245,215,180]];
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        rgba.set(swatches[Math.floor(y / 200) * 6 + Math.floor(x / 100)], offset);
        rgba[offset + 3] = 255;
      }
    }
    const { cmykBytes, iccProfile } = await separatePressRgba(rgba, width, height, { renderingIntent:"relative", tacLimit: 340 });
    // Check paper white, transparency and black preservation even with hostile legacy settings.
    const controls = Uint8Array.from([255,255,255,255, 0,0,0,255, 210,40,90,0]);
    const adjusted = await separatePressRgba(controls, 3, 1, {
      customAdjust: { warmth: 25, exposure: -25, contrast: -25 }, pureBlackInk: false,
    });
    if (adjusted.cmykBytes.join() !== "0,0,0,0,0,0,0,255,0,0,0,0") throw new Error("Paper or solid-black separation regression");
    const cube = [];
    for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) cube.push(r,g,b,255);
    const inkLimits = {};
    for (const limit of [220,260,300,340]) {
      const { cmykBytes: samples } = await separatePressRgba(Uint8Array.from(cube), cube.length/4, 1, { tacLimit:limit });
      let maximum = 0;
      for (let i=0; i<samples.length; i+=4) maximum = Math.max(maximum, samples[i]+samples[i+1]+samples[i+2]+samples[i+3]);
      if (maximum > Math.floor(Math.min(limit,300)*255/100)) throw new Error("TAC overflow");
      inkLimits[limit] = maximum * 100 / 255;
    }
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [widthMm,heightMm], compress: true, putOnlyUsedFonts: true });
    setPrintPageBoxes(doc, { widthMm, heightMm, bleedMm:3 });
    async function* bands() { for (let y=0; y<height; y+=100) yield cmykBytes.subarray(y*width*4,(y+100)*width*4); }
    let index = 0;
    for await (const band of bands()) {
      await embedCmykImageInJsPdf(doc, {cmykBytes:band,iccProfile,width,height:100,x:0,y:index++*heightMm/4,w:widthMm,h:heightMm/4});
    }
    const tiff = await encodeCmykTiffBands(width,height,bands(),{widthMm,heightMm,iccProfile});
    function base64(bytes) {
      let result=""; for (let i=0;i<bytes.length;i+=8192) result+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return btoa(result);
    }
    return { pdf: base64(new Uint8Array(doc.output("arraybuffer"))), tiff: base64(new Uint8Array(await tiff.arrayBuffer())),
      gridMeasurements: { rgbPatches: cube.length/4, maximumTACPercentBySetting: inkLimits, adjustedPaperAndBlack: [...adjusted.cmykBytes] } };
  });
  for (const ext of ["pdf","tiff"]) await fs.writeFile(path.join(out, "press-swatches."+ext), Buffer.from(data[ext], "base64"));
  await fs.writeFile(path.join(out, "ink-grid.json"), JSON.stringify(data.gridMeasurements,null,2));
  console.log("Wrote 12-patch device-CMYK proof targets:", out);
} finally { await browser.close(); await server.close(); }
