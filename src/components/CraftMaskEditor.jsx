import { useEffect, useRef, useState } from "react";

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = source;
  });
}

export function CraftMaskEditor({ faceLabel, aspect, initialDataUrl, onSave, onClose }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(null);
  const historyRef = useRef([]);
  const redoRef = useRef([]);
  const [tool, setTool] = useState("brush");
  const [size, setSize] = useState(36);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    const handlePointerDown = (event) => {
      if (!event.target.closest(".mask-editor")) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [onClose]);

  const pushHistory = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    historyRef.current = [...historyRef.current.slice(-11), canvas.toDataURL("image/png")];
    redoRef.current = [];
    setRevision((value) => value + 1);
  };

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    const width = 1600;
    const height = Math.max(420, Math.round(width / Math.max(aspect, 0.1)));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.fillStyle = "#000";
    context.fillRect(0, 0, width, height);
    const initialize = async () => {
      if (initialDataUrl) {
        try {
          const image = await loadImage(initialDataUrl);
          if (cancelled) return;
          context.drawImage(image, 0, 0, width, height);
        } catch {
          // Start from a blank mask when a legacy preview cannot be read.
        }
      }
      if (!cancelled) {
        historyRef.current = [canvas.toDataURL("image/png")];
        redoRef.current = [];
        setRevision((value) => value + 1);
      }
    };
    initialize();
    return () => { cancelled = true; };
  }, [aspect, initialDataUrl]);

  const point = (event) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  const drawShape = (context, mode, start, end) => {
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const width = Math.abs(end.x - start.x);
    const height = Math.abs(end.y - start.y);
    context.fillStyle = "#fff";
    if (mode === "rect") context.fillRect(x, y, width, height);
    if (mode === "ellipse") {
      context.beginPath();
      context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      context.fill();
    }
  };

  const onPointerDown = (event) => {
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const start = point(event);
    canvas.setPointerCapture(event.pointerId);
    drawingRef.current = { start, last: start, snapshot: context.getImageData(0, 0, canvas.width, canvas.height) };
    if (tool === "brush" || tool === "erase") {
      context.strokeStyle = tool === "erase" ? "#000" : "#fff";
      context.lineWidth = size;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(start.x, start.y);
      context.stroke();
    }
  };

  const onPointerMove = (event) => {
    const drawing = drawingRef.current;
    if (!drawing) return;
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const current = point(event);
    if (tool === "brush" || tool === "erase") {
      context.strokeStyle = tool === "erase" ? "#000" : "#fff";
      context.lineWidth = size;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.beginPath();
      context.moveTo(drawing.last.x, drawing.last.y);
      context.lineTo(current.x, current.y);
      context.stroke();
      drawing.last = current;
    } else {
      context.putImageData(drawing.snapshot, 0, 0);
      drawShape(context, tool, drawing.start, current);
    }
  };

  const finishDrawing = (event) => {
    const canvas = canvasRef.current;
    if (!drawingRef.current || !canvas) return;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    drawingRef.current = null;
    pushHistory();
  };

  const restore = async (dataUrl) => {
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    const image = await loadImage(dataUrl);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    setRevision((value) => value + 1);
  };

  const undo = async () => {
    if (historyRef.current.length <= 1) return;
    const current = historyRef.current.pop();
    redoRef.current.push(current);
    await restore(historyRef.current[historyRef.current.length - 1]);
  };

  const redo = async () => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(next);
    await restore(next);
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    pushHistory();
  };

  return (
    <div
      className="mask-editor-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="工艺蒙版编辑器"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="mask-editor">
        <header>
          <div><span>CRAFT MASK</span><strong>{faceLabel}工艺蒙版</strong></div>
          <button type="button" aria-label="关闭蒙版编辑器" onClick={onClose}>×</button>
        </header>
        <div className="mask-editor-toolbar">
          {[['brush', '画笔'], ['erase', '橡皮'], ['rect', '矩形'], ['ellipse', '椭圆']].map(([id, label]) => <button key={id} className={tool === id ? "active" : ""} type="button" onClick={() => setTool(id)}>{label}</button>)}
          <button type="button" onClick={undo} disabled={historyRef.current.length <= 1}>撤销</button>
          <button type="button" onClick={redo} disabled={redoRef.current.length === 0}>重做</button>
          <button className="danger" type="button" onClick={clear}>清空</button>
        </div>
        <label className="mask-editor-size">笔触 {size}px<input type="range" min="8" max="160" step="1" value={size} onChange={(event) => setSize(Number(event.target.value))} /></label>
        <div className="mask-canvas-shell"><canvas ref={canvasRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={finishDrawing} onPointerCancel={finishDrawing} /></div>
        <footer><span>白色表示施加工艺，黑色表示不施加工艺。</span><div><button type="button" onClick={onClose}>取消</button><button className="primary-action" type="button" onClick={() => onSave(canvasRef.current.toDataURL("image/png"))}>保存蒙版</button></div></footer>
        <i className="mask-editor-revision" aria-hidden="true">{revision}</i>
      </section>
    </div>
  );
}
