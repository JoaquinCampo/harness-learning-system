import assert from "node:assert/strict";
import test from "node:test";
import {
  CAPABILITY_IDS,
  isSupportedNodeVersion,
  isValidProcessInspection,
  probeRuntimeCapabilities,
} from "../../dist/environment/runtime-capabilities.js";

test("accepts only the architecture-locked Node 26 major", () => {
  assert.equal(isSupportedNodeVersion("25.9.0"), false);
  assert.equal(isSupportedNodeVersion("26.0.0"), true);
  assert.equal(isSupportedNodeVersion("26.999.0"), true);
  assert.equal(isSupportedNodeVersion("26.0.0+build.1"), true);
  assert.equal(isSupportedNodeVersion("26.0.0-rc.1"), false);
  assert.equal(isSupportedNodeVersion("27.0.0"), false);
  assert.equal(isSupportedNodeVersion("invalid"), false);
});

test("validates fixed-argv process inspection identity and rejects malformed output", () => {
  const valid = "42 Wed Jul 16 16:00:00 2026 /opt/homebrew/bin/node";
  assert.equal(isValidProcessInspection(valid, 42, "/opt/homebrew/bin/node"), true);
  assert.equal(isValidProcessInspection(valid, 41, "/opt/homebrew/bin/node"), false);
  assert.equal(isValidProcessInspection(valid, 42, "/usr/bin/node"), false);
  assert.equal(isValidProcessInspection("42 malformed", 42, "/opt/homebrew/bin/node"), false);
});

test("the real Node 26 host satisfies every required capability", async () => {
  const report = await probeRuntimeCapabilities({
    now: () => new Date("2026-07-16T00:00:00.000Z"),
  });

  assert.equal(report.state, "healthy");
  assert.equal(report.nodeVersion, process.versions.node);
  assert.equal(report.checkedAt, "2026-07-16T00:00:00.000Z");
  assert.deepEqual(
    report.results.map((result) => result.id),
    CAPABILITY_IDS,
  );
  assert.ok(report.results.every((result) => result.available));
  assert.ok(Object.isFrozen(report));
  assert.ok(Object.isFrozen(report.results));
});

for (const failedId of CAPABILITY_IDS) {
  test(`forced ${failedId} failure makes HLS unavailable without masking other results`, async () => {
    const overrides = Object.fromEntries(CAPABILITY_IDS.map((id) => [id, () => undefined]));
    overrides[failedId] = () => {
      throw new Error("forced test failure");
    };

    const report = await probeRuntimeCapabilities({
      nodeVersion: failedId === "runtime.node-version" ? "25.0.0" : "26.0.0",
      now: () => new Date("2026-07-16T00:00:00.000Z"),
      overrides,
    });

    assert.equal(report.state, "unavailable");
    assert.deepEqual(
      report.results.filter((result) => !result.available).map((result) => result.id),
      [failedId],
    );
    assert.equal(
      report.results.find((result) => result.id === failedId)?.reason,
      failedId === "runtime.node-version" ? "unsupported-node-version" : "probe-failed",
    );
  });
}
