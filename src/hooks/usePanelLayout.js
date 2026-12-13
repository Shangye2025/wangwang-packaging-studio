import { useEffect, useState } from "react";

const WIDTH_KEY = "packaging-studio-inspector-width";

export function usePanelLayout() {
  const [inspectorWidth, setInspectorWidth] = useState(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(saved) && saved >= 300 ? Math.min(520, saved) : 358;
  });
  const [focusPreview, setFocusPreview] = useState(false);

  useEffect(() => {
    localStorage.setItem(WIDTH_KEY, String(inspectorWidth));
  }, [inspectorWidth]);

  function startResize(event) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = event.currentTarget.parentElement?.getBoundingClientRect().width || inspectorWidth;
    const move = (moveEvent) => setInspectorWidth(Math.max(300, Math.min(520, startWidth - (moveEvent.clientX - startX))));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }

  return { inspectorWidth, focusPreview, setFocusPreview, startResize };
}
