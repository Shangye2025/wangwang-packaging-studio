import { GlassSelect } from "./GlassSelect.jsx";

export function ProjectInspector({
  projects,
  desktopApi,
  lastOutputFolder,
  desktopMessage,
  onDeleteProject,
  onOpenBox,
  onLoadSampleProject,
  onExportProjectFolder,
  onImportProjectFolder,
  onExportProjectFile,
  onImportProjectFile,
  onOpenOutputFolder,
  onLoadProject,
  autosave,
}) {
  return (
    <section className="inspector-card">
      <div className="card-heading">
        <span>PROJECT</span>
        <strong>项目管理</strong>
      </div>
      <div className="project-start">
        <strong>开始包装设计</strong>
        <p>先确认盒型尺寸，再载入六面印刷图；也可以直接打开示例熟悉完整流程。</p>
        <div className="button-grid two">
          <button className="primary-action" type="button" onClick={onOpenBox}>设置盒型</button>
          <button type="button" onClick={onLoadSampleProject}>载入示例包装</button>
        </div>
      </div>
      {desktopApi && (
        <>
          <div className="project-section-heading">
            <strong>项目文件</strong>
            <span>JSON 已内嵌贴图，可跨设备打开</span>
          </div>
          <div className="button-grid two">
            <button type="button" onClick={onExportProjectFolder}>导出项目文件夹</button>
            <button type="button" onClick={onImportProjectFolder}>打开项目文件夹</button>
          </div>
          <div className="button-grid two">
            <button type="button" onClick={onExportProjectFile}>导出项目 JSON</button>
            <button type="button" onClick={onImportProjectFile}>导入项目 JSON</button>
          </div>
          {lastOutputFolder && (
            <button type="button" onClick={() => onOpenOutputFolder(lastOutputFolder)}>打开输出文件夹</button>
          )}
          {desktopMessage && <p className="desktop-message">{desktopMessage}</p>}
        </>
      )}
      {autosave?.available && (
        <div className="autosave-section">
          <div className="project-section-heading">
            <strong>自动保存</strong>
            <span>{autosave.statusText}</span>
          </div>
          <div className="autosave-controls">
            <label className="toggle-row">
              <input type="checkbox" checked={autosave.settings.enabled} onChange={(event) => autosave.setEnabled(event.target.checked)} />
              <span>启用自动保存</span>
            </label>
            <label className="select-label">
              保存间隔
              <GlassSelect
                ariaLabel="自动保存间隔"
                value={autosave.settings.intervalMinutes}
                disabled={!autosave.settings.enabled}
                options={autosave.intervals.map((minutes) => ({ value: minutes, label: `${minutes} 分钟` }))}
                onChange={autosave.setIntervalMinutes}
              />
            </label>
          </div>
        </div>
      )}
      <div className="project-section-heading">
        <strong>最近项目</strong>
        <span>{projects.length > 0 ? `${projects.length} 个项目` : "尚无记录"}</span>
      </div>
      <div className="project-list">
        {projects.length === 0 ? (
          <p className="empty-state">首次保存后，项目会出现在这里。</p>
        ) : projects.slice(0, 6).map((project) => (
          <div className="project-row" key={project.id}>
            <button className="project-item" type="button" onClick={() => onLoadProject(project)}>
              <strong>{project.name}</strong>
              <small>{project.updatedAt}</small>
            </button>
            <button className="project-delete" type="button" onClick={() => onDeleteProject(project.id)} aria-label={`删除项目 ${project.name}`}>删除</button>
          </div>
        ))}
      </div>
    </section>
  );
}
