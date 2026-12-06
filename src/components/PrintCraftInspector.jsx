import { useState } from "react";
import { FaceGrid } from "./FaceGrid.jsx";
import { InspectorSection } from "./InspectorSection.jsx";

function CraftPreviewComparison({ printLayer, craftLayer }) {
  const [mode, setMode] = useState("composite");
  return (
    <div className="craft-preview-comparison">
      <div className="craft-preview-tabs" role="tablist" aria-label="工艺预览模式">
        {[['print', '印刷图'], ['base', '底色'], ['mask', '蒙版'], ['composite', '合成']].map(([id, label]) => <button className={mode === id ? "active" : ""} type="button" role="tab" aria-selected={mode === id} key={id} onClick={() => setMode(id)}>{label}</button>)}
      </div>
      <div className={`craft-compare-canvas mode-${mode}`}>
        {mode !== "base" && printLayer?.url && <img className="compare-print" src={printLayer.url} alt="当前印刷图" />}
        {(mode === "mask" || mode === "composite") && craftLayer?.url && <img className="compare-mask" src={craftLayer.url} alt="当前工艺蒙版" />}
        {mode === "base" && <span>纸张底色预览</span>}
      </div>
    </div>
  );
}

export function PrintCraftInspector({
  activeLayerMode, faces, textures, craftLayers, selectedFaceId, selectedFace,
  selectedLayer, renderSettings, onSelectFace, onMultiUpload, onQuickFillAllFaces, onImportSheet, sheetImportBusy, onLayerPointerDown,
  onLayerPointerMove, onLayerPointerEnd, onAssignPrint, onAssignCraft,
  onCreateCraftPreset, onOpenCraftMaskEditor, onOpenPrintEditor, onUpdateLayer,
  onClearLayer, onRenderSettingChange,
}) {
  const isCraft = activeLayerMode === "craft";
  const update = (changes) => onUpdateLayer(selectedFaceId, changes);
  const hasPrintBase = Boolean(textures[selectedFaceId]?.url);
  const isLegacyCraft = isCraft && selectedLayer?.kind === "legacy";
  const assignedCount = Object.values(isCraft ? craftLayers : textures).filter(Boolean).length;

  return (
    <section className="inspector-card print-craft-inspector">
      <div className="card-heading">
        <span>{isCraft ? "CRAFT" : "PRINT"}</span>
        <strong>{isCraft ? "工艺层" : "印刷图"}</strong>
      </div>

      {!isCraft && (
        <label className={`sheet-import-hero ${sheetImportBusy ? "is-busy" : ""}`}>
          <strong>{sheetImportBusy ? "正在解析展开图..." : "一键导入整张展开图 (JPG / PNG / PDF)"}</strong>
          <span>上传印厂完整平面展开稿，对准刀线后自动切分六面并贴到 3D 盒子（也支持 TIF / PSD）</span>
          <input
            type="file"
            accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd"
            disabled={sheetImportBusy}
            onChange={(event) => { const f = event.target.files?.[0]; if (f) onImportSheet?.(f); event.target.value = ""; }}
          />
        </label>
      )}

      <InspectorSection id={`${activeLayerMode}-faces`} title="包装面" summary={`${assignedCount}/6 已设置`}>
        <FaceGrid faces={faces} textures={textures} craftLayers={craftLayers} selectedFaceId={selectedFaceId} activeLayerMode={activeLayerMode} onSelectFace={onSelectFace} />
      </InspectorSection>

      <InspectorSection id={`${activeLayerMode}-artwork`} title="图片与蒙版" summary={`${selectedFace.label} · ${selectedLayer ? "已载入" : "待上传"}`}>
        {isCraft && (
          <div className="craft-status-strip" aria-label="工艺状态">
            <span className={hasPrintBase ? "ready" : ""}>底图 {hasPrintBase ? "已加载" : "未加载"}</span>
            <span className={selectedLayer?.kind === "mask" ? "ready" : ""}>蒙版 {selectedLayer?.kind === "mask" ? "有效" : isLegacyCraft ? "需处理" : "未设置"}</span>
          </div>
        )}
        {!isCraft && (
          <div className="print-quick-import-grid">
            <label className="upload-drop">
              <strong>批量上传六面印刷图</strong>
              <span>支持 PNG / JPG / TIFF / PSD / PDF 首页，按文件名自动匹配</span>
              <input type="file" accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd" multiple onChange={(event) => { onMultiUpload(event.target.files); event.target.value = ""; }} />
            </label>
            <label className="upload-drop quick-fill-drop">
              <strong>单图一键铺满六面</strong>
              <span>传 1 张主图（含 TIF/PSD）直接出 3D + 2D 印刷刀模</span>
              <input type="file" accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd" onChange={(event) => { const f = event.target.files?.[0]; if (f) onQuickFillAllFaces?.(f); event.target.value = ""; }} />
            </label>
          </div>
        )}
        {isCraft && !hasPrintBase && (
          <div className="craft-empty-actions">
            <p className="hint-note warning-note">请先为该面设置印刷图。没有印刷底图时，工艺层不会参与 3D 渲染。</p>
            <button className="primary-action full" type="button" onClick={onOpenPrintEditor}>前往上传印刷图</button>
          </div>
        )}
        {isLegacyCraft && <p className="hint-note warning-note">这是旧版彩色工艺素材，已停止渲染。请清除后重新上传蒙版。</p>}
        {isCraft && hasPrintBase && <CraftPreviewComparison printLayer={textures[selectedFaceId]} craftLayer={selectedLayer} />}
        {isCraft && hasPrintBase && (
          <div className="craft-preset-actions">
            <button type="button" onClick={() => onCreateCraftPreset(selectedFaceId, "border")}>{selectedLayer ? "替换为工艺边框" : "添加工艺边框"}</button>
            <button type="button" onClick={() => onCreateCraftPreset(selectedFaceId, "highlight")}>{selectedLayer ? "替换为局部高光" : "添加局部高光"}</button>
            <button className="full" type="button" onClick={() => onOpenCraftMaskEditor(selectedFaceId)}>自由编辑蒙版</button>
          </div>
        )}
        <div className="selected-face-card">
          <div className={`selected-face-preview ${selectedLayer ? "draggable-preview" : ""}`} onPointerDown={onLayerPointerDown} onPointerMove={onLayerPointerMove} onPointerUp={onLayerPointerEnd} onPointerCancel={onLayerPointerEnd} title={selectedLayer ? "拖动微调贴图位置" : selectedFace.label}>
            {selectedLayer?.url ? <img src={selectedLayer.url} alt={selectedLayer.name} /> : <span>{selectedFace.label}</span>}
          </div>
          <div><strong>{selectedFace.label}</strong><small>{selectedLayer?.name || (isCraft ? "上传透明 PNG 作为工艺 mask" : selectedFace.hint)}</small></div>
          <label className="file-button">{selectedLayer ? "替换" : "上传"}<input type="file" accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd" disabled={isCraft && !hasPrintBase} onChange={(event) => { const f = event.target.files?.[0]; if (f) { if (isCraft) onAssignCraft(selectedFaceId, f); else onAssignPrint(selectedFaceId, f); } event.target.value = ""; }} /></label>
        </div>
      </InspectorSection>

      <InspectorSection id={`${activeLayerMode}-transform`} title="变换" summary={selectedLayer ? "位置与缩放" : "载入图片后可用"} defaultOpen={Boolean(selectedLayer)}>
        {selectedLayer ? (
          <>
            <div className="tool-grid">
              <button type="button" onClick={() => update({ rotation: ((selectedLayer.rotation || 0) + 90) % 360 })}>旋转 90</button>
              <button className={selectedLayer.flipX ? "active" : ""} type="button" onClick={() => update({ flipX: !selectedLayer.flipX })}>水平翻转</button>
              <button className={selectedLayer.flipY ? "active" : ""} type="button" onClick={() => update({ flipY: !selectedLayer.flipY })}>垂直翻转</button>
              <button type="button" onClick={() => update({ fit: selectedLayer.fit === "contain" ? "cover" : "contain" })}>{selectedLayer.fit === "contain" ? "适应" : "填充"}</button>
              <button type="button" onClick={() => update({ rotation: 0, flipX: false, flipY: false, fit: "cover", scale: 1, offsetX: 0, offsetY: 0 })}>复位</button>
              <button className="danger" type="button" aria-label="Clear" onClick={() => onClearLayer(selectedFaceId)}>清除</button>
            </div>
            <div className="nudge-grid">
              <button type="button" onClick={() => update({ offsetY: Math.min(0.5, (selectedLayer.offsetY || 0) + 0.02) })}>上移</button>
              <button type="button" onClick={() => update({ offsetX: Math.max(-0.5, (selectedLayer.offsetX || 0) - 0.02) })}>左移</button>
              <button type="button" onClick={() => update({ offsetX: Math.min(0.5, (selectedLayer.offsetX || 0) + 0.02) })}>右移</button>
              <button type="button" onClick={() => update({ offsetY: Math.max(-0.5, (selectedLayer.offsetY || 0) - 0.02) })}>下移</button>
            </div>
            {[["scale", "缩放", 0.5, 2], ["offsetX", "横移", -0.5, 0.5], ["offsetY", "纵移", -0.5, 0.5]].map(([key, label, min, max]) => (
              <label className="range-label compact" key={key}>{label}<input aria-label={`${selectedFace.label}${label}`} type="range" min={min} max={max} step="0.01" value={selectedLayer[key]} onChange={(event) => update({ [key]: Number(event.target.value) })} /></label>
            ))}
          </>
        ) : <p className="hint-note">为当前面上传图片后可调整旋转、翻转、缩放和位置。</p>}
      </InspectorSection>

      {isCraft && (
        <InspectorSection id="craft-material" title="材质与强度" summary={`${Math.round(renderSettings.craftIntensity * 100)}%`}>
          <div className="craft-material-grid" role="radiogroup" aria-label="工艺材质">
            {[["gold", "烫金", "gold"], ["roseGold", "玫瑰金", "rose"], ["silver", "烫银", "silver"], ["uv", "局部 UV", "uv"]].map(([value, label, tone]) => (
              <button key={value} className={`${renderSettings.craftType === value ? "active" : ""} ${tone}`} type="button" role="radio" aria-checked={renderSettings.craftType === value} onClick={() => onRenderSettingChange({ craftType: value })}>{label}</button>
            ))}
          </div>
          <label className="range-label"><span>工艺强度 <output>{Math.round(renderSettings.craftIntensity * 100)}%</output></span><input aria-label="工艺强度" type="range" min="0" max="1" step="0.01" value={renderSettings.craftIntensity} onChange={(event) => onRenderSettingChange({ craftIntensity: Number(event.target.value) })} /></label>
          <p className="hint-note">工艺层仅用于局部烫金、烫银或 UV，可添加预设或上传单色蒙版。</p>
        </InspectorSection>
      )}
    </section>
  );
}
