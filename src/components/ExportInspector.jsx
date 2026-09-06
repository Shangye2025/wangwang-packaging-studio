import { GlassSelect } from "./GlassSelect.jsx";
import { InspectorSection } from "./InspectorSection.jsx";

export function ExportInspector({
  exportSize,
  customExportSize,
  exportBackground,
  exportSizeLabel,
  selectedBoxTypeLabel,
  dimensions,
  loadedCount,
  craftCount,
  desktopApi,
  lastOutputFolder,
  desktopMessage,
  exportBusy,
  onExportSizeChange,
  onCustomExportSizeChange,
  onExportBackgroundChange,
  onExportPng,
  onExportMultiViewPng,
  onExportDeliveryZip,
  onExportAiPromptPack,
  onExportGlb,
  onExportDielineSvg,
  onOpenOutputFolder,
  preflight,
  exportReceipt,
  onNavigateToIssue,
}) {
  const busy = Boolean(exportBusy);

  return (
    <section className="inspector-card">
      <div className="card-heading">
        <span>EXPORT</span>
        <strong>导出设置</strong>
      </div>
      <InspectorSection id="export-check" title="导出检查" summary={loadedCount === 6 ? "印刷面完整" : `缺少 ${6 - loadedCount} 面`}>
        <div className="preflight-list">
          {preflight.errors.map((item) => <button className="preflight-item error" type="button" key={item.id} onClick={() => onNavigateToIssue(item.step)}><strong>必须修复</strong><span>{item.message}</span></button>)}
          {preflight.warnings.map((item) => <button className="preflight-item warning" type="button" key={item.id} onClick={() => onNavigateToIssue(item.step)}><strong>可继续导出</strong><span>{item.message}</span></button>)}
          {preflight.errors.length === 0 && preflight.warnings.length === 0 && <p className="preflight-ready">已通过当前导出检查</p>}
        </div>
        <div className="delivery-checklist">
          <strong>当前交付内容</strong>
          <span>盒型：{selectedBoxTypeLabel}</span>
          <span>尺寸：{dimensions.length} x {dimensions.width} x {dimensions.height} mm</span>
          <span>印刷面：{loadedCount}/6</span>
          <span>工艺 mask：{craftCount}/6</span>
          <span>PNG：{exportSizeLabel} / {exportBackground === "transparent" ? "透明背景" : "摄影棚背景"}</span>
        </div>
      </InspectorSection>
      <label className="select-label">
        PNG 尺寸
        <GlassSelect ariaLabel="PNG 尺寸" value={exportSize} onChange={onExportSizeChange} options={[
          { value: "current", label: "当前画布" },
          { value: "medium", label: "1800 x 1350" },
          { value: "large", label: "超清 3600 x 2700" },
          { value: "custom", label: "自定义尺寸" },
        ]} />
      </label>
      {exportSize === "custom" && (
        <div className="dimension-grid two-cols">
          <label>
            <span>宽</span>
            <input type="number" value={customExportSize.width} onChange={(event) => onCustomExportSizeChange("width", event.target.value)} />
            <small>px</small>
          </label>
          <label>
            <span>高</span>
            <input type="number" value={customExportSize.height} onChange={(event) => onCustomExportSizeChange("height", event.target.value)} />
            <small>px</small>
          </label>
        </div>
      )}
      <label className="select-label">
        PNG 背景
        <GlassSelect ariaLabel="PNG 背景" value={exportBackground} onChange={onExportBackgroundChange} options={[
          { value: "studio", label: "摄影棚背景" },
          { value: "transparent", label: "透明背景" },
        ]} />
      </label>
      <button className="primary-action full" type="button" disabled={busy} onClick={onExportPng}>
        {exportBusy === "导出 PNG" ? "导出中..." : "导出 PNG"}
      </button>
      <button type="button" disabled={busy} onClick={onExportMultiViewPng}>批量导出多视角 PNG</button>
      <button type="button" disabled={busy} onClick={onExportDeliveryZip}>导出客户交付包 ZIP</button>
      <button type="button" disabled={busy} onClick={onExportAiPromptPack}>导出 AI 方案提示词</button>
      <button type="button" disabled={busy} onClick={onExportGlb}>导出 3D 模型 GLB</button>
      <button type="button" disabled={busy} onClick={onExportDielineSvg}>导出刀版平面 SVG</button>
      {desktopApi && lastOutputFolder && (
        <button type="button" onClick={() => onOpenOutputFolder(lastOutputFolder)}>打开输出文件夹</button>
      )}
      {exportReceipt && (
        <div className="export-receipt" role="status">
          <strong>导出完成</strong>
          <span>{exportReceipt.type}</span>
          <span title={exportReceipt.fileName}>{exportReceipt.fileName}</span>
          <span>{exportReceipt.sizeLabel} · {exportReceipt.durationLabel}</span>
        </div>
      )}
      <div className="status-note">当前 GLB 与刀版 SVG 用于设计预览和沟通，不等同于印厂生产文件。正式印刷前请由印前人员核对刀线、出血与色彩配置。</div>
      {desktopMessage && <p className="desktop-message">{desktopMessage}</p>}
    </section>
  );
}
