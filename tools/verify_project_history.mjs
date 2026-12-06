import assert from "node:assert/strict";
import { createProjectHistoryStore } from "../src/hooks/useProjectHistory.js";

function snapshot(value) {
  return { dimensions: { length: value } };
}

const history = createProjectHistoryStore({ limit: 30 });
history.checkpoint(snapshot(100), "尺寸");
history.checkpoint(snapshot(200), "尺寸");
assert.deepEqual(history.undo(snapshot(300)).snapshot, snapshot(200), "undo restores the latest checkpoint");
assert.deepEqual(history.undo(snapshot(200)).snapshot, snapshot(100), "undo can step backward again");
assert.deepEqual(history.redo(snapshot(100)).snapshot, snapshot(200), "redo restores the next state");

history.checkpoint(snapshot(250), "贴图");
assert.equal(history.canRedo(), false, "a new checkpoint truncates the redo branch");

const limited = createProjectHistoryStore({ limit: 30 });
for (let value = 0; value < 35; value += 1) limited.checkpoint(snapshot(value), `change-${value}`);
assert.equal(limited.inspect().past.length, 30, "history respects the 30 entry limit");
assert.deepEqual(limited.undo(snapshot(99)).snapshot, snapshot(34), "the newest limited entry remains undoable");

const coalesced = createProjectHistoryStore({ limit: 30 });
coalesced.checkpoint(snapshot(10), "曝光", 1000);
coalesced.checkpoint(snapshot(11), "曝光", 1000);
assert.equal(coalesced.inspect().past.length, 1, "continuous changes with the same label coalesce");

const branch = createProjectHistoryStore();
branch.checkpoint(snapshot(1), "尺寸", 1000);
branch.checkpoint(snapshot(2), "厚度");
branch.undo(snapshot(3));
branch.checkpoint(snapshot(2), "尺寸", 1000);
assert.deepEqual(branch.undo(snapshot(4)).snapshot, snapshot(2), "editing after undo starts a new gesture");

console.log("PASS project history checkpoint, undo, redo, branch, limit and coalescing");
