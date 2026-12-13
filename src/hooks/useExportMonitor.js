import { useEffect, useRef, useState } from "react";
import { downloadBlobFile } from "../utils/studio.js";

const preference = "ww.export.diagnostics";
const browserLog = "ww.export.diagnostics.events";

export function useExportMonitor(desktopApi) {
  const [enabled, setEnabled] = useState(() => localStorage.getItem(preference) === "true");
  const [progress, setProgress] = useState(null);
  const [logMessage, setLogMessage] = useState("");
  const enabledNow = useRef(enabled);
  const active = useRef(null);
  const controller = useRef(null);
  const lastWrite = useRef("");
  const lastPath = useRef("");
  useEffect(() => {
    desktopApi?.enableExportLog?.(enabledNow.current).catch(e => setLogMessage(e.message));
  }, [desktopApi]);

  function toggle(value) {
    enabledNow.current = value;
    setEnabled(value);
    setLogMessage("");
    localStorage.setItem(preference, String(value));
    desktopApi?.enableExportLog?.(value).catch(e => setLogMessage(e.message));
  }
  function update(state, percent, stage, error = "") {
    if (!active.current) return;
    const event = { ...active.current, state, percent: Math.max(active.current.percent, Math.round(percent)), stage, error };
    active.current = event;
    setProgress(event);
    // Keep a bounded trace of long raster jobs while retaining every phase and terminal state.
    const key = [event.job, state, stage, Math.floor(event.percent / 10)].join("|");
    if (!enabledNow.current || key === lastWrite.current) return;
    lastWrite.current = key;
    const record = {...event, error: String(error)
      .replace(/(?:https?:\/\/|file:\/\/|data:|blob:)\S+/gi, "[素材地址]")
      .replace(/[A-Za-z]:[\\/][^\r\n，。]+/g, "[本机路径]").slice(0, 400)};
    try {
      if (desktopApi?.appendExportLog) desktopApi.appendExportLog(record).catch(e => setLogMessage("日志写入失败 · " + e.message));
      else {
        const events = JSON.parse(localStorage.getItem(browserLog) || "[]");
        localStorage.setItem(browserLog, JSON.stringify([...events.slice(-499), { ...record, time: new Date().toISOString() }]));
      }
    } catch (e) { setLogMessage("日志写入失败 · " + e.message); }
  }
  function begin(action) {
    if (active.current?.state === "running") return false;
    controller.current = new AbortController();
    lastPath.current = "";
    active.current = {job: crypto.randomUUID(), action, percent: 0};
    update("running", 0, "检查导出条件");
    return true;
  }
  function step(percent, stage) {
    controller.current?.signal.throwIfAborted();
    update("running", percent, stage);
  }
  function fail(error) { update("failed", active.current.percent, active.current.stage, error); }
  function cancel(reason) { update("cancelled", active.current.percent, reason); }
  function finish() { update("completed", 100, lastPath.current ? "文件已写入磁盘" : "已提交下载"); }
  async function save(blob, filename, percent = 96) {
    step(percent, "写入下载文件");
    const token = await desktopApi?.prepareExportDownload?.(filename);
    downloadBlobFile(blob, filename);
    if (token) {
      const result = await desktopApi.awaitExportDownload(token);
      if (!result.ok) throw new Error("下载未完成（" + result.state + "），请检查目标目录与磁盘空间后重试");
      lastPath.current = result.path;
    }
  }
  async function showLog() {
    try {
      if (desktopApi?.showExportLog) {
        if (!await desktopApi.showExportLog()) setLogMessage("当前没有记录，开启后执行一次导出即可查看。");
      } else {
        const events = JSON.parse(localStorage.getItem(browserLog) || "[]");
        if (events.length) downloadBlobFile(new Blob([events.map(e => JSON.stringify(e)).join("\n")], {type:"text/plain"}), "export-diagnostics.jsonl");
        else setLogMessage("当前没有记录，开启后执行一次导出即可查看。");
      }
    } catch (e) { setLogMessage(e.message); }
  }
  return {enabled, toggle, progress, logMessage, showLog, begin, step, fail, cancel, finish, save, lastPath,
    signal: () => controller.current?.signal, interrupt: () => controller.current?.abort(), dismiss: () => setProgress(null)};
}
