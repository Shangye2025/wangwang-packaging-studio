function trimBaseUrl(value) {
  return String(value || "https://ark.cn-beijing.volces.com/api/plan/v3").replace(/\/+$/, "");
}

function extractChatText(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map((part) => part?.text || part?.content || "").filter(Boolean).join("\n").trim();
  return "";
}

function extractResponseText(payload) {
  if (typeof payload?.output_text === "string") return payload.output_text.trim();
  const output = Array.isArray(payload?.output) ? payload.output : [];
  const parts = output.flatMap((item) => Array.isArray(item?.content) ? item.content : []);
  const text = parts.map((part) => part?.text || part?.text?.value || "").filter(Boolean).join("\n");
  if (text.trim()) return text.trim();
  return "";
}

function buildAssistantInstructions(task) {
  const taskMap = {
    direction: "只输出 4 条包装方向：定位、主色、主视觉、版式。每条不超过 28 个中文字符，不要解释。",
    copy: "输出顶面、正面、右侧、左侧、背面、底面各 1 句文案建议。每句不超过 24 个中文字符；缺少的法定或生产信息标记为待确认，禁止编造。",
    craft: "只输出 3 条工艺建议：纸张、膜面、工艺。每条不超过 28 个中文字符，包含一个生产注意点。",
    preflight: "只输出 4 条印前风险：信息、可读性、条码留白、工艺/出血。每条不超过 28 个中文字符；不保证合规。",
  };
  return [
    "你是专业包装设计助手。回答使用简体中文，直接给结论，不展示思考过程。",
    taskMap[task] || taskMap.direction,
    "只使用用户提供的事实；不编造品牌资质、法规结论、产品规格或生产参数。",
  ].join("\n");
}

async function runAssistantWithConfig({ config = {}, task, brief, providerLabel = "Agent Plan", signal: externalSignal }) {
  if (!config.apiKey) return { ok: false, error: `请先配置 ${providerLabel} API Key` };
  const model = !config.model || config.model === "ark-code-latest" ? "doubao-seed-2.0-code" : config.model;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  const signal = externalSignal ? AbortSignal.any([controller.signal, externalSignal]) : controller.signal;
  let response;
  try {
    response = await fetch(`${trimBaseUrl(config.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: buildAssistantInstructions(task) },
          { role: "user", content: brief },
        ],
        max_tokens: 320,
      }),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError" && externalSignal?.aborted) return { ok: false, canceled: true, error: "任务已取消" };
    if (error.name === "AbortError") return { ok: false, error: "包装助手响应超过 45 秒，请稍后重试" };
    return { ok: false, error: `${providerLabel} 请求失败：${error.message}` };
  } finally {
    clearTimeout(timeout);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, error: data?.error?.message || data?.message || `${providerLabel} 请求失败：${response.status}` };
  if (data?.status === "incomplete") return { ok: false, error: "包装助手未完成最终输出，请稍后重试" };
  const content = extractChatText(data) || extractResponseText(data);
  if (!content) return { ok: false, error: `${providerLabel} 返回中没有可用文本` };
  return { ok: true, content, raw: data };
}

async function runAssistant({ settings, task, brief, signal }) {
  return runAssistantWithConfig({ config: settings.agentPlan || {}, task, brief, providerLabel: "Agent Plan", signal });
}

async function testConnection(settings) {
  const config = settings.agentPlan || {};
  if (!config.apiKey) return { ok: false, error: "请先配置 Agent Plan 专属 API Key" };
  return { ok: true, message: "Agent Plan Key 已保存，首次生成时将验证连接" };
}

module.exports = { runAssistant, runAssistantWithConfig, testConnection };
