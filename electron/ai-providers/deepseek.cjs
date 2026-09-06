function trimBaseUrl(baseUrl = "https://api.deepseek.com") {
  return String(baseUrl).replace(/\/+$/, "");
}

async function optimizePrompt({ settings, input }) {
  const config = settings.deepseek || {};
  if (!config.apiKey) {
    return { ok: false, error: "请先配置 DeepSeek API Key" };
  }

  const response = await fetch(`${trimBaseUrl(config.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model || "deepseek-chat",
      messages: [
        {
          role: "system",
          content: "你是包装设计提示词专家。请把用户信息整理成适合图像生成模型的中文提示词，强调包装主视觉、构图、材质、印刷可落地，不要输出无关解释。",
        },
        {
          role: "user",
          content: input,
        },
      ],
      temperature: 0.7,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, error: data.error?.message || `DeepSeek 请求失败：${response.status}` };
  }
  return {
    ok: true,
    prompt: data.choices?.[0]?.message?.content?.trim() || "",
    raw: data,
  };
}

async function testConnection(settings) {
  const result = await optimizePrompt({
    settings,
    input: "为苹果礼盒包装生成一句简短提示词。",
  });
  return result.ok ? { ok: true, message: "DeepSeek 连接成功" } : result;
}

module.exports = {
  optimizePrompt,
  testConnection,
};
