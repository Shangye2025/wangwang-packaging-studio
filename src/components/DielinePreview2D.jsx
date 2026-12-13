import { useEffect, useMemo, useRef, useState } from "react";
import { GlassSelect } from "./GlassSelect.jsx";
import { PanelDirections, panelGuide } from "./PanelDirections.jsx";
import { buildDielineLayout, DIELINE_TEMPLATES } from "../domain/dieline-engine.js";
import { computeSafePxPerMm, renderDielineCanvas } from "../utils/dieline-render.js";

const clampZoom = (value) => Math.max(0.25, Math.min(4, Math.round(value * 100) / 100));
const initialView = { zoom: 1, pan: { x: 0, y: 0 } };

function containsPoint(polygon, x, y) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[j];
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  }
  return inside;
}

const COLOR_SWATCHES = [
  { color: "#f5efe4", label: "暖白卡" },
  { color: "#ffffff", label: "纯白" },
  { color: "#d6b892", label: "牛皮纸" },
  { color: "#b93832", label: "礼盒红" },
  { color: "#1e293b", label: "商务黑" },
];

export function DielinePreview2D({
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
  exportColor,
  dielineOptions,
  onChangeDielineOptions,
  selectedFaceId,
  onSelectFace,
  compact = false,
}) {
  const canvasHostRef = useRef(null);
  const viewportRef = useRef(null);
  const toolToggleRef = useRef(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [{ zoom, pan }, setView] = useState(initialView);
  const dragRef = useRef(null);
  const [renderedUrl, setRenderedUrl] = useState("");
  const [renderError, setRenderError] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [showDirections,setShowDirections]=useState(true);
  const [directionInfo,setDirectionInfo]=useState("");
  const [expandedSpecs,setExpandedSpecs]=useState(false);
  useEffect(()=>()=>{if(renderedUrl) URL.revokeObjectURL(renderedUrl);},[renderedUrl]);

  useEffect(() => {
    if (!toolsOpen) return;
    function dismiss(event) {
      if (!event.target.closest?.(".dieline-tool-panel, .dieline-tools-toggle, .glass-select-menu")) setToolsOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [toolsOpen]);

  const layout = useMemo(
    () =>
      buildDielineLayout({
        boxType,
        templateId: dielineTemplate,
        dimensions,
        dimMode,
        boardThickness,
        bleedMm: printSettings?.bleedMm ?? 3,
        safeMm: printSettings?.safeMm ?? 5,
        tuckMm: printSettings?.tuckMm,
        includeFlaps: dielineOptions.includeFlaps,
      }),
    [boxType, dielineTemplate, dimensions, dimMode, boardThickness, printSettings?.bleedMm, printSettings?.safeMm, printSettings?.tuckMm, dielineOptions.includeFlaps],
  );

  const softProofActive = Boolean(exportColor?.mode === "cmyk" && exportColor?.softProofPreview);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    setRenderError(false);
    const pxPerMm = computeSafePxPerMm(layout, compact ? 2.8 : 3.5, compact ? 2200 : 2800);
    renderDielineCanvas(layout, {
      textures,
      craftLayers,
      renderSettings,
      sheetArtworkUrl,
      sheetArtworkSignature,
      boardFillColor,
      pxPerMm,
      includeArtwork: dielineOptions.includeArtwork,
      includeCraftOverlay: dielineOptions.includeCraftOverlay,
      includeCutFold: true,
      includeBleed: dielineOptions.includeGuides,
      includeSafe: dielineOptions.includeGuides,
      includeDimensions: dielineOptions.includeDimensions,
      showFaceLabels: false,
      backgroundColor: "#f7f9fc",
      drawDraftingGrid: true,
      exportColor: softProofActive ? exportColor : null,
      applyColorPipeline: softProofActive,
    })
      .then(async canvas => {
        const blob=cancelled?null:await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
        canvas.width=canvas.height=1;
        if (cancelled) return;
        if (!blob) throw new Error("刀模预览生成失败");
        setRenderedUrl(URL.createObjectURL(blob));
        setRendering(false);
      })
      .catch(() => {
        if (!cancelled) { setRenderedUrl(""); setRendering(false); setRenderError(true); }
      });
    return () => {
      cancelled = true;
    };
  }, [
    layout,
    textures,
    craftLayers,
    renderSettings,
    sheetArtworkUrl,
    sheetArtworkSignature,
    boardFillColor,
    compact,
    dielineOptions.includeArtwork,
    dielineOptions.includeCraftOverlay,
    dielineOptions.includeGuides,
    dielineOptions.includeDimensions,
    softProofActive,
    exportColor,
  ]);

  const resetView = () => setView(initialView);
  useEffect(() => {
    const viewport = viewportRef.current;
    const wheel = (event) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      setView((view) => {
        const nextZoom = clampZoom(view.zoom * Math.exp(-delta * 0.002));
        const ratio = nextZoom / view.zoom;
        return { zoom: nextZoom, pan: { x: x - (x - view.pan.x) * ratio, y: y - (y - view.pan.y) * ratio } };
      });
    };
    viewport.addEventListener("wheel", wheel, { passive: false });
    return () => viewport.removeEventListener("wheel", wheel);
  }, []);

  const zoomBy = (factor) => setView((view) => ({ ...view, zoom: clampZoom(view.zoom * factor) }));

  const handlePointerDown = (event) => {
    if (dragRef.current || (event.button !== 0 && event.button !== 1)) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
      select: event.button === 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) setView((view) => ({ ...view, pan: { x: drag.originX + dx, y: drag.originY + dy } }));
  };

  const handlePointerUp = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (drag.select && !drag.moved && !rendering && event.type === "pointerup" && canvasHostRef.current && onSelectFace) {
      const rect = canvasHostRef.current.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) {
        const mmX = ((event.clientX - rect.left) / Math.max(1, rect.width)) * layout.sheetWidth;
        const mmY = ((event.clientY - rect.top) / Math.max(1, rect.height)) * layout.sheetHeight;
        const hit = layout.panels.find(
          (p) => containsPoint(p.polygon, mmX, mmY),
        );
        const face=hit && panelGuide(hit,layout).face;
        if (face) onSelectFace(face);
      }
    }
  };

  const toggle = (key) => onChangeDielineOptions({ ...dielineOptions, [key]: !dielineOptions[key] });
  const { mfg, inner, outer } = layout.dimensionTriple;

  return (
    <div className="dieline-2d-stage" onKeyDown={(event) => {
      if (toolsOpen && event.key === "Escape" && !event.defaultPrevented) {
        setToolsOpen(false);
        toolToggleRef.current?.focus();
      }
    }}>
      <button
        className="dieline-tools-toggle"
        ref={toolToggleRef}
        type="button"
        aria-controls="dieline-tool-panel"
        aria-expanded={toolsOpen}
        onClick={() => setToolsOpen(!toolsOpen)}
      >
        刀模工具 <span aria-hidden="true">{toolsOpen ? "▴" : "▾"}</span>
      </button>
      <div id="dieline-tool-panel" className={`dieline-tool-panel ${toolsOpen ? "is-open" : ""}`}>
        <div className="dieline-2d-toolbar">
          <div className="dieline-2d-left-tools">
            <GlassSelect
              compact
              className="dieline-template-select"
              ariaLabel="选择刀模盒型"
              value={dielineTemplate}
              options={DIELINE_TEMPLATES.map((tpl) => ({
                value: tpl.id,
                label: `${tpl.label}（${tpl.category}）`,
                description: tpl.description,
              }))}
              onChange={(tplId) => onSelectDielineTemplate?.(tplId)}
            />

            <label className="dieline-quick-upload" title="导入 1 张主图（支持 PNG / JPG / TIF / PSD）并一键铺满六个面，同时生成 3D 效果图与 2D 印刷刀模">
              <span>+ 单图一键铺满</span>
              <input
                type="file"
                accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onQuickFillAllFaces?.(file);
                  event.target.value = "";
                }}
              />
            </label>

            <label className="dieline-quick-upload secondary" title="一键导入整张平面展开印刷稿（JPG / PNG / PDF / TIF / PSD），对齐刀线后自动切分六面">
              <span>{sheetArtworkUrl ? "重新导入展开图" : "+ 导入整张展开图"}</span>
              <input
                type="file"
                accept="image/*,.pdf,application/pdf,.tif,.tiff,.psd"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onUploadSheetArtwork?.(file);
                  event.target.value = "";
                }}
              />
            </label>
            {sheetArtworkUrl && (
              <button type="button" className="dieline-clear-btn" onClick={onClearSheetArtwork} title="清除整版刀模图">
                清除整版图
              </button>
            )}
          </div>

          <div className="dieline-2d-right-tools">
            <div className="dieline-color-bar" title="包装底色（未贴图区域与折耳底色）">
              {COLOR_SWATCHES.map((s) => (
                <button
                  key={s.color}
                  type="button"
                  className={`color-dot ${boardFillColor === s.color ? "active" : ""}`}
                  style={{ backgroundColor: s.color }}
                  title={s.label}
                  aria-label={`底色：${s.label}`}
                  onClick={() => onChangeBoardFillColor?.(s.color)}
                />
              ))}
              <input
                type="color"
                className="color-picker-mini"
                value={boardFillColor || "#f5efe4"}
                title="自定义包装底色"
                aria-label="自定义包装底色"
                onChange={(event) => onChangeBoardFillColor?.(event.target.value)}
              />
            </div>

            <div className="dieline-2d-zoom">
              <button type="button" onClick={() => zoomBy(1 / 1.2)} title="缩小">−</button>
              <button type="button" className="zoom-pct" onClick={resetView} title="重置为 100%">{Math.round(zoom * 100)}%</button>
              <button type="button" onClick={() => zoomBy(1.2)} title="放大">+</button>
              <button type="button" onClick={resetView} title="适配窗口">适配</button>
            </div>
          </div>
        </div>

        <div className="dieline-2d-subbar">
          <div className="dieline-2d-legend-inline">
            <span><i className="swatch-bleed-green" /> 出血线 ({layout.bleedMm}mm)</span>
            <span><i className="swatch-cut-blue" /> 割线 (CUT)</span>
            <span><i className="swatch-fold-red" /> 折线 (FOLD)</span>
          </div>
          <div className="dieline-2d-checks">
            <label><input type="checkbox" checked={dielineOptions.includeArtwork} onChange={() => toggle("includeArtwork")} /><span>贴图</span></label>
            <label><input type="checkbox" checked={dielineOptions.includeFlaps} onChange={() => toggle("includeFlaps")} /><span>折耳/糊口</span></label>
            <label><input type="checkbox" checked={dielineOptions.includeGuides} onChange={() => toggle("includeGuides")} /><span>出血/安全</span></label>
            <label><input type="checkbox" checked={dielineOptions.includeDimensions} onChange={() => toggle("includeDimensions")} /><span>标注</span></label>
            <label><input type="checkbox" checked={dielineOptions.includeCraftOverlay} onChange={() => toggle("includeCraftOverlay")} /><span>工艺</span></label>
          </div>
        </div>

      </div>
      <div
        className="dieline-2d-viewport light-drafting"
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={() => { dragRef.current = null; }}
      >
        <button className="directions-toggle" type="button" aria-pressed={showDirections}
          onPointerDown={event=>event.stopPropagation()} onClick={()=>setShowDirections(value=>!value)}
          title="箭头表示合盒后文字的上方。仅用于编辑，不会印刷。">↑ 文字朝向</button>
        {showDirections && directionInfo && <span className="direction-info">{directionInfo}</span>}
        {renderedUrl ? (
          <div
            className="dieline-2d-sheet"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          >
            <img ref={canvasHostRef} src={renderedUrl} alt="2D 印刷平面刀模展开图" draggable={false} />
            <PanelDirections imageRef={canvasHostRef} layout={layout} selected={selectedFaceId}
              zoom={zoom} visible={showDirections} onSelect={onSelectFace} onDescribe={setDirectionInfo}/>
          </div>
        ) : (
          <div className="preview-boot light">{rendering ? "正在合成 2D 印刷刀模图..." : renderError ? "刀模预览生成失败，请检查图稿或调整尺寸" : "等待生成刀模预览"}</div>
        )}
      </div>

      <div className="dieline-spec-bar" data-expanded={expandedSpecs}>
        <strong>{layout.templateLabel}</strong>
        <span>制造 <b>{mfg.length}×{mfg.width}×{mfg.height}</b></span>
        <span>内 <b>{inner.length}×{inner.width}×{inner.height}</b></span>
        <span>外 <b>{outer.length}×{outer.width}×{outer.height}</b></span>
        <span>纸厚 <b>{layout.boardThickness}mm</b></span>
        <span>展开 <b>{Math.round(layout.contentWidth)}×{Math.round(layout.contentHeight)}mm</b></span>
        {softProofActive && <span className="spec-proof-badge">CMYK 软打样预览</span>}
        <button className="spec-toggle" type="button" aria-expanded={expandedSpecs}
          onClick={()=>setExpandedSpecs(!expandedSpecs)}>{expandedSpecs?"收起":"尺寸详情"}</button>
      </div>
    </div>
  );
}
