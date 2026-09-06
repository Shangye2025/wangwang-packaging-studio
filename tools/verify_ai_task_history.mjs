import assert from "node:assert/strict";
import { appendAiTask, createAiTask, finishAiTask } from "../src/domain/ai-task-history.js";

const running = createAiTask({
  provider: "seedream",
  model: "demo",
  taskType: "image",
  prompt: "包装图",
  targetFace: "front",
  apiKey: "must-not-leak",
});
assert.equal(running.status, "running");
assert.equal(JSON.stringify(running).includes("must-not-leak"), false);

const completed = finishAiTask(running, "completed", { resultReference: "image-1" });
assert.equal(completed.status, "completed");
assert.ok(completed.finishedAt);
const canceled = finishAiTask(running, "canceled", { error: "用户取消" });
assert.equal(canceled.status, "canceled");
const failed = finishAiTask(running, "failed", { error: "timeout", retryable: true });
assert.equal(failed.retryable, true);

let history = [];
for (let index = 0; index < 25; index += 1) history = appendAiTask(history, { ...running, id: String(index) }, 20);
assert.equal(history.length, 20);
assert.equal(history[0].id, "24");

console.log("PASS AI task history excludes secrets and represents complete, cancel, retry and limits");
