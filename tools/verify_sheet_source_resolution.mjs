import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { jsPDF } from "jspdf";
import { chromium } from "playwright-core";
import UTIF from "utif2";

const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5174");
  const results = {};
  for (const ppi of [72, 310, null]) {
    const pdf = new jsPDF({ unit: "in", format: [1, 1], floatPrecision: 16 });
    if (ppi) {
      const png = await page.evaluate(n => {
        const canvas = document.createElement("canvas"); canvas.width = canvas.height = n;
        const c = canvas.getContext("2d"); c.fillStyle = "#b42141"; c.fillRect(0, 0, n, n);
        return canvas.toDataURL("image/png");
      }, ppi);
      pdf.addImage(png, "PNG", 0, 0, 1, 1);
    } else {
      pdf.setFillColor(12, 82, 115); pdf.rect(0, 0, 1, 1, "F");
    }
    const metadata = await page.evaluate(async raw => {
      const { decodeSheetFile } = await import("/src/utils/sheet-import.js");
      const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
      const sheet = await decodeSheetFile(new File([bytes], "one-inch.pdf", { type: "application/pdf" }));
      return { sourceDpi: sheet.dpi, decodedWidth: sheet.width, pageMm: sheet.physicalWidthMm };
    }, Buffer.from(pdf.output("arraybuffer")).toString("base64"));
    assert.ok(Math.abs(metadata.pageMm - 25.4) < 1e-6);
    assert.ok(metadata.decodedWidth >= 300);
    assert.ok(Math.abs(metadata.sourceDpi - (ppi === 72 ? 72 : 305)) < .01, JSON.stringify(metadata));
    results[ppi ? ppi + "dpiPDF" : "vectorPDF"] = metadata;
  }
  // TIFF decode must retain pixel dimensions as well as truthful layer metadata.
  const rgba = new Uint8Array(5100 * 48 * 4).fill(255);
  const tif = Buffer.from(UTIF.encodeImage(rgba.buffer, 5100, 48));
  const decoded = await page.evaluate(async raw => {
    const { decodeImageFile } = await import("/src/utils/image-decoder.js");
    const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
    const layer = await decodeImageFile(new File([bytes], "wide.tif", { type:"image/tiff" }));
    const image = new Image(); image.src = layer.url; await image.decode();
    return [layer.pixelWidth, layer.pixelHeight, image.naturalWidth, image.naturalHeight];
  }, tif.toString("base64"));
  assert.deepEqual(decoded, [5100, 48, 5100, 48]); results.wideTiff = decoded;
  console.log(JSON.stringify(results));
  if (process.env.ORIENTATION_OUTPUT) {
    await fs.mkdir(process.env.ORIENTATION_OUTPUT,{recursive:true});
    await fs.writeFile(path.join(process.env.ORIENTATION_OUTPUT, "source-resolution.json"), JSON.stringify(results, null, 2));
  }
} finally { await browser.close(); }
