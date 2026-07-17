import {
  CAPABILITY_IDS,
  type RuntimeCapabilityReport,
} from "../../src/environment/runtime-capabilities.ts";
import { createHarnessLearningExtension } from "../../src/extension/index.ts";

const report: RuntimeCapabilityReport = Object.freeze({
  state: "unavailable",
  nodeVersion: process.versions.node,
  checkedAt: new Date(0).toISOString(),
  results: Object.freeze(
    CAPABILITY_IDS.map((id) =>
      Object.freeze({
        id,
        available: id !== "sqlite.backup",
        ...(id === "sqlite.backup" ? { reason: "probe-failed" as const } : {}),
      }),
    ),
  ),
});

export default createHarnessLearningExtension(async () => report);
