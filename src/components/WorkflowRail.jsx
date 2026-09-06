export function WorkflowRail({
  steps,
  activeStep,
  loadedCount,
  craftCount,
  dimensions,
  statuses,
  onSwitchStep,
}) {
  return (
    <aside className="workflow-panel">
      <nav className="step-list" aria-label="工作流程">
        {steps.map((step, index) => (
          <button
            className={`${activeStep === step.id ? "active" : ""} status-${statuses[step.id]?.state || "idle"}`.trim()}
            type="button"
            key={step.id}
            onClick={() => onSwitchStep(step.id)}
            title={statuses[step.id]?.issues?.join("；") || undefined}
          >
            <span className="step-index">{index + 1}</span>
            <strong>{step.label}</strong>
            <small>{step.description}</small>
            <em className="step-status">
              <i aria-hidden="true" />
              {statuses[step.id]?.label || "未开始"}
            </em>
          </button>
        ))}
      </nav>
      <section className="workflow-summary">
        <span>已载入 {loadedCount}/6 个印刷面</span>
        <span>{craftCount}/6 个工艺 mask</span>
        <span>{dimensions.length} x {dimensions.width} x {dimensions.height} mm</span>
      </section>
    </aside>
  );
}
