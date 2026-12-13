import {chromium} from "playwright-core";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH,args:["--enable-unsafe-swiftshader"]});
const out=path.resolve(process.argv[2] || "test-downloads/layout");
await fs.mkdir(out,{recursive:true});
const page=await browser.newPage({viewport:{width:1366,height:730}});
page.setDefaultTimeout(10000);
const errors=[];
page.on("pageerror",error=>errors.push(error.message));
await page.addInitScript(()=>{
  window.packagingStudioDesktop={
    projectLibrary:{list:async()=>({ok:true,data:[]}),listTrash:async()=>({ok:true,data:[]})}
  };
});
const step = label=>page.locator(".step-list button").filter({hasText:label}).click();
const snap = title=>page.screenshot({path:path.join(out,title+".png")});
const report=[];
async function bounds(width, height) {
  await page.setViewportSize({width,height});
  await page.waitForTimeout(330);
  const stats=await page.evaluate(()=>{
    const problems=[];
    for(const selector of [".top-bar",".app-titlebar",".stage-panel",".inspector-panel",".workflow-panel",
      ".window-controls button",".export-menu > button",".stage-view-tabs button",".model-views button",".stage-open-slider",
      ".stage-footer",".project-name-field input",".stage-actions > button",".step-list button",".top-actions > button"]){
      for(const node of document.querySelectorAll(selector)) {
        const rect=node.getBoundingClientRect();
        if(!rect.width && !rect.height) continue;
        if(rect.left< -1 || rect.right>innerWidth+1 || rect.top< -1 || rect.bottom>innerHeight+1) {
          problems.push([selector,node.textContent.slice(0,12),Math.round(rect.left),Math.round(rect.right),Math.round(rect.bottom)]);
        }
      }
    }
    const exportRect=document.querySelector(".export-menu > button").getBoundingClientRect();
    const summary=document.querySelector(".stage-header").getBoundingClientRect();
    const button=document.querySelector(".stage-view-tabs button:last-child");
    const reachable=button.getBoundingClientRect().width>0;
    return {width:innerWidth,height:innerHeight,problems,header:summary.width,reachable,
      exportWidth:exportRect.width,scrollWidth:document.documentElement.scrollWidth,
      inspectorOverflow:document.querySelector(".inspector-panel").scrollWidth-document.querySelector(".inspector-panel").clientWidth};
  });
  report.push(stats);
  console.log("VIEW",JSON.stringify(stats));
  await snap("view-"+width);
}

try {
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5174/",{waitUntil:"networkidle",timeout:40000});
  await snap("start");
  await page.getByRole("button",{name:"载入示例包装",exact:true}).click();
  await page.locator(".face-tile img").first().waitFor();
  await page.getByRole("tab",{name:"2D+3D 分屏"}).click();
  await step("导出");
  await page.locator(".panel-directions [data-face]").first().waitFor();
  for (const [w,h] of [[1440,900],[1280,720],[1120,684],[1024,640],[960,600],[720,450]]) await bounds(w,h);
  await page.setViewportSize({width:1024,height:640});
  await page.locator(".panel-directions [data-face=front]").first().hover();
  await page.locator(".direction-info").filter({hasText:"正面，文字朝上"}).waitFor();
  await snap("guide");
  await page.getByRole("button",{name:"尺寸详情",exact:true}).click();
  await page.locator(".dieline-spec-bar span").filter({hasText:"展开"}).waitFor();
  await page.getByRole("button",{name:"收起",exact:true}).click();
  await page.getByRole("button",{name:"导出 ▾",exact:true}).click();
  await page.locator(".export-menu-list").waitFor();
  await snap("menu");
  await page.keyboard.press("Escape");
  assert.deepEqual(errors,[]);
  for (const row of report) {
    assert.ok(row.scrollWidth<=row.width+1 && row.exportWidth>20 && row.reachable,JSON.stringify(row));
    if(row.width>=960) assert.deepEqual(row.problems,[],row.width+"px");
  }
  console.log("PASS workspace bounds, split controls, direction tooltip, specs and export entry");
} finally {
  await fs.writeFile(path.join(out,"layout.json"),JSON.stringify({report,errors},null,2));
  await browser.close();
}
