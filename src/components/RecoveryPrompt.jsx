export function RecoveryPrompt({ record, count, onRestore, onDiscard }) {
  if (!record) return null;
  const projectName = record.document?.project?.name || "未命名包装";
  const savedAt = record.savedAt ? new Date(record.savedAt).toLocaleString("zh-CN", { hour12: false }) : "未知时间";
  return (
    <div className="recovery-banner" role="alertdialog" aria-labelledby="recovery-title">
      <div>
        <strong id="recovery-title">发现未保存的工作{count > 1 ? `（剩余 ${count} 份）` : ""}</strong>
        <span>{projectName} · {savedAt}</span>
      </div>
      <button className="primary-action" type="button" onClick={onRestore}>恢复未保存项目</button>
      <button type="button" onClick={() => {
        if (window.confirm(`确定丢弃「${projectName}」的这份恢复记录吗？丢弃后无法再恢复这份草稿。`)) onDiscard();
      }}>丢弃恢复记录</button>
    </div>
  );
}
