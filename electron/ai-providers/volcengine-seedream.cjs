function extractImageData(data) {
  const first = Array.isArray(data?.data) ? data.data[0] : null;
  const url = first?.url || data?.url || data?.image_url;
  const b64 = first?.b64_json || first?.base64 || data?.b64_json || data?.base64;
  if (b64) return { dataUrl: `data:image/png;base64,${b64}` };
  if (url) return { url };
  return null;
}

function formatArkError(data, status) {
  const message = data?.error?.message || data?.message || `Seedream request failed: ${status}`;
  if (/model and endpoint|not activated|activate the model service/i.test(message)) {
    return "豆包图片模型未在当前方舟账号开通。请在火山方舟模型广场开通对应的 Seedream 模型后重试。";
  }
  return message;
}

async function imageUrlToDataUrl(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`图片下载失败：${response.status}`);
  }
  const contentType = response.headers.get("content-type") || "image/png";
  const arrayBuffer = await response.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString("base64");
  return `data:${contentType};base64,${base64}`;
}

async function generateImage({ settings, prompt, signal }) {
  const config = settings.seedream || {};
  if (!config.apiKey) {
    return { ok: false, error: "请先配置豆包/火山 Seedream API Key" };
  }
  if (!prompt?.trim()) {
    return { ok: false, error: "请输入生图提示词" };
  }

  let response;
  try {
    response = await fetch(config.endpoint, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, prompt, size: config.size || "2K", response_format: "url", stream: false, watermark: true }),
    });
  } catch (error) {
    if (error.name === "AbortError") return { ok: false, canceled: true, error: "任务已取消" };
    return { ok: false, error: `Seedream 请求失败：${error.message}` };
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, error: formatArkError(data, response.status) };
  }

  const image = extractImageData(data);
  if (!image) {
    return { ok: false, error: "Seedream 返回中没有找到图片数据" };
  }

  const dataUrl = image.dataUrl || await imageUrlToDataUrl(image.url, signal);
  return { ok: true, dataUrl, raw: data };
}

async function testConnection(settings) {
  const config = settings.seedream || {};
  if (!config.apiKey) {
    return { ok: false, error: "请先配置豆包/火山 Seedream API Key" };
  }
  return { ok: true, message: "Seedream 配置已保存；生图接口将在生成时验证" };
}

module.exports = {
  generateImage,
  testConnection,
};
