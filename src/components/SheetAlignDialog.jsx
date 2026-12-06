import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildDielineLayout, euroSlotPolygon, getFaceSlots } from "../domain/dieline-engine.js";
import { detectContentBounds, fitPlacementToContent, physicalPlacement, rotateSheet90 } from "../utils/sheet-import.js";

const FACE_LABELS = { top: "顶面", front: "正面", right: "右侧", left: "左侧", back: "背面", bottom: "底面" };

/**
 * "刀模对齐" dialog: overlays the semi-transparent dieline on the uploaded unfolded sheet so the
 * user can drag / wheel-zoom / nudge the artwork until it registers, then confirm the auto split.
 */
export function SheetAlignDialog({
  sheet: initialSheet,
  layoutParams,
  busy = false,
  onCancel,
  onConfirm,
}) {
  const viewportRef = useRef(null);
  const dragRef = useRef(null);
  const [sheet, setSheet] = useState(initialSheet);
  const [includeFlaps, setIncludeFlaps] = useState(layoutParams.includeFlaps ?? true);
  const [keepSheet, setKeepSheet] = useState(true);
  const [overlayOpacity, setOverlayOpacity] = useState(0.9);
  const [viewport, setViewport] = useState({ w: 900, h: 560 });
  const [placement, setPlacement] = useState(null);
  const [detectInfo, setDetectInfo] = useState("");

  const layout = useMemo(
    () => buildDielineLayout({ ...layoutParams, includeFlaps }),
    [layoutParams, includeFlaps],
  );
  const slots = useMemo(() => getFaceSlots(layout), [layout]);
  const aspect = sheet.height / Math.max(1, sheet.width);

  const autoDetect = useCallback((targetSheet = sheet) => {
    const bounds = detectContentBounds(targetSheet);
    setPlacement(fitPlacementToContent(targetSheet, layout, bounds));
    setDetectInfo(bounds.detected
      ? `已自动识别有效内容区域 ${Math.round(bounds.width)} × ${Math.round(bounds.height)} px，并对齐到刀模外框`
      : "未识别到明显留白，已按整张图适配刀模外框");
  }, [layout, sheet]);

  // Initial auto-detect and re-fit whenever the dieline layout (flaps toggle) changes.
  useEffect(() => {
    autoDetect(sheet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setViewport({ w: Math.max(200, rect.width), h: Math.max(200, rect.height) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const viewScale = Math.min((viewport.w - 48) / layout.sheetWidth, (viewport.h - 48) / layout.sheetHeight);
  const stageW = layout.sheetWidth * viewScale;
  const stageH = layout.sheetHeight * viewScale;
  const stageLeft = (viewport.w - stageW) / 2;
  const stageTop = (viewport.h - stageH) / 2;

  const zoomAt = useCallback((factor, clientX, clientY) => {
    setPlacement((p) => {
      if (!p) return p;
      const rect = viewportRef.current?.getBoundingClientRect();
      let mx = layout.contentX + layout.contentWidth / 2;
      let my = layout.contentY + layout.contentHeight / 2;
      if (rect && clientX != null) {
        mx = (clientX - rect.left - stageLeft) / viewScale;
        my = (clientY - rect.top - stageTop) / viewScale;
      }
      const w = Math.max(10, Math.min(layout.sheetWidth * 20, p.w * factor));
      const f = w / p.w;
      return { x: mx - (mx - p.x) * f, y: my - (my - p.y) * f, w };
    });
  }, [layout, stageLeft, stageTop, viewScale]);

  const handleWheel = (event) => {
    event.preventDefault();
    const fine = event.shiftKey ? 0.004 : 0.0015;
    zoomAt(Math.exp(-event.deltaY * fine), event.clientX, event.clientY);
  };

  // React's onWheel is passive; register a native non-passive listener so preventDefault works.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  });

  const onPointerDown = (event) => {
    if (!placement || event.button !== 0) return;
    dragRef.current = { id: event.pointerId, sx: event.clientX, sy: event.clientY, px: placement.x, py: placement.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    const d = dragRef.current;
    if (!d || d.id !== event.pointerId) return;
    setPlacement((p) => (p ? { ...p, x: d.px + (event.clientX - d.sx) / viewScale, y: d.py + (event.clientY - d.sy) / viewScale } : p));
  };
  const onPointerUp = (event) => {
    if (dragRef.current?.id === event.pointerId) dragRef.current = null;
  };

  const nudge = (dx, dy) => setPlacement((p) => (p ? { ...p, x: p.x + dx, y: p.y + dy } : p));

  useEffect(() => {
    const onKey = (event) => {
      if (busy) return;
      if (event.key === "Escape") { onCancel?.(); return; }
      if (event.target?.tagName === "INPUT") return;
      const step = event.shiftKey ? 5 : 0.5;
      if (event.key === "ArrowLeft") { event.preventDefault(); nudge(-step, 0); }
      if (event.key === "ArrowRight") { event.preventDefault(); nudge(step, 0); }
      if (event.key === "ArrowUp") { event.preventDefault(); nudge(0, -step); }
      if (event.key === "ArrowDown") { event.preventDefault(); nudge(0, step); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, busy]);

  const fitWhole = () => {
    setPlacement(fitPlacementToContent(sheet, layout, null));
    setDetectInfo("已将整张图铺满适配到刀模外框");
  };

  const fitPhysical = () => {
    const p = physicalPlacement(sheet, layout);
    if (p) {
      setPlacement(p);
      setDetectInfo(`已按 PDF 实际页面尺寸 ${Math.round(sheet.physicalWidthMm)} × ${Math.round(sheet.physicalHeightMm)} mm 1:1 放置`);
    }
  };

  const rotate = () => {
    const rotated = rotateSheet90(sheet);
    setSheet(rotated);
    const bounds = detectContentBounds(rotated);
    setPlacement(fitPlacementToContent(rotated, layout, bounds));
    setDetectInfo("已顺时针旋转 90° 并重新识别对齐");
  };

  const imgStyle = placement
    ? {
        left: placement.x * viewScale,
        top: placement.y * viewScale,
        width: placement.w * viewScale,
        height: placement.w * aspect * viewScale,
      }
    : { display: "none" };

  const mmPerPx = placement ? placement.w / sheet.width : 0;
  const effectiveDpi = mmPerPx > 0 ? Math.round(25.4 / mmPerPx) : 0;

  return (
    <div className="modal-backdrop sheet-align-backdrop" role="presentation">
      <section className="sheet-align-dialog" role="dialog" aria-modal="true" aria-labelledby="sheet-align-title">
        <header className="sheet-align-header">
          <div>
            <span>DIELINE ALIGN · 刀模对齐</span>
            <h2 id="sheet-align-title">对齐展开图与刀模线</h2>
            <p>
              {sheet.name} · {sheet.kind} · {sheet.width} × {sheet.height} px
              {sheet.pageCount > 1 ? ` · 共 ${sheet.pageCount} 页（使用第 1 页）` : ""}
              {effectiveDpi ? ` · 当前约 ${effectiveDpi} DPI` : ""}
            </p>
          </div>
          <button type="button" className="icon-close" disabled={busy} onClick={onCancel} aria-label="关闭">×</button>
        </header>

        <div className="sheet-align-toolbar">
          <button type="button" onClick={() => autoDetect()} title="识别图片中的有效内容边界并自动对齐到刀模外框">自动识别内容边界</button>
          <button type="button" onClick={fitWhole} title="将整张图片等比铺满到刀模外框">整图适配</button>
          {sheet.physicalWidthMm ? <button type="button" onClick={fitPhysical} title="PDF 已知实际页面尺寸，按 1:1 毫米放置">PDF 1:1 实际尺寸</button> : null}
          <button type="button" onClick={rotate} title="顺时针旋转图片 90°">旋转 90°</button>
          <span className="toolbar-gap" />
          <button type="button" onClick={() => zoomAt(1 / 1.02)} title="缩小 2%">−</button>
          <button type="button" onClick={() => zoomAt(1.02)} title="放大 2%">+</button>
          <label className="opacity-ctrl">
            刀线不透明度
            <input type="range" min="0.2" max="1" step="0.05" value={overlayOpacity} onChange={(e) => setOverlayOpacity(Number(e.target.value))} />
          </label>
        </div>

        <div
          className="sheet-align-viewport"
          ref={viewportRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="sheet-align-stage" style={{ left: stageLeft, top: stageTop, width: stageW, height: stageH }}>
            <img className="sheet-align-image" src={sheet.previewUrl} alt="展开图" draggable={false} style={imgStyle} />
            <svg
              className="sheet-align-overlay"
              viewBox={`0 0 ${layout.sheetWidth} ${layout.sheetHeight}`}
              width={stageW}
              height={stageH}
              style={{ opacity: overlayOpacity }}
            >
              <rect
                x={layout.contentX}
                y={layout.contentY}
                width={layout.contentWidth}
                height={layout.contentHeight}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={0.4}
                strokeDasharray="3 3"
              />
              {Object.entries(slots).flatMap(([faceId, list]) => list.map((slot) => {
                const p = slot.panel;
                const fs = Math.max(4, Math.min(p.width, p.height) * 0.12);
                return (
                  <g key={`${faceId}-${p.id}`}>
                    <rect x={p.x} y={p.y} width={p.width} height={p.height} fill="rgba(245, 158, 11, 0.10)" stroke="#f59e0b" strokeWidth={0.6} />
                    <text
                      x={p.x + p.width / 2}
                      y={p.y + p.height / 2}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={fs}
                      fill="#b45309"
                      stroke="#ffffff"
                      strokeWidth={fs * 0.18}
                      paintOrder="stroke"
                      fontWeight="700"
                    >
                      {FACE_LABELS[faceId]}{slot.rotate ? ` ↻${slot.rotate}°` : ""}
                    </text>
                  </g>
                );
              }))}
              {layout.foldLines.map((f, i) => (
                <line key={`f${i}`} x1={f.x1} y1={f.y1} x2={f.x2} y2={f.y2} stroke="#e11d48" strokeWidth={0.5} strokeDasharray="2.5 1.8" />
              ))}
              {layout.cutLines.map((c, i) => (
                <line key={`c${i}`} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke="#2563eb" strokeWidth={0.7} strokeLinecap="round" />
              ))}
              {(layout.holes || []).map((h, i) => <circle key={`h${i}`} cx={h.cx} cy={h.cy} r={h.r} fill="none" stroke="#2563eb" strokeWidth={0.5} />)}
              {(layout.cutouts || []).map((cut, i) => (cut.type === "rect"
                ? <rect key={`k${i}`} x={cut.x} y={cut.y} width={cut.width} height={cut.height} fill="none" stroke="#2563eb" strokeWidth={0.5} />
                : <polygon key={`k${i}`} points={euroSlotPolygon(cut).map((pt) => pt.join(",")).join(" ")} fill="none" stroke="#2563eb" strokeWidth={0.5} />))}
            </svg>
          </div>
        </div>

        <footer className="sheet-align-footer">
          <div className="sheet-align-hints">
            <p>{detectInfo || "拖动图片对准刀线；滚轮缩放（按住 Shift 加速）；方向键微调 0.5 mm（Shift 5 mm）。"}</p>
            <div className="sheet-align-checks">
              <label><input type="checkbox" checked={includeFlaps} onChange={(e) => setIncludeFlaps(e.target.checked)} /><span>稿件含折耳/糊口（取消则按纯六面展开对齐）</span></label>
              <label><input type="checkbox" checked={keepSheet} onChange={(e) => setKeepSheet(e.target.checked)} /><span>保留整版图用于 2D 印刷导出（折耳、糊口内容一并输出）</span></label>
            </div>
          </div>
          <div className="sheet-align-actions">
            <button type="button" onClick={onCancel} disabled={busy}>取消</button>
            <button
              type="button"
              className="primary-action"
              disabled={busy || !placement}
              onClick={() => onConfirm?.({ sheet, placement, includeFlaps, keepSheet, layout })}
            >
              {busy ? "正在切分..." : "确认切分并应用到六面"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
