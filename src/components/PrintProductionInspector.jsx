import { NumericDraftInput } from "./NumericDraftInput.jsx";
import { InspectorSection } from "./InspectorSection.jsx";
import { pressMarginWarnings } from "../domain/press-margins.js";

const faceLabels = { top: "顶面", front: "正面", right: "右侧", left: "左侧", back: "背面", bottom: "底面" };

export function PrintProductionInspector({ settings, result, templateId, boardThickness, onSettingsChange, onApplyPreset }) {
  const warnings = pressMarginWarnings(templateId, boardThickness, settings);
  const suggestBleed = warnings.some(issue => issue.id === "thick-board-bleed");
  return (
    <InspectorSection id="print-production" title="印刷参数" summary={`${settings.bleedMm} mm 出血${suggestBleed ? " · 建议 5 mm" : ""}`} defaultOpen={false}>
      <div className="dimension-presets" aria-label="尺寸预设">
        <button type="button" onClick={() => onApplyPreset("gift-small")}>小礼盒</button>
        <button type="button" onClick={() => onApplyPreset("mailer-medium")}>中号飞机盒</button>
        <button type="button" onClick={() => onApplyPreset("retail-large")}>大号彩盒</button>
      </div>
      <div className="unit-control" role="group" aria-label="尺寸单位">
        <button className={settings.unit === "mm" ? "active" : ""} type="button" onClick={() => onSettingsChange({ unit: "mm" })}>mm</button>
        <button className={settings.unit === "in" ? "active" : ""} type="button" onClick={() => onSettingsChange({ unit: "in" })}>inch</button>
      </div>
      <label className="toggle-row"><input type="checkbox" checked={settings.lockRatio} onChange={(event) => onSettingsChange({ lockRatio: event.target.checked })} /><span>锁定长宽高比例</span></label>
      {templateId === "rsc-0201" && <label className="select-label">
        印厂交付分辨率
        <select aria-label="印厂交付分辨率" value={result.pressDpi} onChange={event => onSettingsChange({pressDpi: Number(event.target.value)})}>
          <option value={300}>300 DPI（标准）</option>
          <option value={200}>200 DPI（大幅瓦楞外箱）</option>
        </select>
      </label>}
      <div className="production-number-grid">
        <label>出血<NumericDraftInput aria-label="出血" min={3} max={20} step="0.5" value={settings.bleedMm} onCommit={(value) => onSettingsChange({ bleedMm: value })} /><small>mm</small></label>
        <label>安全区<NumericDraftInput aria-label="安全区" min={0.5} max={30} step="0.5" value={settings.safeMm} onCommit={(value) => onSettingsChange({ safeMm: value })} /><small>mm</small></label>
      </div>
      {warnings.map(issue => <p className="hint-note warning-note" key={issue.id}>{issue.message}</p>)}
      {suggestBleed && <button type="button" onClick={() => onSettingsChange({bleedMm:5})}>采用 5 mm 出血</button>}
      {warnings.some(issue => issue.id === "no-safe-margin" || issue.id === "narrow-safe-margin") &&
        <button type="button" onClick={() => onSettingsChange({safeMm:5})}>采用 5 mm 安全区</button>}
      <div className="dpi-list">
        {Object.entries(result.faces).map(([faceId, face]) => <span className={`dpi-${face.state}`} key={faceId}>{faceLabels[faceId]}：{face.dpi ? `${face.dpi} DPI` : face.state === "missing" ? "未上传" : "像素未知"}</span>)}
      </div>
      <p className="hint-note warning-note">印厂交付按 ISO Coated v2 300% 分色。当前栅格输出为 {result.pressDpi} DPI，原图有效分辨率按实际印刷尺寸检查。{result.pressDpi === 200 && "请与承印方确认大幅外箱的制版精度。"}</p>
    </InspectorSection>
  );
}
