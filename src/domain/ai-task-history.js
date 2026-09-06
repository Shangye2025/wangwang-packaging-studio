const SECRET_KEY = /(api[-_]?key|authorization|access[-_]?token|secret|password)/i;
export const AI_TASK_STORAGE_KEY = "packaging-studio-ai-task-history";

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !SECRET_KEY.test(key))
    .map(([key, child]) => [key, sanitize(child)]));
}

export function createAiTask(input = {}) {
  const safe = sanitize(input);
  return {
    id: safe.id || crypto.randomUUID(),
    provider: safe.provider || "unknown",
    model: safe.model || "",
    taskType: safe.taskType || "image",
    assistantTask: safe.assistantTask || "",
    prompt: safe.prompt || "",
    targetFace: safe.targetFace || "",
    status: "running",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    retryable: false,
  };
}

export function finishAiTask(task, status, details = {}) {
  return sanitize({
    ...task,
    ...details,
    status,
    finishedAt: new Date().toISOString(),
  });
}

export function appendAiTask(history, task, limit = 20) {
  return [sanitize(task), ...history.filter((item) => item.id !== task.id)].slice(0, limit);
}

function sanitizeForStorage(value) {
  if (Array.isArray(value)) return value.map(sanitizeForStorage).filter((child) => child !== undefined);
  if (typeof value === "string" && /^data:/i.test(value)) return undefined;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !SECRET_KEY.test(key))
    .map(([key, child]) => [key, sanitizeForStorage(child)])
    .filter(([, child]) => child !== undefined));
}

export function serializeAiTaskHistory(history, limit = 20) {
  const records = Array.isArray(history) ? history : [];
  return JSON.stringify(records.slice(0, limit).map(sanitizeForStorage));
}

export function restoreAiTaskHistory(serialized, limit = 20) {
  try {
    const parsed = typeof serialized === "string" ? JSON.parse(serialized) : serialized;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, limit).map((task) => {
      const safe = sanitizeForStorage(task);
      if (safe.status !== "running") return safe;
      return {
        ...safe,
        status: "failed",
        finishedAt: new Date().toISOString(),
        retryable: true,
        error: "软件重启，任务已中断",
      };
    });
  } catch {
    return [];
  }
}
