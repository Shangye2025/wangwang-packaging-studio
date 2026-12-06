import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import electronExe from "electron";
import { createServer } from "vite";

const scratch = await fs.mkdtemp(path.join(os.tmpdir(),"ww-startup-"));
const out = path.resolve(process.argv[2] || "test-downloads/startup-windows");
await fs.mkdir(out,{recursive:true});
const packaged = process.env.PRESS_EXE && path.resolve(process.env.PRESS_EXE);
const kind = packaged ? "portable" : "dev";
let executable = electronExe, profile = scratch;
if (packaged) {
  const original = path.dirname(packaged), clone = path.join(scratch,"portable");
  await fs.cp(original,clone,{recursive:true,filter:file=>path.relative(original,file).split(path.sep)[0] !== "data"});
  await fs.writeFile(path.join(clone,"portable.mode"),"");
  executable = path.join(clone,path.basename(packaged));
  profile = path.join(clone,"data");
}
// A real, reachable Vite server is deliberately supplied even to the packaged app.
const server = await createServer({logLevel:"error",server:{host:"127.0.0.1",port:0,hmr:false}});
await server.listen();
const devUrl = server.resolvedUrls.local[0];
const env = {...process.env,VITE_DEV_SERVER_URL:devUrl,ELECTRON_SMOKE_TEST:""};
delete env.ELECTRON_RUN_AS_NODE;
const sessions = [];
let app;
try {
  for (const session of ["launch","restart"]) {
    app = await electron.launch({executablePath:executable, env,
      args:[...(packaged ? [] : ["electron/main.cjs"]), "--user-data-dir="+profile,"--enable-unsafe-swiftshader"]});
    const initial = await app.evaluate(({app,webContents,BrowserWindow}) => {
      globalThis.unexpectedDevTools = [];
      function watch(contents) {
        const report = () => globalThis.unexpectedDevTools.push({type:contents.getType(),url:contents.getURL()});
        if (contents.isDevToolsOpened() || ["devtools","remote"].includes(contents.getType()) ||
            /^(devtools|chrome-devtools):/i.test(contents.getURL())) report();
        contents.on("devtools-opened",report);
      }
      webContents.getAllWebContents().forEach(watch);
      app.on("web-contents-created",(_event,contents) => watch(contents));
      return {isPackaged:app.isPackaged, userData:app.getPath("userData"), windows:BrowserWindow.getAllWindows().length};
    });
    assert.equal(initial.isPackaged,Boolean(packaged));
    assert.equal(initial.userData,profile);
    const page = await app.firstWindow();
    await page.getByLabel("项目名称",{exact:true}).waitFor({timeout:20000});
    for (const name of ["新建","打开","保存"]) assert.ok(await page.getByRole("button",{name,exact:true}).isVisible());
    const observations = [];
    // Catch delayed devtools creation as well as an already-open/detached inspector.
    for (let i=0; i<12; i++) {
      const state = await app.evaluate(({BrowserWindow,webContents}) => ({
        windows:BrowserWindow.getAllWindows().map(w=>({visible:w.isVisible(),title:w.getTitle(),contentId:w.webContents.id})),
        contents:webContents.getAllWebContents().map(c=>({id:c.id,type:c.getType(),url:c.getURL(),devToolsOpen:c.isDevToolsOpened()})),
        devToolsEvents:[...globalThis.unexpectedDevTools],
      }));
      assert.equal(state.windows.length,1,JSON.stringify(state));
      assert.equal(state.contents.length,1,JSON.stringify(state));
      assert.deepEqual(state.devToolsEvents,[]);
      assert.ok(state.windows[0].visible && state.windows[0].contentId === state.contents[0].id);
      const [content] = state.contents;
      assert.equal(content.type,"window");
      assert.equal(content.devToolsOpen,false);
      if (packaged) {
        const loaded = new URL(content.url);
        assert.equal(loaded.protocol,"file:");
        assert.match(decodeURIComponent(loaded.pathname), /\/resources\/app(?:\.asar)?\/dist\/index\.html$/i);
      } else {
        assert.equal(content.url,devUrl);
      }
      observations.push(state);
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    await page.screenshot({path:path.join(out,kind+"-"+session+".png")});
    sessions.push({session,initial,observations});
    await app.close();
    app = null;
    console.log("PASS "+kind+" "+session+": one visible project window, zero DevTools");
  }
  const sha = async file=>createHash("sha256").update(await fs.readFile(file)).digest("hex");
  const source = packaged ? {executable:packaged,exeSha256:await sha(executable),
    asarSha256:await sha(path.join(path.dirname(executable),"resources","app.asar"))} : {};
  await fs.writeFile(path.join(out,kind+"-windows.json"),JSON.stringify({devUrl,kind,...source,sessions},null,2));
} finally {
  if (app) await app.close().catch(()=>{});
  await server.close();
}
