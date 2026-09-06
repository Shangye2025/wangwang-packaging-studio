import { useId, useState } from "react";

function readSessionState(id, fallback) {
  try {
    const saved = sessionStorage.getItem(`inspector-section:${id}`);
    return saved === null ? fallback : saved === "open";
  } catch {
    return fallback;
  }
}

export function InspectorSection({ id, title, summary, defaultOpen = true, children }) {
  const generatedId = useId();
  const contentId = `${id || generatedId}-content`.replace(/[^a-zA-Z0-9_-]/g, "-");
  const [open, setOpen] = useState(() => readSessionState(id, defaultOpen));

  function toggle() {
    setOpen((current) => {
      const next = !current;
      try {
        sessionStorage.setItem(`inspector-section:${id}`, next ? "open" : "closed");
      } catch {
        // Session persistence is optional in restricted browser contexts.
      }
      return next;
    });
  }

  return (
    <section className={`inspector-section ${open ? "open" : "closed"}`}>
      <button
        className="inspector-section-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={toggle}
      >
        <span>
          <strong>{title}</strong>
          {summary && <small>{summary}</small>}
        </span>
        <i aria-hidden="true">⌄</i>
      </button>
      {open && <div className="inspector-section-content" id={contentId}>{children}</div>}
    </section>
  );
}
