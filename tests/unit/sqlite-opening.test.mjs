import assert from "node:assert/strict";
import {
  chmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  PrivateStateUnavailableError,
  initializePrivateStateRoot,
  openPrivateDatabase,
} from "../../dist/store/database.js";

/** Creates one owner-private fake Pi agent directory with deterministic cleanup. */
function createAgentDirectory(context) {
  const directory = mkdtempSync(join(tmpdir(), "hls-u02b-"));
  chmodSync(directory, 0o700);
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Creates one exact-mode regular file for unsafe-path and replacement tests. */
function createRegularFile(path, bytes = "replacement", mode = 0o600) {
  writeFileSync(path, bytes, { mode });
  chmodSync(path, mode);
}

/** Returns the current process descriptor count on the supported test host. */
function descriptorCount() {
  return readdirSync("/dev/fd").length;
}

/** Creates a minimal injected database object for bounded failure sequencing. */
function fakeDatabase(path, overrides = {}) {
  return {
    open() {},
    close() {},
    location() {
      return path;
    },
    ...overrides,
  };
}

test("creates and reopens a canonical private SQLite file with stable identity", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const created = openPrivateDatabase(root, ["generation.sqlite"], { mode: "create" });
  assert.equal(created.path, join(root.path, "generation.sqlite"));
  assert.equal(created.created, true);
  assert.equal(created.database.prepare("SELECT 1 AS value").get().value, 1);
  const during = lstatSync(created.path, { bigint: true });
  assert.equal(during.dev, created.identity.device);
  assert.equal(during.ino, created.identity.inode);
  assert.equal(during.mode & 0o777n, 0o600n);
  assert.equal(during.uid, BigInt(process.getuid()));
  assert.equal(during.nlink, 1n);
  created.close();
  created.close();

  const bytesBeforeReopen = readFileSync(created.path);
  const reopened = openPrivateDatabase(root, ["generation.sqlite"], { mode: "open-existing" });
  assert.equal(reopened.created, false);
  assert.equal(reopened.path, created.path);
  assert.equal(reopened.database.prepare("SELECT 1 AS value").get().value, 1);
  assert.deepEqual(reopened.identity, created.identity);
  reopened.close();
  assert.deepEqual(readFileSync(created.path), bytesBeforeReopen);
});

test("inherits private-file rejection for traversal, links, modes, and collisions", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const target = join(root.path, "target.sqlite");
  const created = openPrivateDatabase(root, ["target.sqlite"], { mode: "create" });
  created.close();

  symlinkSync(target, join(root.path, "linked.sqlite"));
  assert.throws(
    () => openPrivateDatabase(root, ["linked.sqlite"], { mode: "open-existing" }),
    PrivateStateUnavailableError,
  );
  linkSync(target, join(root.path, "hard.sqlite"));
  assert.throws(
    () => openPrivateDatabase(root, ["target.sqlite"], { mode: "open-existing" }),
    PrivateStateUnavailableError,
  );
  assert.throws(
    () => openPrivateDatabase(root, ["hard.sqlite"], { mode: "open-existing" }),
    PrivateStateUnavailableError,
  );

  createRegularFile(join(root.path, "wide.sqlite"), "", 0o644);
  assert.throws(
    () => openPrivateDatabase(root, ["wide.sqlite"], { mode: "open-existing" }),
    PrivateStateUnavailableError,
  );
  assert.throws(
    () => openPrivateDatabase(root, ["..", "escape.sqlite"], { mode: "create" }),
    PrivateStateUnavailableError,
  );
  assert.throws(
    () => openPrivateDatabase(root, ["target.sqlite"], { mode: "create" }),
    PrivateStateUnavailableError,
  );
});

test("cleans a failed new open but preserves an existing database", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  let capturedOptions;

  /** Captures locked options and injects constructor failure. */
  function failConstructor(_path, options) {
    capturedOptions = options;
    throw new Error("injected constructor failure");
  }

  assert.throws(
    () =>
      openPrivateDatabase(root, ["constructor-failure.sqlite"], {
        mode: "create",
        allowTestOverrides: true,
        testOnlyDatabaseFactory: failConstructor,
      }),
    PrivateStateUnavailableError,
  );
  assert.equal(readdirSync(root.path).includes("constructor-failure.sqlite"), false);

  assert.throws(
    () =>
      openPrivateDatabase(root, ["open-failure.sqlite"], {
        mode: "create",
        allowTestOverrides: true,
        testOnlyDatabaseFactory: (path) =>
          fakeDatabase(path, {
            open() {
              throw new Error("injected new-database open failure");
            },
          }),
      }),
    PrivateStateUnavailableError,
  );
  assert.equal(readdirSync(root.path).includes("open-failure.sqlite"), false);

  assert.throws(
    () =>
      openPrivateDatabase(root, ["dishonest-location.sqlite"], {
        mode: "create",
        allowTestOverrides: true,
        testOnlyDatabaseFactory: (path) =>
          fakeDatabase(path, {
            location() {
              return join(root.path, "other.sqlite");
            },
          }),
      }),
    PrivateStateUnavailableError,
  );
  assert.equal(readdirSync(root.path).includes("dishonest-location.sqlite"), false);

  assert.deepEqual(capturedOptions, {
    open: false,
    readOnly: false,
    enableDoubleQuotedStringLiterals: false,
    allowExtension: false,
    timeout: 25,
    readBigInts: false,
    returnArrays: false,
    allowBareNamedParameters: false,
    allowUnknownNamedParameters: false,
    defensive: true,
  });

  const existing = openPrivateDatabase(root, ["existing.sqlite"], { mode: "create" });
  existing.close();
  const bytesBefore = readFileSync(existing.path);
  let closeCalls = 0;
  assert.throws(
    () =>
      openPrivateDatabase(root, ["existing.sqlite"], {
        mode: "open-existing",
        allowTestOverrides: true,
        testOnlyDatabaseFactory: (path) =>
          fakeDatabase(path, {
            open() {
              throw new Error("injected open failure");
            },
            close() {
              closeCalls += 1;
            },
          }),
      }),
    PrivateStateUnavailableError,
  );
  assert.equal(closeCalls, 1);
  assert.deepEqual(readFileSync(existing.path), bytesBefore);
  assert.throws(
    () =>
      openPrivateDatabase(root, ["forbidden-override.sqlite"], {
        mode: "create",
        testOnlyDatabaseFactory: failConstructor,
      }),
    PrivateStateUnavailableError,
  );

  const descriptorsBeforeCloseFailure = descriptorCount();
  const closeFailure = openPrivateDatabase(root, ["close-failure.sqlite"], {
    mode: "create",
    allowTestOverrides: true,
    testOnlyDatabaseFactory: (path) =>
      fakeDatabase(path, {
        close() {
          throw new Error("injected close failure");
        },
      }),
  });
  assert.throws(() => closeFailure.close(), PrivateStateUnavailableError);
  assert.doesNotThrow(() => closeFailure.close());
  assert.ok(descriptorCount() <= descriptorsBeforeCloseFailure);
});

test("denies pre-open replacement and preserves the replacement path", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const path = join(root.path, "pre-open.sqlite");
  const originalPath = join(root.path, "pre-open-original.sqlite");
  let closeCalls = 0;

  /** Replaces the path during construction, between the two sentinel checkpoints. */
  function replaceDuringConstruction(databasePath) {
    renameSync(databasePath, originalPath);
    createRegularFile(databasePath, "pre-open-replacement");
    return fakeDatabase(databasePath, {
      close() {
        closeCalls += 1;
      },
    });
  }

  assert.throws(
    () =>
      openPrivateDatabase(root, ["pre-open.sqlite"], {
        mode: "create",
        allowTestOverrides: true,
        testOnlyDatabaseFactory: replaceDuringConstruction,
      }),
    PrivateStateUnavailableError,
  );
  assert.equal(closeCalls, 1);
  assert.equal(readFileSync(path, "utf8"), "pre-open-replacement");
  assert.equal(lstatSync(originalPath).size, 0);
});

test("denies post-open replacement and preserves an existing replacement path", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const created = openPrivateDatabase(root, ["post-open.sqlite"], { mode: "create" });
  created.close();
  const path = created.path;
  const originalPath = join(root.path, "post-open-original.sqlite");
  let closeCalls = 0;

  assert.throws(
    () =>
      openPrivateDatabase(root, ["post-open.sqlite"], {
        mode: "open-existing",
        allowTestOverrides: true,
        testOnlyDatabaseFactory: (databasePath) =>
          fakeDatabase(databasePath, {
            open() {
              renameSync(databasePath, originalPath);
              createRegularFile(databasePath, "post-open-replacement");
            },
            close() {
              closeCalls += 1;
            },
          }),
      }),
    PrivateStateUnavailableError,
  );
  assert.equal(closeCalls, 1);
  assert.equal(readFileSync(path, "utf8"), "post-open-replacement");
  assert.equal(lstatSync(originalPath, { bigint: true }).ino, created.identity.inode);
});

test("revalidates before and after main-file fsync in the supported operation seam", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const events = [];
  const root = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: {
      fstatSync(...args) {
        events.push("fstat");
        return fstatSync(...args);
      },
      fsyncSync(...args) {
        events.push("fsync");
        return fsyncSync(...args);
      },
      lstatSync(...args) {
        events.push("lstat");
        return lstatSync(...args);
      },
    },
  });
  const opened = openPrivateDatabase(root, ["ordered.sqlite"], { mode: "create" });
  assert.equal("descriptor" in opened, false);
  assert.equal("sentinel" in opened, false);
  events.length = 0;
  opened.syncMainFile();
  assert.deepEqual(events, ["fstat", "lstat", "fsync", "fstat", "lstat"]);
  opened.close();
});

test("denies replacement injected between fsync and post-revalidation", (context) => {
  const agentDirectory = createAgentDirectory(context);
  let injectReplacement = false;
  let openedPath;
  const root = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: {
      fsyncSync(...args) {
        const result = fsyncSync(...args);
        if (injectReplacement && openedPath !== undefined) {
          const originalPath = `${openedPath}.original`;
          renameSync(openedPath, originalPath);
          createRegularFile(openedPath, "post-fsync-replacement");
          injectReplacement = false;
        }
        return result;
      },
    },
  });
  const opened = openPrivateDatabase(root, ["post-fsync.sqlite"], { mode: "create" });
  openedPath = opened.path;
  injectReplacement = true;
  assert.throws(() => opened.syncMainFile(), PrivateStateUnavailableError);
  opened.close();
  rmSync(`${opened.path}.original`, { force: true });
});

test("maps injected main-file fsync failure and denies methods after close", (context) => {
  const agentDirectory = createAgentDirectory(context);
  let failFsync = false;
  const root = initializePrivateStateRoot({
    agentDirectory,
    allowTestOverrides: true,
    testOnlyOperations: {
      fsyncSync(...args) {
        if (failFsync) {
          throw new Error("injected main-file fsync failure");
        }
        return fsyncSync(...args);
      },
    },
  });
  const opened = openPrivateDatabase(root, ["failure.sqlite"], { mode: "create" });
  failFsync = true;
  assert.throws(() => opened.syncMainFile(), PrivateStateUnavailableError);
  failFsync = false;
  opened.close();
  assert.throws(() => opened.revalidate(), PrivateStateUnavailableError);
  assert.throws(() => opened.syncMainFile(), PrivateStateUnavailableError);
  opened.close();
});

test("detects replacement through the opened database handle", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const opened = openPrivateDatabase(root, ["replacement.sqlite"], { mode: "create" });
  const replacementPath = `${opened.path}.replacement`;
  renameSync(opened.path, replacementPath);
  createRegularFile(opened.path, "replacement");
  assert.throws(() => opened.revalidate(), PrivateStateUnavailableError);
  opened.close();
  rmSync(replacementPath, { force: true });
});

test("does not leak descriptors across repeated real open and close cycles", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const created = openPrivateDatabase(root, ["repeated.sqlite"], { mode: "create" });
  created.close();
  const before = descriptorCount();
  for (let index = 0; index < 100; index += 1) {
    const opened = openPrivateDatabase(root, ["repeated.sqlite"], { mode: "open-existing" });
    opened.close();
  }
  assert.ok(descriptorCount() <= before);
});
