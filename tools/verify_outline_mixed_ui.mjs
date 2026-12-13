import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import {confirmPressReview} from "./press_review_helper.mjs";

const folder = path.resolve(process.argv[2]);
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "ww-mixed-outline-"));
const app = await electron.launch({executablePath:process.env.PRESS_EXE, args:["--user-data-dir="+profile, "--enable-unsafe-swiftshader"]});
try {
  const expectedData = process.env.PRESS_PORTABLE_TEST ? path.join(path.dirname(process.env.PRESS_EXE),"data") : profile;
  assert.equal(path.resolve(await app.evaluate(({app})=>app.getPath("userData"))).toLowerCase(), expectedData.toLowerCase());
  const page = await app.firstWindow();
  page.on("dialog", d=>d.accept().catch(()=>{}));
  page.setDefaultTimeout(35000);
  await page.getByRole("button",{name:"设置盒型"}).click();
  for (const [field,value] of [["长度",64],["宽度",48],["高度",32]]) {
    const el=page.getByLabel(field,{exact:true}); await el.fill(String(value)); await el.press("Enter");
  }
  await page.locator(".step-list button").filter({hasText:"印刷图"}).click();
  await page.locator(".face-tile").filter({hasText:"正面"}).click();
  await page.locator(".print-craft-inspector .file-button input").setInputFiles(path.join(folder,"mixed-source.pdf"));
  await page.locator(".selected-face-card small").filter({hasText:"mixed-source.pdf"}).waitFor();
  for (const [label, name] of [["可编辑源文件 ZIP","mixed-editable.zip"],["转曲印刷版 ZIP","mixed-outlined.zip"]]) {
    await page.getByRole("button",{name:"导出 ▾",exact:true}).click();
    await app.evaluate(({BrowserWindow}, destination) => {
      BrowserWindow.getAllWindows()[0].webContents.session.once("will-download", (_event,item)=>item.setSavePath(destination));
    }, path.join(folder,name));
    await page.locator(".export-menu-list").getByRole("button",{name:label}).click();
    if (label.startsWith("转曲")) await confirmPressReview(page);
    const view=page.locator(".export-progress");
    await page.waitForFunction(() => ["completed","failed"].includes(document.querySelector(".export-progress")?.dataset.exportState),{},{timeout:80000});
    assert.equal(await view.getAttribute("data-export-state"),"completed",await view.innerText());
    assert.ok((await fs.stat(path.join(folder,name))).size>1024);
    console.log("PASS",name,(await fs.stat(path.join(folder,name))).size,"bytes");
    await page.getByRole("button",{name:"关闭导出进度"}).click();
  }
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await app.evaluate(({app,BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.__forceClosing=true;setTimeout(()=>app.exit(0),20);}).catch(()=>{});
  await app.close();
}
