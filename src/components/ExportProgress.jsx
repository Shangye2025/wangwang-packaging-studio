import React from "react";

export function ExportProgress({monitor}) {
  const p = monitor.progress;
  if (!p) return null;
  const title = ({failed:"导出失败", completed:"导出完成", cancelled:"导出已取消"})[p.state] || p.action;
  return <aside className={"export-progress is-" + p.state} aria-label="导出进度" data-export-state={p.state}>
    <div><strong>{title}</strong><span>{p.percent}%</span>
      {p.state === "running" && p.percent < 96 && !/多视角/.test(p.action) &&
        <button type="button" title="取消导出" aria-label="取消导出" onClick={monitor.interrupt}>×</button>}
      {p.state !== "running" && <button type="button" aria-label="关闭导出进度" onClick={monitor.dismiss}>×</button>}</div>
    <progress aria-label="导出进度" value={p.percent} max={100} />
    <small role={p.state === "failed" ? "alert" : "status"}>{p.stage}{p.error && " · " + p.error}</small>
  </aside>;
}
