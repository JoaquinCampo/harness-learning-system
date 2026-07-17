import assert from "node:assert/strict";
import test from "node:test";
import { createFramePlan, createLeafPlan, frameHlsLf1 } from "../../dist/store/internal/framing.js";
import {
  DATABASE_APPLICATION_ID,
  DATABASE_HASH_KIND,
  DATABASE_SCHEMA_VERSION,
  GENERATION_FILE_PATTERN,
  computeGenerationManifestHash,
  computeLiveSchemaManifestHash,
  computeMigrationHash,
  computeMigrationManifestHash,
  formatGenerationFilename,
  parseGenerationFilename,
} from "../../dist/store/migrations.js";

const migrationOne = {
  version: 1,
  name: "001-initial.sql",
  sql: "CREATE TABLE t (id INTEGER PRIMARY KEY);",
};
const migrationTwo = {
  version: 2,
  name: "002-index.sql",
  sql: "CREATE INDEX t_id ON t(id);",
};
const generation = "123e4567-e89b-42d3-a456-426614174000";
const createdAt = "2026-01-02T03:04:05.000Z";

/** Asserts that a function preserves the migration TypeError and message boundary. */
function assertRejects(call) {
  assert.throws(call, (error) => {
    assert.equal(error.constructor, TypeError);
    assert.equal(error.message.startsWith("invalid migration input:"), true);
    return true;
  });
}

test("uses fixed independently calculated migration and generation vectors", () => {
  assert.equal(DATABASE_APPLICATION_ID, 0x484c5331);
  assert.equal(DATABASE_SCHEMA_VERSION, 1);
  assert.equal(DATABASE_HASH_KIND, "generation-manifest-v1");
  assert.equal(
    computeMigrationHash(migrationOne),
    "a8f7dd33c5101115ef11cf61e5ca683d6e51cefb5eafe42f6f0c549cb6777f67",
  );
  assert.equal(
    computeMigrationHash(migrationTwo),
    "0d51c1db4d7367f3d2fad289ba3a07354181ff2fdd4ea9b2c12ab39592d6df71",
  );
  const manifestHash = computeMigrationManifestHash([migrationOne, migrationTwo]);
  assert.equal(manifestHash, "68ca49ef0d9d2f0eefa0600525f9d158ea680b4bddc098dbac8a9be6fcbac370");
  assert.equal(
    computeGenerationManifestHash({ generation, migrationManifestHash: manifestHash, createdAt }),
    "b5b4b755f1a4b96a6f79cd617106de43a336adc6a4f69b55287f06f455640278",
  );
});

test("keeps framing boundaries, domains, field order, and SQL bytes distinct", () => {
  assert.notEqual(
    computeMigrationHash({ version: 1, name: "a", sql: "bc" }),
    computeMigrationHash({ version: 1, name: "ab", sql: "c" }),
  );
  assert.notEqual(computeMigrationHash(migrationOne), computeMigrationManifestHash([migrationOne]));
  assert.notEqual(
    computeMigrationHash(migrationOne),
    computeMigrationHash({ ...migrationOne, sql: "CREATE TABLE t (id INTEGER PRIMARY KEY) ;" }),
  );
  assert.notEqual(
    computeMigrationManifestHash([migrationOne, migrationTwo]),
    computeMigrationManifestHash([migrationTwo, { ...migrationOne, version: 3 }]),
  );
});

test("rejects empty, unsorted, duplicate, and malformed migrations", () => {
  assertRejects(() => computeMigrationManifestHash([]));
  assertRejects(() => computeMigrationManifestHash([migrationTwo, migrationOne]));
  assertRejects(() => computeMigrationManifestHash([migrationOne, migrationOne]));
  assertRejects(() => computeMigrationHash({ version: 0, name: "x", sql: "SELECT 1" }));
  assertRejects(() => computeMigrationHash({ version: 1, name: "", sql: "SELECT 1" }));
  assertRejects(() => computeMigrationHash({ version: 1, name: "x" }));
  assertRejects(() =>
    computeMigrationHash({ version: Number.MAX_SAFE_INTEGER + 1, name: "x", sql: "SELECT 1" }),
  );
  assertRejects(() => computeMigrationHash({ version: 1, name: "x".repeat(257), sql: "SELECT 1" }));
});

test("requires live schema objects in strict type-then-name order", () => {
  const objects = [
    { type: "index", name: "t_id", tbl_name: "t", sql: "CREATE INDEX t_id ON t(id);" },
    { type: "table", name: "t", tbl_name: "t", sql: "CREATE TABLE t (id INTEGER PRIMARY KEY);" },
  ];
  assert.equal(
    computeLiveSchemaManifestHash(objects),
    "8e903e7a97da62327ad57576a0a4bae0ca9677b4fa923edcc9690ee5aaa454e3",
  );
  assertRejects(() => computeLiveSchemaManifestHash([...objects].reverse()));
  assertRejects(() => computeLiveSchemaManifestHash([objects[0], objects[0]]));
  assert.doesNotThrow(() => computeLiveSchemaManifestHash([]));
});

test("generation manifests exclude physical SQLite and record contents", () => {
  const migrationManifestHash = computeMigrationManifestHash([migrationOne, migrationTwo]);
  const base = { generation, migrationManifestHash, createdAt };
  assert.equal(
    computeGenerationManifestHash(base),
    computeGenerationManifestHash({
      ...base,
      sqlitePages: "ignored",
      walBytes: Buffer.from("ignored"),
      shmBytes: Buffer.from("ignored"),
      records: [{ id: "ignored" }],
    }),
  );
});

test("accepts only lowercase RFC4122 UUIDv4 generation filenames", () => {
  assert.equal(
    GENERATION_FILE_PATTERN.test("generation-123e4567-e89b-42d3-a456-426614174000.sqlite"),
    true,
  );
  assert.equal(
    formatGenerationFilename(generation),
    "generation-123e4567-e89b-42d3-a456-426614174000.sqlite",
  );
  assert.equal(parseGenerationFilename(formatGenerationFilename(generation)), generation);
  for (const invalid of [
    "generation-123E4567-e89b-42d3-a456-426614174000.sqlite",
    "generation-123e4567-e89b-12d3-a456-426614174000.sqlite",
    "generation-123e4567-e89b-42d3-7456-426614174000.sqlite",
    "generation-123e4567-e89b-42d3-c456-426614174000.sqlite",
    "generation-123e4567-e89b-42d3-a456-426614174000.SQLITE",
    "generation-123e4567-e89b-42d3-a456-42661417400.sqlite",
  ]) {
    assertRejects(() => parseGenerationFilename(invalid));
  }
});

test("keeps direct framing errors and migration wrapper prefixes stable", () => {
  assert.throws(() => frameHlsLf1("", []), {
    constructor: TypeError,
    message: "domain tag must be nonempty ASCII text",
  });
  assert.throws(() => frameHlsLf1("hé", []), {
    constructor: TypeError,
    message: "domain tag must be nonempty ASCII text",
  });
  assert.throws(() => frameHlsLf1("hls:test", [Buffer.from("ok"), {}]), {
    constructor: TypeError,
    message: "framed field must be bytes",
  });
  assert.throws(
    () => computeMigrationHash({ version: 0, name: "secret", sql: "SELECT 1" }),
    (error) => error instanceof TypeError && /^invalid migration input:/.test(error.message),
  );
});

test("rejects proxied framing fields and bytes before their traps run", () => {
  let traps = 0;
  const proxy = (value) =>
    new Proxy(value, {
      get() {
        traps += 1;
        throw new Error("unexpected get");
      },
      getPrototypeOf() {
        traps += 1;
        throw new Error("unexpected getPrototypeOf");
      },
    });
  const fieldArray = proxy([]);
  const byteField = proxy(Buffer.from("ok"));
  const leaf = createLeafPlan(Buffer.from("ok"));
  assert.throws(() => frameHlsLf1("hls:test", fieldArray), {
    constructor: TypeError,
    message: "framed fields must be an ordinary array",
  });
  assert.throws(() => frameHlsLf1("hls:test", [byteField]), {
    constructor: TypeError,
    message: "framed field must be bytes",
  });
  assert.throws(() => createLeafPlan(byteField), {
    constructor: TypeError,
    message: "leaf bytes must not be a proxy",
  });
  assert.throws(() => createFramePlan(byteField, []), {
    constructor: TypeError,
    message: "frame domain bytes must not be a proxy",
  });
  assert.throws(() => createFramePlan(Buffer.from("domain"), fieldArray), {
    constructor: TypeError,
    message: "frame fields must be an ordinary array",
  });
  assert.throws(() => createFramePlan(Buffer.from("domain"), [proxy(leaf)]), {
    constructor: TypeError,
    message: "invalid frame field",
  });
  assert.doesNotThrow(() => createFramePlan(Buffer.from("domain"), [leaf]));
  assert.equal(traps, 0);
});

test("rejects malformed generation manifest inputs and timestamps", () => {
  const migrationManifestHash = computeMigrationManifestHash([migrationOne]);
  assertRejects(() =>
    computeGenerationManifestHash({
      generation: generation.toUpperCase(),
      migrationManifestHash,
      createdAt,
    }),
  );
  assertRejects(() =>
    computeGenerationManifestHash({ generation, migrationManifestHash: "0".repeat(63), createdAt }),
  );
  assertRejects(() =>
    computeGenerationManifestHash({
      generation,
      migrationManifestHash,
      createdAt: "2026-01-02T03:04:05",
    }),
  );
});
