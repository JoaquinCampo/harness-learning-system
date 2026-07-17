import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  PrivateStateUnavailableError,
  initializePrivateStateRoot,
  openPrivateDatabase,
} from "../../dist/store/database.js";
import { configureAndVerifyGenerationConnection } from "../../dist/store/migrations.js";

/** Creates an owner-private temporary agent directory for a real SQLite policy test. */
function createAgentDirectory(context) {
  const directory = mkdtempSync(join(tmpdir(), "hls-u05a-policy-"));
  chmodSync(directory, 0o700);
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("sets and verifies all five generation PRAGMAs on real Node 26 SQLite", (context) => {
  const agentDirectory = createAgentDirectory(context);
  const root = initializePrivateStateRoot({ agentDirectory });
  const opened = openPrivateDatabase(root, ["policy.sqlite"], { mode: "create" });
  configureAndVerifyGenerationConnection(opened);
  assert.equal(opened.database.prepare("PRAGMA trusted_schema").get().trusted_schema, 0);
  assert.equal(opened.database.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.equal(opened.database.prepare("PRAGMA busy_timeout").get().timeout, 25);
  assert.equal(opened.database.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(opened.database.prepare("PRAGMA synchronous").get().synchronous, 2);
  opened.close();
});

test("uses the fixed policy statements in the required order", () => {
  const calls = [];
  const rows = {
    "PRAGMA trusted_schema": { trusted_schema: 0 },
    "PRAGMA foreign_keys": { foreign_keys: 1 },
    "PRAGMA busy_timeout": { timeout: 25 },
    "PRAGMA journal_mode": { journal_mode: "wal" },
    "PRAGMA synchronous": { synchronous: 2 },
  };
  const opened = {
    database: {
      prepare(sql) {
        calls.push(sql);
        return {
          run() {},
          get() {
            return rows[sql];
          },
        };
      },
    },
  };
  configureAndVerifyGenerationConnection(opened);
  assert.deepEqual(calls, [
    "PRAGMA trusted_schema = OFF",
    "PRAGMA trusted_schema",
    "PRAGMA foreign_keys = ON",
    "PRAGMA foreign_keys",
    "PRAGMA busy_timeout = 25",
    "PRAGMA busy_timeout",
    "PRAGMA journal_mode = WAL",
    "PRAGMA journal_mode",
    "PRAGMA synchronous = FULL",
    "PRAGMA synchronous",
  ]);
});

test("maps an injected policy failure to PrivateStateUnavailableError without retries", () => {
  let prepareCalls = 0;
  const opened = {
    database: {
      prepare() {
        prepareCalls += 1;
        throw new Error("injected PRAGMA failure");
      },
    },
  };
  assert.throws(() => configureAndVerifyGenerationConnection(opened), PrivateStateUnavailableError);
  assert.equal(prepareCalls, 1);
});
