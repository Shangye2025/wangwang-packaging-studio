import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

// node tools/verify_open_project_browser.mjs <app URL> <editable ZIP> <outlined ZIP> [evidence directory]
const [appUrl, sourceZip, outlinedZip, evidenceDir] = process.argv.slice(2);
assert.ok(appUrl && sourceZip && outlinedZip, "Pass a running app URL and the two real ZIP files");
const initial = JSON.parse(execFileSync("tar", ["-xOf", sourceZip, "project/project.json"], { encoding:"utf8", maxBuffer:60*1024*1024 })).project;
const browser = await chromium.launch({
  executablePath:process.env.BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  args:["--enable-unsafe-swiftshader"],
});
const report = {source:path.basename(sourceZip), layouts:[], checks:[]};
const errors = [];
try {
  const page = await browser.newPage({viewport:{width:1442,height:921},acceptDownloads:true});
  page.setDefaultTimeout(15000);
  page.on("pageerror",e => errors.push(e.message));
  await page.goto(appUrl);
  const open = page.locator(".top-bar").getByRole("button",{name:"打开",exact:true});
  const name = page.getByLabel("项目名称");
  const tabs=page.getByRole("tablist",{name:/^(?:项目标签|打开的项目)$/}).getByRole("tab");
  await open.waitFor();
  assert.equal(await page.evaluate(() => Boolean(window.packagingStudioDesktop)), false);
  for (const [width,height] of [[1442,921],[1180,760]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const boxes = await page.locator(".top-actions > button, .top-actions > div > button").evaluateAll(items=>items.map(e=>{
      const b=e.getBoundingClientRect();
      return {label:e.textContent,x:b.x,y:b.y,w:b.width,h:b.height};
    }));
    const index=boxes.findIndex(b=>b.label==="打开");
    assert.equal(boxes[index-1].label,"新建"); assert.equal(boxes[index+1].label,"保存");
    for (const [i,b] of boxes.entries()) {
      assert.ok(b.w >= 30 && b.h >= 30 && b.x >= 0 && b.x+b.w <= width, JSON.stringify(b));
      if(i) assert.ok(boxes[i-1].x+boxes[i-1].w <= b.x+1 && Math.abs(boxes[i-1].y-b.y) <= 4, JSON.stringify(boxes));
    }
    report.layouts.push({width,height,openButton:boxes[index]});
  }
  const choose = async (trigger, file) => {
    const selected = page.waitForEvent("filechooser");
    await trigger();
    await (await selected).setFiles(file);
  };
  const waitName = value => page.waitForFunction(n=> document.querySelector('[aria-label="项目名称"]').value===n,value);
  await choose(()=>open.click(),sourceZip);
  await waitName(initial.name);
  report.checks.push("Toolbar opens the editable ZIP directly");
  const edited="浏览器二次编辑验收";
  await name.fill(edited);
  await page.getByRole("button",{name:"保存",exact:true}).click();
  await page.getByText(/项目已保存在当前浏览器中/).first().waitFor();
  await page.reload();
  await page.locator(".step-list button").filter({hasText:"项目"}).click();
  await page.locator(".project-item").filter({hasText:edited}).click();
  await waitName(edited);
  report.checks.push("Saved edit reopens from recent projects after reload");
  await name.fill(edited+"未保存");
  const count=await tabs.count();
  const confirms=[];
  page.on("dialog",async d=>{
    if (d.type()==="confirm") confirms.push(d.message());
    await d.dismiss().catch(()=>{});
  });
  await choose(()=>page.keyboard.press("Control+o"),[]);
  assert.equal(await name.inputValue(),edited+"未保存");
  assert.equal(await tabs.count(),count);
  report.checks.push("Canceling the file picker preserves edits and tab count");
  await choose(()=>open.click(),outlinedZip);
  await page.locator(".toast,.desktop-message").filter({hasText:/打开项目失败/}).first().waitFor();
  assert.equal(await name.inputValue(),edited+"未保存");
  assert.equal(await tabs.count(),count);
  report.checks.push("Print ZIP is rejected without adding a tab or touching edits");
  await choose(()=>page.keyboard.press("Control+o"),sourceZip);
  await waitName(initial.name);
  assert.equal(await tabs.count(),count+1);
  await tabs.filter({hasText:edited+"未保存"}).click();
  await waitName(edited+"未保存");
  const otherName="浏览器同名文件检查";
  for (const suffix of ["甲","乙"]) {
    // The browser provides a File with no filesystem path. Same basenames can identify different documents.
    const namedFile={name:"工程.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({
      ...initial,id:"separate-"+suffix,name:otherName+suffix,
      dimensions:{...initial.dimensions,length:initial.dimensions.length+(suffix==="甲" ? 2 : 4)},
    }))};
    await choose(()=>open.click(),namedFile);
    await waitName(otherName+suffix);
  }
  assert.equal(await tabs.count(),count+3);
  for (const suffix of ["甲","乙"]) {
    await tabs.filter({hasText:otherName+suffix}).click();
    await waitName(otherName+suffix);
    await page.locator(".step-list button").filter({hasText:"盒型"}).first().click();
    assert.equal(Number(await page.getByLabel("长度",{exact:true}).inputValue()),initial.dimensions.length+(suffix==="甲" ? 2 : 4));
  }
  assert.deepEqual(confirms,[]);
  report.checks.push("Ctrl+O opens a new tab, preserving the dirty tab; different browser files with the same basename remain independent");
  assert.deepEqual(errors,[]);
  if (evidenceDir) {
    await fs.mkdir(evidenceDir,{recursive:true});
    await fs.writeFile(path.join(evidenceDir,"browser-open-project.json"), JSON.stringify(report,null,2));
    await page.screenshot({path:path.join(evidenceDir,"browser-open-toolbar.png")});
  }
  console.log(JSON.stringify(report));
} finally {await browser.close();}
