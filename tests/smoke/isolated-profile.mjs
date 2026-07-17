import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const profile = mkdtempSync(join(tmpdir(), "pi-hls-p1-profile-"));
const evidenceDirectory = process.env.HLS_SMOKE_EVIDENCE_DIR
  ? resolve(process.env.HLS_SMOKE_EVIDENCE_DIR)
  : undefined;
const realSettingsDirectory = join(process.env.HOME ?? "", ".pi", "agent");
const realSettings = join(realSettingsDirectory, "settings.json");

/** Captures existence, type, mode, size, and content identity for a profile path. */
function fileState(path) {
  if (!existsSync(path)) return Object.freeze({ exists: false });
  const stats = lstatSync(path);
  return Object.freeze({
    exists: true,
    type: stats.isFile() ? "file" : stats.isDirectory() ? "directory" : "other",
    mode: stats.mode & 0o777,
    size: stats.size,
    sha256: stats.isFile()
      ? createHash("sha256").update(readFileSync(path)).digest("hex")
      : undefined,
  });
}

/** Runs one Pi command in the disposable profile and preserves complete process evidence. */
function runPi(name, args, input) {
  const result = spawnSync("pi", args, {
    cwd: packageRoot,
    env: { ...process.env, PI_CODING_AGENT_DIR: profile },
    encoding: "utf8",
    input,
    timeout: 120_000,
  });
  const record = {
    name,
    command: ["pi", ...args],
    cwd: packageRoot,
    profile,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
  };

  if (evidenceDirectory) {
    writeFileSync(join(evidenceDirectory, `${name}.stdout`), record.stdout);
    writeFileSync(join(evidenceDirectory, `${name}.stderr`), record.stderr);
  }

  assert.equal(result.error, undefined, `${name}: ${String(result.error)}`);
  assert.equal(result.status, 0, `${name} failed:\n${result.stderr}`);
  return record;
}

/** Parses nonempty JSONL output records from Pi RPC mode. */
function parseJsonLines(value) {
  const messages = [];
  for (const line of value.split("\n")) {
    if (line.length === 0) continue;
    try {
      messages.push(JSON.parse(line));
    } catch (error) {
      assert.fail(`invalid Pi RPC JSONL: ${String(error)}`);
    }
  }
  return messages;
}

/** Asserts that an RPC run both reported the expected status and remained operational. */
function assertRpcContinuity(record, expectedStatus) {
  const messages = parseJsonLines(record.stdout);
  if (expectedStatus) {
    const status = messages.find(
      (message) =>
        message.type === "extension_ui_request" &&
        message.statusKey === "harness-learning" &&
        expectedStatus.test(stripVTControlCharacters(message.statusText)),
    );
    assert.ok(status, `${record.name} did not emit expected HLS status`);
  }
  const state = messages.find(
    (message) => message.type === "response" && message.command === "get_state",
  );
  assert.equal(state?.success, true, `${record.name} did not preserve ordinary Pi state access`);
}

const realSettingsBefore = fileState(realSettings);
const realSettingsDirectoryBefore = fileState(realSettingsDirectory);
const packagePath = packageRoot;
const rpcArgs = [
  "--mode",
  "rpc",
  "--no-session",
  "--no-tools",
  "--no-skills",
  "--no-prompt-templates",
  "--no-context-files",
];
const stateRequest = '{"id":"state","type":"get_state"}\n';
const records = [];

const version = runPi("version", ["--version"]);
records.push(version);
assert.equal(version.stdout.trim(), "0.80.7");
records.push(runPi("install", ["install", packagePath]));
const listed = runPi("list", ["list"]);
records.push(listed);
assert.equal(
  listed.stdout.includes(packageRoot),
  true,
  "isolated Pi profile did not list the installed package path",
);

const healthy = runPi("healthy-rpc", rpcArgs, stateRequest);
records.push(healthy);
assertRpcContinuity(healthy, /HLS healthy on Node 26\./u);

records.push(
  runPi("install-capability-failure-fixture", [
    "install",
    join(packageRoot, "tests", "fixtures", "capability-failure-package"),
  ]),
);
const capabilityFailure = runPi("capability-failure-rpc", rpcArgs, stateRequest);
records.push(capabilityFailure);
assertRpcContinuity(capabilityFailure, /HLS unavailable \(1 capability checks failed\)/u);

records.push(
  runPi("install-initialization-failure-fixture", [
    "install",
    join(packageRoot, "tests", "fixtures", "initialization-failure-package"),
  ]),
);
const initializationFailure = runPi("initialization-failure-rpc", rpcArgs, stateRequest);
records.push(initializationFailure);
assertRpcContinuity(initializationFailure, /HLS unavailable \(capability probe failed\)/u);

const ordinaryPi = runPi("ordinary-pi-rpc", [...rpcArgs, "--no-extensions"], stateRequest);
records.push(ordinaryPi);
assertRpcContinuity(ordinaryPi);

const realSettingsAfter = fileState(realSettings);
const realSettingsDirectoryAfter = fileState(realSettingsDirectory);
assert.deepEqual(
  realSettingsAfter,
  realSettingsBefore,
  "the real Pi settings changed during isolated smoke",
);
assert.deepEqual(
  realSettingsDirectoryAfter,
  realSettingsDirectoryBefore,
  "the real Pi settings directory changed during isolated smoke",
);

if (evidenceDirectory) {
  writeFileSync(
    join(evidenceDirectory, "smoke-summary.json"),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        packageRoot,
        profile,
        nodeVersion: process.versions.node,
        piVersion: version.stdout.trim(),
        platform: process.platform,
        architecture: process.arch,
        realSettings,
        realSettingsBefore,
        realSettingsAfter,
        realSettingsDirectory,
        realSettingsDirectoryBefore,
        realSettingsDirectoryAfter,
        records: records.map(({ stdout: _stdout, stderr: _stderr, ...record }) => record),
      },
      null,
      2,
    )}\n`,
  );
}

console.log(`P1 isolated-profile smoke passed: ${profile}`);
