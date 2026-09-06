import { useEffect, useRef } from "react";
import { InspectorSection } from "./InspectorSection.jsx";

const assistantTasks = [
  ["direction", "包装方向"],
  ["copy", "六面文案"],
  ["craft", "工艺建议"],
  ["preflight", "印前检查"],
];

const taskStatusLabels = { running: "进行中", completed: "已完成", failed: "失败", canceled: "已取消" };

function AiTaskHistory({ tasks, currentTask, onCancel, onRetry, onSelect }) {
  if (tasks.length === 0) return null;
  return (
    <div className="ai-task-history">
      {currentTask && <button className="ai-cancel-task" type="button" onClick={() => onCancel(currentTask.id)}>取消当前任务</button>}
      <strong>最近任务</strong>
      {tasks.slice(0, 5).map((task) => (
        <div className={`ai-task-row status-${task.status}`} key={task.id}>
          <button type="button" disabled={!task.result} onClick={() => onSelect(task)}>
            <span>{task.taskType === "image" ? "图片" : "助手"} · {task.targetFace || "当前面"}</span>
            <small>{taskStatusLabels[task.status] || task.status}</small>
          </button>
          {(task.status === "failed" || task.status === "canceled") && <button type="button" onClick={() => onRetry(task)}>重试</button>}
        </div>
      ))}
    </div>
  );
}

export function AiInspector({
  desktopApi,
  aiSettings,
  aiBusy,
  workspaceMode,
  aiForm,
  aiPrompt,
  aiResult,
  assistantResult,
  assistantTask,
  aiMessage,
  aiWaitSeconds,
  projectName,
  selectedFace,
  faces,
  aiApplyFaceId,
  aiApplyLayerMode,
  onUpdateAiSetting,
  onUpdateAiProvider,
  onSaveAiSettings,
  onWorkspaceModeChange,
  onUpdateAiForm,
  onOptimizePrompt,
  onGenerateImage,
  onRunPackagingAssistant,
  onPromptChange,
  onApplyResult,
  onAiApplyFaceChange,
  onAiApplyLayerModeChange,
  onSaveAiResult,
  onApplyAssistantResult,
  aiTasks,
  currentAiTask,
  onCancelAiTask,
  onRetryAiTask,
  onSelectAiTask,
}) {
  const isAssistant = workspaceMode === "assistant";
  const assistantResultRef = useRef(null);
  const textProvider = aiSettings?.textProvider || "agent-plan";
  const imageProvider = aiSettings?.imageProvider || "volcengine-seedream";
  const assistantConfig = textProvider === "deepseek" ? aiSettings?.deepseek : textProvider === "openai-compatible" ? aiSettings?.customText : aiSettings?.agentPlan;
  const assistantSection = textProvider === "deepseek" ? "deepseek" : textProvider === "openai-compatible" ? "customText" : "agentPlan";
  const assistantLabel = textProvider === "deepseek" ? "DeepSeek" : textProvider === "openai-compatible" ? "自定义助手" : "Agent Plan";
  const imageConfig = imageProvider === "openai-compatible" ? aiSettings?.customImage : aiSettings?.seedream;
  const imageSection = imageProvider === "openai-compatible" ? "customImage" : "seedream";
  const imageLabel = imageProvider === "openai-compatible" ? "自定义生图" : "豆包 Seedream";

  useEffect(() => {
    if (!assistantResult) return;
    assistantResultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [assistantResult]);

  return (
    <section className="inspector-card ai-inspector-card">
      <div className="card-heading">
        <span>AI</span>
        <strong>AI 生成</strong>
      </div>
      <div className="ai-workspace-tabs" role="tablist" aria-label="AI 工作区">
        <button className={isAssistant ? "active" : ""} type="button" role="tab" aria-selected={isAssistant} onClick={() => onWorkspaceModeChange("assistant")}>包装助手</button>
        <button className={!isAssistant ? "active" : ""} type="button" role="tab" aria-selected={!isAssistant} onClick={() => onWorkspaceModeChange("image")}>生图</button>
      </div>
      <InspectorSection id={`ai-connection-${workspaceMode}`} title="连接设置" summary={isAssistant ? assistantLabel : imageLabel} defaultOpen={false}>
        {!desktopApi ? (
          <div className="status-note">AI 需要桌面版。浏览器开发版仅支持提示词编辑与导出。</div>
        ) : (
          <div className="ai-connection-settings">
          {isAssistant ? (
            <>
              <div className="provider-choice" aria-label="文字助手服务商">
                {[['agent-plan', 'Agent Plan'], ['deepseek', 'DeepSeek'], ['openai-compatible', '自定义']].map(([id, label]) => <button key={id} className={textProvider === id ? 'active' : ''} type="button" onClick={() => onUpdateAiProvider('textProvider', id)}>{label}</button>)}
              </div>
              <div className="ai-connection-row">
                <label className="ai-inline-key">{assistantLabel} Key
                  <input type="password" value={assistantConfig?.apiKey || ""} placeholder="API Key" onChange={(event) => onUpdateAiSetting(assistantSection, "apiKey", event.target.value)} />
                </label>
                <button className="primary-action" type="button" onClick={() => onSaveAiSettings(textProvider === 'deepseek' ? 'deepseek' : textProvider === 'openai-compatible' ? 'openai-compatible-text' : 'agent-plan')} disabled={aiBusy}>保存</button>
              </div>
              {textProvider === "openai-compatible" && <div className="ai-endpoint-grid"><input aria-label="自定义文字接口地址" value={assistantConfig?.baseUrl || ""} placeholder="https://api.example.com/v1" onChange={(event) => onUpdateAiSetting("customText", "baseUrl", event.target.value)} /><input aria-label="自定义文字模型" value={assistantConfig?.model || ""} placeholder="模型名称" onChange={(event) => onUpdateAiSetting("customText", "model", event.target.value)} /></div>}
            </>
          ) : (
            <>
              <div className="provider-choice" aria-label="生图服务商">
                {[['volcengine-seedream', '豆包 Seedream'], ['openai-compatible', '自定义兼容接口']].map(([id, label]) => <button key={id} className={imageProvider === id ? 'active' : ''} type="button" onClick={() => onUpdateAiProvider('imageProvider', id)}>{label}</button>)}
              </div>
              <div className="ai-connection-row">
                <label className="ai-inline-key">{imageLabel} Key
                  <input type="password" value={imageConfig?.apiKey || ""} placeholder="API Key" onChange={(event) => onUpdateAiSetting(imageSection, "apiKey", event.target.value)} />
                </label>
                <button className="primary-action" type="button" onClick={() => onSaveAiSettings(imageProvider === 'openai-compatible' ? 'openai-compatible-image' : 'volcengine-seedream')} disabled={aiBusy}>保存</button>
              </div>
              {imageProvider === "openai-compatible" && <div className="ai-endpoint-grid"><input aria-label="自定义生图接口地址" value={imageConfig?.endpoint || ""} placeholder="https://api.example.com/v1/images/generations" onChange={(event) => onUpdateAiSetting("customImage", "endpoint", event.target.value)} /><input aria-label="自定义生图模型" value={imageConfig?.model || ""} placeholder="模型名称" onChange={(event) => onUpdateAiSetting("customImage", "model", event.target.value)} /></div>}
            </>
          )}
          </div>
        )}
      </InspectorSection>
      <div className="ai-section-heading">
        <strong>包装方向</strong>
        <span>当前面：{selectedFace.label}</span>
      </div>
      <div className="ai-form-grid">
        <label className="select-label">产品名称
          <input value={aiForm.productName} placeholder={projectName} onChange={(event) => onUpdateAiForm("productName", event.target.value)} />
        </label>
        <label className="select-label">产品类型
          <input value={aiForm.productType} placeholder="如：礼盒、食品、护肤品" onChange={(event) => onUpdateAiForm("productType", event.target.value)} />
        </label>
        <label className="select-label">风格
          <input value={aiForm.style} onChange={(event) => onUpdateAiForm("style", event.target.value)} />
        </label>
        <label className="select-label">主色调
          <input value={aiForm.mainColor} placeholder="如：红金、薄荷绿、黑金" onChange={(event) => onUpdateAiForm("mainColor", event.target.value)} />
        </label>
        <label className="select-label wide">关键词
          <input value={aiForm.keywords} placeholder="高端、年轻、节日、科技感" onChange={(event) => onUpdateAiForm("keywords", event.target.value)} />
        </label>
        <label className="select-label wide">补充要求
          <textarea value={aiForm.requirements} onChange={(event) => onUpdateAiForm("requirements", event.target.value)} />
        </label>
      </div>
      {isAssistant ? (
        <>
          <div className="agent-task-grid">
            {assistantTasks.map(([task, label]) => <button key={task} type="button" onClick={() => onRunPackagingAssistant(task)} disabled={aiBusy}>{label}</button>)}
          </div>
          <InspectorSection id="ai-assistant-result" title="生成结果" summary={assistantResult ? "已有建议" : "等待生成"}>
            {assistantResult ? (
              <div className="assistant-result-card" ref={assistantResultRef}>
                <pre>{assistantResult}</pre>
                {assistantTask === "direction" && <button className="primary-action full" type="button" onClick={onApplyAssistantResult}>用于生图提示词</button>}
              </div>
            ) : <p className="hint-note">选择上方任务后，包装建议会保留在这里。</p>}
            {(aiBusy || aiMessage) && <p className="ai-inline-message" role="status">{aiBusy ? `正在生成包装建议 · 已等待 ${aiWaitSeconds} 秒` : aiMessage}</p>}
            <AiTaskHistory tasks={aiTasks} currentTask={currentAiTask} onCancel={onCancelAiTask} onRetry={onRetryAiTask} onSelect={onSelectAiTask} />
          </InspectorSection>
        </>
      ) : (
        <>
          <label className="select-label ai-prompt-field">生图提示词
            <textarea value={aiPrompt} onChange={(event) => onPromptChange(event.target.value)} placeholder="可先整理，也可直接手动输入提示词。" />
          </label>
          <InspectorSection id="ai-image-result" title="生成结果" summary={aiResult?.dataUrl ? "图片已生成" : "等待生成"}>
            {aiResult?.dataUrl ? (
              <div className="ai-result-card">
                <img src={aiResult.dataUrl} alt="AI 生成结果" />
                <div className="ai-apply-target">
                  <div className="ai-face-target-grid" aria-label="应用目标面">
                    {faces.map((face) => <button key={face.id} className={aiApplyFaceId === face.id ? "active" : ""} type="button" onClick={() => onAiApplyFaceChange(face.id)}>{face.label}</button>)}
                  </div>
                  <p className="ai-apply-hint">AI 成图仅用于印刷层。工艺层请在“工艺”页上传图形蒙版，软件会转换为单色工艺素材。</p>
                </div>
                <button className="primary-action full" type="button" onClick={() => onApplyResult(aiApplyFaceId, "print")}>应用到{faces.find((face) => face.id === aiApplyFaceId)?.label || selectedFace.label}印刷层</button>
                <button className="secondary-action full" type="button" onClick={onSaveAiResult}>保存图片</button>
              </div>
            ) : <p className="hint-note">生成图片后，可选择任意包装面应用或保存原图。</p>}
            {aiMessage && <p className="ai-inline-message" role="status">{aiMessage}</p>}
            <AiTaskHistory tasks={aiTasks} currentTask={currentAiTask} onCancel={onCancelAiTask} onRetry={onRetryAiTask} onSelect={onSelectAiTask} />
          </InspectorSection>
          <div className="ai-action-bar">
            <button type="button" onClick={onOptimizePrompt} disabled={aiBusy}>整理提示词</button>
            <button className="primary-action" type="button" aria-label={`${imageLabel} 生成图片`} onClick={() => onGenerateImage()} disabled={aiBusy}>生成图片</button>
          </div>
        </>
      )}
    </section>
  );
}
