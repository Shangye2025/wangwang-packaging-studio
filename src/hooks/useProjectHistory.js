import { useCallback, useRef, useState } from "react";

function clone(value) {
  // Data URLs can be tens of MB. Copy mutable containers while sharing
  // immutable string values across edits and independently restored states.
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(clone);
  if (Object.getPrototypeOf(value) !== Object.prototype) return structuredClone(value);
  return Object.fromEntries(Object.entries(value).map(([key,item]) => [key, clone(item)]));
}

export function createProjectHistoryStore({ limit = 30 } = {}) {
  let past = [];
  let future = [];
  let lastEditAt = null;

  return {
    checkpoint(snapshot, label = "项目修改", coalesceMs = 0, key = label) {
      const now = Date.now();
      const latest = past[past.length - 1];
      if (coalesceMs > 0 && lastEditAt !== null && latest?.label === label && latest.key === key && now - lastEditAt <= coalesceMs) {
        lastEditAt = now;
        return false;
      }
      past.push({ snapshot: clone(snapshot), label, key, createdAt: now });
      lastEditAt = coalesceMs > 0 ? now : null;
      if (past.length > limit) past = past.slice(-limit);
      future = [];
      return true;
    },
    undo(currentSnapshot) {
      const target = past.pop();
      if (!target) return null;
      lastEditAt = null;
      future.unshift({ snapshot: clone(currentSnapshot), label: target.label, createdAt: Date.now() });
      return { ...target, snapshot: clone(target.snapshot) };
    },
    redo(currentSnapshot) {
      const target = future.shift();
      if (!target) return null;
      lastEditAt = null;
      past.push({ snapshot: clone(currentSnapshot), label: target.label, createdAt: Date.now() });
      return { ...target, snapshot: clone(target.snapshot) };
    },
    clear() {
      past = [];
      future = [];
      lastEditAt = null;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    inspect: () => ({ past: clone(past), future: clone(future) }),
  };
}

export function useProjectHistory({ capture, restore, limit = 30, initialStore }) {
  const captureRef = useRef(capture);
  const restoreRef = useRef(restore);
  const storeRef = useRef(null);
  const [, render] = useState(0);
  captureRef.current = capture;
  restoreRef.current = restore;
  if (!storeRef.current) storeRef.current = initialStore || createProjectHistoryStore({ limit });

  const refresh = useCallback(() => render((value) => value + 1), []);
  const checkpoint = useCallback((label, coalesceMs = 0, key) => {
    const added = storeRef.current.checkpoint(captureRef.current(), label, coalesceMs, key);
    if (added) refresh();
  }, [refresh]);
  const undo = useCallback(() => {
    const entry = storeRef.current.undo(captureRef.current());
    if (!entry) return null;
    restoreRef.current(entry.snapshot);
    refresh();
    return entry;
  }, [refresh]);
  const redo = useCallback(() => {
    const entry = storeRef.current.redo(captureRef.current());
    if (!entry) return null;
    restoreRef.current(entry.snapshot);
    refresh();
    return entry;
  }, [refresh]);
  const clear = useCallback(() => {
    storeRef.current.clear();
    refresh();
  }, [refresh]);

  return {
    store: storeRef.current,
    checkpoint,
    undo,
    redo,
    clear,
    canUndo: storeRef.current.canUndo(),
    canRedo: storeRef.current.canRedo(),
  };
}
