import { parentPort, workerData } from "node:worker_threads";
import {
  PrivateStateUnavailableError,
  closeOpenedPrivateFile,
  createExclusivePrivateFile,
  initializePrivateStateRoot,
} from "../../dist/store/database.js";

if (workerData.behavior === "exit-without-message") {
  process.exit(0);
}

try {
  const root = initializePrivateStateRoot({ agentDirectory: workerData.agentDirectory });
  const barrier = new Int32Array(workerData.barrier);
  const deadline = Date.now() + workerData.barrierTimeoutMilliseconds;
  Atomics.add(barrier, 0, 1);
  Atomics.notify(barrier, 0);
  while (Atomics.load(barrier, 0) < workerData.participantCount) {
    const remainingMilliseconds = deadline - Date.now();
    if (remainingMilliseconds <= 0) {
      throw new Error("exclusive-create barrier deadline exceeded");
    }
    Atomics.wait(barrier, 0, Atomics.load(barrier, 0), remainingMilliseconds);
  }

  const file = createExclusivePrivateFile(root, [workerData.fileName]);
  closeOpenedPrivateFile(file);
  parentPort?.postMessage({ result: "created" });
} catch (error) {
  parentPort?.postMessage({
    result: error instanceof PrivateStateUnavailableError ? "unavailable" : "unexpected-error",
  });
}
