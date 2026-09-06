import { lazy, Suspense } from "react";

const BoxPreview = lazy(() => import("./BoxPreview.jsx").then((module) => ({ default: module.BoxPreview })));

export function StagePanel({
  projectName,
  boxType,
  dimensions,
  textures,
  craftLayers,
  renderSettings,
  exportBackground,
  activeLayerMode,
  selectedFaceLabel,
  onPreviewReady,
  onResetView,
  onSwitchPrint,
  onSwitchCraft,
  focusPreview,
  onToggleFocusPreview,
}) {
  return (
    <section className="stage-panel">
      <header className="stage-header">
        <div>
          <span>3D PREVIEW</span>
          <h2>{projectName || "未命名包装"}</h2>
        </div>
        <div className="stage-actions">
          <button type="button" aria-label={focusPreview ? "退出专注预览" : "专注预览"} onClick={onToggleFocusPreview}>{focusPreview ? "退出专注" : "专注预览"}</button>
          <button type="button" onClick={onResetView}>重置视角</button>
          <button type="button" onClick={onSwitchPrint}>编辑印刷图</button>
          <button type="button" onClick={onSwitchCraft}>编辑工艺</button>
        </div>
      </header>
      <Suspense fallback={<div className="preview-boot" role="status">正在加载 3D 预览</div>}>
        <BoxPreview
          boxType={boxType}
          dimensions={dimensions}
          textures={textures}
          craftLayers={craftLayers}
          settings={renderSettings}
          transparentPreview={exportBackground === "transparent"}
          onReady={onPreviewReady}
        />
      </Suspense>
      <footer className="stage-footer">
        <span>当前图层：{activeLayerMode === "craft" ? "工艺层" : "印刷层"}</span>
        <div className="mode-tabs">
          <button
            className={activeLayerMode === "print" ? "active" : ""}
            type="button"
            onClick={onSwitchPrint}
          >
            印刷层
          </button>
          <button
            className={activeLayerMode === "craft" ? "active" : ""}
            type="button"
            onClick={onSwitchCraft}
          >
            工艺层
          </button>
        </div>
        <span>选中：{selectedFaceLabel}</span>
      </footer>
    </section>
  );
}
