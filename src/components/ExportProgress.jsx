import React from "react";

export function ExportProgress({monitor}) {
  const p = monitor.progress;
  if (!p) return null;
  const title = p.state === "failed" ? "导出失败" : p.state === "completed" ? "导出完成" : p.action;
  return <aside className={"export-progress is-" + p.state} aria-label="导出进度" data-export-state={p.state}>
    <div><strong>{title}</strong><span>{p.percent}%</span>
      {p.state !== "running" && <button type="button" aria-label="关闭导出进度" onClick={monitor.dismiss}>×</button>}</div>
    <progress aria-label="导出进度" value={p.percent} max={100} />
    <small role={p.state === "failed" ? "alert" : "status"}>{p.stage}{p.error && " · " + p.error}</small>
  </aside>;
}
