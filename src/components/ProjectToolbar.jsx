import { useState } from "react";

export function ProjectToolbar({
  projectName,
  exportBusy,
  exportMenuOpen,
  onProjectNameChange,
  onCreateProject,
  onSaveProject,
  onSaveProjectAs,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onLoadSampleProject,
  onOpenProjectLibrary,
  onOpenVersionHistory,
  onOpenHelp,
  onToggleExportMenu,
  onExportPng,
  onExportMultiViewPng,
  onExportDeliveryZip,
  onExportGlb,
  onExportAiPromptPack,
}) {
  const busy = Boolean(exportBusy);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  return (
    <header className="top-bar">
      <label className="project-name-field">
        <span>项目</span>
        <input aria-label="项目名称" value={projectName} onChange={(event) => onProjectNameChange(event.target.value)} />
      </label>
      <div className="top-actions">
        <button type="button" onClick={onOpenProjectLibrary}>项目中心</button>
        <button type="button" onClick={onOpenVersionHistory}>历史记录</button>
        <button type="button" onClick={onCreateProject}>新建</button>
        <button type="button" onClick={onSaveProject}>保存</button>
        <button className="history-action" type="button" aria-label="撤销" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={onUndo}>↶</button>
        <button className="history-action" type="button" aria-label="重做" title="重做 Ctrl+Shift+Z" disabled={!canRedo} onClick={onRedo}>↷</button>
        <div className="more-menu">
          <button type="button" aria-label="更多项目操作" aria-expanded={moreMenuOpen} onClick={() => setMoreMenuOpen((open) => !open)}>⋯</button>
          {moreMenuOpen && (
            <div className="more-menu-list">
              <button type="button" onClick={() => { setMoreMenuOpen(false); onSaveProjectAs(); }}>另存项目</button>
              <button type="button" onClick={() => { setMoreMenuOpen(false); onLoadSampleProject(); }}>载入示例包装</button>
              <button type="button" onClick={() => { setMoreMenuOpen(false); onOpenHelp(); }}>帮助与快捷键</button>
            </div>
          )}
        </div>
        <div className="export-menu">
          <button className="primary-action" type="button" disabled={busy} onClick={onToggleExportMenu}>
            {exportBusy ? `${exportBusy}中` : "导出 ▾"}
          </button>
          {exportMenuOpen && (
            <div className="export-menu-list">
              <button type="button" disabled={busy} onClick={onExportPng}>导出 PNG</button>
              <button type="button" disabled={busy} onClick={onExportMultiViewPng}>多视角 PNG</button>
              <button type="button" disabled={busy} onClick={onExportDeliveryZip}>客户交付包 ZIP</button>
              <button type="button" disabled={busy} onClick={onExportGlb}>导出 GLB</button>
              <button type="button" disabled={busy} onClick={onExportAiPromptPack}>AI 提示词</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
