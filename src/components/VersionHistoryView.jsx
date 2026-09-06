function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value || "") : date.toLocaleString("zh-CN", { hour12: false });
}

const sourceLabels = {
  manual: "手动保存",
  autosave: "自动保存",
  "save-as": "另存项目",
  restore: "恢复版本",
  "restore-as-new": "恢复为新项目",
  duplicate: "复制项目",
};

export function VersionHistoryView({ project, versions, busy, error, onBack, onOpenLibrary, onRestore, onRestoreAsNew, onTogglePin, onDelete }) {
  return (
    <section className="library-workspace history-workspace">
      <header className="library-heading">
        <div>
          <span>VERSION HISTORY</span>
          <h2>{project ? `历史记录 · ${project.name}` : "历史记录"}</h2>
          <p>每次内部保存都会保留可恢复版本。恢复前，当前状态也会继续留在历史中。</p>
        </div>
        <div className="library-heading-actions">
          <button type="button" onClick={onBack}>返回设计</button>
          <button type="button" onClick={onOpenLibrary}>项目中心</button>
        </div>
      </header>
      {busy && <div className="library-status">{busy}...</div>}
      {error && <div className="library-status is-error">{error}</div>}
      {!project ? (
        <div className="library-empty"><h3>请先保存或选择一个项目</h3><p>历史记录依附于软件内部项目，不会为尚未保存的临时设计创建虚假版本。</p></div>
      ) : versions.length === 0 ? (
        <div className="library-empty"><h3>还没有旧版本</h3><p>再次保存这个项目后，保存前的状态会出现在这里。</p></div>
      ) : (
        <div className="history-list">
          {versions.map((version, index) => (
            <article className="history-item" key={version.id}>
              <div className="history-marker"><span>{versions.length - index}</span></div>
              <div className="history-copy">
                <div className="history-title"><h3>{version.name || project.name}</h3>{version.pinned && <span>已固定</span>}</div>
                <p>{formatDate(version.createdAt)} · {sourceLabels[version.source] || version.source || "保存"}</p>
                <ul>{(version.summary?.length ? version.summary : ["保存了当时的完整项目状态"]).slice(0, 4).map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
              <div className="history-actions">
                <button className="primary-action" type="button" disabled={busy} onClick={() => onRestore(version.id)}>恢复此版本</button>
                <button type="button" disabled={busy} onClick={() => onRestoreAsNew(version.id)}>恢复为新项目</button>
                <button type="button" disabled={busy} onClick={() => onTogglePin(version)}>{version.pinned ? "取消固定" : "固定版本"}</button>
                <button className="danger-action" type="button" disabled={busy || version.pinned} title={version.pinned ? "请先取消固定" : "删除此历史版本"} onClick={() => onDelete(version.id)}>删除</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
