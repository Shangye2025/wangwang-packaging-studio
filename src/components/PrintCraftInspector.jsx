import { useState } from "react";
import { FaceGrid, fileDrop } from "./FaceGrid.jsx";
import { InspectorSection } from "./InspectorSection.jsx";
import { artworkBounds, fillToBleed } from "../domain/artwork-placement.js";
import "./artwork-editor.css";

function PlacementPreview({ layer, faceSize, guides, ...events }) {
  const box = artworkBounds(layer, faceSize);
  const quarter = Math.abs(layer.rotation % 180) === 90;
  const w = box.width * faceSize.width, h = box.height * faceSize.height;
  const width = quarter ? h : w, height = quarter ? w : h;
  const angle = Number(layer.rotation) || 0;
  return <div className="artwork-frame">
    <div className="placement-preview" style={{ aspectRatio: faceSize.width / faceSize.height,
      width: `min(100%, ${168 * faceSize.width / faceSize.height}px)` }}
      aria-label="拖动贴图位置" title="拖动贴图，按住 Alt 暂停吸附" {...events}>
      <svg viewBox={`0 0 ${faceSize.width} ${faceSize.height}`} aria-hidden="true">
        <image href={layer.url} x={-width/2} y={-height/2} width={width} height={height}
          preserveAspectRatio="none" transform={`translate(${box.x*faceSize.width} ${box.y*faceSize.height}) rotate(${angle}) scale(${layer.flipX ? -1 : 1} ${layer.flipY ? -1 : 1})`} />
      </svg>
      {guides?.vertical != null && <i className="snap-vertical" style={{left:guides.vertical*100+"%"}} />}
      {guides?.horizontal != null && <i className="snap-horizontal" style={{top:guides.horizontal*100+"%"}} />}
    </div>
  </div>;
}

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
  onLayerPointerMove, onLayerPointerEnd, onAssignPrint, onAssignCraft, onDropFace,
  onCreateCraftPreset, onOpenCraftMaskEditor, onOpenPrintEditor, onUpdateLayer,
  onClearLayer, onRenderSettingChange, faceSize, bleedMm, snapGuides, printCheck,
}) {
  const isCraft = activeLayerMode === "craft";
  const update = (changes, continuous = false) => onUpdateLayer(selectedFaceId, changes, true, continuous);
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
        <FaceGrid faces={faces} textures={textures} craftLayers={craftLayers} selectedFaceId={selectedFaceId} activeLayerMode={activeLayerMode} onSelectFace={onSelectFace} onDropFace={onDropFace}/>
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
            <label className="upload-drop" {...fileDrop(onMultiUpload)}>
              <strong>批量上传六面印刷图</strong>
              <span>最多 6 张，按文件名匹配后核对。也可把图片拖到上方包装面</span>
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
          <div className="selected-face-preview">
            {selectedLayer?.url ? <img src={selectedLayer.url} alt={selectedLayer.name} /> : <span>{selectedFace.label}</span>}
          </div>
          <div><strong>{selectedFace.label}</strong><small>{selectedLayer?.name || (isCraft ? "上传透明 PNG 作为工艺 mask" : selectedFace.hint)}</small></div>
          <label className="file-button">{selectedLayer ? "替换" : "上传"}<input type="file" accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd" disabled={isCraft && !hasPrintBase} onChange={(event) => { const f = event.target.files?.[0]; if (f) { if (isCraft) onAssignCraft(selectedFaceId, f); else onAssignPrint(selectedFaceId, f); } event.target.value = ""; }} /></label>
        </div>
      </InspectorSection>

      <InspectorSection id={`${activeLayerMode}-transform`} title="变换" summary={selectedLayer ? `${selectedFace.label} · ${selectedLayer.rotation || 0}° · ${Math.round((selectedLayer.scale || 1)*100)}%` : "载入图片后可用"} defaultOpen>
        {selectedLayer ? (
          <>
            <PlacementPreview layer={selectedLayer} faceSize={faceSize} guides={snapGuides} onPointerDown={onLayerPointerDown}
              onPointerMove={onLayerPointerMove} onPointerUp={onLayerPointerEnd} onPointerCancel={onLayerPointerEnd} onLostPointerCapture={onLayerPointerEnd}/>
            <div className="placement-info"><span>拖动吸附 · Alt 暂停</span>
              {!isCraft && printCheck?.dpi != null && <strong className={printCheck.dpi < 300 ? "artwork-warning" : ""}>{printCheck.dpi} DPI</strong>}
            </div>
            <div className="tool-grid">
              <button type="button" onClick={() => update({offsetX:0, offsetY:0})}>一键居中</button>
              <button type="button" onClick={() => update(fillToBleed(selectedLayer, faceSize, isCraft ? 0 : bleedMm))}>{isCraft ? "铺满当前面" : "铺满出血区"}</button>
              <button type="button" className={selectedLayer.fit === "contain" ? "active" : ""} aria-pressed={selectedLayer.fit === "contain"}
                title="锁定原图长宽比，避免拉伸。关闭后按盒面比例拉伸。" onClick={() => update({fit: selectedLayer.fit === "contain" ? "cover" : "contain", scale: 1})}>等比锁定</button>
              {[90,180].map(angle => <button type="button" key={angle} onClick={() => update({rotation: ((selectedLayer.rotation || 0) + angle) % 360})}>旋转 {angle}°</button>)}
              <button type="button" onClick={() => update({ fit: "contain", offsetX:0, offsetY:0, scale:1 })}>适应原图</button>
              <button className={selectedLayer.flipX ? "active" : ""} type="button" onClick={() => update({ flipX: !selectedLayer.flipX })}>水平翻转</button>
              <button className={selectedLayer.flipY ? "active" : ""} type="button" onClick={() => update({ flipY: !selectedLayer.flipY })}>垂直翻转</button>
              <button type="button" onClick={() => update({ rotation: 0, flipX: false, flipY: false, fit: "cover", scale: 1, offsetX: 0, offsetY: 0 })}>复位</button>
            </div>
            <div className="nudge-grid">
              <button type="button" onClick={() => update({ offsetY: Math.min(0.5, (selectedLayer.offsetY || 0) + 0.02) })}>上移</button>
              <button type="button" onClick={() => update({ offsetX: Math.max(-0.5, (selectedLayer.offsetX || 0) - 0.02) })}>左移</button>
              <button type="button" onClick={() => update({ offsetX: Math.min(0.5, (selectedLayer.offsetX || 0) + 0.02) })}>右移</button>
              <button type="button" onClick={() => update({ offsetY: Math.max(-0.5, (selectedLayer.offsetY || 0) - 0.02) })}>下移</button>
            </div>
            {[["scale", "缩放", 0.1, Math.max(3, Math.ceil(selectedLayer.scale || 1))], ["offsetX", "横移", -0.5, 0.5], ["offsetY", "纵移", -0.5, 0.5]].map(([key, label, min, max]) => (
              <label className="range-label compact" key={key}><span>{label}<output>{Math.round(selectedLayer[key]*1000)/10}%</output></span><input aria-label={`${selectedFace.label}${label}`} type="range" min={min} max={max} step="0.001" value={selectedLayer[key]} onChange={(event) => update({ [key]: Number(event.target.value) }, true)} /></label>
            ))}
            <button className="danger full" type="button" onClick={() => onClearLayer(selectedFaceId)}>清除{selectedFace.label}{isCraft ? "工艺层" : "印刷图"}</button>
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
