import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const providers = require("../electron/ai-providers/index.cjs");

const checks = [];

function record(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
}

const emptySettings = {
  seedream: {},
};

const localPrompt = await providers.optimizePrompt({ input: { productName: "测试包装", style: "简约" } });
record(
  "local prompt organizer works without an API key",
  localPrompt?.ok === true && localPrompt?.provider === "local-template" && Boolean(localPrompt.prompt),
  localPrompt?.provider || JSON.stringify(localPrompt),
);

const seedream = await providers.testConnection({ settings: emptySettings, provider: "volcengine-seedream" });
record(
  "Doubao Seedream missing key returns real failure",
  seedream?.ok === false && Boolean(seedream.error),
  seedream?.error || JSON.stringify(seedream),
);

const generated = await providers.generateImage({ settings: emptySettings, prompt: "test" });
record(
  "Doubao Seedream generation missing key returns real failure",
  generated?.ok === false && Boolean(generated.error),
  generated?.error || JSON.stringify(generated),
);

let seedreamRequest = null;
const originalSeedreamFetch = global.fetch;
global.fetch = async (_url, options) => {
  seedreamRequest = JSON.parse(options.body);
  return new Response(JSON.stringify({ data: [{ b64_json: "dGVzdA==" }] }), { status: 200 });
};
const seedreamFive = await providers.generateImage({
  settings: { seedream: { apiKey: "test-key", endpoint: "https://example.invalid/images", model: "doubao-seedream-5-0-260128" } },
  prompt: "test",
});
global.fetch = originalSeedreamFetch;
record(
  "Seedream 5 Lite request uses the console-compatible URL response format",
  seedreamFive?.ok === true && seedreamRequest?.model === "doubao-seedream-5-0-260128" && seedreamRequest?.response_format === "url",
  JSON.stringify(seedreamRequest),
);

const originalFetch = global.fetch;
global.fetch = async () => new Response(JSON.stringify({ error: { message: "Your account has not activated the model service" } }), { status: 403 });
const unavailableModel = await providers.generateImage({
  settings: { seedream: { apiKey: "test-key", endpoint: "https://example.invalid/images", model: "doubao-seedream-4-0-250828" } },
  prompt: "test",
});
global.fetch = originalFetch;
record(
  "unactivated Seedream model returns actionable Chinese guidance",
  unavailableModel?.ok === false && unavailableModel.error?.includes("方舟账号开通"),
  unavailableModel?.error || JSON.stringify(unavailableModel),
);

const cancelController = new AbortController();
global.fetch = async (_url, options) => new Promise((_resolve, reject) => {
  options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
});
const canceledPromise = providers.generateImage({
  settings: { seedream: { apiKey: "test-key", endpoint: "https://example.invalid/images", model: "demo" } },
  prompt: "test",
  signal: cancelController.signal,
});
cancelController.abort();
const canceledImage = await canceledPromise;
global.fetch = originalFetch;
record(
  "image generation forwards cancellation to the provider request",
  canceledImage?.ok === false && canceledImage?.canceled === true,
  canceledImage?.error || JSON.stringify(canceledImage),
);

const agent = await providers.runPackagingAssistant({ settings: emptySettings, task: "direction", brief: "测试包装" });
record(
  "Agent Plan missing key returns real failure",
  agent?.ok === false && Boolean(agent.error),
  agent?.error || JSON.stringify(agent),
);

const deepseekAssistant = await providers.runPackagingAssistant({
  settings: { textProvider: "deepseek", deepseek: {} },
  task: "direction",
  brief: "测试包装",
});
record(
  "DeepSeek assistant uses its own missing-key validation",
  deepseekAssistant?.ok === false && deepseekAssistant.error?.includes("DeepSeek"),
  deepseekAssistant?.error || JSON.stringify(deepseekAssistant),
);

const customImage = await providers.generateImage({
  settings: { imageProvider: "openai-compatible", customImage: {} },
  prompt: "test",
});
record(
  "custom image provider uses its own missing-key validation",
  customImage?.ok === false && customImage.error?.includes("自定义生图"),
  customImage?.error || JSON.stringify(customImage),
);

const customTextConnection = await providers.testConnection({ settings: { customText: {} }, provider: "openai-compatible-text" });
record(
  "custom assistant connection check uses its own configuration",
  customTextConnection?.ok === false && customTextConnection.error?.includes("自定义助手"),
  customTextConnection?.error || JSON.stringify(customTextConnection),
);

global.fetch = async () => new Response(JSON.stringify({ status: "incomplete", output: [] }), { status: 200 });
const incompleteAgent = await providers.runPackagingAssistant({
  settings: { agentPlan: { apiKey: "test-key", baseUrl: "https://example.invalid/api", model: "ark-code-latest" } },
  task: "direction",
  brief: "测试包装",
});
global.fetch = originalFetch;
record(
  "incomplete Agent Plan response returns a retryable error",
  incompleteAgent?.ok === false && incompleteAgent.error?.includes("未完成最终输出"),
  incompleteAgent?.error || JSON.stringify(incompleteAgent),
);

const failed = checks.filter((check) => !check.ok);
if (failed.length > 0) {
  process.exitCode = 1;
}
