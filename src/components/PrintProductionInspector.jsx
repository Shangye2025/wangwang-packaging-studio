import { NumericDraftInput } from "./NumericDraftInput.jsx";
import { InspectorSection } from "./InspectorSection.jsx";

const faceLabels = { top: "顶面", front: "正面", right: "右侧", left: "左侧", back: "背面", bottom: "底面" };

export function PrintProductionInspector({ settings, result, onSettingsChange, onApplyPreset }) {
  return (
    <InspectorSection id="print-production" title="印刷参数" summary={`${settings.bleedMm} mm 出血`} defaultOpen={false}>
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
      <div className="production-number-grid">
        <label>出血<NumericDraftInput aria-label="出血" min={0} max={20} step="0.5" value={settings.bleedMm} onCommit={(value) => onSettingsChange({ bleedMm: value })} /><small>mm</small></label>
        <label>安全区<NumericDraftInput aria-label="安全区" min={0} max={30} step="0.5" value={settings.safeMm} onCommit={(value) => onSettingsChange({ safeMm: value })} /><small>mm</small></label>
      </div>
      <div className="dpi-list">
        {Object.entries(result.faces).map(([faceId, face]) => <span className={`dpi-${face.state}`} key={faceId}>{faceLabels[faceId]}：{face.dpi ? `${face.dpi} DPI` : face.state === "missing" ? "未上传" : "像素未知"}</span>)}
      </div>
      <p className="hint-note warning-note">当前为 RGB 屏幕预览，不执行 CMYK 或 ICC 转换。上传图中的字体已栅格化，软件无法检查字体授权；透明与叠印效果也需在印前软件中复核。正式印刷前请向印厂索取色彩配置并核对刀版。</p>
    </InspectorSection>
  );
}
