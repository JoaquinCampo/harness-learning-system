import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import { CanonicalJsonError, canonicalizeRecordPayload } from "../../dist/core/canonical-json.js";
import {
  ProjectionEnvelopeError,
  computeRecordChecksum,
  encodeProjectionEnvelope,
} from "../../dist/store/record-checksums.js";

const VECTOR_HEX =
  "484c532d4c46310000000004000000000000001a686c733a70726f6a656374696f6e2d656e76656c6f70653a7631000000000000004d484c532d4c463100000000040000000000000017686c733a70726f6a656374696f6e2d6669656c643a76310000000000000001610000000000000001020000000000000008000000000000002a00000000000000c4484c532d4c46310000000003000000000000001e686c733a70726f6a656374696f6e2d72656c6174696f6e2d7365743a763100000000000000056c696e6b73000000000000007d484c532d4c463100000000020000000000000018686c733a70726f6a656374696f6e2d6d656d6265723a76310000000000000049484c532d4c463100000000040000000000000017686c733a70726f6a656374696f6e2d6669656c643a763100000000000000046b696e640000000000000001010000000000000001780000000000000047484c532d4c463100000000040000000000000017686c733a70726f6a656374696f6e2d6669656c643a763100000000000000017a00000000000000010100000000000000026869";
const VECTOR_HASH = "d520b903e146628dbb4b5fc6fe4a31f89c199048b135550c0e9692746b713a6b";
const SCALAR_HEX = Object.freeze({
  null: "00",
  false: "0300",
  true: "0301",
  emptyText: "01",
  text: "01c3a9",
  blob: "0400ff7f",
  negative: "02ffffffffffffffd6",
  minimum: "02ffe0000000000001",
  maximum: "02001fffffffffffff",
});
const MEMBER_FIELD_HEX =
  "484c532d4c463100000000040000000000000017686c733a70726f6a656374696f6e2d6669656c643a763100000000000000046b696e64000000000000000101000000000000000178";
const MEMBER_HEX =
  "484c532d4c463100000000020000000000000018686c733a70726f6a656374696f6e2d6d656d6265723a76310000000000000049484c532d4c463100000000040000000000000017686c733a70726f6a656374696f6e2d6669656c643a763100000000000000046b696e64000000000000000101000000000000000178";
const RELATION_SET_HEX =
  "484c532d4c46310000000003000000000000001e686c733a70726f6a656374696f6e2d72656c6174696f6e2d7365743a763100000000000000056c696e6b73000000000000007d484c532d4c463100000000020000000000000018686c733a70726f6a656374696f6e2d6d656d6265723a76310000000000000049484c532d4c463100000000040000000000000017686c733a70726f6a656374696f6e2d6669656c643a763100000000000000046b696e64000000000000000101000000000000000178";
const RSS_SCENARIO = process.env.HLS_RSS_SCENARIO;
const testCase = RSS_SCENARIO ? (name, body) => test(name, { skip: true }, body) : test;
const MEBIBYTE = 1024 * 1024;

const ID = "123e4567-e89b-42d3-a456-426614174000";
const TIME = "2026-01-02T03:04:05.000Z";
const HASH = "a".repeat(64);
const MAX_TEXT = "x".repeat(4_096);
const MAX_SHORT_TEXT = "x".repeat(256);
const MAX_OPAQUE_ID = `a${"x".repeat(255)}`;
const MAX_KEY = `a${"x".repeat(63)}`;

/** Creates one valid bounded text-entry value. */
const entry = () => ({ key: "detail", value: "value" });

/** Creates one valid digest reference value. */
const reference = () => ({ kind: "evidence", hash: HASH });

/** Creates a text entry at every scalar schema maximum. */
const maximumEntry = () => ({ key: MAX_KEY, value: MAX_TEXT });

/** Creates a digest reference at every scalar schema maximum. */
const maximumReference = () => ({ kind: MAX_KEY, hash: HASH });

/** Creates the fixed permitted browser-use effect value. */
const effect = () => ({
  adapter: "browser-use-global-option-v1",
  distribution: "browser-use",
  version: "0.12.2",
  inputExecutableToken: "browser-use",
  renderExecutable: "verified-absolute-canonical-target",
  subcommand: "doctor",
  option: "-b",
  value: "chromium",
});

/** Returns one valid fixture for each authorized record kind. */
function fixtures() {
  return {
    experience: {
      schemaVersion: 1,
      id: ID,
      producerNamespace: "tool",
      producerId: "producer",
      eventType: "event",
      layer: "tool",
      category: "success",
      correlationId: "correlation",
      capturedAt: TIME,
      trust: "local",
      environment: [],
      selectionLimits: [],
      metadata: [],
      hashes: [reference()],
    },
    feedback: {
      schemaVersion: 1,
      id: ID,
      experienceId: ID,
      rejectedClaimId: "claim",
      user: { kind: "local-operator", id: "operator" },
      scope: { taskId: "task" },
      executionOutcome: "unknown",
      reason: "reason",
      reopenExecution: false,
      submitForEvolution: false,
      capturedAt: TIME,
    },
    "incident-cluster": {
      schemaVersion: 1,
      id: ID,
      fingerprint: HASH,
      occurrenceIds: [ID],
      createdAt: TIME,
    },
    "selection-audit": {
      schemaVersion: 1,
      id: ID,
      observed: [],
      unavailable: [],
      expectedAbsent: [],
      filtered: [],
      counterexamples: [],
      silentDegradationRisks: [],
      scopeConstraint: "scope",
      createdAt: TIME,
    },
    investigation: {
      schemaVersion: 1,
      id: ID,
      evidencePacketHash: HASH,
      state: "queued",
      attempt: 1,
      createdAt: TIME,
    },
    validation: {
      schemaVersion: 1,
      id: ID,
      lessonVersionId: ID,
      method: "reproduction",
      claim: "claim",
      expectation: "expectation",
      observation: "observation",
      actor: "human",
      environment: [],
      evidence: [reference()],
      validatedAt: TIME,
    },
    "lesson-version": {
      schemaVersion: 1,
      id: ID,
      state: "proposed",
      challengedAssumption: "assumption",
      improvedModel: "model",
      scope: [entry()],
      supportingEvidence: [reference()],
      conflictingEvidence: [],
      selectionAuditId: ID,
      effect: effect(),
      reconsiderationConditions: ["condition"],
      authorityGates: {
        evidenceStrength: "weak",
        scopeBreadth: "exact",
        reversibility: "reversible",
        risk: "low",
      },
      createdAt: TIME,
    },
    conflict: {
      schemaVersion: 1,
      id: ID,
      state: "unresolved",
      kind: "selector-overlap",
      severity: "low",
      affectedLessonVersionIds: [ID],
      selectors: [{ effectHash: HASH, scopeHash: HASH }],
      actions: [{ lessonVersionId: ID, action: "action" }],
      evidence: [reference()],
      noAuthorityFallback: "deny-new-snapshots",
      createdAt: TIME,
    },
    "governance-action": {
      schemaVersion: 1,
      id: ID,
      action: "approve",
      lessonVersionId: ID,
      effectHash: HASH,
      scopeHash: HASH,
      priorState: "proposed",
      resultingState: "approved",
      reason: "reason",
      actor: "local-human-tui",
      decidedAt: TIME,
    },
    "policy-snapshot": {
      schemaVersion: 1,
      id: ID,
      sessionRunId: ID,
      generation: ID,
      authorityRemovalGeneration: ID,
      effects: [],
      environment: [],
      createdAt: TIME,
    },
    influence: {
      schemaVersion: 1,
      id: ID,
      snapshotId: ID,
      lessonVersionId: ID,
      effect: effect(),
      original: "original",
      final: "final",
      rationale: "rationale",
      state: "matched",
      createdAt: TIME,
    },
    outcome: {
      schemaVersion: 1,
      id: ID,
      influenceId: ID,
      result: "success",
      benefit: "benefit",
      regression: "regression",
      interactionEvidence: [],
      observedAt: TIME,
    },
    "generated-proposal": {
      schemaVersion: 1,
      id: ID,
      investigationId: ID,
      effect: effect(),
      authority: "inert",
      generatedAt: TIME,
    },
    "producer-packet": {
      schemaVersion: 1,
      packetId: ID,
      producer: "pi-subagents",
      workflow: "review-only",
      acceptanceContractVersion: "1",
      authority: "inert",
      generated: false,
      importedAt: TIME,
      sourceHashes: [reference()],
      layers: [{ name: "substantive", status: "clean", detailHash: HASH }],
    },
    "database-generation-metadata": {
      schemaVersion: 1,
      generation: ID,
      databaseSchemaVersion: 1,
      databaseHashKind: "generation-manifest-v1",
      databaseHash: HASH,
      createdAt: TIME,
    },
    "session-run": {
      schemaVersion: 1,
      id: ID,
      generation: ID,
      leaseNonce: ID,
      state: "active",
      startedAt: TIME,
    },
    "recovery-journal": {
      schemaVersion: 1,
      id: ID,
      oldGeneration: ID,
      newGeneration: ID,
      reason: "reason",
      lostEventWindow: { startedAt: TIME, endedAt: TIME },
      createdAt: TIME,
    },
    "audit-record": {
      schemaVersion: 1,
      id: ID,
      event: "governance",
      subjectId: ID,
      details: [],
      createdAt: TIME,
    },
  };
}

/** Clones a fixture without retaining aliases between adversarial test cases. */
function fixture(kind = "experience") {
  return structuredClone(fixtures()[kind]);
}

/** Creates a fresh array of independently allocated schema values. */
function filled(length, create) {
  return Array.from({ length }, (_, index) => create(index));
}

/** Generates a schema-legal fixture with every bounded collection at its accepted maximum. */
function maximumFixture(kind) {
  const value = fixture(kind);
  switch (kind) {
    case "experience":
      value.producerNamespace = MAX_SHORT_TEXT;
      value.producerId = MAX_OPAQUE_ID;
      value.producerEventId = MAX_OPAQUE_ID;
      value.eventType = MAX_KEY;
      value.correlationId = MAX_OPAQUE_ID;
      value.environment = filled(64, maximumEntry);
      value.selectionLimits = filled(64, maximumEntry);
      value.metadata = filled(64, maximumEntry);
      value.hashes = filled(64, maximumReference);
      break;
    case "feedback":
      value.rejectedClaimId = MAX_OPAQUE_ID;
      value.user.id = MAX_OPAQUE_ID;
      value.scope.taskId = MAX_OPAQUE_ID;
      value.reason = MAX_TEXT;
      break;
    case "incident-cluster":
      value.occurrenceIds = filled(4096, () => ID);
      break;
    case "selection-audit":
      value.observed = filled(256, maximumReference);
      value.unavailable = filled(256, maximumEntry);
      value.expectedAbsent = filled(256, maximumEntry);
      value.filtered = filled(256, maximumEntry);
      value.counterexamples = filled(256, maximumReference);
      value.silentDegradationRisks = filled(256, maximumEntry);
      value.scopeConstraint = MAX_TEXT;
      break;
    case "investigation":
      value.attempt = 10_000;
      break;
    case "validation":
      value.claim = MAX_TEXT;
      value.expectation = MAX_TEXT;
      value.observation = MAX_TEXT;
      value.environment = filled(64, maximumEntry);
      value.evidence = filled(256, maximumReference);
      break;
    case "lesson-version":
      value.challengedAssumption = MAX_TEXT;
      value.improvedModel = MAX_TEXT;
      value.scope = filled(64, maximumEntry);
      value.supportingEvidence = filled(256, maximumReference);
      value.conflictingEvidence = filled(256, maximumReference);
      value.reconsiderationConditions = filled(64, () => MAX_TEXT);
      break;
    case "conflict":
      value.affectedLessonVersionIds = filled(64, () => ID);
      value.selectors = filled(64, () => ({ effectHash: HASH, scopeHash: HASH }));
      value.actions = filled(64, () => ({ lessonVersionId: ID, action: MAX_SHORT_TEXT }));
      value.evidence = filled(256, maximumReference);
      break;
    case "governance-action":
      value.priorState = MAX_SHORT_TEXT;
      value.resultingState = MAX_SHORT_TEXT;
      value.reason = MAX_TEXT;
      break;
    case "policy-snapshot":
      value.effects = filled(16, () => ({
        lessonVersionId: ID,
        effect: effect(),
        effectHash: HASH,
        scopeHash: HASH,
      }));
      value.environment = filled(64, maximumEntry);
      break;
    case "influence":
      value.original = MAX_TEXT;
      value.final = MAX_TEXT;
      value.rationale = MAX_TEXT;
      break;
    case "outcome":
      value.benefit = MAX_TEXT;
      value.regression = MAX_TEXT;
      value.interactionEvidence = filled(256, maximumReference);
      break;
    case "producer-packet":
      value.sourceHashes = filled(256, maximumReference);
      value.layers = [
        { name: "substantive", status: "clean", detailHash: HASH },
        { name: "model_process", status: "succeeded", detailHash: HASH },
        { name: "outer_acceptance", status: "rejected", detailHash: HASH },
      ];
      break;
    case "recovery-journal":
      value.reason = MAX_TEXT;
      break;
    case "audit-record":
      value.details = filled(64, maximumEntry);
      break;
    default:
      break;
  }
  return value;
}

/** Enumerates exact canonical byte sizes for all authorized maximum fixtures. */
function maximumCanonicalSizes() {
  return Object.entries(fixtures())
    .map(([kind]) => ({
      kind,
      size: canonicalizeRecordPayload(kind, maximumFixture(kind)).byteLength,
    }))
    .sort((left, right) => left.kind.localeCompare(right.kind));
}

/** Selects the largest canonical maximum fixture with a stable kind tie-breaker. */
function largestCanonicalFixture() {
  const sizes = maximumCanonicalSizes();
  const largest = sizes.reduce((current, candidate) =>
    candidate.size > current.size ||
    (candidate.size === current.size && candidate.kind < current.kind)
      ? candidate
      : current,
  );
  return { ...largest, value: maximumFixture(largest.kind) };
}

/** Returns a schema-valid payload that is independent from projection checks. */
function payload() {
  return {
    schemaVersion: 1,
    id: "123e4567-e89b-42d3-a456-426614174000",
    evidencePacketHash: "a".repeat(64),
    state: "queued",
    attempt: 1,
    createdAt: "2026-01-02T03:04:05.000Z",
  };
}

/** Returns the checked-in vector envelope in deliberately noncanonical caller order. */
function vectorEnvelope() {
  return {
    entries: [
      { kind: "field", name: "z", value: text("hi") },
      { kind: "field", name: "a", value: integer(42) },
      {
        kind: "relation-set",
        name: "links",
        members: [{ fields: [{ name: "kind", value: text("x") }] }],
      },
    ],
  };
}

/** Returns one closed integer scalar object. */
function integer(value) {
  return { type: "integer", value };
}

/** Returns one closed text scalar object. */
function text(value) {
  return { type: "text", value };
}

/** Returns one closed null scalar object. */
function nullScalar() {
  return { type: "null" };
}

/** Returns a legal top-level field with a deterministic bounded ASCII name. */
function field(index, value = integer(index)) {
  return { kind: "field", name: `e${index.toString(36)}`, value };
}

/** Returns one unique relation member with the requested number of scalar fields. */
function member(index, count = 1) {
  return {
    fields: Array.from({ length: count }, (_, fieldIndex) => ({
      name: `f${fieldIndex.toString(36)}`,
      value: integer(index * 32 + fieldIndex),
    })),
  };
}

/** Returns a legal relation-set whose member frames remain distinct after sorting. */
function relation(name, count, fields = 1, start = 0) {
  return {
    kind: "relation-set",
    name,
    members: Array.from({ length: count }, (_, index) => member(start + index, fields)),
  };
}

/** Returns the exact scalar BLOB wrapper required by the projection grammar. */
function blob(bytes) {
  return { type: "blob", value: bytes };
}

/** Asserts the public, content-free envelope error boundary. */
function rejectsEnvelope(call, code = "invalid-envelope") {
  assert.throws(
    call,
    (error) =>
      error instanceof ProjectionEnvelopeError &&
      error.code === code &&
      error.name === "ProjectionEnvelopeError" &&
      !error.message.includes("secret") &&
      error.cause === undefined,
  );
}

/** Asserts a legal envelope produces a complete HLS-LF1 outer frame. */
function acceptsEnvelope(envelope) {
  const encoded = encodeProjectionEnvelope(envelope);
  assert.equal(encoded.subarray(0, 8).toString("ascii"), "HLS-LF1\0");
  return encoded;
}

/** Returns a BLOB-heavy envelope whose output is exactly the requested byte size. */
function blobHeavyEnvelope(totalBytes) {
  const names = Array.from({ length: 16 }, (_, index) => `b${index}`);
  const overhead = 46 + 16 * 76 + names.reduce((sum, name) => sum + name.length, 0);
  const blobBytes = totalBytes - overhead;
  assert.ok(blobBytes >= 0 && blobBytes <= 16 * MEBIBYTE);
  return {
    entries: names.map((name, index) => ({
      kind: "field",
      name,
      value: blob(new ArrayBuffer(index === 15 ? blobBytes - 15 * MEBIBYTE : MEBIBYTE)),
    })),
  };
}

/** Runs one RSS fixture only after imports and two same-child garbage collections. */
function runRssScenario(name) {
  if (typeof global.gc !== "function") throw new Error("RSS child requires --expose-gc");
  global.gc();
  global.gc();
  const baseline = process.memoryUsage().rss;
  let retained;
  if (name === "blob-heavy") retained = acceptsEnvelope(blobHeavyEnvelope(16 * MEBIBYTE));
  if (name === "relation-heavy") {
    retained = acceptsEnvelope({
      entries: Array.from({ length: 16 }, (_, index) =>
        relation(`r${index}`, 4096, 2, index * 4096),
      ),
    });
  }
  if (name === "canonical") {
    const largest = largestCanonicalFixture();
    retained = canonicalizeRecordPayload(largest.kind, largest.value);
  }
  if (name === "checksum")
    retained = computeRecordChecksum("investigation", payload(), vectorEnvelope());
  if (name === "synthetic-retained") {
    retained = {
      canonical: Buffer.alloc(32 * MEBIBYTE),
      envelope: acceptsEnvelope(blobHeavyEnvelope(16 * MEBIBYTE)),
      sources: Array.from({ length: 16 }, () => new ArrayBuffer(MEBIBYTE)),
      metadata: Array.from({ length: 65_536 }, (_, index) => member(index, 2)),
      rejectedExpandos: Array.from({ length: 16 }, () => {
        const value = new ArrayBuffer(MEBIBYTE);
        value.extra = true;
        rejectsEnvelope(() =>
          encodeProjectionEnvelope({
            entries: [{ kind: "field", name: "b", value: blob(value) }],
          }),
        );
        return value;
      }),
    };
  }
  if (retained === undefined) throw new Error("unknown RSS scenario");
  void retained;
  const maxRssBytes = process.resourceUsage().maxRSS * 1024;
  console.log(JSON.stringify({ name, baseline, maxRssBytes, delta: maxRssBytes - baseline }));
}

/** Extracts the RSS JSON emitted by a self-child test invocation. */
function childReading(output) {
  const match = output.match(/\{"name":"[^"]+","baseline":\d+,"maxRssBytes":\d+,"delta":-?\d+\}/);
  if (match === null) throw new Error(`missing RSS child reading: ${output}`);
  try {
    return JSON.parse(match[0]);
  } catch {
    throw new Error("invalid RSS child reading");
  }
}

testCase("enumerates all authorized maximum canonical fixtures and selects the largest", () => {
  const sizes = maximumCanonicalSizes();
  assert.equal(sizes.length, 18);
  assert.equal(new Set(sizes.map(({ kind }) => kind)).size, 18);
  assert.equal(
    sizes.every(({ size }) => Number.isSafeInteger(size) && size > 0),
    true,
  );
  const largest = largestCanonicalFixture();
  assert.equal(largest.kind, "selection-audit");
  assert.equal(largest.size, 4_363_495);
  console.log(`Largest canonical fixture: ${largest.kind} ${largest.size}`);
});

testCase("uses checked-in independent envelope and checksum vectors", () => {
  assert.equal(encodeProjectionEnvelope(vectorEnvelope()).toString("hex"), VECTOR_HEX);
  assert.equal(computeRecordChecksum("investigation", payload(), vectorEnvelope()), VECTOR_HASH);
});

/** Asserts independently committed scalar and nested-frame literals through public output bytes. */
testCase("uses committed scalar and nesting literals", () => {
  const scalarCases = [
    [nullScalar(), SCALAR_HEX.null],
    [{ type: "boolean", value: false }, SCALAR_HEX.false],
    [{ type: "boolean", value: true }, SCALAR_HEX.true],
    [text(""), SCALAR_HEX.emptyText],
    [text("é"), SCALAR_HEX.text],
    [blob(Uint8Array.from([0, 255, 127]).buffer), SCALAR_HEX.blob],
    [integer(-42), SCALAR_HEX.negative],
    [integer(Number.MIN_SAFE_INTEGER), SCALAR_HEX.minimum],
    [integer(Number.MAX_SAFE_INTEGER), SCALAR_HEX.maximum],
  ];
  for (const [value, literal] of scalarCases) {
    const scalar = Buffer.from(literal, "hex");
    const expected = referenceFrame("hls:projection-envelope:v1", [
      referenceField("a", scalar[0], scalar.subarray(1)),
    ]);
    assert.deepEqual(
      encodeProjectionEnvelope({ entries: [{ kind: "field", name: "a", value }] }),
      expected,
    );
  }
  const output = encodeProjectionEnvelope(vectorEnvelope());
  assert.equal(output.includes(Buffer.from(MEMBER_FIELD_HEX, "hex")), true);
  assert.equal(output.includes(Buffer.from(MEMBER_HEX, "hex")), true);
  assert.equal(output.includes(Buffer.from(RELATION_SET_HEX, "hex")), true);
  assert.equal(output.toString("hex"), VECTOR_HEX);
  assert.equal(computeRecordChecksum("investigation", payload(), vectorEnvelope()), VECTOR_HASH);
});

/** Verifies post-import prototype poisoning cannot execute application-controlled callbacks. */
testCase("uses captured intrinsics without caller callbacks after prototype poisoning", () => {
  const vector = vectorEnvelope();
  const blobEnvelope = {
    entries: [{ kind: "field", name: "blob", value: blob(new ArrayBuffer(1)) }],
  };
  const expectedVector = encodeProjectionEnvelope(vector);
  const expectedBlob = encodeProjectionEnvelope(blobEnvelope);
  const expectedChecksum = computeRecordChecksum("investigation", payload(), vector);
  let callbacks = 0;
  const originalWellFormed = String.prototype.isWellFormed;
  const originalUint8Array = globalThis.Uint8Array;
  const originalBufferFrom = Buffer.from;
  const originalBufferByteLength = Buffer.byteLength;
  const originalBufferAllocUnsafe = Buffer.allocUnsafe;
  const originalArrayBufferConstructor = Object.getOwnPropertyDescriptor(
    ArrayBuffer.prototype,
    "constructor",
  );
  const originalRegExpExec = RegExp.prototype.exec;
  const originalProjectionHasInstance = Object.getOwnPropertyDescriptor(
    ProjectionEnvelopeError,
    Symbol.hasInstance,
  );
  const originalUint8HasInstance = Object.getOwnPropertyDescriptor(
    originalUint8Array,
    Symbol.hasInstance,
  );
  const originalErrorName = Object.getOwnPropertyDescriptor(Error.prototype, "name");
  const originalTypeErrorName = Object.getOwnPropertyDescriptor(TypeError.prototype, "name");
  const hashPrototype = Object.getPrototypeOf(createHash("sha256"));
  const originalHashUpdate = hashPrototype.update;
  const originalHashDigest = hashPrototype.digest;
  const poison = function poisonedIntrinsic() {
    callbacks += 1;
    throw new Error("poisoned");
  };
  const restoreDescriptor = (target, key, descriptor) => {
    if (descriptor === undefined) delete target[key];
    else Object.defineProperty(target, key, descriptor);
  };
  let poisonedVector;
  let poisonedBlob;
  try {
    String.prototype.isWellFormed = function poisonedWellFormed() {
      callbacks += 1;
      return false;
    };
    globalThis.Uint8Array = class PoisonedUint8Array {};
    Buffer.from = poison;
    Buffer.byteLength = poison;
    Buffer.allocUnsafe = poison;
    hashPrototype.update = poison;
    hashPrototype.digest = poison;
    Object.defineProperty(ArrayBuffer.prototype, "constructor", {
      value: {
        get [Symbol.species]() {
          return poison();
        },
      },
      writable: true,
      enumerable: false,
      configurable: true,
    });
    RegExp.prototype.exec = poison;
    Object.defineProperty(ProjectionEnvelopeError, Symbol.hasInstance, {
      value: poison,
      configurable: true,
    });
    Object.defineProperty(originalUint8Array, Symbol.hasInstance, {
      value: poison,
      configurable: true,
    });
    Object.defineProperty(Error.prototype, "name", { set: poison, configurable: true });
    Object.defineProperty(TypeError.prototype, "name", { set: poison, configurable: true });
    poisonedVector = encodeProjectionEnvelope(vector);
    poisonedBlob = encodeProjectionEnvelope(blobEnvelope);
    // U05a1a separately owns the dependency intrinsics required by canonical payload encoding.
    String.prototype.isWellFormed = originalWellFormed;
    globalThis.Uint8Array = originalUint8Array;
    Buffer.from = originalBufferFrom;
    Buffer.byteLength = originalBufferByteLength;
    Buffer.allocUnsafe = originalBufferAllocUnsafe;
    restoreDescriptor(Error.prototype, "name", originalErrorName);
    restoreDescriptor(TypeError.prototype, "name", originalTypeErrorName);
    RegExp.prototype.exec = originalRegExpExec;
    assert.deepEqual(poisonedVector, expectedVector);
    assert.deepEqual(poisonedBlob, expectedBlob);
    assert.equal(computeRecordChecksum("investigation", payload(), vector), expectedChecksum);
    assert.equal(callbacks, 0);
  } finally {
    String.prototype.isWellFormed = originalWellFormed;
    globalThis.Uint8Array = originalUint8Array;
    Buffer.from = originalBufferFrom;
    Buffer.byteLength = originalBufferByteLength;
    Buffer.allocUnsafe = originalBufferAllocUnsafe;
    restoreDescriptor(ArrayBuffer.prototype, "constructor", originalArrayBufferConstructor);
    RegExp.prototype.exec = originalRegExpExec;
    restoreDescriptor(ProjectionEnvelopeError, Symbol.hasInstance, originalProjectionHasInstance);
    restoreDescriptor(originalUint8Array, Symbol.hasInstance, originalUint8HasInstance);
    restoreDescriptor(Error.prototype, "name", originalErrorName);
    restoreDescriptor(TypeError.prototype, "name", originalTypeErrorName);
    hashPrototype.update = originalHashUpdate;
    hashPrototype.digest = originalHashDigest;
  }
});

/** Builds one test-only HLS-LF1 frame independently of production framing. */
function referenceFrame(domain, fields) {
  const domainBytes = Buffer.from(domain, "ascii");
  const size =
    20 + domainBytes.byteLength + fields.reduce((total, field) => total + 8 + field.byteLength, 0);
  const output = Buffer.allocUnsafe(size);
  output.write("HLS-LF1\0", 0, "ascii");
  output.writeUInt32BE(fields.length + 1, 8);
  output.writeBigUInt64BE(BigInt(domainBytes.byteLength), 12);
  let offset = 20;
  domainBytes.copy(output, offset);
  offset += domainBytes.byteLength;
  for (const field of fields) {
    output.writeBigUInt64BE(BigInt(field.byteLength), offset);
    offset += 8;
    field.copy(output, offset);
    offset += field.byteLength;
  }
  return output;
}

/** Builds one test-only direct-scalar projection field frame. */
function referenceField(name, tag, raw) {
  return referenceFrame("hls:projection-field:v1", [Buffer.from(name), Buffer.of(tag), raw]);
}

/** Builds an independent envelope containing manually ordered relation-member frames. */
function referenceRelation(members) {
  return referenceFrame("hls:projection-envelope:v1", [
    referenceFrame("hls:projection-relation-set:v1", [Buffer.from("r"), ...members]),
  ]);
}

/** Confirms each member comparison precedence with independently framed expected bytes. */
testCase("orders member frames by every required manual comparison precedence", () => {
  const countOne = { fields: [{ name: "z", value: text("z") }] };
  const countTwo = {
    fields: [
      { name: "a", value: text("a") },
      { name: "b", value: text("b") },
    ],
  };
  const countOneFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("z", 1, Buffer.from("z")),
  ]);
  const countTwoFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("a")),
    referenceField("b", 1, Buffer.from("b")),
  ]);
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [countTwo, countOne] }],
    }),
    referenceRelation([countOneFrame, countTwoFrame]),
  );

  const shortOuter = { fields: [{ name: "z", value: text("x") }] };
  const longOuter = { fields: [{ name: "a", value: text("xx") }] };
  const shortOuterFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("z", 1, Buffer.from("x")),
  ]);
  const longOuterFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("xx")),
  ]);
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [longOuter, shortOuter] }],
    }),
    referenceRelation([shortOuterFrame, longOuterFrame]),
  );

  const longerName = { fields: [{ name: "bc", value: text("xxx") }] };
  const shorterName = { fields: [{ name: "a", value: text("xxxx") }] };
  const longerNameFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("bc", 1, Buffer.from("xxx")),
  ]);
  const shorterNameFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("xxxx")),
  ]);
  assert.equal(longerNameFrame.byteLength, shorterNameFrame.byteLength);
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [longerName, shorterName] }],
    }),
    referenceRelation([shorterNameFrame, longerNameFrame]),
  );

  const laterName = { fields: [{ name: "by", value: text("x") }] };
  const earlierName = { fields: [{ name: "az", value: text("x") }] };
  const laterNameFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("by", 1, Buffer.from("x")),
  ]);
  const earlierNameFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("az", 1, Buffer.from("x")),
  ]);
  assert.equal(laterNameFrame.byteLength, earlierNameFrame.byteLength);
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [laterName, earlierName] }],
    }),
    referenceRelation([earlierNameFrame, laterNameFrame]),
  );

  const booleanTag = { fields: [{ name: "a", value: { type: "boolean", value: false } }] };
  const textTag = { fields: [{ name: "a", value: text("x") }] };
  const booleanTagFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 3, Buffer.of(0)),
  ]);
  const textTagFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("x")),
  ]);
  assert.equal(booleanTagFrame.byteLength, textTagFrame.byteLength);
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [booleanTag, textTag] }],
    }),
    referenceRelation([textTagFrame, booleanTagFrame]),
  );

  const longerRaw = { fields: [{ name: "a", value: text("aa") }] };
  const shorterRaw = { fields: [{ name: "a", value: text("z") }] };
  const contentZ = { fields: [{ name: "a", value: text("z") }] };
  const contentA = { fields: [{ name: "a", value: text("a") }] };
  const longerRawFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("aa")),
  ]);
  const shorterRawFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("z")),
  ]);
  const contentAFrame = referenceFrame("hls:projection-member:v1", [
    referenceField("a", 1, Buffer.from("a")),
  ]);
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [longerRaw, shorterRaw] }],
    }),
    referenceRelation([shorterRawFrame, longerRawFrame]),
  );
  assert.deepEqual(
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [contentZ, contentA] }],
    }),
    referenceRelation([contentAFrame, shorterRawFrame]),
  );
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({
      entries: [{ kind: "relation-set", name: "r", members: [contentZ, shorterRaw] }],
    }),
  );
});

testCase("matches independent HLS-LF1 framing at scalar, size, and prefix boundaries", () => {
  const rawInteger = Buffer.allocUnsafe(8);
  rawInteger.writeBigInt64BE(-1n);
  const cases = [
    ["a", 0, Buffer.alloc(0)],
    ["a", 3, Buffer.of(0)],
    ["a", 3, Buffer.of(1)],
    ["a", 1, Buffer.alloc(0)],
    ["a", 1, Buffer.from("x")],
    ["a", 2, rawInteger],
    ["a", 4, Buffer.from([1, 2, 3])],
  ];
  for (const [name, tag, raw] of cases) {
    const value =
      tag === 0
        ? nullScalar()
        : tag === 1
          ? text(raw.toString("utf8"))
          : tag === 2
            ? integer(-1)
            : tag === 3
              ? { type: "boolean", value: raw[0] === 1 }
              : blob(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const expected = referenceFrame("hls:projection-envelope:v1", [referenceField(name, tag, raw)]);
    assert.deepEqual(
      encodeProjectionEnvelope({ entries: [{ kind: "field", name, value }] }),
      expected,
    );
  }
  const short = { fields: [{ name: "a", value: text("z") }] };
  const long = { fields: [{ name: "a", value: text("aa") }] };
  const envelope = { entries: [{ kind: "relation-set", name: "r", members: [long, short] }] };
  const reversed = { entries: [{ kind: "relation-set", name: "r", members: [short, long] }] };
  assert.deepEqual(encodeProjectionEnvelope(envelope), encodeProjectionEnvelope(reversed));
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({
      entries: [
        {
          kind: "relation-set",
          name: "r",
          members: [short, { fields: [{ name: "a", value: text("z") }] }],
        },
      ],
    }),
  );
});

testCase("sorts entries, fields, and complete member frames while preserving distinctions", () => {
  const first = {
    entries: [
      {
        kind: "relation-set",
        name: "r",
        members: [
          {
            fields: [
              { name: "b", value: { type: "boolean", value: false } },
              { name: "a", value: integer(1) },
            ],
          },
          { fields: [{ name: "a", value: integer(2) }] },
        ],
      },
    ],
  };
  const second = {
    entries: [
      {
        kind: "relation-set",
        name: "r",
        members: [
          { fields: [{ name: "a", value: integer(2) }] },
          {
            fields: [
              { name: "a", value: integer(1) },
              { name: "b", value: { type: "boolean", value: false } },
            ],
          },
        ],
      },
    ],
  };
  assert.deepEqual(encodeProjectionEnvelope(first), encodeProjectionEnvelope(second));
  for (const [left, right] of [
    [nullScalar(), { type: "boolean", value: false }],
    [{ type: "boolean", value: false }, integer(0)],
    [integer(0), text("0")],
    [text("e\u0301"), text("é")],
    [integer(1), integer(2)],
  ]) {
    assert.notDeepEqual(
      encodeProjectionEnvelope({ entries: [{ kind: "field", name: "a", value: left }] }),
      encodeProjectionEnvelope({ entries: [{ kind: "field", name: "a", value: right }] }),
    );
  }
  const base = { entries: [relation("r", 2)] };
  const changedContent = { entries: [relation("r", 2)] };
  changedContent.entries[0].members[1].fields[0].value = integer(99);
  assert.notDeepEqual(encodeProjectionEnvelope(base), encodeProjectionEnvelope(changedContent));
  assert.notDeepEqual(
    encodeProjectionEnvelope(base),
    encodeProjectionEnvelope({ entries: [relation("r", 1)] }),
  );
});

testCase("accepts all representable scalar and structural count boundaries", () => {
  acceptsEnvelope({ entries: Array.from({ length: 256 }, (_, index) => field(index)) });
  acceptsEnvelope({
    entries: Array.from({ length: 64 }, (_, index) => ({
      kind: "relation-set",
      name: `r${index}`,
      members: [],
    })),
  });
  acceptsEnvelope({ entries: [relation("r", 4096)] });
  acceptsEnvelope({ entries: [relation("r", 1, 32)] });
  acceptsEnvelope({
    entries: Array.from({ length: 16 }, (_, index) => relation(`r${index}`, 4096, 1, index * 4096)),
  });
  acceptsEnvelope({
    entries: Array.from({ length: 16 }, (_, index) => relation(`r${index}`, 4096, 2, index * 4096)),
  });
});

testCase("rejects every one-over structural limit during preflight", () => {
  rejectsEnvelope(
    () => acceptsEnvelope({ entries: Array.from({ length: 257 }, (_, index) => field(index)) }),
    "resource-limit",
  );
  rejectsEnvelope(
    () =>
      acceptsEnvelope({
        entries: Array.from({ length: 65 }, (_, index) => ({
          kind: "relation-set",
          name: `r${index}`,
          members: [],
        })),
      }),
    "resource-limit",
  );
  rejectsEnvelope(() => acceptsEnvelope({ entries: [relation("r", 4097)] }), "resource-limit");
  rejectsEnvelope(() => acceptsEnvelope({ entries: [relation("r", 1, 33)] }), "resource-limit");
  rejectsEnvelope(
    () =>
      acceptsEnvelope({
        entries: Array.from({ length: 16 }, (_, index) =>
          relation(`r${index}`, 4096, 1, index * 4096),
        ).concat([relation("tail", 1, 1, 65_536)]),
      }),
    "resource-limit",
  );
  const fields = Array.from({ length: 16 }, (_, index) =>
    relation(`r${index}`, 4096, 2, index * 4096),
  );
  fields[0].members[0].fields.push({ name: "f2", value: integer(0) });
  rejectsEnvelope(() => acceptsEnvelope({ entries: fields }), "resource-limit");
});

testCase("enforces exact text, BLOB, envelope, and deterministic logical boundaries", () => {
  acceptsEnvelope({ entries: [{ kind: "field", name: "text", value: text("x".repeat(4096)) }] });
  rejectsEnvelope(
    () =>
      acceptsEnvelope({
        entries: [{ kind: "field", name: "text", value: text("x".repeat(4097)) }],
      }),
    "resource-limit",
  );
  acceptsEnvelope({
    entries: [{ kind: "field", name: "blob", value: blob(new ArrayBuffer(MEBIBYTE)) }],
  });
  rejectsEnvelope(
    () =>
      acceptsEnvelope({
        entries: [{ kind: "field", name: "blob", value: blob(new ArrayBuffer(MEBIBYTE + 1)) }],
      }),
    "resource-limit",
  );
  assert.equal(acceptsEnvelope(blobHeavyEnvelope(16 * MEBIBYTE)).byteLength, 16 * MEBIBYTE);
  const oversizedDistinctBlobs = Array.from({ length: 17 }, (_, index) => ({
    kind: "field",
    name: `b${index}`,
    value: blob(new ArrayBuffer(MEBIBYTE)),
  }));
  assert.equal(new Set(oversizedDistinctBlobs.map(({ value }) => value.value)).size, 17);
  rejectsEnvelope(
    () => encodeProjectionEnvelope({ entries: oversizedDistinctBlobs }),
    "resource-limit",
  );
  rejectsEnvelope(() => acceptsEnvelope(blobHeavyEnvelope(16 * MEBIBYTE + 1)), "resource-limit");
  assert.doesNotThrow(() => acceptsEnvelope(blobHeavyEnvelope(16 * MEBIBYTE)));
});

testCase("rejects descriptors, aliases, cycles, proxies, and nonordinary ArrayBuffers", () => {
  const getter = { entries: [] };
  Object.defineProperty(getter, "entries", {
    enumerable: true,
    configurable: true,
    get() {
      throw new Error("secret");
    },
  });
  rejectsEnvelope(() => encodeProjectionEnvelope(getter));
  rejectsEnvelope(() => encodeProjectionEnvelope(new Proxy({ entries: [] }, {})));
  const cyclic = { entries: [] };
  cyclic.entries.push(cyclic);
  rejectsEnvelope(() => encodeProjectionEnvelope(cyclic));
  const shared = { name: "a", value: nullScalar() };
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({
      entries: [
        { kind: "field", ...shared },
        { kind: "field", ...shared },
      ],
    }),
  );
  const sparse = [];
  sparse[1] = field(1);
  rejectsEnvelope(() => encodeProjectionEnvelope({ entries: sparse }));
  const symbol = Symbol("secret");
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({ entries: Object.assign([], { [symbol]: true }) }),
  );
  const altered = { entries: [] };
  Object.defineProperty(altered, "entries", {
    value: [],
    writable: false,
    enumerable: true,
    configurable: true,
  });
  rejectsEnvelope(() => encodeProjectionEnvelope(altered));
  class ChildBuffer extends ArrayBuffer {}
  rejectsEnvelope(() =>
    acceptsEnvelope({ entries: [{ kind: "field", name: "b", value: blob(new ChildBuffer(0)) }] }),
  );
  if (typeof SharedArrayBuffer !== "undefined")
    rejectsEnvelope(() =>
      acceptsEnvelope({
        entries: [{ kind: "field", name: "b", value: blob(new SharedArrayBuffer(0)) }],
      }),
    );
  const expanded = new ArrayBuffer(0);
  expanded.extra = true;
  rejectsEnvelope(() =>
    acceptsEnvelope({ entries: [{ kind: "field", name: "b", value: blob(expanded) }] }),
  );
  const detached = new ArrayBuffer(1);
  structuredClone(detached, { transfer: [detached] });
  rejectsEnvelope(() =>
    acceptsEnvelope({ entries: [{ kind: "field", name: "b", value: blob(detached) }] }),
  );
});

testCase("enforces closed scalar descriptors and signed integer boundaries", () => {
  acceptsEnvelope({
    entries: [
      { kind: "field", name: "lo", value: integer(Number.MIN_SAFE_INTEGER) },
      { kind: "field", name: "hi", value: integer(Number.MAX_SAFE_INTEGER) },
      { kind: "field", name: "none", value: nullScalar() },
    ],
  });
  rejectsEnvelope(() =>
    acceptsEnvelope({
      entries: [{ kind: "field", name: "n", value: { type: "null", value: null } }],
    }),
  );
  rejectsEnvelope(() =>
    acceptsEnvelope({
      entries: [
        {
          kind: "field",
          name: "n",
          value: { type: "integer", value: Number.MAX_SAFE_INTEGER + 1 },
        },
      ],
    }),
  );
  const scalarGetter = { type: "text" };
  Object.defineProperty(scalarGetter, "value", {
    enumerable: true,
    configurable: true,
    get() {
      throw new Error("secret");
    },
  });
  rejectsEnvelope(() =>
    acceptsEnvelope({ entries: [{ kind: "field", name: "n", value: scalarGetter }] }),
  );
  rejectsEnvelope(() =>
    acceptsEnvelope({ entries: [{ kind: "field", name: "n", value: new Proxy(text("x"), {}) }] }),
  );
});

testCase("copies ArrayBuffers before return and keeps errors content-free", () => {
  const bytes = new ArrayBuffer(2);
  new Uint8Array(bytes).set([1, 2]);
  const envelope = { entries: [{ kind: "field", name: "blob", value: blob(bytes) }] };
  const before = encodeProjectionEnvelope(envelope);
  new Uint8Array(bytes)[0] = 9;
  assert.equal(before.includes(Buffer.from([1, 2])), true);
  assert.notDeepEqual(before, encodeProjectionEnvelope(envelope));
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({
      entries: [{ kind: "field", name: "bad-name-secret", value: null }],
    }),
  );
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({ entries: [{ kind: "field", name: "a", value: integer(-0) }] }),
  );
  rejectsEnvelope(() =>
    encodeProjectionEnvelope({ entries: [{ kind: "field", name: "a", value: text("\ud800") }] }),
  );
});

testCase("preserves payload-first canonical JSON precedence and checksum non-leakage", () => {
  assert.throws(
    () =>
      computeRecordChecksum(
        "investigation",
        { bad: "payload" },
        { entries: [{ kind: "field", name: "bad-name", value: nullScalar() }] },
      ),
    CanonicalJsonError,
  );
  rejectsEnvelope(() =>
    computeRecordChecksum("investigation", payload(), {
      entries: [{ kind: "field", name: "bad-name-secret", value: null }],
    }),
  );
});

test("measures named RSS scenarios in five fresh sequential children", {
  skip: Boolean(RSS_SCENARIO),
  timeout: 180_000,
}, () => {
  const scenarios = ["blob-heavy", "relation-heavy", "canonical", "checksum", "synthetic-retained"];
  for (const name of scenarios) {
    let child;
    try {
      child = spawnSync(process.execPath, ["--expose-gc", new URL(import.meta.url).pathname], {
        env: { ...process.env, HLS_RSS_SCENARIO: name },
        encoding: "utf8",
        timeout: 120_000,
      });
    } catch {
      throw new Error("RSS child launch failed");
    }
    assert.equal(child.status, 0, child.stderr);
    const reading = childReading(child.stdout);
    assert.ok(reading.delta <= 256 * MEBIBYTE, JSON.stringify(reading));
    console.log(`RSS ${name}: ${reading.delta}`);
  }
});

test("runs one selected RSS fixture in self-child mode", { skip: !RSS_SCENARIO }, () =>
  runRssScenario(RSS_SCENARIO),
);
