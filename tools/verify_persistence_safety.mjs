import assert from "node:assert/strict";
import fs from "node:fs";
const controllerSource = fs.readFileSync(new URL("../src/hooks/useProjectController.js", import.meta.url), "utf8");
const mainSource = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const aiControllerSource = fs.readFileSync(new URL("../src/hooks/useAiController.js", import.meta.url), "utf8");

assert.match(controllerSource, /if \(desktopApi\?\.projectLibrary\)/, "desktop mode must bypass the legacy local project cache");
assert.doesNotMatch(
  controllerSource,
  /!isDirty \|\| recoveryRecord/,
  "an existing recovery prompt must not stop newer recovery snapshots",
);
assert.match(mainSource, /restoreAiTaskHistory\(localStorage\.getItem\(AI_TASK_STORAGE_KEY\)\)/, "AI history must hydrate at startup");
assert.match(aiControllerSource, /localStorage\.setItem\(AI_TASK_STORAGE_KEY, serializeAiTaskHistory\(aiTasks\)\)/, "AI history must persist after changes");

const {
  AI_TASK_STORAGE_KEY,
  restoreAiTaskHistory,
  serializeAiTaskHistory,
} = await import("../src/domain/ai-task-history.js");

const stored = serializeAiTaskHistory([
  {
    id: "image-1",
    provider: "seedream",
    taskType: "image",
    status: "completed",
    prompt: "礼盒",
    result: { name: "result.png", dataUrl: "data:image/png;base64,very-large-image" },
  },
  {
    id: "running-1",
    provider: "agent-plan",
    taskType: "assistant",
    status: "running",
    prompt: "方向建议",
  },
]);

assert.equal(AI_TASK_STORAGE_KEY, "packaging-studio-ai-task-history");
assert.equal(stored.includes("very-large-image"), false, "generated image bytes must not be copied into localStorage");
const restored = restoreAiTaskHistory(stored);
assert.equal(restored.length, 2);
assert.equal(restored[0].result?.dataUrl, undefined);
assert.equal(restored[1].status, "failed", "running tasks become interrupted after a restart");
assert.match(restored[1].error, /中断/);
assert.deepEqual(restoreAiTaskHistory("invalid json"), []);

console.log("PASS desktop project source, continuous recovery, and persistent sanitized AI history");
