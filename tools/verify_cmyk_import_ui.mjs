import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createServer } from "vite";
import { chromium, _electron as electron } from "playwright-core";

const colorDir = path.resolve(process.argv[2]);
const out = path.join(colorDir, process.env.PRESS_EXE ? "desktop-tiff-import.json" : "browser-tiff-import.json");
const truth = JSON.parse(await fs.readFile(path.join(colorDir,"color-acceptance.json")));
const served = !process.env.PRESS_EXE && await createServer({server:{port:0, host:"127.0.0.1"},logLevel:"error"});
let browser, app;
try {
  let page;
  if (served) {
    await served.listen();
    browser=await chromium.launch({executablePath:process.env.BROWSER_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      args:["--enable-unsafe-swiftshader"]});
    page=await browser.newPage();
    await page.goto("http://127.0.0.1:"+served.httpServer.address().port);
  } else {
    const profile=await fs.mkdtemp(path.join(os.tmpdir(),"ww-color-import-"));
    app=await electron.launch({executablePath:path.resolve(process.env.PRESS_EXE),args:["--user-data-dir="+profile,"--enable-unsafe-swiftshader"]});
    const userData=await app.evaluate(({app})=>app.getPath("userData"));
    assert.equal(path.resolve(userData).toLowerCase(),path.resolve(profile).toLowerCase(),"Test must use its isolated project library");
    page=await app.firstWindow();
  }
  page.on("dialog", dialog => dialog.accept().catch(() => {}));
  await page.locator(".step-list button").filter({hasText:"印刷图"}).click();
  await page.locator(".face-tile").filter({hasText:"正面"}).click();
  await page.locator(".print-craft-inspector .file-button input").setInputFiles(path.join(colorDir,"press-swatches.tiff"));
  const thumb=page.locator(".face-tile").filter({hasText:"正面"}).locator("img");
  await thumb.waitFor();
  const read=await thumb.evaluate(async image=>{
    await image.decode();
    const w=image.naturalWidth,h=image.naturalHeight,c=document.createElement("canvas");
    c.width=w;c.height=h;const ctx=c.getContext("2d");ctx.drawImage(image,0,0);
    return {size:[w,h],rgb:Array.from({length:12},(_,i)=>
      Array.from(ctx.getImageData((i%6+.5)*w/6,(Math.floor(i/6)+.5)*h/2,1,1).data))};
  });
  assert.deepEqual(read.size,[600,400]);
  assert.ok(read.rgb.every(pixel=>pixel[3]===255));
  const errors=read.rgb.map((pixel,i)=>Math.max(...truth.color_patches[i].tiff_proof.map((v,j)=>Math.abs(v-pixel[j]))));
  assert.ok(Math.max(...errors)<=3,JSON.stringify({errors,read}));
  await fs.writeFile(out,JSON.stringify({...read,max_channel_error:Math.max(...errors),mode:served?"browser":"packaged Electron"},null,2));
  console.log("PASS CMYK TIFF upload through the front face; max color error",Math.max(...errors));
} finally {
  if(app) {
    await app.evaluate(({app,BrowserWindow})=>{
      for(const win of BrowserWindow.getAllWindows())win.__forceClosing=true;
      setTimeout(()=>app.exit(0),50);
    }).catch(()=>{});
    await app.close().catch(()=>{});
  }
  if(browser)await browser.close();
  if(served)await served.close();
}
