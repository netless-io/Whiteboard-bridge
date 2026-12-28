const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(relative, declaration, globals, wholeFile = false) {
    const file = path.join(__dirname, "..", relative);
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const code = wholeFile ? source.text : source.statements.find(node => node.name?.text === declaration).getText(source);
    const compiled = ts.transpileModule(code, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020
    }}).outputText;
    const exports = {};
    vm.runInNewContext(compiled, { exports, ...globals });
    return exports[declaration];
}

const Lifecycle = load("src/bridge/Lifecycle.ts", "Lifecycle", {}, true);
const lifecycle = new Lifecycle();
const scope = { documentId: "document", generation: 1 };
let calls = [];
const CallbackHandler = load("src/native/RoomCallbackHandler.ts", "RoomCallbackHandler", {
    scopedCall: owner => (method, payload) => { assert.equal(owner, scope); calls.push([method, JSON.parse(payload)]); },
    lifecycle,
});
lifecycle.task = { scope };
lifecycle.state = "active";
const handler = new CallbackHandler(lifecycle.task, true);
const pressure = { status: "warning", generation: 3, length: 700 };
const queueError = { reason: "send-failed", message: "transport error", generation: 3, frameId: 0 };
const result = { generation: 3, taskId: 0, status: "destroyed", delivery: "unknown", restored: false, timestamp: 1790000000000 };
handler.onIllusionQueuePressure(pressure);
handler.onIllusionQueuePressure({ ...pressure, status: "recovered", length: 100 });
handler.onIllusionQueuePressure({ ...pressure, status: "session-reset", length: 0 });
handler.onActionQueueError(queueError);
handler.onActionFrameResult(result);
assert.deepEqual(calls, [
    ["room.fireIllusionQueuePressure", pressure],
    ["room.fireIllusionQueuePressure", { ...pressure, status: "recovered", length: 100 }],
    ["room.fireIllusionQueuePressure", { ...pressure, status: "session-reset", length: 0 }],
    ["room.fireActionQueueError", queueError],
    ["room.fireActionFrameResult", result],
]);
assert.equal(new CallbackHandler(lifecycle.task).onActionFrameResult, undefined);
calls = [];
lifecycle.state = "closing";
const drainError = { reason: "disconnect", kind: "timeout", stage: "sdk", failureReasons: ["drain timed out"] };
const deleteError = { viewId: "app-1", stage: "sdk", reason: "not-connected", delivery: "not-sent" };
handler.onNoteDrainError(drainError);
handler.onViewStorageDeleteError(deleteError);
assert.deepEqual(calls, [
    ["room.fireNoteDrainError", drainError],
    ["room.fireViewStorageDeleteError", deleteError],
]);
calls = [];
handler.onIllusionQueuePressure(pressure);
handler.onIllusionQueuePressure({ ...pressure, status: "recovered", length: 100 });
handler.onActionFrameResult({ ...result, status: "acked", delivery: "acked" });
handler.onIllusionQueuePressure({ ...pressure, status: "session-reset", length: 0 });
lifecycle.state = "blocked";
handler.onActionFrameResult({ ...result, status: "failed", reason: "send-failed" });
handler.onActionQueueError({ ...queueError, networkState: "disconnected", reason: "ack-order-invalid" });
handler.onActionFrameResult({ ...result, reason: "session-ended" });
assert.deepEqual(calls.map(([method]) => method), [
    "room.fireIllusionQueuePressure", "room.fireActionFrameResult", "room.fireIllusionQueuePressure",
    "room.fireActionFrameResult", "room.fireActionQueueError", "room.fireActionFrameResult"
]);
calls = [];
lifecycle.task = { scope: { ...scope, generation: 2 } };
lifecycle.state = "active";
handler.onActionQueueError(queueError);
handler.onActionFrameResult(result);
handler.onNoteDrainError(drainError);
handler.onViewStorageDeleteError(deleteError);
assert.deepEqual(calls, []);
const RoomBridge = load("src/bridge/Room.ts", "RoomAsyncBridge", { scopedCall: () => () => {} });
const replies = [];
const room = new RoomBridge({ getIllusionQueueLength: () => 0 });
room.getIllusionQueueLength(length => replies.push(length));
assert.deepEqual(replies, [0]);
console.log("PASS queue JSON, scoped event delivery, opt-in frame results, and zero-length query");
