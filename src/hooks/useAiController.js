import { useEffect, useRef } from "react";
import {
  AI_TASK_STORAGE_KEY,
  appendAiTask,
  createAiTask,
  finishAiTask,
  serializeAiTaskHistory,
} from "../domain/ai-task-history.js";
import { downloadBlobFile, faces, safeFileName } from "../utils/studio.js";

export function useAiController({
  desktopApi,
  projectHistory,
  markDirty,
  rememberDownloadsFolder,
  projectName,
  selectedFace,
  selectedBoxType,
  aiSettings, setAiSettings,
  aiWorkspaceMode, setAiWorkspaceMode,
  aiForm, setAiForm,
  aiPrompt, setAiPrompt,
  aiResult, setAiResult,
  aiApplyFaceId,
  aiApplyLayerMode,
  assistantResult, setAssistantResult,
  setAssistantTask,
  setAiMessage,
  setAiBusy,
  setAiWaitSeconds,
  aiTasks, setAiTasks,
  setTextures,
}) {
  const aiTimerRef = useRef(null);
  const currentAiTaskRef = useRef(null);

  useEffect(() => {
    if (!desktopApi?.getAiSettings) return;
    desktopApi.getAiSettings()
      .then(setAiSettings)
      .catch((error) => setAiMessage(`AI 设置读取失败：${error.message}`));
  }, [desktopApi, setAiMessage, setAiSettings]);

  useEffect(() => () => window.clearInterval(aiTimerRef.current), []);

  useEffect(() => {
    try {
      localStorage.setItem(AI_TASK_STORAGE_KEY, serializeAiTaskHistory(aiTasks));
    } catch {
      // History persistence is optional; active AI work must remain usable.
    }
  }, [aiTasks]);

  function updateAiSetting(section, key, value) {
    setAiSettings((current) => ({ ...current, [section]: { ...(current?.[section] || {}), [key]: value } }));
  }

  function updateAiProvider(key, value) {
    setAiSettings((current) => ({ ...current, [key]: value }));
  }

  function updateAiForm(key, value) {
    setAiForm((current) => ({ ...current, [key]: value }));
  }

  async function saveAiSettings(provider = "volcengine-seedream") {
    if (!desktopApi?.saveAiSettings || !aiSettings) return;
    setAiBusy(true);
    setAiMessage("正在保存 AI 设置...");
    try {
      const result = await desktopApi.saveAiSettings(aiSettings);
      setAiSettings(result);
      const connection = await desktopApi.testAiConnection(provider);
      const providerName = {
        "agent-plan": "Agent Plan", deepseek: "DeepSeek", "openai-compatible-text": "自定义助手",
        "volcengine-seedream": "豆包生图", "openai-compatible-image": "自定义生图",
      }[provider] || "AI";
      setAiMessage(connection.ok ? `${providerName} 配置已保存` : `${providerName} 配置已保存，但检测未通过：${connection.error}`);
    } catch (error) {
      setAiMessage(`AI 设置保存失败：${error.message}`);
    } finally {
      setAiBusy(false);
    }
  }

  function buildLocalAiPrompt() {
    return [
      `产品名称：${aiForm.productName || projectName || "未命名产品"}`,
      `产品类型：${aiForm.productType || "包装产品"}`,
      `当前盒面：${selectedFace.label}`,
      `盒型：${selectedBoxType.label}`,
      `风格：${aiForm.style || "高端商业包装"}`,
      `主色调：${aiForm.mainColor || "由模型决定"}`,
      `关键词：${aiForm.keywords || "清晰、商业化、适合印刷"}`,
      `补充要求：${aiForm.requirements || "生成适合包装贴图的平面视觉，不要出现真实摄影背景。"}`,
    ].join("\n");
  }

  function buildAssistantBrief() {
    return [
      `产品：${aiForm.productName || projectName || "未命名产品"}`,
      `类型：${aiForm.productType || "包装产品"}`,
      `当前面：${selectedFace.label}`,
      `盒型：${selectedBoxType.label}`,
      `风格：${aiForm.style || "高端商业包装"}`,
      `主色：${aiForm.mainColor || "待定"}`,
      `关键词：${aiForm.keywords || "待定"}`,
      aiForm.requirements ? `补充：${aiForm.requirements}` : "",
    ].filter(Boolean).join("\n");
  }

  function optimizeAiPrompt() {
    setAiPrompt(buildLocalAiPrompt());
    setAiMessage("提示词已按包装设计字段整理，可继续修改或直接生图");
  }

  async function runPackagingAssistant(task) {
    const brief = buildAssistantBrief();
    if (!desktopApi?.runPackagingAssistant) {
      setAiMessage("当前环境没有桌面 Agent Plan 接口，请使用桌面版");
      return;
    }
    const taskRecord = createAiTask({
      provider: aiSettings?.textProvider || "agent-plan",
      model: aiSettings?.textProvider === "deepseek" ? aiSettings?.deepseek?.model : aiSettings?.textProvider === "openai-compatible" ? aiSettings?.customText?.model : aiSettings?.agentPlan?.model,
      taskType: "assistant", assistantTask: task, prompt: brief, targetFace: selectedFace.id,
    });
    currentAiTaskRef.current = taskRecord.id;
    setAiTasks((history) => appendAiTask(history, taskRecord));
    setAiBusy(true);
    setAiWaitSeconds(0);
    window.clearInterval(aiTimerRef.current);
    aiTimerRef.current = window.setInterval(() => setAiWaitSeconds((seconds) => seconds + 1), 1000);
    setAiMessage("正在生成包装建议...");
    try {
      const result = await desktopApi.runPackagingAssistant({ task, brief, taskId: taskRecord.id });
      if (!result.ok) {
        setAiTasks((history) => appendAiTask(history, finishAiTask(taskRecord, result.canceled ? "canceled" : "failed", { error: result.error, retryable: true })));
        setAiMessage(`包装助手失败：${result.error}`);
        return;
      }
      setAssistantResult(result.content);
      setAssistantTask(task);
      setAiTasks((history) => appendAiTask(history, finishAiTask(taskRecord, "completed", { result: { content: result.content }, resultReference: `assistant-${taskRecord.id}` })));
      setAiMessage("包装建议已生成，请确认后使用");
    } catch (error) {
      setAiTasks((history) => appendAiTask(history, finishAiTask(taskRecord, "failed", { error: error.message, retryable: true })));
      setAiMessage(`包装助手失败：${error.message}`);
    } finally {
      window.clearInterval(aiTimerRef.current);
      aiTimerRef.current = null;
      setAiBusy(false);
      if (currentAiTaskRef.current === taskRecord.id) currentAiTaskRef.current = null;
    }
  }

  function applyAssistantResultToPrompt() {
    if (!assistantResult) return;
    setAiPrompt(assistantResult);
    setAiWorkspaceMode("image");
    setAiMessage("已复制建议到生图提示词，请确认后生成图片");
  }

  async function generateAiImage(promptOverride = "") {
    const prompt = typeof promptOverride === "string" && promptOverride ? promptOverride : aiPrompt || buildLocalAiPrompt();
    if (!desktopApi?.generateAiImage) {
      setAiMessage("当前环境没有桌面生图接口，请使用桌面版并配置豆包 / 火山方舟 API Key");
      return;
    }
    const taskRecord = createAiTask({
      provider: aiSettings?.imageProvider || "volcengine-seedream",
      model: aiSettings?.imageProvider === "openai-compatible" ? aiSettings?.customImage?.model : aiSettings?.seedream?.model,
      taskType: "image", prompt, targetFace: aiApplyFaceId,
    });
    currentAiTaskRef.current = taskRecord.id;
    setAiTasks((history) => appendAiTask(history, taskRecord));
    setAiBusy(true);
    setAiMessage("正在生成图片...");
    try {
      const result = await desktopApi.generateAiImage({ prompt, taskId: taskRecord.id });
      if (!result.ok) {
        setAiTasks((history) => appendAiTask(history, finishAiTask(taskRecord, result.canceled ? "canceled" : "failed", { error: result.error, retryable: true })));
        setAiMessage(`生图失败：${result.error}`);
        return;
      }
      const generatedResult = { dataUrl: result.dataUrl, prompt, name: `${selectedFace.id}-ai-generated.png` };
      setAiResult(generatedResult);
      setAiTasks((history) => appendAiTask(history, finishAiTask(taskRecord, "completed", { result: generatedResult, resultReference: `image-${taskRecord.id}` })));
      setAiMessage("图片生成完成，可应用到当前面");
    } catch (error) {
      setAiTasks((history) => appendAiTask(history, finishAiTask(taskRecord, "failed", { error: error.message, retryable: true })));
      setAiMessage(`生图失败：${error.message}`);
    } finally {
      setAiBusy(false);
      if (currentAiTaskRef.current === taskRecord.id) currentAiTaskRef.current = null;
    }
  }

  async function cancelAiTask(taskId) {
    if (!desktopApi?.cancelAiTask || !taskId) return;
    const result = await desktopApi.cancelAiTask(taskId);
    setAiMessage(result.ok ? "正在取消 AI 任务..." : result.error);
  }

  function retryAiTask(task) {
    if (task.taskType === "image") {
      setAiWorkspaceMode("image");
      setAiPrompt(task.prompt);
      generateAiImage(task.prompt);
    } else {
      setAiWorkspaceMode("assistant");
      runPackagingAssistant(task.assistantTask || "direction");
    }
  }

  function selectAiTask(task) {
    if (task.taskType === "image" && task.result?.dataUrl) {
      setAiWorkspaceMode("image");
      setAiResult(task.result);
    } else if (task.result?.content) {
      setAiWorkspaceMode("assistant");
      setAssistantResult(task.result.content);
      setAssistantTask(task.assistantTask || "direction");
    }
  }

  async function applyAiResultToFace(targetFaceId = aiApplyFaceId, targetLayerMode = aiApplyLayerMode) {
    if (!aiResult?.dataUrl) return;
    projectHistory.checkpoint("应用 AI 图片");
    const layer = {
      name: aiResult.name, url: aiResult.dataUrl, rotation: 0, flipX: false, flipY: false,
      fit: "contain", scale: 1, offsetX: 0, offsetY: 0,
    };
    setTextures((current) => ({ ...current, [targetFaceId]: layer }));
    markDirty();
    const targetFace = faces.find((face) => face.id === targetFaceId) || selectedFace;
    setAiMessage(`已应用到${targetFace.label}印刷层`);
  }

  function saveAiResultImage() {
    if (!aiResult?.dataUrl) return;
    const mime = aiResult.dataUrl.match(/^data:([^;,]+)/)?.[1] || "image/png";
    const extension = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
    const [, encoded = ""] = aiResult.dataUrl.split(",");
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    downloadBlobFile(new Blob([bytes], { type: mime }), `${safeFileName(projectName)}-${aiApplyFaceId}-ai.${extension}`);
    setAiMessage("生成图片已保存到下载目录");
    if (desktopApi) rememberDownloadsFolder();
  }

  return {
    currentAiTask: aiTasks.find((task) => task.id === currentAiTaskRef.current && task.status === "running") || null,
    updateAiSetting,
    updateAiProvider,
    updateAiForm,
    saveAiSettings,
    optimizeAiPrompt,
    runPackagingAssistant,
    applyAssistantResultToPrompt,
    generateAiImage,
    cancelAiTask,
    retryAiTask,
    selectAiTask,
    applyAiResultToFace,
    saveAiResultImage,
  };
}
