import { useId, useState } from "react";

function readSessionState(id, fallback) {
  try {
    const saved = sessionStorage.getItem(`inspector-section:${id}`);
    return saved === null ? fallback : saved === "open";
  } catch {
    return fallback;
  }
}

export function InspectorSection(props) {
  return <Section key={props.id} {...props} />;
}

function Section({ id, title, summary, defaultOpen = true, children }) {
  const generatedId = useId();
  const contentId = `${id || generatedId}-content`.replace(/[^a-zA-Z0-9_-]/g, "-");
  const [open, setOpen] = useState(() => id ? readSessionState(id, defaultOpen) : defaultOpen);

  function toggle() {
    setOpen(!open);
    if (id) {
      try {
        sessionStorage.setItem(`inspector-section:${id}`, open ? "closed" : "open");
      } catch {
        // Session persistence is optional in restricted browser contexts.
      }
    }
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
        <span className="inspector-section-meta">
          <strong>{title}</strong>
          {summary && <small>{summary}</small>}
        </span>
        <span className="inspector-section-chevron" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M3.5 5.25L7 8.75L10.5 5.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {open && <div className="inspector-section-content" id={contentId}>{children}</div>}
    </section>
  );
}
