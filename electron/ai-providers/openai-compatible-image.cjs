function extractImageData(data) {
  const first = Array.isArray(data?.data) ? data.data[0] : null;
  const url = first?.url || data?.url || data?.image_url;
  const b64 = first?.b64_json || first?.base64 || data?.b64_json || data?.base64;
  if (b64) return { dataUrl: `data:image/png;base64,${b64}` };
  if (url) return { url };
  return null;
}

async function imageUrlToDataUrl(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`图片下载失败：${response.status}`);
  const contentType = response.headers.get("content-type") || "image/png";
  const base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
  return `data:${contentType};base64,${base64}`;
}

async function generateImage({ settings, prompt, signal }) {
  const config = settings.customImage || {};
  if (!config.apiKey) return { ok: false, error: "请先配置自定义生图 API Key" };
  if (!prompt?.trim()) return { ok: false, error: "请输入生图提示词" };
  let response;
  try {
    response = await fetch(config.endpoint, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, prompt, size: config.size || "1024x1024", response_format: "b64_json" }),
    });
  } catch (error) {
    if (error.name === "AbortError") return { ok: false, canceled: true, error: "任务已取消" };
    return { ok: false, error: `自定义生图请求失败：${error.message}` };
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, error: data?.error?.message || data?.message || `自定义生图请求失败：${response.status}` };
  const image = extractImageData(data);
  if (!image) return { ok: false, error: "自定义生图返回中没有可用图片" };
  return { ok: true, dataUrl: image.dataUrl || await imageUrlToDataUrl(image.url, signal), raw: data };
}

module.exports = { generateImage };
