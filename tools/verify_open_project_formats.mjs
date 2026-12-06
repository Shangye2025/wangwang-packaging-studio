import assert from "node:assert/strict";
import { openAsBlob } from "node:fs";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js/index-native.js";
import { readEditableProjectFile } from "../src/utils/open-project-file.js";

const sample = {name: "Read test", dimensions:{length:20, width:10, height:5}, textures:{}, renderSettings:{}};
const json = JSON.stringify(sample);
const file = (value, name) => new File([value], name);
async function archive(members, level) {
  const writer = new ZipWriter(new BlobWriter(), {useWebWorkers:false});
  for (const [name, content] of members) await writer.add(name, new TextReader(content), {level});
  return file(await writer.close(), "打包工程.zip");
}

for (const level of [0,6]) {
  const source = await archive([["project/project.json",json],["editable/artwork.svg","<svg/>"]], level);
  assert.equal((await readEditableProjectFile(source)).project.name, sample.name);
}
const legacy = await archive([["旧交付包/project/project.json",json],["旧交付包/index.html",""]], 6);
assert.equal((await readEditableProjectFile(legacy)).project.name, sample.name);
assert.equal((await readEditableProjectFile(file("\uFEFF"+json,"旧工程.wwpkg.json"))).project.name, sample.name);
await assert.rejects(readEditableProjectFile(file("123","不完整.zip")), /压缩包完整/);
await assert.rejects(readEditableProjectFile(await archive([["job.json","{}"],["print/artwork-cmyk.pdf",""]],0)), /缺少可编辑工程/);
const stored = await archive([["project/project.json",json]],0);
const damaged = Buffer.from(await stored.arrayBuffer());
const at = damaged.indexOf(sample.name);
assert.ok(at >= 0);
damaged[at] ^= 1;
await assert.rejects(readEditableProjectFile(file(damaged,"校验失败.zip")), /压缩包完整/);
const folder = {...sample,textures:{front:{url:"assets/print/front.png"}}};
await assert.rejects(readEditableProjectFile(file(JSON.stringify(folder),"project.json")), /完整项目文件夹/);
let resolved = false;
await readEditableProjectFile(file(JSON.stringify(folder),"project.json"),"project.json",{
  resolveFolderAssets: async project => { resolved = true; return project; },
});
assert.equal(resolved,true);
for (const actual of process.argv.slice(2)) {
  const doc=await readEditableProjectFile(await openAsBlob(actual), actual);
  console.log("Opened",doc.project.name,Object.keys(doc.project.sourceFiles || {}).length,"originals");
}
console.log("PASS editable ZIP store/deflate, legacy delivery, JSON BOM, damaged archive and CRC, press-only ZIP, relative folder assets");
