export function RecoveryPrompt({ record, onRestore, onDiscard }) {
  if (!record) return null;
  const projectName = record.document?.project?.name || "未命名包装";
  const savedAt = record.savedAt ? new Date(record.savedAt).toLocaleString("zh-CN", { hour12: false }) : "未知时间";
  return (
    <div className="recovery-banner" role="alertdialog" aria-labelledby="recovery-title">
      <div>
        <strong id="recovery-title">发现未保存的工作</strong>
        <span>{projectName} · {savedAt}</span>
      </div>
      <button className="primary-action" type="button" onClick={onRestore}>恢复未保存项目</button>
      <button type="button" onClick={onDiscard}>丢弃恢复记录</button>
    </div>
  );
}
