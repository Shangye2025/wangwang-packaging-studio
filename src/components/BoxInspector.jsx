import { useEffect, useState } from "react";
import { GlassSelect } from "./GlassSelect.jsx";
import { PrintProductionInspector } from "./PrintProductionInspector.jsx";
import { convertUnit } from "../domain/print-preflight.js";

const dimensionFields = [
  ["length", "长"],
  ["width", "宽"],
  ["height", "高"],
];

export function BoxInspector({
  boxType,
  boxTypes,
  dimensions,
  renderSettings,
  onBoxTypeChange,
  onDimensionChange,
  onRenderSettingChange,
  printSettings,
  printResult,
  onPrintSettingsChange,
  onApplyDimensionPreset,
}) {
  const selectedBoxType = boxTypes.find((type) => type.id === boxType);
  const [draftDimensions, setDraftDimensions] = useState(() => Object.fromEntries(dimensionFields.map(([key]) => [key, String(dimensions[key])])));

  useEffect(() => {
    setDraftDimensions(Object.fromEntries(dimensionFields.map(([key]) => [key, String(printSettings.unit === "in" ? convertUnit(dimensions[key], "mm", "in") : dimensions[key])])));
  }, [dimensions.length, dimensions.width, dimensions.height, printSettings.unit]);

  function commitDimension(key, rawValue = draftDimensions[key]) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraftDimensions((current) => ({ ...current, [key]: String(dimensions[key]) }));
      return;
    }
    const millimeters = printSettings.unit === "in" ? convertUnit(parsed, "in", "mm") : parsed;
    onDimensionChange(key, String(Math.round(millimeters)));
  }

  return (
    <section className="inspector-card">
      <div className="card-heading">
        <span>BOX</span>
        <strong>盒型与画面</strong>
      </div>
      <label className="select-label">
        盒型
        <GlassSelect
          ariaLabel="盒型"
          value={boxType}
          options={boxTypes.map((type) => ({ value: type.id, label: type.label, description: type.description }))}
          onChange={onBoxTypeChange}
        />
      </label>
      <div className="status-note">
        {selectedBoxType?.description}
      </div>
      <div className="dimension-grid">
        {dimensionFields.map(([key, label]) => (
          <label key={key}>
            <span>{label}</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={draftDimensions[key]}
              aria-label={`${label}度`}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setDraftDimensions((current) => ({ ...current, [key]: event.target.value.replace(/[^0-9]/g, "") }))}
              onBlur={(event) => commitDimension(key, event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur();
                }
                if (event.key === "Escape") {
                  setDraftDimensions((current) => ({ ...current, [key]: String(dimensions[key]) }));
                  event.currentTarget.blur();
                }
              }}
            />
            <small>{printSettings.unit}</small>
          </label>
        ))}
      </div>
      <PrintProductionInspector settings={printSettings} result={printResult} onSettingsChange={onPrintSettingsChange} onApplyPreset={onApplyDimensionPreset} />
      <label className="select-label">
        纸张
        <GlassSelect
          ariaLabel="纸张"
          value={renderSettings.paper}
          options={[
            { value: "白卡纸 / SBS", label: "白卡纸 / SBS" },
            { value: "灰底白纸", label: "灰底白纸" },
            { value: "铜版纸", label: "铜版纸" },
          ]}
          onChange={(paper) => onRenderSettingChange({ paper })}
        />
      </label>
      <label className="select-label">
        膜面
        <GlassSelect
          ariaLabel="膜面"
          value={renderSettings.finish}
          options={[
            { value: "哑光膜", label: "哑光膜" },
            { value: "亮膜", label: "亮膜" },
            { value: "纸质还原", label: "纸质还原" },
          ]}
          onChange={(finish) => onRenderSettingChange({ finish })}
        />
      </label>
      <label className="range-label">
        阴影强度
        <input type="range" min="0" max="1" step="0.01" value={renderSettings.shadow} onChange={(event) => onRenderSettingChange({ shadow: Number(event.target.value) })} />
      </label>
      <label className="range-label">
        <span>曝光 <output>{Number(renderSettings.exposure).toFixed(2)}</output></span>
        <input type="range" min="0.35" max="1.2" step="0.01" value={renderSettings.exposure} onChange={(event) => onRenderSettingChange({ exposure: Number(event.target.value) })} />
      </label>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={Boolean(renderSettings.showGuides)}
          onChange={(event) => onRenderSettingChange({ showGuides: event.target.checked })}
        />
        <span>显示刀版 / 折线辅助</span>
      </label>
    </section>
  );
}
