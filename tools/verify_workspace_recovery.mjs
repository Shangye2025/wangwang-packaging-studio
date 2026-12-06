import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import electronExe from "electron";
import { _electron as electron } from "playwright-core";
import { createServer } from "vite";
import { createRecoveryRecord } from "../src/domain/project-document.js";
import recoveryStore from "../electron/recovery-store.cjs";

const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "ww-workspace-recovery-"));
const out = path.resolve(process.argv[2] || "test-downloads/workspace-recovery");
await fs.mkdir(out, {recursive:true});
const packaged = process.env.PRESS_EXE && path.resolve(process.env.PRESS_EXE);
let profile = scratch, executable = electronExe, server;
if (packaged) {
  const dir = path.dirname(packaged);
  const clone = path.join(scratch,"portable");
  await fs.cp(dir, clone, {recursive:true, filter:source => path.relative(dir,source).split(path.sep)[0] !== "data"});
  await fs.writeFile(path.join(clone,"portable.mode"),"");
  executable = path.join(clone,path.basename(packaged));
  profile = path.join(clone,"data");
  const hash = async file => createHash("sha256").update(await fs.readFile(file)).digest("hex");
  await fs.writeFile(path.join(out,"build.json"),JSON.stringify({executable:packaged, exeSha256:await hash(executable),
    appAsarSha256:await hash(path.join(clone,"resources","app.asar"))},null,2));
} else {
  server = await createServer({logLevel:"error", server:{host:"127.0.0.1",port:0,hmr:false}});
  await server.listen();
}
const env = {...process.env, VITE_DEV_SERVER_URL:server?.resolvedUrls.local[0] || "", ELECTRON_SMOKE_TEST:""};
delete env.ELECTRON_RUN_AS_NODE;
const records = recoveryStore.createRecoveryStore(() => profile);
let app, page;
const passed = [];
async function pass(name) {
  passed.push(name);
  await fs.writeFile(path.join(out,"results.json"), JSON.stringify(passed,null,2));
  console.log("PASS " + name);
}
async function launch() {
  app = await electron.launch({executablePath:executable,
    args:[...(packaged ? [] : ["electron/main.cjs"]),"--user-data-dir=" + profile,"--enable-unsafe-swiftshader"],env});
  assert.equal(await app.evaluate(({app}) => app.getPath("userData")),profile);
  await app.firstWindow();
  await until(() => Boolean(page = app.windows().find(win => win.url().startsWith(packaged ? "file:" : env.VITE_DEV_SERVER_URL))));
  page.setDefaultTimeout(12000);
  page.on("dialog", d => { if (d.type() !== "beforeunload") d.accept().catch(() => {}); });
  await page.getByLabel("项目名称",{exact:true}).waitFor();
  await app.evaluate(({dialog}) => {
    globalThis.quitPrompts = [];
    dialog.showMessageBoxSync = (_window, options) => {
      globalThis.quitPrompts.push(options);
      return globalThis.nextQuitChoice ?? 2;
    };
  });
}
async function exitWindow(choice, shouldClose) {
  const before = await app.evaluate(() => globalThis.quitPrompts.length);
  const closed = shouldClose ? app.waitForEvent("close", {timeout:12000}) : null;
  await app.evaluate(({BrowserWindow}, choice) => {
    globalThis.nextQuitChoice = choice;
    setImmediate(() => BrowserWindow.getAllWindows()[0].close());
  },choice);
  if (closed) {
    await closed;
    app = null;
    return;
  }
  await until(async () => await app.evaluate(() => globalThis.quitPrompts.length) > before);
  assert.ok((await app.evaluate(() => globalThis.quitPrompts.at(-1).buttons)).includes("保存全部并退出"));
}
async function until(check, timeout=12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(r => setTimeout(r,100));
  }
  throw Error("Timed out waiting for persisted workspace state");
}
async function draftNames() {
  return (await records.list()).map(x => x.record.document?.project?.name).sort();
}
const legacyName = "旧版恢复稿";
const parked = "后台未保存稿";
const second = "当前项目存档";
const legacy = createRecoveryRecord({ id:"legacy-order", name:legacyName, dimensions:{length:82,width:56,height:34},
  textures:{}, renderSettings:{} });
const nameField = () => page.getByLabel("项目名称",{exact:true});
const tabs = () => page.getByRole("tablist",{name:/打开的项目|项目标签/});
try {
  await records.write(legacy);
  await launch();
  await page.getByRole("button",{name:"恢复未保存项目"}).waitFor();
  const apiResult = await page.evaluate(async record => {
    const api = window.packagingStudioDesktop;
    await Promise.all([api.writeRecovery(record,"qa-a"),api.writeRecovery(record,"qa-b"),api.clearRecovery("qa-a")]);
    const ids = (await api.listTabRecoveries()).map(r => r.tabId);
    await api.clearRecovery("qa-b");
    return {ids, legacy:(await api.readRecovery()).document.project.name, cleared:await api.readRecovery("qa-a")};
  },legacy);
  assert.ok(apiResult.ids.includes("qa-b") && !apiResult.ids.includes("qa-a"));
  assert.equal(apiResult.legacy,legacyName);
  assert.equal(apiResult.cleared,null);
  await pass("native IPC writes, lists and clears one draft without replacing the legacy slot");

  await nameField().fill(parked);
  await page.getByRole("button",{name:"新建",exact:true}).click();
  await nameField().fill(second);
  await page.getByRole("button",{name:"保存",exact:true}).click();
  await until(async () => (await page.evaluate(() => window.packagingStudioDesktop.projectLibrary.list())).data.some(p => p.name === second));
  await until(async () => (await draftNames()).includes(parked));
  await exitWindow(2,false);
  assert.equal(await nameField().inputValue(),second);
  assert.ok(await tabs().getByRole("tab",{name:new RegExp(parked)}).isVisible());
  await pass("native close prompts when the active tab is saved and a parked tab is dirty; cancel retains both");

  await nameField().fill(second + "修订");
  await until(async () => (await draftNames()).includes(second + "修订"));
  await exitWindow(0,true);
  assert.deepEqual(await draftNames(),[legacyName]);
  await launch();
  const saved = (await page.evaluate(() => window.packagingStudioDesktop.projectLibrary.list())).data.map(p=>p.name);
  assert.ok(saved.includes(parked) && saved.includes(second + "修订"));
  await pass("save all and exit persists both active and parked projects, preserving the pending legacy recovery");

  await nameField().fill("草稿甲");
  await page.getByRole("button",{name:"新建",exact:true}).click();
  await nameField().fill("草稿乙");
  await until(async () => (await draftNames()).length === 3);
  await app.evaluate(({ipcMain}) => {
    globalThis.failedWrites = 0;
    ipcMain.removeHandler("project-library:save");
    ipcMain.handle("project-library:save", () => {
      globalThis.failedWrites++;
      return {ok:false, code:"WRITE_FAILED", error:"测试磁盘写入失败"};
    });
  });
  await exitWindow(0,false);
  await until(async () => await app.evaluate(() => globalThis.failedWrites) > 0);
  await until(async () => !(await page.locator(".project-editor-host").evaluate(el => el.inert)));
  assert.deepEqual(await draftNames(),[legacyName,"草稿甲","草稿乙"].sort());
  await pass("a project library write failure during save-and-exit keeps the window open and all unsaved drafts recoverable");
  // Exit the isolated test process without running the renderer unload handler, as after a crash.
  const crashed = app.waitForEvent("close");
  await app.evaluate(({app})=>{setImmediate(()=>app.exit(0));});
  await crashed;
  app = null;
  await launch();
  for (let i=0;i<3;i++) await page.getByRole("button",{name:"恢复未保存项目"}).click();
  await until(async () => {
    const labels = await tabs().innerText();
    return ["草稿甲","草稿乙",legacyName].every(name=>labels.includes(name));
  });
  for (const name of ["草稿乙", legacyName,"草稿甲"]) {
    await tabs().getByRole("tab",{name:new RegExp(name)}).click();
    assert.equal(await nameField().inputValue(),name);
  }
  await page.screenshot({path:path.join(out,"restored-projects.png")});
  await pass("three independent drafts survive process termination and restore into separately editable tabs");
  await exitWindow(1,true);
  assert.deepEqual(await draftNames(),[]);
  await launch();
  await tabs().waitFor();
  assert.equal(await page.getByRole("button",{name:"恢复未保存项目"}).count(),0);
  const afterDiscard = (await page.evaluate(() => window.packagingStudioDesktop.projectLibrary.list())).data.map(p=>p.name);
  assert.deepEqual(afterDiscard.sort(),saved.sort());
  await pass("discard all clears open drafts without deleting saved project library entries");
} finally {
  if (app) {
    await page?.screenshot({path:path.join(out,"last-window.png")}).catch(()=>{});
    await app.evaluate(({app})=>{setImmediate(()=>app.exit(0));}).catch(()=>{});
    await app.close().catch(()=>{});
  }
  await server?.close();
}
