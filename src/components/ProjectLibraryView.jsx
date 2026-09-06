import { useEffect, useMemo, useState } from "react";
import { TextInputDialog } from "./TextInputDialog";

function formatDate(value) {
  if (!value) return "尚未保存";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("zh-CN", { hour12: false });
}

function ProjectCard({ project, busy, trashed, active, onReadThumbnail, onOpen, onHistory, onDuplicate, onRequestRename, onTrash, onRestore, onDeleteForever }) {
  const dimensions = project.dimensions || {};
  const [thumbnailUrl, setThumbnailUrl] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setThumbnailUrl(null);
    if (project.thumbnailPath && onReadThumbnail) {
      Promise.resolve(onReadThumbnail(project.id))
        .then((url) => {
          if (!cancelled) setThumbnailUrl(url || null);
        })
        .catch(() => {
          if (!cancelled) setThumbnailUrl(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [onReadThumbnail, project.id, project.thumbnailPath]);

  return (
    <article className={`library-card ${active ? "is-active" : ""}`}>
      <div className="library-card-preview" aria-hidden="true">
        {thumbnailUrl ? (
          <img className="library-card-preview-image" src={thumbnailUrl} alt="" onError={() => setThumbnailUrl(null)} />
        ) : (
          <div className="library-card-preview-placeholder"><strong>{project.name?.slice(0, 1) || "包"}</strong></div>
        )}
        <span className="library-card-preview-meta">{project.printCount || 0}/6 印刷面</span>
      </div>
      <div className="library-card-body">
        <div className="library-card-title">
          <h3>{project.name || "未命名包装"}</h3>
          {active && <span>当前</span>}
        </div>
        <p>{dimensions.length || 0} × {dimensions.width || 0} × {dimensions.height || 0} mm</p>
        <p>{trashed ? `删除于 ${formatDate(project.trashedAt)}` : `保存于 ${formatDate(project.lastSavedAt || project.updatedAt)}`}</p>
        <div className="library-card-actions">
          {trashed ? (
            <>
              <button type="button" disabled={busy} onClick={() => onRestore(project.id)}>恢复</button>
              <button className="danger-action" type="button" disabled={busy} onClick={() => onDeleteForever(project.id)}>永久删除</button>
            </>
          ) : (
            <>
              <button className="primary-action" type="button" disabled={busy} onClick={() => onOpen(project.id)}>打开</button>
              <button type="button" disabled={busy} onClick={() => onHistory(project.id)}>历史</button>
              <button type="button" disabled={busy} onClick={() => onDuplicate(project.id)}>复制</button>
              <button type="button" disabled={busy} onClick={() => onRequestRename(project)}>重命名</button>
              <button className="danger-action" type="button" disabled={busy} onClick={() => onTrash(project.id)}>删除</button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProjectLibraryView({ available, projects, trash, activeProjectId, busy, error, onBack, onRefresh, onReadThumbnail, onOpen, onHistory, onDuplicate, onRename, onTrash, onRestore, onDeleteForever }) {
  const [tab, setTab] = useState("projects");
  const [query, setQuery] = useState("");
  const [renameTarget, setRenameTarget] = useState(null);
  const records = tab === "trash" ? trash : projects;
  const visibleRecords = useMemo(() => records.filter((project) => (project.name || "").toLowerCase().includes(query.trim().toLowerCase())), [records, query]);

  return (
    <section className="library-workspace">
      <header className="library-heading">
        <div>
          <span>PROJECT CENTER</span>
          <h2>项目中心</h2>
          <p>保存在软件内部的包装项目，可随时继续编辑或恢复历史版本。</p>
        </div>
        <div className="library-heading-actions">
          <button type="button" onClick={onBack}>返回设计</button>
          <button type="button" disabled={!available || Boolean(busy)} onClick={onRefresh}>刷新</button>
        </div>
      </header>
      {!available ? (
        <div className="library-empty"><h3>项目库仅在桌面软件中可用</h3><p>请从汪汪队包装生成桌面应用打开此功能。</p></div>
      ) : (
        <>
          <div className="library-tools">
            <div className="library-tabs" role="tablist">
              <button className={tab === "projects" ? "is-active" : ""} type="button" onClick={() => setTab("projects")}>全部项目 <span>{projects.length}</span></button>
              <button className={tab === "trash" ? "is-active" : ""} type="button" onClick={() => setTab("trash")}>回收站 <span>{trash.length}</span></button>
            </div>
            <input aria-label="搜索项目" placeholder="搜索项目名称" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          {busy && <div className="library-status">{busy}...</div>}
          {error && <div className="library-status is-error">{error}</div>}
          {visibleRecords.length === 0 ? (
            <div className="library-empty"><h3>{query ? "没有匹配的项目" : tab === "trash" ? "回收站为空" : "还没有内部保存项目"}</h3><p>{tab === "projects" ? "返回设计界面，点击保存即可建立第一个项目。" : "删除的项目会在这里保留 30 天。"}</p></div>
          ) : (
            <div className="library-grid">
              {visibleRecords.map((project) => <ProjectCard key={project.id} project={project} busy={Boolean(busy)} trashed={tab === "trash"} active={project.id === activeProjectId} onReadThumbnail={onReadThumbnail} onOpen={onOpen} onHistory={onHistory} onDuplicate={onDuplicate} onRequestRename={setRenameTarget} onTrash={onTrash} onRestore={onRestore} onDeleteForever={onDeleteForever} />)}
            </div>
          )}
        </>
      )}
      <TextInputDialog
        open={Boolean(renameTarget)}
        title="重命名项目"
        label="项目名称"
        initialValue={renameTarget?.name || ""}
        confirmLabel="保存名称"
        onCancel={() => setRenameTarget(null)}
        onConfirm={(name) => {
          const target = renameTarget;
          setRenameTarget(null);
          if (target && name !== target.name) onRename(target.id, name);
        }}
      />
    </section>
  );
}
