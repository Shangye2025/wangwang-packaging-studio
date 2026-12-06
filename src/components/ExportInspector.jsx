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
  dielineOptions,
  onChangeDielineOptions,
  onOpen2dDielinePreview,
  onExportSizeChange,
  onCustomExportSizeChange,
  onExportBackgroundChange,
  onExportPng,
  onExportMultiViewPng,
  onExportDeliveryZip,
  onExportAiPromptPack,
  onExportGlb,
  onExportDielinePdf,
  onExportDielineSvg,
  onExportDielinePng,
  onExportDielineDxf,
  onOpenOutputFolder,
  preflight,
  exportReceipt,
  onNavigateToIssue,
}) {
  const busy = Boolean(exportBusy);
  const toggleDieline = (key) => onChangeDielineOptions({ ...dielineOptions, [key]: !dielineOptions[key] });

  return (
    <section className="inspector-card">
      <div className="card-heading">
        <span>EXPORT · 3D &amp; 2D PRINT</span>
        <strong>导出 3D 参考图与 2D 印刷刀模</strong>
      </div>

      <div className="export-group">
        <div className="export-group-head">
          <strong>2D 印刷刀模（带贴图）</strong>
          <button type="button" className="mini-link-btn" onClick={onOpen2dDielinePreview}>预览 2D</button>
        </div>
        <div className="export-dieline-options">
          <label><input type="checkbox" checked={dielineOptions.includeArtwork} onChange={() => toggleDieline("includeArtwork")} /><span>含贴图</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeFlaps} onChange={() => toggleDieline("includeFlaps")} /><span>折耳/糊口</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeGuides} onChange={() => toggleDieline("includeGuides")} /><span>出血线</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeDimensions} onChange={() => toggleDieline("includeDimensions")} /><span>尺寸标注</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeCraftOverlay} onChange={() => toggleDieline("includeCraftOverlay")} /><span>工艺专色</span></label>
        </div>
        <button className="primary-action full" type="button" disabled={busy} onClick={onExportDielinePdf}>
          {exportBusy === "导出 1:1 印刷刀模 PDF" ? "生成中..." : "导出 1:1 印刷刀模 PDF（带图）"}
        </button>
        <div className="button-grid two">
          <button type="button" disabled={busy} onClick={onExportDielineSvg}>带图刀模 SVG</button>
          <button type="button" disabled={busy} onClick={onExportDielinePng}>带图刀模 PNG</button>
        </div>
        <button className="full" type="button" disabled={busy} onClick={onExportDielineDxf}>导出 CAD 刀模 DXF（纯刀线）</button>
      </div>

      <div className="export-group">
        <div className="export-group-head">
          <strong>3D 参考图与模型</strong>
          <span>{exportSizeLabel}</span>
        </div>
        <div className="button-grid two">
          <label className="select-label compact-select">
            PNG 尺寸
            <GlassSelect ariaLabel="PNG 尺寸" value={exportSize} onChange={onExportSizeChange} options={[
              { value: "current", label: "当前画布" },
              { value: "medium", label: "1800 x 1350" },
              { value: "large", label: "超清 3600 x 2700" },
              { value: "custom", label: "自定义尺寸" },
            ]} />
          </label>
          <label className="select-label compact-select">
            PNG 背景
            <GlassSelect ariaLabel="PNG 背景" value={exportBackground} onChange={onExportBackgroundChange} options={[
              { value: "studio", label: "摄影棚背景" },
              { value: "transparent", label: "透明背景" },
            ]} />
          </label>
        </div>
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
        <button className="primary-action full" type="button" disabled={busy} onClick={onExportPng}>
          {exportBusy === "导出 PNG" ? "导出中..." : "导出 3D 参考图 PNG"}
        </button>
        <div className="button-grid two">
          <button type="button" disabled={busy} onClick={onExportMultiViewPng}>多视角 3D 图</button>
          <button type="button" disabled={busy} onClick={onExportGlb}>导出 3D GLB</button>
        </div>
      </div>

      <div className="export-group">
        <div className="export-group-head">
          <strong>整包交付与检查</strong>
          <span>3D + 2D 全套</span>
        </div>
        <button className="full" type="button" disabled={busy} onClick={onExportDeliveryZip}>导出完整交付包 ZIP（含 3D + 2D）</button>
        <button className="full" type="button" disabled={busy} onClick={onExportAiPromptPack}>导出 AI 方案提示词</button>
        {desktopApi && lastOutputFolder && (
          <button className="full" type="button" onClick={() => onOpenOutputFolder(lastOutputFolder)}>打开输出文件夹</button>
        )}
      </div>

      <InspectorSection id="export-check" title="导出检查与清单" summary={loadedCount === 6 ? "印刷面完整" : `缺少 ${6 - loadedCount} 面`} defaultOpen={false}>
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
          <span>3D PNG：{exportSizeLabel} / {exportBackground === "transparent" ? "透明背景" : "摄影棚背景"}</span>
        </div>
      </InspectorSection>

      {exportReceipt && (
        <div className="export-receipt" role="status">
          <strong>导出完成</strong>
          <span>{exportReceipt.type}</span>
          <span title={exportReceipt.fileName}>{exportReceipt.fileName}</span>
          <span>{exportReceipt.sizeLabel} · {exportReceipt.durationLabel}</span>
        </div>
      )}
      <div className="status-note">蓝实线为割线（CUT），红虚线为折线（FOLD），绿线为出血线（BLEED）；PDF/SVG 按 1:1 毫米尺寸输出并自动延展出血，大货印刷前请由印厂复核公差。</div>
      {desktopMessage && <p className="desktop-message">{desktopMessage}</p>}
    </section>
  );
}
