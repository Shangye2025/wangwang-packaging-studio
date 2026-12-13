import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";

export async function verifyPortable({app, page, profile, name, sourceHash, archive, button, pass, screenshot}) {
  const root = path.join(profile,"迁移 文件夹 & (B) #02");
  await fs.mkdir(root);
  const openNext = async (...paths) => app.evaluate(({dialog},queue) => {
    dialog.showOpenDialog = async () => {
      const next = queue.shift();
      if (next === null) return {canceled:true,filePaths:[]};
      if (!next) throw new Error("Unexpected open dialog");
      return {canceled:false, filePaths:[next]};
    };
  },paths);
  const getName = () => page.getByLabel("项目名称",{exact:true}).inputValue();
  const opened = async expected => {
    await page.keyboard.press("Control+o");
    await page.waitForFunction(s=>document.querySelector('[aria-label="项目名称"]')?.value===s,expected);
    await page.locator(".project-editor-host:not([inert])").waitFor();
  };
  const portable = async filename => {
    const file = path.join(root,filename+".json");
    await app.evaluate(({dialog},filePath)=>{
      dialog.showSaveDialog=async()=>({canceled:false,filePath});
    },file);
    await button("更多项目操作").click();
    await button("保存便携工程").click();
    for (let i=0;i<100;i++) {
      const contents=await fs.readFile(file,"utf8").catch(()=>null);
      if (contents) return JSON.parse(contents).project;
      await page.waitForTimeout(100);
    }
    throw new Error("No portable project was written");
  };
  const digest = data => createHash("sha256").update(Buffer.from(data.split(",")[1],"base64")).digest("hex");
  function validate(data) {
    assert.equal(data.boxOpenAmount,.43);
    assert.equal(data.printSettings.tuckMm,18.5);
    assert.equal(data.cameraState.view,"iso");
    assert.equal(data.renderSettings.finish,"亮膜");
    assert.equal(Object.values(data.textures).filter(t=>t?.url?.startsWith("data:")).length,6);
    for (const layer of Object.values(data.textures)) assert.equal(digest(layer.url),sourceHash);
    assert.deepEqual(Object.keys(data.sourceFiles),[sourceHash]);
  }

  const json=await portable("单文件 #1");
  validate(json);
  const together=path.join(root,"移动前");
  const moved=path.join(root,"移动后");
  await fs.mkdir(together);
  await openNext(together);
  const saved=await page.evaluate(async id=>{
    const api=window.packagingStudioDesktop;
    const snapshot=(await api.projectLibrary.read(id)).data.project;
    return api.saveProjectFolder(snapshot);
  },json.id);
  assert.equal(saved.folderPath,together,JSON.stringify(saved));
  assert.ok(!saved.error,saved.error);
  const filename=path.join(together,"project.json");
  const contents=JSON.parse(await fs.readFile(filename,"utf8"));
  validate(contents);
  const single=path.join(root,"仅工程 & 中文.json");
  await fs.copyFile(filename,single);
  const v1={...contents,fileFormatVersion:1, name:"旧版素材包",textures:{}};
  for (const [face,layer] of Object.entries(contents.textures)) {
    v1.textures[face]={...layer, url:"assets/print/"+face+".png"};
  }
  await fs.writeFile(filename,"\uFEFF"+JSON.stringify(v1));
  await fs.rename(together,moved);
  await openNext(moved);
  const legacy=await page.evaluate(async()=>window.packagingStudioDesktop.openProjectFolder());
  assert.equal(legacy.error,undefined,legacy.error);
  validate(legacy.project);
  pass("folder migration: moved BOM legacy project plus six relative PNG files, all embedded byte-for-byte");

  const relink=path.join(root,"原稿 (一) #2.png");
  await fs.rename(path.join(moved,"assets","print","front.png"), relink);
  await openNext(single);
  await opened("试印副本");
  validate(await portable("脱离素材目录"));
  pass("standalone project.json round trip with sidecar files unavailable");
  await openNext(archive);
  await opened(name);
  validate(await portable("从 ZIP 重开"));
  await screenshot("portable");
  pass("editable ZIP reopened via Ctrl+O in Electron and re-saved with original hashes");

  const document=path.join(root,"旧版绝对地址.json");
  const old={...contents,name:"重新关联的旧稿",textures:{...contents.textures,
    front:{...contents.textures.front,url:"file:///Z:/archived/"+encodeURIComponent(path.basename(relink))}}};
  await fs.writeFile(document,JSON.stringify(old));
  await openNext(document,null);
  await page.keyboard.press("Control+o");
  await page.getByText(/已取消关联/).first().waitFor();
  assert.equal(await getName(),name);
  await openNext(document,relink);
  await opened(old.name);
  await fs.unlink(relink);
  validate(await portable("已关联"));
  pass("legacy external path: cancellation leaves active job intact, manual relink survives source removal");

  await button("更多项目操作").click();
  await button("载入示例包装").click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="项目名称"]')?.value==="苹果包装测试样机");
  const example=await portable("内置示例备份");
  const embedded=[...Object.values(example.textures),...Object.values(example.craftLayers)].filter(Boolean);
  assert.equal(embedded.length,9);
  for (const layer of embedded) assert.match(layer.url,/^data:image\/png;base64,/);
  pass("six sample prints and three craft masks embedded in a single portable document");
}
