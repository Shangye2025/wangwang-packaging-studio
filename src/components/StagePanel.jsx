import { lazy, Suspense, useMemo } from "react";
import { computeDimensionTriple } from "../domain/dieline-engine.js";
import { SegmentedControl } from "./SegmentedControl.jsx";
import { DielinePreview2D } from "./DielinePreview2D.jsx";
import { getStructureOpenMeta } from "../utils/box-rig.js";
import "./stage-tools.css";

const BoxPreview = lazy(() => import("./BoxPreview.jsx").then((module) => ({ default: module.BoxPreview })));

export function StagePanel({
  projectName,
  boxType,
  dielineTemplate,
  onSelectDielineTemplate,
  dimensions,
  dimMode,
  boardThickness,
  boardFillColor,
  onChangeBoardFillColor,
  sheetArtworkUrl,
  sheetArtworkSignature,
  onUploadSheetArtwork,
  onClearSheetArtwork,
  onQuickFillAllFaces,
  textures,
  craftLayers,
  renderSettings,
  printSettings,
  exportBackground,
  exportColor,
  activeStep,
  activeLayerMode,
  selectedFaceId,
  selectedFaceLabel,
  onSelectFace,
  stageView,
  onChangeStageView,
  stageBackdrop,
  openAmount = 0,
  onChangeOpenAmount,
  onAnimateOpenAmount,
  dielineOptions,
  onChangeDielineOptions,
  onPreviewReady,
  onSetView,
  onExportStudio,
  exporting,
  onLookAtFace,
  cameraState,
  onCameraChange,
  onSwitchPrint,
  onSwitchCraft,
  focusPreview,
  onToggleFocusPreview,
}) {
  const show3d = stageView === "3d" || stageView === "split";
  const show2d = stageView === "2d" || stageView === "split";
  const manufacturingDimensions = useMemo(
    () => computeDimensionTriple({ dimensions, dimMode, boardThickness, templateId: dielineTemplate }).mfg,
    [dimensions, dimMode, boardThickness, dielineTemplate],
  );
  const openMeta = getStructureOpenMeta(dielineTemplate);
  const openPercent = Math.round(Math.max(0, Math.min(1, openAmount)) * 100);

  return (
    <section className="stage-panel">
      <header className="stage-header">
        <div>
          <span>{stageView === "2d" ? "2D PRINT DIELINE" : stageView === "split" ? "2D + 3D STUDIO" : "3D PREVIEW"}</span>
          <h2>{projectName || "未命名包装"}</h2>
        </div>
        <div className="stage-actions">
          <SegmentedControl
            className="stage-view-tabs"
            label="画布预览视图"
            panelId="stage-viewport"
            value={stageView}
            options={[["3d", "3D 预览"], ["2d", "2D 刀模"], ["split", "2D+3D 分屏"]]}
            onChange={onChangeStageView}
          />
          <button
            type="button"
            className={focusPreview ? "is-active-tool" : ""}
            title={focusPreview ? "退出专注预览" : "专注预览"}
            aria-label={focusPreview ? "退出专注预览" : "专注预览"}
            aria-pressed={focusPreview}
            onClick={onToggleFocusPreview}
          >
            {focusPreview ? "退出专注" : "专注"}
          </button>
          {show3d && <button className="studio-quick" type="button" onClick={onExportStudio} disabled={exporting}
            title="导出当前视角的 3840 像素纯色棚拍图，透明版在导出面板">4K 出图</button>}
          <button type="button" className={activeStep === "print" ? "is-active-tool" : ""} title="编辑印刷图" onClick={onSwitchPrint}>印刷图</button>
          <button type="button" className={activeStep === "craft" ? "is-active-tool" : ""} title="编辑工艺层" onClick={onSwitchCraft}>工艺</button>
        </div>
      </header>
      <div id="stage-viewport" role="tabpanel" aria-labelledby={`stage-viewport-${stageView}`} className={`stage-viewport-stack ${stageView === "split" ? "is-split" : ""}`}>
        {show2d && (
          <div className={`stage-layer stage-layer-2d is-active ${stageView === "split" ? "split-pane" : ""}`}>
            <DielinePreview2D
              boxType={boxType}
              dielineTemplate={dielineTemplate}
              onSelectDielineTemplate={onSelectDielineTemplate}
              dimensions={dimensions}
              dimMode={dimMode}
              boardThickness={boardThickness}
              boardFillColor={boardFillColor}
              onChangeBoardFillColor={onChangeBoardFillColor}
              sheetArtworkUrl={sheetArtworkUrl}
              sheetArtworkSignature={sheetArtworkSignature}
              onUploadSheetArtwork={onUploadSheetArtwork}
              onClearSheetArtwork={onClearSheetArtwork}
              onQuickFillAllFaces={onQuickFillAllFaces}
              textures={textures}
              craftLayers={craftLayers}
              renderSettings={renderSettings}
              printSettings={printSettings}
              exportColor={exportColor}
              dielineOptions={dielineOptions}
              onChangeDielineOptions={onChangeDielineOptions}
              selectedFaceId={selectedFaceId}
              onSelectFace={id=>{onSelectFace(id);if(show3d) onLookAtFace(id);}}
              compact={stageView === "split"}
            />
          </div>
        )}
        <div className={`stage-layer stage-layer-3d ${show3d ? "is-active" : "is-hidden"} ${stageView === "split" ? "split-pane" : ""}`}>
          <Suspense fallback={<div className="preview-boot" role="status">正在加载 3D 预览</div>}>
            <BoxPreview
              boxType={boxType}
              dielineTemplate={dielineTemplate}
              boardThickness={boardThickness}
              dimensions={manufacturingDimensions}
              onSelectFace={onSelectFace}
              selectedFaceId={show2d || activeStep==="print" || activeStep==="craft" ? selectedFaceId : null}
              cameraState={cameraState}
              onCameraChange={onCameraChange}
              textures={textures}
              craftLayers={craftLayers}
              settings={renderSettings}
              openAmount={openAmount}
              stageBackdrop={stageBackdrop}
              transparentPreview={exportBackground === "transparent"}
              onReady={onPreviewReady}
            />
          </Suspense>
          {show3d && <div className="model-views" role="group" aria-label="3D 快捷视角">
            {[["front","正视"],["top","顶视"],["iso","等轴测"],["hero","复位"]].map(([view,label])=>
              <button key={view} type="button" aria-label={view==="hero"?"视角复位":label} aria-pressed={(cameraState?.view||"hero")===view}
                onClick={()=>onSetView(view)}>{label}</button>)}
          </div>}
          {show3d && (
            <div className={`stage-open-control ${stageView === "split" ? "is-compact" : ""}`} role="region" aria-label="3D 纸盒开合模拟">
              <div className="stage-open-btns">
                <button
                  type="button"
                  className={openPercent === 0 ? "is-active" : ""}
                  onClick={() => onAnimateOpenAmount?.(0)}
                  title={`${openMeta.label}：一键${openMeta.closeLabel}`}
                >
                  {openMeta.closeLabel}
                </button>
                <button
                  type="button"
                  className={openPercent === 100 ? "is-active" : ""}
                  onClick={() => onAnimateOpenAmount?.(1)}
                  title={`${openMeta.label}：一键${openMeta.openLabel}`}
                >
                  {openMeta.openLabel}
                </button>
              </div>
              <div className="stage-open-slider-wrap">
                <input
                  type="range"
                  className="stage-open-slider"
                  min="0"
                  max="100"
                  step="1"
                  value={openPercent}
                  style={{ "--open-pct": `${openPercent}%` }}
                  aria-label={`${openMeta.label}开合程度`}
                  aria-valuetext={`${openPercent}%`}
                  onPointerDown={() => onChangeOpenAmount?.(openAmount)}
                  onChange={(event) => onChangeOpenAmount?.(Number(event.target.value) / 100)}
                />
              </div>
              <span className="stage-open-pct">{openPercent}%</span>
              <span className="stage-open-badge" title={`当前 3D 结构：${openMeta.label}`}>{openMeta.label}</span>
            </div>
          )}
        </div>
      </div>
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
