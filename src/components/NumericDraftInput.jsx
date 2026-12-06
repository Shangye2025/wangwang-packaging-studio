import { useRef, useState } from "react";

export function NumericDraftInput({ value, onCommit, min, max, type = "number", ...props }) {
  const [draft, setDraft] = useState(null);
  const cancelled = useRef(false);

  function finish(event) {
    const raw = event.currentTarget.value.trim();
    const number = Number(raw);
    setDraft(null);
    if (!cancelled.current && draft !== null && raw && Number.isFinite(number) && number !== Number(value)) {
      const bounded = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, number));
      if (bounded !== Number(value)) onCommit(bounded);
    }
    cancelled.current = false;
  }

  return (
    <input
      {...props}
      type={type}
      inputMode="decimal"
      min={min}
      max={max}
      value={draft ?? value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        cancelled.current = event.key === "Escape";
        event.currentTarget.blur();
      }}
    />
  );
}
