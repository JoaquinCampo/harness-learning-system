import assert from "node:assert/strict";
import {
  chmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import {
  PrivateStateUnavailableError,
  closeOpenedPrivateFile,
  createExclusivePrivateFile,
  ensurePrivateDirectory,
  initializePrivateStateRoot,
  openExistingPrivateFile,
  revalidateOpenedPrivateFile,
  resolvePrivatePath,
  syncOpenedPrivateFile,
  writeOpenedPrivateFile,
} from "../../dist/store/database.js";
import { atomicReplacePrivateFile, readPrivateFile } from "../../dist/store/recovery.js";

/** Creates one owner-private fake Pi agent directory and registers deterministic cleanup. */
function createAgentDirectory(context) {
  const directory = mkdtempSync(join(tmpdir(), "hls-u02-"));
  chmodSync(directory, 0o700);
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Creates and closes one exact-mode regular file for negative final-component tests. */
function createRegularFile(path, bytes = "state", mode = 0o600) {
  writeFileSync(path, bytes, { mode });
  chmodSync(path, mode);
}

/** Throws on every fsync call to prove callers do not weaken durability requirements. */
function failFsync() {
  throw new Error("injected fsync failure");
}

/** Resolves with one worker's terminal race result and rejects hangs or silent exits. */
function waitForWorker(worker, timeoutMilliseconds = 5_000) {
  return new Promise((resolve, reject) => {
    let receivedTerminalMessage = false;
    const timeout = setTimeout(() => {
      reject(new Error("exclusive-create worker terminal-message timeout"));
    }, timeoutMilliseconds);
    worker.once("message", (message) => {
      receivedTerminalMessage = true;
      clearTimeout(timeout);
      resolve(message);
    });
    worker.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    worker.once("exit", (code) => {
      if (!receivedTerminalMessage) {
        clearTimeout(timeout);
        reject(new Error(`exclusive-create worker exited ${code} without a terminal message`));
      }
    });
  });
}

test("creates exact private modes and atomically preserves every byte", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  assert.equal(lstatSync(root.path).mode & 0o777, 0o700);

  const records = ensurePrivateDirectory(root, ["records"]);
  assert.equal(lstatSync(records).mode & 0o777, 0o700);

  const first = Buffer.from([0x00, 0xff, 0x41, 0x0a, ...Buffer.from("π")]);
  atomicReplacePrivateFile(root, ["records", "state.bin"], first);
  assert.deepEqual(Buffer.from(readPrivateFile(root, ["records", "state.bin"], 64)), first);
  const firstStats = lstatSync(join(records, "state.bin"));
  assert.equal(firstStats.mode & 0o777, 0o600);
  assert.equal(firstStats.nlink, 1);

  const second = Buffer.from("replacement bytes\n", "utf8");
  atomicReplacePrivateFile(root, ["records", "state.bin"], second);
  assert.deepEqual(Buffer.from(readPrivateFile(root, ["records", "state.bin"], 64)), second);
  assert.deepEqual(readdirSync(records), ["state.bin"]);
});

test("rejects traversal, separators, relative roots, and implicit test overrides", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });

  for (const components of [[".."], ["."], ["a/b"], ["a\\b"], [""], ["/absolute"]]) {
    assert.throws(() => resolvePrivatePath(root, components), PrivateStateUnavailableError);
  }
  assert.throws(
    () => initializePrivateStateRoot({ agentDirectory: "relative" }),
    PrivateStateUnavailableError,
  );
  assert.throws(
    () =>
      initializePrivateStateRoot({
        agentDirectory,
        testOnlyRootOverride: join(agentDirectory, "override"),
      }),
    PrivateStateUnavailableError,
  );

  const override = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyRootOverride: join(agentDirectory, "override"),
  });
  assert.equal(override.path, realpathSync(join(agentDirectory, "override")));
});

test("rejects symlinked, writable, non-owner, and non-directory parents", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });

  const writable = ensurePrivateDirectory(root, ["writable"]);
  chmodSync(writable, 0o722);
  assert.throws(
    () => ensurePrivateDirectory(root, ["writable", "child"]),
    PrivateStateUnavailableError,
  );

  const target = ensurePrivateDirectory(root, ["target"]);
  symlinkSync(target, join(root.path, "linked"));
  assert.throws(
    () => ensurePrivateDirectory(root, ["linked", "child"]),
    PrivateStateUnavailableError,
  );

  createRegularFile(join(root.path, "not-directory"));
  assert.throws(
    () => ensurePrivateDirectory(root, ["not-directory", "child"]),
    PrivateStateUnavailableError,
  );

  assert.throws(
    () =>
      initializePrivateStateRoot({
        agentDirectory,
        allowTestOverrides: true,
        testOnlyExpectedUid: process.getuid() + 1,
      }),
    PrivateStateUnavailableError,
  );

  const writableAgent = createAgentDirectory(context);
  chmodSync(writableAgent, 0o777);
  assert.throws(
    () => initializePrivateStateRoot({ agentDirectory: writableAgent }),
    PrivateStateUnavailableError,
  );
});

test("rejects a symlinked private root", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const realRoot = join(agentDirectory, "real-root");
  mkdirSync(realRoot, { mode: 0o700 });
  const linkedRoot = join(agentDirectory, "linked-root");
  symlinkSync(realRoot, linkedRoot);

  assert.throws(
    () =>
      initializePrivateStateRoot({
        agentDirectory,
        allowTestOverrides: true,
        testOnlyRootOverride: linkedRoot,
      }),
    PrivateStateUnavailableError,
  );
});

test("rejects unsafe final components and exclusive-create collisions", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const target = join(root.path, "target");
  createRegularFile(target);

  symlinkSync(target, join(root.path, "symlink"));
  assert.throws(() => openExistingPrivateFile(root, ["symlink"]), PrivateStateUnavailableError);

  const openedBeforeHardLink = openExistingPrivateFile(root, ["target"]);
  linkSync(target, join(root.path, "hardlink"));
  assert.throws(
    () => revalidateOpenedPrivateFile(openedBeforeHardLink),
    PrivateStateUnavailableError,
  );
  closeOpenedPrivateFile(openedBeforeHardLink);
  assert.throws(() => openExistingPrivateFile(root, ["target"]), PrivateStateUnavailableError);
  assert.throws(() => openExistingPrivateFile(root, ["hardlink"]), PrivateStateUnavailableError);

  createRegularFile(join(root.path, "wide-mode"), "state", 0o644);
  assert.throws(() => openExistingPrivateFile(root, ["wide-mode"]), PrivateStateUnavailableError);

  mkdirSync(join(root.path, "directory-final"), { mode: 0o700 });
  assert.throws(
    () => openExistingPrivateFile(root, ["directory-final"]),
    PrivateStateUnavailableError,
  );

  createRegularFile(join(root.path, "collision"));
  assert.throws(
    () => createExclusivePrivateFile(root, ["collision"]),
    PrivateStateUnavailableError,
  );
  assert.throws(
    () => openExistingPrivateFile(root, ["collision"], "append"),
    PrivateStateUnavailableError,
  );
});

test("allows exactly one winner in a real exclusive-create race", async (context) => {
  const agentDirectory = createAgentDirectory(context);
  const participantCount = 8;
  const barrier = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  const workerUrl = new URL("../fixtures/exclusive-create-worker.mjs", import.meta.url);
  const workers = Array.from(
    { length: participantCount },
    () =>
      new Worker(workerUrl, {
        workerData: {
          agentDirectory,
          barrier,
          participantCount,
          fileName: "race-winner",
          barrierTimeoutMilliseconds: 2_000,
        },
      }),
  );
  let results;
  try {
    results = await Promise.all(workers.map((worker) => waitForWorker(worker)));
  } finally {
    await Promise.allSettled(workers.map((worker) => worker.terminate()));
  }
  assert.equal(results.filter(({ result }) => result === "created").length, 1);
  assert.equal(results.filter(({ result }) => result === "unavailable").length, 7);
  assert.equal(results.filter(({ result }) => result === "unexpected-error").length, 0);

  const stats = lstatSync(join(agentDirectory, "harness-learning", "race-winner"));
  assert.equal(stats.mode & 0o777, 0o600);
  assert.equal(stats.uid, process.getuid());
  assert.equal(stats.nlink, 1);
});

test("bounds worker barriers and rejects zero-exit workers without a terminal message", async (context) => {
  const agentDirectory = createAgentDirectory(context);
  initializePrivateStateRoot({ agentDirectory });
  const workerUrl = new URL("../fixtures/exclusive-create-worker.mjs", import.meta.url);

  const barrierWorker = new Worker(workerUrl, {
    workerData: {
      agentDirectory,
      barrier: new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT),
      participantCount: 2,
      fileName: "never-created",
      barrierTimeoutMilliseconds: 50,
    },
  });
  try {
    assert.deepEqual(await waitForWorker(barrierWorker, 1_000), { result: "unexpected-error" });
  } finally {
    await barrierWorker.terminate();
  }

  const silentWorker = new Worker(workerUrl, {
    workerData: {
      agentDirectory,
      behavior: "exit-without-message",
      barrier: new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT),
      participantCount: 1,
      fileName: "never-created",
      barrierTimeoutMilliseconds: 50,
    },
  });
  try {
    await assert.rejects(waitForWorker(silentWorker, 1_000), /exited 0 without a terminal message/);
  } finally {
    await silentWorker.terminate();
  }
});

test("detects pathname replacement after opening a validated file", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const opened = createExclusivePrivateFile(root, ["replace-me"]);
  writeOpenedPrivateFile(opened, Buffer.from("original"));
  syncOpenedPrivateFile(opened);

  renameSync(join(root.path, "replace-me"), join(root.path, "original-inode"));
  createRegularFile(join(root.path, "replace-me"), "replacement");
  assert.throws(() => revalidateOpenedPrivateFile(opened), PrivateStateUnavailableError);
  closeOpenedPrivateFile(opened);
});

test("cleans failed exclusive creates without unlinking a replacement path", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  let failedValidation = false;

  /** Injects one immediate fstat failure after an exclusive regular-file creation. */
  function failFirstCreatedFileFstat(descriptor, options) {
    const stats = fstatSync(descriptor, options);
    if (!failedValidation && stats.isFile()) {
      failedValidation = true;
      throw new Error("injected created-file fstat failure");
    }
    return stats;
  }

  const cleanupRoot = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: { fstatSync: failFirstCreatedFileFstat },
  });
  assert.throws(
    () => atomicReplacePrivateFile(cleanupRoot, ["cleanup-target"], Buffer.from("sensitive")),
    PrivateStateUnavailableError,
  );
  assert.equal(
    readdirSync(root.path).some((name) => name.startsWith("tmp-")),
    false,
  );

  let replacementPath;
  const quarantinedOriginal = join(root.path, "quarantined-created-inode");

  /** Replaces the newly created pathname immediately before its first path-identity validation. */
  function replaceTemporaryBeforeValidation(path, options) {
    if (
      replacementPath === undefined &&
      options?.bigint === true &&
      basename(path).startsWith("tmp-")
    ) {
      renameSync(path, quarantinedOriginal);
      createRegularFile(path, "replacement-owned-by-other-actor");
      replacementPath = path;
      throw new Error("injected temporary replacement");
    }
    return lstatSync(path, options);
  }

  const replacementRoot = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: { lstatSync: replaceTemporaryBeforeValidation },
  });
  assert.throws(
    () =>
      atomicReplacePrivateFile(replacementRoot, ["replacement-target"], Buffer.from("sensitive")),
    PrivateStateUnavailableError,
  );
  assert.equal(readFileSync(replacementPath, "utf8"), "replacement-owned-by-other-actor");
  assert.equal(lstatSync(quarantinedOriginal).size, 0);
  assert.equal(dirname(replacementPath), root.path);
});

test("requires supported no-follow flags and propagates file fsync failure", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });

  assert.throws(
    () =>
      initializePrivateStateRoot({
        agentDirectory,
        allowTestOverrides: true,
        testOnlyFlags: { noFollow: undefined },
      }),
    PrivateStateUnavailableError,
  );

  const failingRoot = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: { fsyncSync: failFsync },
  });
  assert.throws(
    () => atomicReplacePrivateFile(failingRoot, ["failed-before-rename"], Buffer.from("bytes")),
    PrivateStateUnavailableError,
  );
  assert.equal(
    readdirSync(root.path).some((name) => name.startsWith("tmp-")),
    false,
  );
});

test("fsyncs data and its directory before and after rename", (context) => {
  const agentDirectory = createAgentDirectory(context);
  initializePrivateStateRoot({ agentDirectory });
  let fsyncCalls = 0;

  /** Counts durability barriers while delegating to the real filesystem operation. */
  function countFsync(descriptor) {
    fsyncCalls += 1;
    fsyncSync(descriptor);
  }

  const countingRoot = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: { fsyncSync: countFsync },
  });
  atomicReplacePrivateFile(countingRoot, ["durable"], Buffer.from("bytes"));
  assert.equal(fsyncCalls, 3);
});

test("reports post-rename directory fsync failure as unavailable", (context) => {
  const agentDirectory = createAgentDirectory(context);
  initializePrivateStateRoot({ agentDirectory });
  let fsyncCalls = 0;

  /** Fails the third barrier, which is the containing-directory fsync after atomic rename. */
  function failThirdFsync(descriptor) {
    fsyncCalls += 1;
    if (fsyncCalls === 3) {
      throw new Error("injected post-rename fsync failure");
    }
    fsyncSync(descriptor);
  }

  const failingRoot = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: { fsyncSync: failThirdFsync },
  });
  assert.throws(
    () => atomicReplacePrivateFile(failingRoot, ["uncertain"], Buffer.from("bytes")),
    PrivateStateUnavailableError,
  );
  assert.equal(fsyncCalls, 3);
  assert.deepEqual(
    Buffer.from(readPrivateFile(failingRoot, ["uncertain"], 16)),
    Buffer.from("bytes"),
  );
});

test("rejects atomic replacement of symlinked and hard-linked destinations", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const target = join(root.path, "target");
  createRegularFile(target);
  symlinkSync(target, join(root.path, "symlink-destination"));
  assert.throws(
    () => atomicReplacePrivateFile(root, ["symlink-destination"], Buffer.from("new")),
    PrivateStateUnavailableError,
  );

  linkSync(target, join(root.path, "hardlink-destination"));
  assert.throws(
    () => atomicReplacePrivateFile(root, ["hardlink-destination"], Buffer.from("new")),
    PrivateStateUnavailableError,
  );
});
