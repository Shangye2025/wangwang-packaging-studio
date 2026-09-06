import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function GlassSelect({ ariaLabel, options, value, onChange, disabled = false }) {
  const listId = useId();
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selectedOption = options[selectedIndex] || options[0];

  const updatePosition = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({ top: rect.bottom + 8, left: rect.left, width: rect.width });
  };

  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const choose = (nextValue) => {
    close(true);
    onChange(nextValue);
  };

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const onPointerDown = (event) => {
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) close();
    };
    const onViewportChange = () => updatePosition();
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open]);

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        close(true);
      }
      return;
    }
    const nextIndex = (delta) => (selectedIndex + delta + options.length) % options.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open) choose(options[nextIndex(event.key === "ArrowDown" ? 1 : -1)].value);
      else {
        updatePosition();
        setOpen(true);
      }
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      choose(options[event.key === "Home" ? 0 : options.length - 1].value);
    }
  };

  return (
    <div className="glass-select">
      <button
        ref={triggerRef}
        className="glass-select-trigger"
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => {
          if (open) close();
          else {
            updatePosition();
            setOpen(true);
          }
        }}
        onKeyDown={onKeyDown}
      >
        <span>{selectedOption?.label}</span>
        <i aria-hidden="true" />
      </button>
      {open && position && createPortal(
        <div ref={menuRef} id={listId} className="glass-select-menu" role="listbox" aria-label={ariaLabel} style={position}>
          {options.map((option) => (
            <button
              key={option.value}
              className={option.value === value ? "selected" : ""}
              type="button"
              role="option"
              aria-selected={option.value === value}
              onClick={() => choose(option.value)}
            >
              <span>{option.label}</span>
              {option.description && <small>{option.description}</small>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
