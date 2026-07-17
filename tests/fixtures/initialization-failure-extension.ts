import { createHarnessLearningExtension } from "../../src/extension/index.ts";

export default createHarnessLearningExtension(async () => {
  throw new Error("P1 forced HLS initialization failure");
});
