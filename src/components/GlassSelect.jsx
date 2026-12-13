import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function GlassSelect({
  ariaLabel,
  options,
  value,
  onChange,
  disabled = false,
  compact = false,
  className = "",
}) {
  const listId = useId();
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const [highlightedIndex, setHighlightedIndex] = useState(selectedIndex);
  const selectedOption = options[selectedIndex] || options[0];

  const updatePosition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const gap = 6;
    const margin = 10;
    const hasDescriptions = options.some((opt) => Boolean(opt.description));
    const minMenuWidth = hasDescriptions ? Math.min(340, viewportW - margin * 2) : 160;
    const menuWidth = Math.min(Math.max(rect.width, minMenuWidth), viewportW - margin * 2);
    const clampedLeft = Math.max(margin, Math.min(rect.left, viewportW - menuWidth - margin));

    const spaceBelow = viewportH - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const estimatedHeight = Math.min(360, options.length * (hasDescriptions ? 64 : 40) + 14);
    const openUpward = spaceBelow < Math.min(estimatedHeight, 220) && spaceAbove > spaceBelow;

    if (openUpward) {
      setPosition({
        left: clampedLeft,
        width: menuWidth,
        bottom: viewportH - rect.top + gap,
        maxHeight: Math.max(120, Math.min(360, spaceAbove)),
        placement: "top",
      });
    } else {
      setPosition({
        left: clampedLeft,
        width: menuWidth,
        top: rect.bottom + gap,
        maxHeight: Math.max(120, Math.min(360, spaceBelow)),
        placement: "bottom",
      });
    }
  }, [options]);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const choose = useCallback((nextValue) => {
    close(true);
    if (nextValue !== value) onChange(nextValue);
  }, [close, onChange, value]);

  const openMenu = useCallback(() => {
    setHighlightedIndex(selectedIndex);
    updatePosition();
    setOpen(true);
  }, [selectedIndex, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    const onPointerDown = (event) => {
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) {
        close(false);
      }
    };
    const onScroll = (event) => {
      // Scrolling inside the dropdown menu itself must not reposition or fight user scroll.
      if (menuRef.current?.contains(event.target)) return;
      const trigger = triggerRef.current;
      if (!trigger || !event.target?.contains?.(trigger)) return;
      const anchor = trigger.getBoundingClientRect();
      const viewport = event.target.getBoundingClientRect?.() || {top:0,bottom:window.innerHeight};
      if (anchor.bottom <= viewport.top || anchor.top >= viewport.bottom) close(false);
      else updatePosition();
    };
    const onResize = () => updatePosition();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onPointerDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onPointerDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, close, updatePosition]);

  // Keep the highlighted/selected option scrolled into view inside the listbox.
  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const item = menuRef.current.children[highlightedIndex];
    item?.scrollIntoView({ block: "nearest", container: "nearest" });
  }, [open, highlightedIndex]);

  const onKeyDown = (event) => {
    if (event.key === "Tab" && open) {
      close(false);
      return;
    }
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        close(true);
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((idx) => (idx + delta + options.length) % options.length);
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const targetIdx = event.key === "Home" ? 0 : options.length - 1;
      if (open) setHighlightedIndex(targetIdx);
      else choose(options[targetIdx].value);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && open) {
      event.preventDefault();
      const activeOpt = options[highlightedIndex];
      if (activeOpt) choose(activeOpt.value);
    }
  };

  const menuStyle = position
    ? {
        left: position.left,
        width: position.width,
        maxHeight: position.maxHeight,
        ...(position.top !== undefined ? { top: position.top } : { bottom: position.bottom }),
      }
    : undefined;

  return (
    <div className={`glass-select ${compact ? "is-compact" : ""} ${open ? "is-open" : ""} ${className}`.trim()}>
      <button
        ref={triggerRef}
        className="glass-select-trigger"
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        role="combobox"
        aria-activedescendant={open ? `${listId}-${highlightedIndex}` : undefined}
        disabled={disabled || !options.length}
        onClick={() => {
          if (open) close(false);
          else openMenu();
        }}
        onKeyDown={onKeyDown}
      >
        <span className="glass-select-value">{selectedOption?.label}</span>
        <i className="glass-select-chevron" aria-hidden="true" />
      </button>
      {open && menuStyle && createPortal(
        <div
          ref={menuRef}
          id={listId}
          className={`glass-select-menu ${position.placement === "top" ? "is-upward" : ""}`}
          role="listbox"
          aria-label={ariaLabel}
          style={menuStyle}
        >
          {options.map((option, idx) => {
            const isSelected = option.value === value;
            const isHighlighted = idx === highlightedIndex;
            return (
              <button
                key={option.value}
                id={`${listId}-${idx}`}
                className={`glass-select-option ${isSelected ? "selected" : ""} ${isHighlighted ? "highlighted" : ""}`.trim()}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setHighlightedIndex(idx)}
                onClick={() => choose(option.value)}
              >
                <span className="glass-select-option-head">
                  <span className="glass-select-option-label">{option.label}</span>
                  {isSelected && <span className="glass-select-check" aria-hidden="true">✓</span>}
                </span>
                {option.description && <small className="glass-select-option-desc">{option.description}</small>}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
