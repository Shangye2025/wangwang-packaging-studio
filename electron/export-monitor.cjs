const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function registerExportMonitor({ app, ipcMain, shell }) {
  const waiting = new Map();
  const watched = new WeakSet();
  const enabled = new Set();
  const observed = new WeakSet();
  let writes = Promise.resolve();
  const logPath = () => path.join(app.getPath("userData"), "logs", "export-diagnostics.jsonl");

  function watch(sender) {
    if (watched.has(sender.session)) return;
    watched.add(sender.session);
    sender.session.on("will-download", (_event, item, owner) => {
      const pending = [...waiting.values()].find(p => !p.claimed && p.owner === owner?.id && p.filename === item.getFilename());
      if (!pending) return;
      pending.claimed = true;
      clearTimeout(pending.timer);
      item.once("done", (_done, state) => pending.finish({
        ok: state === "completed", state, path: state === "completed" ? item.getSavePath() : "",
      }));
    });
  }
  ipcMain.handle("export:prepare-download", ({ sender }, filename) => {
    watch(sender);
    const id = randomUUID();
    let finish;
    const result = new Promise(resolve => { finish = resolve; });
    const pending = { owner: sender.id, filename, result, finish, claimed: false };
    pending.timer = setTimeout(() => finish({ ok: false, state: "下载未启动" }), 30000);
    waiting.set(id, pending);
    const destroyed = () => { clearTimeout(pending.timer); finish({ ok: false, state: "窗口已关闭" }); waiting.delete(id); };
    sender.once("destroyed", destroyed);
    result.then(() => {
      sender.removeListener("destroyed", destroyed);
      const expiry = setTimeout(() => waiting.delete(id), 60000);
      expiry.unref();
    });
    return id;
  });
  ipcMain.handle("export:await-download", async ({ sender }, id) => {
    const pending = waiting.get(id);
    if (!pending || pending.owner !== sender.id) throw new Error("无法确认下载状态");
    try { return await pending.result; }
    finally { waiting.delete(id); }
  });
  ipcMain.handle("export:diagnostics-enable", ({ sender }, value) => {
    if (value === true) {
      if (!observed.has(sender)) {
        observed.add(sender);
        const id = sender.id;
        sender.once("destroyed", () => enabled.delete(id));
      }
      enabled.add(sender.id);
    } else enabled.delete(sender.id);
  });
  ipcMain.handle("export:diagnostics-append", ({ sender }, entry) => {
    if (!enabled.has(sender.id)) return;
    const line = JSON.stringify({ time: new Date().toISOString(), job: String(entry.job).slice(0, 64),
      action: String(entry.action).slice(0, 80), state: String(entry.state).slice(0, 12),
      percent: Number(entry.percent) || 0, stage: String(entry.stage).slice(0, 160),
      ...(entry.error ? {error: String(entry.error).slice(0, 400)} : {}) }) + "\n";
    writes = writes.catch(() => {}).then(async () => {
      const file = logPath();
      await fs.mkdir(path.dirname(file), {recursive: true});
      const stat = await fs.stat(file).catch(e => { if (e.code !== "ENOENT") throw e; });
      if (stat && stat.size + Buffer.byteLength(line) > 1024 * 1024) {
        await fs.rm(file + ".1", {force: true});
        await fs.rename(file, file + ".1");
      }
      await fs.appendFile(file, line, "utf8");
    });
    return writes;
  });
  ipcMain.handle("export:diagnostics-show", async () => {
    await writes;
    const file = logPath();
    const exists = await fs.stat(file).catch(() => null);
    if (!exists) return false;
    shell.showItemInFolder(file);
    return true;
  });
}
module.exports = { registerExportMonitor };
