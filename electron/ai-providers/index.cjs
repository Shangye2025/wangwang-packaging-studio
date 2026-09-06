const seedream = require("./volcengine-seedream.cjs");
const agentPlan = require("./agent-plan.cjs");
const openAiCompatibleImage = require("./openai-compatible-image.cjs");

function buildPackagingPrompt(input = {}) {
  return [
    `产品名称：${input.productName || "未命名产品"}`,
    `产品类型：${input.productType || "包装产品"}`,
    `目标盒面：${input.faceLabel || "当前面"}`,
    `盒型：${input.boxTypeLabel || "包装盒"}`,
    `主色调：${input.mainColor || "由设计师决定"}`,
    `风格：${input.style || "商业包装设计"}`,
    `关键词：${input.keywords || "高级、清晰、适合印刷"}`,
    `补充要求：${input.requirements || "生成适合包装正面贴图的平面视觉，不要出现透视变形，不要加入真实摄影背景。"}`,
  ].join("\n");
}

async function optimizePrompt({ input }) {
  return { ok: true, prompt: buildPackagingPrompt(input), provider: "local-template" };
}

async function generateImage({ settings, prompt, signal }) {
  if (settings.imageProvider === "openai-compatible") return openAiCompatibleImage.generateImage({ settings, prompt, signal });
  return seedream.generateImage({ settings, prompt, signal });
}

async function runPackagingAssistant({ settings, task, brief, signal }) {
  if (settings.textProvider === "deepseek") {
    return agentPlan.runAssistantWithConfig({ config: settings.deepseek || {}, task, brief, providerLabel: "DeepSeek", signal });
  }
  if (settings.textProvider === "openai-compatible") {
    return agentPlan.runAssistantWithConfig({ config: settings.customText || {}, task, brief, providerLabel: "自定义助手", signal });
  }
  return agentPlan.runAssistant({ settings, task, brief, signal });
}

async function testConnection({ settings, provider }) {
  if (provider === "volcengine-seedream") return seedream.testConnection(settings);
  if (provider === "agent-plan") return agentPlan.testConnection(settings);
  if (provider === "deepseek") {
    if (!settings.deepseek?.apiKey) return { ok: false, error: "请先配置 DeepSeek API Key" };
    return { ok: true, message: "DeepSeek 配置已保存，将在首次生成时验证" };
  }
  if (provider === "openai-compatible-text") {
    if (!settings.customText?.apiKey) return { ok: false, error: "请先配置自定义助手 API Key" };
    return { ok: true, message: "自定义助手配置已保存，将在首次生成时验证" };
  }
  if (provider === "openai-compatible-image") {
    if (!settings.customImage?.apiKey) return { ok: false, error: "请先配置自定义生图 API Key" };
    return { ok: true, message: "自定义生图配置已保存，将在首次生成时验证" };
  }
  return { ok: false, error: `未知供应商：${provider}` };
}

module.exports = {
  buildPackagingPrompt,
  optimizePrompt,
  generateImage,
  runPackagingAssistant,
  testConnection,
};
