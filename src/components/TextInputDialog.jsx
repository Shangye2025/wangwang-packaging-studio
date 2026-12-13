import { useEffect, useRef, useState } from "react";

export function TextInputDialog({ open, title, label, initialValue = "", confirmLabel = "确定", onCancel, onConfirm }) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return undefined;
    setValue(initialValue);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !event.isComposing) cancelRef.current();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [initialValue, open]);

  if (!open) return null;

  const submit = (event) => {
    event.preventDefault();
    const name = value.trim();
    if (name) onConfirm(name);
  };

  return (
    <div
      className="text-input-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section className="text-input-dialog-panel" role="dialog" aria-modal="true" aria-labelledby="text-input-dialog-title">
        <form onSubmit={submit} onKeyDown={event => {
          if (event.key !== "Tab") return;
          const fields = event.currentTarget.querySelectorAll("input,button:not(:disabled)");
          const first = fields[0], last = fields[fields.length - 1];
          if (event.shiftKey && event.target === first) { event.preventDefault(); last.focus(); }
          if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
        }}>
          <header>
            <span>PROJECT</span>
            <h2 id="text-input-dialog-title">{title}</h2>
          </header>
          <label htmlFor="text-input-dialog-value">{label}</label>
          <input
            id="text-input-dialog-value"
            ref={inputRef}
            value={value}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => setValue(event.target.value)}
          />
          <div className="text-input-dialog-actions">
            <button type="button" onClick={onCancel}>取消</button>
            <button className="primary-action" type="submit" disabled={!value.trim()}>{confirmLabel}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
