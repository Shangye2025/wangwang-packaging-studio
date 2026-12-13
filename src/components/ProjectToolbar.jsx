import { useEffect, useRef, useState } from "react";
import { getThemeById, THEMES } from "../domain/themes.js";
import { describeExportColor, normalizeExportColorSettings } from "../utils/color-profile.js";

export function ProjectToolbar({
  projectName,
  themeId = "obsidian",
  onChangeTheme,
  exportColor,
  exportBusy,
  exportMenuOpen,
  onProjectNameChange,
  onCreateProject,
  onOpenProjectFile,
  openingFile,
  onSaveProject,
  onSaveProjectAs,
  onSavePortable,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onLoadSampleProject,
  onOpenProjectLibrary,
  onOpenVersionHistory,
  onOpenHelp,
  onToggleExportMenu,
  onCloseExportMenu,
  onExportPng,
  onExportCmykTiff3d,
  onExportMultiViewPng,
  onExportDeliveryZip,
  onExportPressZip,
  onExportEditable,
  onExportOutlined,
  onExportGlb,
  onExportDielinePdf,
  onExportDielineTiff,
  onExportDielineSvg,
  onExportDielinePng,
  onExportDielineDxf,
  onExportAiPromptPack,
}) {
  const busy = Boolean(exportBusy);
  const colorCfg = normalizeExportColorSettings(exportColor);
  const isCmyk = colorCfg.mode === "cmyk";
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const moreMenuRef = useRef(null);
  const themeMenuRef = useRef(null);
  const exportMenuRef = useRef(null);
  const activeTheme = getThemeById(themeId);
  const darkThemes = THEMES.filter((theme) => theme.mode === "dark");
  const lightThemes = THEMES.filter((theme) => theme.mode === "light");

  useEffect(() => {
    if (!moreMenuOpen && !exportMenuOpen && !themeMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(event.target)) {
        setMoreMenuOpen(false);
      }
      if (themeMenuOpen && themeMenuRef.current && !themeMenuRef.current.contains(event.target)) {
        setThemeMenuOpen(false);
      }
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(event.target)) {
        onCloseExportMenu?.();
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("focusin", handlePointerDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("focusin", handlePointerDown);
    };
  }, [moreMenuOpen, exportMenuOpen, themeMenuOpen, onCloseExportMenu]);

  function navigateMenu(event) {
    const menu = themeMenuOpen ? themeMenuRef.current : moreMenuOpen ? moreMenuRef.current : exportMenuOpen ? exportMenuRef.current : null;
    if (!menu?.contains(event.target)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      menu.firstElementChild.focus();
      setThemeMenuOpen(false);
      setMoreMenuOpen(false);
      onCloseExportMenu?.();
      return;
    }
    const items = Array.from(menu.querySelectorAll(":scope > div button:not(:disabled)"));
    if (!items.length) return;
    const index = items.indexOf(event.target);
    let next;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % items.length; break;
      case "ArrowUp": next = index <= 0 ? items.length - 1 : index - 1; break;
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    items[next].focus();
  }

  const renderThemeItem = (theme) => {
    const selected = theme.id === activeTheme.id;
    return (
      <button
        key={theme.id}
        type="button"
        role="menuitemradio"
        aria-checked={selected}
        className={`theme-option ${selected ? "is-active" : ""}`}
        onClick={() => {
          onChangeTheme?.(theme.id);
          setThemeMenuOpen(false);
          themeMenuRef.current?.firstElementChild.focus();
        }}
      >
        <span className="theme-swatches" aria-hidden="true">
          {theme.swatches.map((hex, index) => (
            <i key={index} style={{ backgroundColor: hex }} />
          ))}
        </span>
        <span className="theme-option-copy">
          <strong>{theme.name}</strong>
          <small>{theme.subtitle}</small>
        </span>
        {selected && <span className="theme-option-check" aria-hidden="true">✓</span>}
      </button>
    );
  };

  return (
    <header className="top-bar">
      <label className="project-name-field">
        <span>项目</span>
        <input aria-label="项目名称" value={projectName} onChange={(event) => onProjectNameChange(event.target.value)} />
      </label>
      <div className="top-actions" onKeyDown={navigateMenu}>
        <button type="button" onClick={onOpenProjectLibrary}>项目中心</button>
        <button type="button" onClick={onOpenVersionHistory}>历史记录</button>
        <button type="button" onClick={onCreateProject}>新建</button>
        <button type="button" disabled={busy || openingFile} onClick={onOpenProjectFile}
          aria-keyshortcuts="Control+O Meta+O" title="打开可编辑源文件 ZIP 或项目 JSON（Ctrl+O）">{openingFile ? "打开中…" : "打开"}</button>
        <button type="button" onClick={onSaveProject} title="保存当前项目（Ctrl+S）">保存</button>
        <button className="history-action" type="button" aria-label="撤销" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={onUndo}>↶</button>
        <button className="history-action" type="button" aria-label="重做" title="重做 Ctrl+Y / Ctrl+Shift+Z" disabled={!canRedo} onClick={onRedo}>↷</button>

        <div className="theme-menu" ref={themeMenuRef}>
          <button
            type="button"
            className={`theme-trigger ${themeMenuOpen ? "is-open" : ""}`}
            aria-label="切换界面主题"
            aria-haspopup="menu"
            aria-expanded={themeMenuOpen}
            title={`当前主题：${activeTheme.name}（点击切换）`}
            onClick={() => {
              setMoreMenuOpen(false);
              onCloseExportMenu?.();
              setThemeMenuOpen((open) => !open);
            }}
          >
            <span className="theme-trigger-dot" style={{ background: `linear-gradient(135deg, ${activeTheme.swatches[0]} 45%, ${activeTheme.swatches[2]} 55%)` }} aria-hidden="true" />
            <span>主题</span>
          </button>
          {themeMenuOpen && (
            <div className="theme-menu-list" role="menu" aria-label="界面主题列表">
              <div className="theme-menu-header">
                <strong>界面主题</strong>
                <span>当前：{activeTheme.name}</span>
              </div>
              <div className="theme-group-label">深色摄影棚</div>
              <div className="theme-option-grid">
                {darkThemes.map(renderThemeItem)}
              </div>
              <div className="theme-group-label">浅色设计室</div>
              <div className="theme-option-grid">
                {lightThemes.map(renderThemeItem)}
              </div>
            </div>
          )}
        </div>

        <div className="more-menu" ref={moreMenuRef}>
          <button
            type="button"
            aria-label="更多项目操作"
            aria-expanded={moreMenuOpen}
            onClick={() => {
              setThemeMenuOpen(false);
              onCloseExportMenu?.();
              setMoreMenuOpen((open) => !open);
            }}
          >⋯</button>
          {moreMenuOpen && (
            <div className="more-menu-list">
              <button type="button" title="另存项目（Ctrl+Shift+S）" aria-keyshortcuts="Control+Shift+S Meta+Shift+S" onClick={() => { setMoreMenuOpen(false); onSaveProjectAs(); }}>另存项目</button>
              {onSavePortable && <button type="button" disabled={busy || openingFile} title="把原始贴图和编辑状态保存在单个 JSON 文件中" onClick={() => { setMoreMenuOpen(false); onSavePortable(); }}>保存便携工程</button>}
              <button type="button" onClick={() => { setMoreMenuOpen(false); onLoadSampleProject(); }}>载入示例包装</button>
              <button type="button" onClick={() => { setMoreMenuOpen(false); onOpenHelp(); }}>帮助与快捷键</button>
            </div>
          )}
        </div>
        <div className="export-menu" ref={exportMenuRef}>
          <button
            className="primary-action"
            type="button"
            disabled={busy}
            aria-expanded={exportMenuOpen}
            onClick={() => {
              setMoreMenuOpen(false);
              setThemeMenuOpen(false);
              onToggleExportMenu();
            }}
          >
            {exportBusy ? `${exportBusy}中` : "导出 ▾"}
          </button>
          {exportMenuOpen && (
            <div className="export-menu-list">
              <div className="export-menu-color-tag">
                色彩：{describeExportColor(colorCfg)}
              </div>
              <button type="button" disabled={busy} onClick={onExportPressZip}>商业印刷交付包 ZIP（四色稿、裁切标记、刀模）</button>
              <button type="button" disabled={busy} onClick={onExportEditable}>可编辑源文件 ZIP</button>
              <button type="button" disabled={busy} onClick={onExportOutlined}>转曲印刷版 ZIP</button>
              <button type="button" disabled={busy} onClick={onExportPng}>
                {isCmyk && colorCfg.applyCmykTo3d ? "导出 3D 软打样 PNG（RGB）" : "导出 3D PNG（全 RGB）"}
              </button>
              {isCmyk && <button type="button" disabled={busy} onClick={onExportCmykTiff3d}>导出 3D 原生 CMYK TIFF</button>}
              <button type="button" disabled={busy} onClick={onExportMultiViewPng}>多视角 PNG</button>
              <button type="button" disabled={busy} onClick={onExportGlb}>导出 GLB</button>
              <hr className="menu-divider" />
              <button type="button" disabled={busy} onClick={onExportDielinePdf}>
                2D 印刷净稿 PDF（CMYK，无刀线）
              </button>
              <button type="button" disabled={busy} onClick={onExportDielineTiff}>2D 原生 CMYK 印刷净稿 TIFF（.tif）</button>
              <button type="button" disabled={busy} onClick={onExportDielineSvg}>
                {isCmyk ? "2D 刀模 SVG（CMYK 软打样）" : "2D 印刷刀模 SVG（全 RGB）"}
              </button>
              <button type="button" disabled={busy} onClick={onExportDielinePng}>
                {isCmyk ? "2D 刀模 PNG（CMYK 软打样·RGB）" : "2D 印刷刀模 PNG（全 RGB）"}
              </button>
              <button type="button" disabled={busy} onClick={onExportDielineDxf}>CAD 刀模 DXF（纯刀线）</button>
              <hr className="menu-divider" />
              <button type="button" disabled={busy} onClick={onExportDeliveryZip}>客户交付包 ZIP（全套）</button>
              <button type="button" disabled={busy} onClick={onExportAiPromptPack}>AI 提示词</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
