export function ToastStack({ toasts, onDismiss }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <button className={`toast toast-${toast.kind}`} type="button" key={toast.id} onClick={() => onDismiss(toast.id)}>
          <span>{toast.kind === "error" ? "!" : toast.kind === "busy" ? "..." : "✓"}</span>
          <strong>{toast.message}</strong>
        </button>
      ))}
    </div>
  );
}
