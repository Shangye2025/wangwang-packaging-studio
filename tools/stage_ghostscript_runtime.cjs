// Extract the app-local Microsoft runtime from the redistributable supplied
// in the pinned Ghostscript Windows release, without running its installer.
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const [sevenZip, executable, staging, target] = process.argv.slice(2);
const data = fs.readFileSync(executable);
const header = Buffer.from([77,83,67,70,0,0,0,0]);
const cabinets = [];
for (let p = 0; (p = data.indexOf(header, p)) !== -1;) {
  const length = data.readUInt32LE(p + 8);
  if (length < 36 || length > data.length - p) throw new Error("Invalid embedded cabinet");
  const name = path.join(staging,"runtime-"+cabinets.length+".cab");
  fs.writeFileSync(name,data.subarray(p,p+length));
  cabinets.push(name);
  p += length;
}
if (cabinets.length !== 2) throw new Error("Unexpected VC redistributable structure");
function extract(archive, dir, ...files) {
  execFileSync(sevenZip, ["x","-y","-o"+dir,archive,...files], {windowsHide:true,stdio:"ignore"});
}
const payload = path.join(staging,"runtime-payload"), notices = path.join(staging,"runtime-notices");
extract(cabinets[1],payload,"a12");
extract(cabinets[0],notices,"u4","u28");
extract(path.join(payload,"a12"),path.join(target,"bin"),"*.dll");
for (const [source, lang] of [["u4","en"],["u28","zh-CN"]]) {
  fs.copyFileSync(path.join(notices,source),path.join(target,"doc","VC-runtime-license-"+lang+".rtf"));
}
