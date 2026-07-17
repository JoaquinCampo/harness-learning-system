import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  probeRuntimeCapabilities,
  type RuntimeCapabilityReport,
} from "../environment/runtime-capabilities.js";

export interface HarnessLearningHealth {
  readonly state: "healthy" | "unavailable";
  readonly summary: string;
  readonly report?: RuntimeCapabilityReport;
}

export type RuntimeCapabilityProbe = () => Promise<RuntimeCapabilityReport>;

/** Converts the capability report into bounded extension health state. */
function healthFromReport(report: RuntimeCapabilityReport): HarnessLearningHealth {
  const unavailableCount = report.results.filter((result) => !result.available).length;
  if (unavailableCount === 0) {
    return Object.freeze({
      state: "healthy",
      summary: `HLS healthy on Node ${report.nodeVersion}`,
      report,
    });
  }

  return Object.freeze({
    state: "unavailable",
    summary: `HLS unavailable (${unavailableCount} capability checks failed)`,
    report,
  });
}

/** Runs startup probing without allowing an unexpected failure to escape extension initialization. */
async function resolveHealth(probe: RuntimeCapabilityProbe): Promise<HarnessLearningHealth> {
  try {
    return healthFromReport(await probe());
  } catch {
    return Object.freeze({
      state: "unavailable",
      summary: "HLS unavailable (capability probe failed)",
    });
  }
}

/** Creates the inert P1 extension with an injectable capability probe for focused tests. */
export function createHarnessLearningExtension(
  probe: RuntimeCapabilityProbe = probeRuntimeCapabilities,
): (pi: ExtensionAPI) => Promise<void> {
  return async (pi: ExtensionAPI): Promise<void> => {
    const health = await resolveHealth(probe);

    try {
      pi.on("session_start", (_event, context) => {
        const rendered =
          health.state === "healthy"
            ? context.ui.theme.fg("success", health.summary)
            : context.ui.theme.fg("warning", health.summary);
        context.ui.setStatus("harness-learning", rendered);
      });
    } catch {
      // Pi must remain usable if even inert health registration is unavailable.
    }
  };
}

export default createHarnessLearningExtension();
