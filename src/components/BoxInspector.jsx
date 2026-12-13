import { NumericDraftInput } from "./NumericDraftInput.jsx";
import { SegmentedControl } from "./SegmentedControl.jsx";
import { GlassSelect } from "./GlassSelect.jsx";
import { PrintProductionInspector } from "./PrintProductionInspector.jsx";
import { convertUnit } from "../domain/print-preflight.js";
import { maximumBoard } from "../domain/physical-limits.js";
import {tuckDepth,tuckLimit,tuckTemplates} from "../domain/tuck-profile.js";
import { computeDimensionTriple, DIELINE_TEMPLATES, getDielineTemplate } from "../domain/dieline-engine.js";

const dimensionFields = [
  ["length", "长"],
  ["width", "宽"],
  ["height", "高"],
];

export function BoxInspector({
  boxType,
  boxTypes,
  dielineTemplate,
  onSelectDielineTemplate,
  dimensions,
  dimMode = "mfg",
  onChangeDimMode,
  boardThickness = 1.5,
  onChangeBoardThickness,
  renderSettings,
  onBoxTypeChange,
  onDimensionChange,
  onRenderSettingChange,
  printSettings,
  printResult,
  onPrintSettingsChange,
  onApplyDimensionPreset,
}) {
  const selectedTemplate = getDielineTemplate(dielineTemplate);
  const triple = computeDimensionTriple({ dimensions, dimMode, boardThickness, templateId: selectedTemplate.id });
  const unit = printSettings.unit;
  const maxBoard=maximumBoard(dimensions,dimMode);
  const mailer=dielineTemplate==="mailer-0427";
  const maxTuck=tuckLimit(triple.mfg.width,triple.mfg.height,mailer,boardThickness);
  const currentTuck=tuckDepth(triple.mfg.width,triple.mfg.height,mailer,boardThickness,printSettings.tuckMm);

  const stepThickness = (delta) => {
    const next = Math.max(0.2, Math.min(maxBoard, Math.round((Number(boardThickness) + delta) * 100) / 100));
    onChangeBoardThickness?.(next);
  };

  return (
    <section className="inspector-card">
      <div className="card-heading">
        <span>BOX &amp; DIELINE TEMPLATE</span>
        <strong>盒型模板与尺寸</strong>
      </div>
      <label className="select-label">
        包装盒型模板（8 大专业刀模）
        <GlassSelect
          ariaLabel="包装盒型模板"
          value={selectedTemplate.id}
          options={DIELINE_TEMPLATES.map((tpl) => ({
            value: tpl.id,
            label: `${tpl.label} · ${tpl.category}`,
            description: tpl.description,
          }))}
          onChange={(tplId) => onSelectDielineTemplate?.(tplId)}
        />
      </label>
      <div className="status-note">
        {selectedTemplate.description}
      </div>

      <SegmentedControl
        className="dim-mode-bar"
        label="尺寸类型"
        value={dimMode}
        options={[["mfg", "制造尺寸"], ["inner", "内尺寸"], ["outer", "外尺寸"]]}
        onChange={onChangeDimMode}
      />

      <div className="dimension-grid">
        {dimensionFields.map(([key, label]) => (
          <label key={key}>
            <span>{label}</span>
            <NumericDraftInput
              type="text"
              min={20/(unit==="in"?25.4:1)}
              max={1200/(unit==="in"?25.4:1)}
              value={convertUnit(dimensions[key], "mm", unit)}
              aria-label={`${label}度`}
              onCommit={(value) => {
                const millimeters = convertUnit(value, unit, "mm");
                if (millimeters > 0) onDimensionChange(key, millimeters);
              }}
            />
            <small>{printSettings.unit}</small>
          </label>
        ))}
      </div>

      <div className="thickness-row">
        <span>纸板厚度</span>
        <div className="stepper">
          <button type="button" onClick={() => stepThickness(-0.1)} aria-label="减小纸板厚度" disabled={boardThickness <= 0.2}>−</button>
          <NumericDraftInput
            min={0.2}
            max={maxBoard}
            title={"当前尺寸支持 0.2 至 "+maxBoard+" mm"}
            step="0.01"
            value={boardThickness}
            aria-label="纸板厚度毫米"
            onCommit={(value) => onChangeBoardThickness?.(Math.round(value * 100) / 100)}
          />
          <button type="button" onClick={() => stepThickness(0.1)} aria-label="增大纸板厚度" disabled={boardThickness >= maxBoard}>+</button>
          <small>mm</small>
        </div>
      </div>

      {tuckTemplates.includes(dielineTemplate) && <div className="thickness-row tuck-row">
        <span>插舌长度</span>
        <div className="stepper">
          <NumericDraftInput min={3} max={maxTuck} step="0.1" aria-label="插舌长度毫米" value={currentTuck}
            title={"可用范围 3 至 "+maxTuck+" mm"}
            onCommit={value=>onPrintSettingsChange({tuckMm:Number(value.toFixed(2))})}/>
          <small>mm</small>
          <button type="button" className="tuck-auto" aria-label="自动计算插舌长度" aria-pressed={printSettings.tuckMm==null}
            disabled={printSettings.tuckMm==null} onClick={()=>onPrintSettingsChange({tuckMm:null})}>自动</button>
        </div>
      </div>}
      {maxBoard<8 && <p className="color-mode-note">按当前盒身尺寸，纸板厚度上限为 {maxBoard} mm。</p>}
      <div className="triple-dim-summary">
        <div><span>制造尺寸</span><b>{triple.mfg.length} × {triple.mfg.width} × {triple.mfg.height} mm</b></div>
        <div><span>内尺寸</span><b>{triple.inner.length} × {triple.inner.width} × {triple.inner.height} mm</b></div>
        <div><span>外尺寸</span><b>{triple.outer.length} × {triple.outer.width} × {triple.outer.height} mm</b></div>
      </div>

      <PrintProductionInspector settings={printSettings} templateId={selectedTemplate.id} boardThickness={boardThickness} result={printResult} onSettingsChange={onPrintSettingsChange} onApplyPreset={onApplyDimensionPreset} />

      <label className="select-label">
        3D 渲染结构
        <GlassSelect
          ariaLabel="盒型"
          value={boxType}
          options={boxTypes.map((type) => ({ value: type.id, label: type.label, description: type.description }))}
          onChange={onBoxTypeChange}
        />
      </label>
      <label className="select-label">
        纸张
        <GlassSelect
          ariaLabel="纸张"
          value={renderSettings.paper}
          options={[
            { value: "白卡纸 / SBS", label: "白卡纸 / SBS" },
            { value: "灰底白纸", label: "灰底白纸" },
            { value: "铜版纸", label: "铜版纸" },
            { value: "瓦楞纸", label: "瓦楞纸" },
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
      <label className="select-label">
        棚拍灯光
        <GlassSelect ariaLabel="棚拍灯光" value={renderSettings.lighting||"soft"}
          options={[{value:"soft",label:"柔光棚拍"},{value:"daylight",label:"自然日光"},
            {value:"warm",label:"暖调侧光"},{value:"rim",label:"冷调轮廓光"}]}
          onChange={lighting=>onRenderSettingChange({lighting})}/>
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
