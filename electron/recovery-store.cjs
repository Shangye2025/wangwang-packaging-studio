const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function createRecoveryStore(getRoot) {
  let pending = Promise.resolve();
  const folder = () => path.join(getRoot(), "project-recoveries");
  const validId = /^[a-z0-9][a-z0-9_-]{0,95}$/;
  function filename(tabId) {
    if (tabId == null) return path.join(getRoot(), "project-recovery.json");
    if (typeof tabId !== "string" || !validId.test(tabId)) throw new Error("无效的工程标签标识");
    return path.join(folder(), "tab-" + tabId + ".json");
  }
  function ordered(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }
  async function read(tabId) {
    const target = filename(tabId);
    try {
      return JSON.parse(await fs.readFile(target, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      return { error: error.message };
    }
  }
  return {
    read(tabId) { return ordered(() => read(tabId)); },
    list() {
      return ordered(async () => {
        let entries;
        try {
          entries = await fs.readdir(folder(), { withFileTypes: true });
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          entries = [];
        }
        const ids = entries.filter(entry => entry.isFile() && entry.name.startsWith("tab-") && entry.name.endsWith(".json"))
          .map(entry => entry.name.slice(4, -5)).filter(id => validId.test(id));
        const drafts = [];
        for (const tabId of [null, ...ids]) {
          const record = await read(tabId);
          if (record) drafts.push({ tabId, record });
        }
        return drafts.sort((a,b) => String(b.record.savedAt || "").localeCompare(String(a.record.savedAt || "")));
      });
    },
    write(record, tabId) {
      return ordered(async () => {
        const target = filename(tabId);
        const tmp = target + "." + randomUUID() + ".tmp";
        await fs.mkdir(path.dirname(target), { recursive: true });
        try {
          await fs.writeFile(tmp, JSON.stringify(record), { encoding: "utf8", flush: true });
          await fs.rename(tmp, target);
        } finally {
          await fs.rm(tmp, { force: true });
        }
        return { ok: true, savedAt: record?.savedAt };
      });
    },
    clear(tabId) {
      return ordered(async () => {
        await fs.rm(filename(tabId), { force: true });
        return { ok: true };
      });
    },
  };
}

module.exports = { createRecoveryStore };
