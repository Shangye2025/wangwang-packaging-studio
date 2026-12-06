export function SegmentedControl({ className, label, value, options, onChange, panelId }) {
  function navigate(event, index) {
    let next;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown": next = (index + 1) % options.length; break;
      case "ArrowLeft":
      case "ArrowUp": next = (index + options.length - 1) % options.length; break;
      case "Home": next = 0; break;
      case "End": next = options.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.parentElement.children[next].focus();
    if (options[next][0] !== value) onChange(options[next][0]);
  }

  return (
    <div className={className} role={panelId ? "tablist" : "radiogroup"} aria-label={label}>
      {options.map(([id, text], index) => (
        <button
          key={id}
          type="button"
          id={panelId ? `${panelId}-${id}` : undefined}
          role={panelId ? "tab" : "radio"}
          aria-selected={panelId ? id === value : undefined}
          aria-checked={panelId ? undefined : id === value}
          aria-controls={panelId}
          className={id === value ? "active" : ""}
          tabIndex={id === value ? 0 : -1}
          onClick={() => { if (id !== value) onChange(id); }}
          onKeyDown={(event) => navigate(event, index)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
