import assert from "node:assert/strict";
import test from "node:test";
import { CAPABILITY_IDS } from "../../dist/environment/runtime-capabilities.js";
import { createHarnessLearningExtension } from "../../dist/extension/index.js";

function makeReport(state, unavailableId) {
  return Object.freeze({
    state,
    nodeVersion: "26.0.0",
    checkedAt: "2026-07-16T00:00:00.000Z",
    results: Object.freeze(
      CAPABILITY_IDS.map((id) =>
        Object.freeze({
          id,
          available: id !== unavailableId,
          ...(id === unavailableId ? { reason: "probe-failed" } : {}),
        }),
      ),
    ),
  });
}

function makePiRecorder() {
  const handlers = new Map();
  const calls = [];
  const pi = new Proxy(
    {},
    {
      get(_target, property) {
        if (property === "on") {
          return (event, handler) => {
            calls.push(["on", event]);
            handlers.set(event, handler);
          };
        }
        return (...args) => calls.push([String(property), ...args]);
      },
    },
  );
  return { pi, handlers, calls };
}

function makeContext(statuses) {
  return {
    ui: {
      theme: {
        fg: (color, text) => `${color}:${text}`,
      },
      setStatus: (key, text) => statuses.push([key, text]),
    },
  };
}

test("healthy loader registers only an inert session health handler", async () => {
  const recorder = makePiRecorder();
  await createHarnessLearningExtension(async () => makeReport("healthy"))(recorder.pi);

  assert.deepEqual(recorder.calls, [["on", "session_start"]]);
  const statuses = [];
  await recorder.handlers.get("session_start")({}, makeContext(statuses));
  assert.deepEqual(statuses, [["harness-learning", "success:HLS healthy on Node 26.0.0"]]);
});

test("capability failure exposes unavailable health and registers no runtime authority", async () => {
  const recorder = makePiRecorder();
  await createHarnessLearningExtension(async () => makeReport("unavailable", "sqlite.backup"))(
    recorder.pi,
  );

  assert.deepEqual(recorder.calls, [["on", "session_start"]]);
  const statuses = [];
  await recorder.handlers.get("session_start")({}, makeContext(statuses));
  assert.deepEqual(statuses, [
    ["harness-learning", "warning:HLS unavailable (1 capability checks failed)"],
  ]);
});

test("unexpected probe exception is contained at the extension boundary", async () => {
  const recorder = makePiRecorder();
  await createHarnessLearningExtension(async () => {
    throw new Error("forced initialization failure");
  })(recorder.pi);

  assert.deepEqual(recorder.calls, [["on", "session_start"]]);
  const statuses = [];
  await recorder.handlers.get("session_start")({}, makeContext(statuses));
  assert.deepEqual(statuses, [
    ["harness-learning", "warning:HLS unavailable (capability probe failed)"],
  ]);
});

test("health registration failure is contained without adding another Pi surface", async () => {
  const pi = {
    on() {
      throw new Error("forced Pi registration failure");
    },
  };
  await assert.doesNotReject(createHarnessLearningExtension(async () => makeReport("healthy"))(pi));
});
