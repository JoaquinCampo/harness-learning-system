import assert from "node:assert/strict";
import test from "node:test";
import {
  CanonicalJsonError,
  HLS_CANONICAL_JSON_VERSION,
  canonicalizeRecordPayload,
  parseCanonicalRecordPayload,
} from "../../dist/core/canonical-json.js";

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

/** Builds a bounded nested-array tree with an exact structural-unit count. */
function structuralTree(extraInvalidContainer = false) {
  const tree = filled(64, (index) => filled(index === 63 ? 4031 : 4096, () => null));
  if (extraInvalidContainer) tree.push([() => {}]);
  return tree;
}

/** Builds a primitive leaf at an exact recursive depth. */
function nestedLeaf(depth, leaf) {
  let value = leaf;
  for (let index = 0; index < depth; index += 1) value = [value];
  return value;
}

/** Asserts a stable public failure category without inspecting untrusted detail. */
function assertCode(call, code) {
  assert.throws(call, (error) => error instanceof CanonicalJsonError && error.code === code);
}

/** Returns UTF-8 bytes for a valid canonical experience fixture. */
function experienceBytes() {
  return canonicalizeRecordPayload("experience", fixture());
}

/** Creates the exact non-subclass Uint8Array view accepted by trusted parsing. */
function trustedView(bytes) {
  return new Uint8Array(bytes);
}

test("identifies the fixed profile and round-trips every authorized record kind", () => {
  assert.equal(HLS_CANONICAL_JSON_VERSION, "hls-canonical-json-v1");
  const all = fixtures();
  assert.deepEqual(Object.keys(all).sort(), [
    "audit-record",
    "conflict",
    "database-generation-metadata",
    "experience",
    "feedback",
    "generated-proposal",
    "governance-action",
    "incident-cluster",
    "influence",
    "investigation",
    "lesson-version",
    "outcome",
    "policy-snapshot",
    "producer-packet",
    "recovery-journal",
    "selection-audit",
    "session-run",
    "validation",
  ]);
  for (const [kind, value] of Object.entries(all)) {
    const bytes = canonicalizeRecordPayload(kind, value);
    assert.equal(Buffer.isBuffer(bytes), true);
    assert.deepEqual(
      parseCanonicalRecordPayload(kind, trustedView(bytes)),
      parseCanonicalRecordPayload(kind, trustedView(bytes)),
    );
  }
});

test("encodes generated maximum legal fixtures for every authorized record kind", () => {
  for (const kind of Object.keys(fixtures())) {
    const bytes = canonicalizeRecordPayload(kind, maximumFixture(kind));
    assert.equal(bytes.byteLength <= 32 * 1024 * 1024, true);
    assert.doesNotThrow(() => parseCanonicalRecordPayload(kind, trustedView(bytes)));
  }
});

test("uses deterministic UTF-16 name ordering while preserving array order", () => {
  const first = fixture();
  const reordered = Object.fromEntries(Object.entries(first).reverse());
  assert.deepEqual(
    canonicalizeRecordPayload("experience", first),
    canonicalizeRecordPayload("experience", reordered),
  );
  const bytes = experienceBytes().toString("utf8");
  assert.equal(bytes.indexOf('"capturedAt"') < bytes.indexOf('"category"'), true);
  const one = fixture();
  one.hashes = [
    { kind: "a", hash: HASH },
    { kind: "b", hash: HASH },
  ];
  const two = fixture();
  two.hashes = [...one.hashes].reverse();
  assert.notDeepEqual(
    canonicalizeRecordPayload("experience", one),
    canonicalizeRecordPayload("experience", two),
  );
});

test("emits RFC-compatible escapes, leaves slash and line separators unescaped, and preserves normalization", () => {
  const escaped = fixture();
  escaped.producerNamespace = '\b\t\n\f\r\u0000"\\/€😀\u2028\u2029';
  const text = canonicalizeRecordPayload("experience", escaped).toString("utf8");
  assert.match(text, /\\b\\t\\n\\f\\r\\u0000\\"\\\\\//u);
  assert.equal(text.includes("\\u2028"), false);
  assert.equal(text.includes("\\u2029"), false);
  assert.equal(text.includes("\u2028\u2029"), true);
  const nfc = fixture();
  const nfd = fixture();
  nfc.producerNamespace = "é";
  nfd.producerNamespace = "e\u0301";
  assert.notDeepEqual(
    canonicalizeRecordPayload("experience", nfc),
    canonicalizeRecordPayload("experience", nfd),
  );
});

test("rejects non-profile primitives, optional undefined, malformed Unicode, and structural abuse", () => {
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    -0,
    1n,
    () => {},
    Symbol("x"),
  ]) {
    const record = fixture();
    record.schemaVersion = value;
    assertCode(() => canonicalizeRecordPayload("experience", record), "invalid-json-value");
  }
  const optional = fixture();
  optional.producerEventId = undefined;
  assertCode(() => canonicalizeRecordPayload("experience", optional), "invalid-json-value");
  assert.doesNotThrow(() => canonicalizeRecordPayload("experience", fixture()));
  for (const mutate of [
    (record) => Object.defineProperty(record, "producerId", { enumerable: true, get: () => "no" }),
    (record) => {
      record[Symbol("x")] = "no";
    },
    (record) => {
      record.producerNamespace = "\ud800";
    },
    (record) => {
      record.environment = new Array(1);
    },
    (record) => {
      record.environment.extra = "no";
    },
    (record) => {
      record.metadata = record.environment;
    },
    (record) => {
      record.self = record;
    },
  ]) {
    const record = fixture();
    mutate(record);
    assertCode(() => canonicalizeRecordPayload("experience", record), "invalid-json-value");
  }
  for (const exotic of [
    new Date(),
    new Map(),
    new Set(),
    new Uint8Array(),
    Object.create(null),
    new (class Record {})(),
  ]) {
    assertCode(() => canonicalizeRecordPayload("experience", exotic), "invalid-json-value");
  }
});

test("never invokes proxy, own accessor, or inherited optional-property access", () => {
  let traps = 0;
  const proxied = new Proxy(fixture(), {
    get: () => {
      traps += 1;
      return undefined;
    },
    ownKeys: () => {
      traps += 1;
      return [];
    },
    getPrototypeOf: () => {
      traps += 1;
      return Object.prototype;
    },
  });
  assertCode(() => canonicalizeRecordPayload("experience", proxied), "invalid-json-value");
  assert.equal(traps, 0);
  let ownCalls = 0;
  const accessor = fixture();
  Object.defineProperty(accessor, "producerId", {
    enumerable: true,
    get: () => {
      ownCalls += 1;
      return "producer";
    },
  });
  assertCode(() => canonicalizeRecordPayload("experience", accessor), "invalid-json-value");
  assert.equal(ownCalls, 0);
  let inheritedCalls = 0;
  Object.defineProperty(Object.prototype, "producerEventId", {
    configurable: true,
    get: () => {
      inheritedCalls += 1;
      return "poison";
    },
  });
  try {
    assert.doesNotThrow(() => canonicalizeRecordPayload("experience", fixture()));
    assert.equal(inheritedCalls, 0);
  } finally {
    delete Object.prototype.producerEventId;
  }
});

test("returns a detached null-prototype trusted snapshot without inherited optional fields", () => {
  let getterCalls = 0;
  Object.defineProperty(Object.prototype, "producerEventId", {
    configurable: true,
    get: () => {
      getterCalls += 1;
      return "poison";
    },
  });
  try {
    const parsed = parseCanonicalRecordPayload("experience", trustedView(experienceBytes()));
    assert.equal(Object.getPrototypeOf(parsed), null);
    assert.equal(Object.hasOwn(parsed, "producerEventId"), false);
    assert.equal(parsed.producerEventId, undefined);
    assert.equal(getterCalls, 0);
  } finally {
    delete Object.prototype.producerEventId;
  }
});

test("maps trusted-byte malformed and noncanonical representations without leaking data", () => {
  const canonical = experienceBytes();
  const duplicate = Buffer.from(
    canonical.toString("utf8").replace(`"id":"${ID}",`, `"id":"${ID}","id":"${ID}",`),
  );
  const alternateEscape = Buffer.from(
    canonical
      .toString("utf8")
      .replace('"producerNamespace":"tool"', '"producerNamespace":"\\u0074ool"'),
  );
  let reordered;
  try {
    reordered = Buffer.from(
      JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(canonical)).reverse())),
    );
  } catch (error) {
    assert.fail(`test setup JSON parse failed: ${String(error)}`);
  }
  for (const bytes of [
    Buffer.from([0xc3, 0x28]),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), canonical]),
    duplicate,
    alternateEscape,
    reordered,
    Buffer.concat([canonical, Buffer.from(" ")]),
    Buffer.concat([canonical, Buffer.from("x")]),
  ]) {
    assertCode(
      () => parseCanonicalRecordPayload("experience", trustedView(bytes)),
      "non-canonical-bytes",
    );
  }
  const sentinel = "PAYLOAD_SECRET_DO_NOT_LEAK";
  const record = fixture();
  record[sentinel] = sentinel;
  const schemaInvalid = Buffer.from(
    canonical.toString("utf8").replace('"producerId":"producer"', `"producerId":"${sentinel}!"`),
  );
  for (const call of [
    () => canonicalizeRecordPayload("experience", record),
    () => parseCanonicalRecordPayload("experience", trustedView(schemaInvalid)),
  ]) {
    assert.throws(call, (error) => {
      assert.equal(error.message.includes(sentinel), false);
      assert.equal(String(error.cause ?? "").includes(sentinel), false);
      return error instanceof CanonicalJsonError;
    });
  }
});

test("enforces structural and trusted-byte limits before schema normalization", () => {
  assertCode(() => canonicalizeRecordPayload("experience", nestedLeaf(64, null)), "invalid-record");
  assertCode(() => canonicalizeRecordPayload("experience", nestedLeaf(65, null)), "resource-limit");
  assertCode(
    () =>
      canonicalizeRecordPayload(
        "experience",
        nestedLeaf(65, () => {}),
      ),
    "resource-limit",
  );
  assertCode(() => canonicalizeRecordPayload("experience", structuralTree()), "invalid-record");
  assertCode(() => canonicalizeRecordPayload("experience", structuralTree(true)), "resource-limit");
  const oversized = Object.fromEntries(
    Array.from({ length: 4097 }, (_, index) => [`k${index}`, index]),
  );
  assertCode(() => canonicalizeRecordPayload("experience", oversized), "resource-limit");
  const canonical = experienceBytes();
  const padded = Buffer.concat([
    canonical,
    Buffer.alloc(32 * 1024 * 1024 - canonical.byteLength, 0x20),
  ]);
  assertCode(
    () => parseCanonicalRecordPayload("experience", trustedView(padded)),
    "non-canonical-bytes",
  );
  assertCode(
    () =>
      parseCanonicalRecordPayload(
        "experience",
        trustedView(Buffer.concat([padded, Buffer.from(" ")])),
      ),
    "resource-limit",
  );
});

test("rejects typed-view accessors without invoking them and cannot bypass intrinsic checks", () => {
  for (const name of ["buffer", "byteLength", "byteOffset", "length"]) {
    const view = trustedView(experienceBytes());
    let calls = 0;
    Object.defineProperty(view, name, {
      configurable: true,
      get: () => {
        calls += 1;
        return name === "buffer" ? new ArrayBuffer(0) : 0;
      },
    });
    assertCode(() => parseCanonicalRecordPayload("experience", view), "invalid-record");
    assert.equal(calls, 0);
  }
  const canonical = experienceBytes();
  const shared = new Uint8Array(new SharedArrayBuffer(canonical.byteLength));
  shared.set(canonical);
  assertCode(() => parseCanonicalRecordPayload("experience", shared), "invalid-record");
  const backing = new ArrayBuffer(canonical.byteLength);
  const backedView = new Uint8Array(backing);
  backedView.set(canonical);
  let backingCalls = 0;
  Object.defineProperty(backing, "byteLength", {
    configurable: true,
    get: () => {
      backingCalls += 1;
      return 0;
    },
  });
  assert.doesNotThrow(() => parseCanonicalRecordPayload("experience", backedView));
  assert.equal(backingCalls, 0);
  const oversized = new Uint8Array(32 * 1024 * 1024 + 1);
  assertCode(() => parseCanonicalRecordPayload("experience", oversized), "resource-limit");
  let spoofCalls = 0;
  Object.defineProperty(oversized, "byteLength", {
    configurable: true,
    get: () => {
      spoofCalls += 1;
      return 0;
    },
  });
  assertCode(() => parseCanonicalRecordPayload("experience", oversized), "invalid-record");
  assert.equal(spoofCalls, 0);
  assertCode(
    () => parseCanonicalRecordPayload("experience", Object.create(Uint8Array.prototype)),
    "invalid-record",
  );
});

test("rejects unregistered kinds, subclasses, proxies, shared backing bytes, and detached-like views", () => {
  assertCode(() => canonicalizeRecordPayload("generation-lease", fixture()), "invalid-record-kind");
  assertCode(
    () =>
      parseCanonicalRecordPayload(
        "experience",
        new (class extends Uint8Array {})(experienceBytes()),
      ),
    "invalid-record",
  );
  assertCode(
    () => parseCanonicalRecordPayload("experience", new Proxy(trustedView(experienceBytes()), {})),
    "invalid-record",
  );
  const shared = new Uint8Array(new SharedArrayBuffer(experienceBytes().byteLength));
  assertCode(() => parseCanonicalRecordPayload("experience", shared), "invalid-record");
  const detached = trustedView(experienceBytes());
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  assertCode(() => parseCanonicalRecordPayload("experience", detached), "invalid-record");
});

const restoreGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const restoreDefineProperty = Object.defineProperty;
const restoreDeleteProperty = Reflect.deleteProperty;

/** Returns a Node builtin without resolving it after the poison phase starts. */
function testBuiltin(name) {
  return process.getBuiltinModule(name);
}

/** Installs a reversible throwing data-property poison using captured descriptors. */
function installPoison(mutations, callbacks, target, key) {
  const descriptor = restoreGetOwnPropertyDescriptor(target, key);
  restoreDefineProperty(target, key, {
    configurable: true,
    enumerable: descriptor?.enumerable ?? false,
    value: (...args) => {
      void args;
      callbacks.count += 1;
      callbacks.names[callbacks.count] = key;
      throw new Error("poison callback invoked");
    },
    writable: true,
  });
  mutations.push({ descriptor, key, target });
}

/** Installs a reversible inherited setter poison that reports unexpected assignment. */
function installSetterPoison(mutations, callbacks, target, key) {
  const descriptor = restoreGetOwnPropertyDescriptor(target, key);
  restoreDefineProperty(target, key, {
    configurable: true,
    enumerable: descriptor?.enumerable ?? false,
    set: () => {
      callbacks.count += 1;
      callbacks.names[callbacks.count] = key;
      throw new Error("poison callback invoked");
    },
  });
  mutations.push({ descriptor, key, target });
}

/** Restores poisoned descriptors in reverse order without resolving mutable methods. */
function restorePoisons(mutations) {
  for (let index = mutations.length - 1; index >= 0; index -= 1) {
    const mutation = mutations[index];
    if (mutation.descriptor === undefined) restoreDeleteProperty(mutation.target, mutation.key);
    else restoreDefineProperty(mutation.target, mutation.key, mutation.descriptor);
  }
}

/** Suspends only a documented dependency-boundary poison while retaining its final restoration record. */
function suspendPoisons(mutations) {
  for (let index = mutations.length - 1; index >= 0; index -= 1) {
    const mutation = mutations[index];
    if (mutation.descriptor === undefined) restoreDeleteProperty(mutation.target, mutation.key);
    else restoreDefineProperty(mutation.target, mutation.key, mutation.descriptor);
  }
}

/** Records a call result or its stable public error fields while poisoning is active. */
function recordOutcome(call) {
  try {
    return { value: call() };
  } catch (error) {
    return {
      error: {
        cause: error.cause,
        code: error.code,
        message: error.message,
        name: error.name,
        value: error,
      },
    };
  }
}

/** Copies callback names without dispatching through poisoned array helpers. */
function snapshotCallbackNames(callbacks) {
  const names = {};
  for (let index = 1; index <= callbacks.count; index += 1) {
    names[index] = callbacks.names[index];
  }
  return names;
}

/** Reads canonical source before poisoning so dispatch coverage can be audited as text. */
function canonicalSource() {
  return testBuiltin("node:fs").readFileSync(
    new URL("../../src/core/canonical-json.ts", import.meta.url),
    "utf8",
  );
}

const canonicalImportCaptureEnd =
  'const typedArrayIntrinsicNames = ["buffer", "byteLength", "byteOffset", "length"] as const;\n';

/** Removes comments so comments cannot satisfy capture-use or dispatch audit checks. */
function sourceWithoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
}

const canonicalCaptureToUse = [
  ["isProxy", "const isProxy = types.isProxy;", /reflectApply\(isProxy, types,/],
  [
    "reflectApply",
    "const reflectApply = Reflect.apply;",
    /reflectApply\(objectDefineProperty, Object,/,
  ],
  [
    "reflectOwnKeys",
    "const reflectOwnKeys = Reflect.ownKeys;",
    /reflectApply\(reflectOwnKeys, Reflect,/,
  ],
  ["objectHasOwn", "const objectHasOwn = Object.hasOwn;", /reflectApply\(objectHasOwn, Object,/],
  [
    "objectGetPrototypeOf",
    "const objectGetPrototypeOf = Object.getPrototypeOf;",
    /reflectApply\(objectGetPrototypeOf, Object,/,
  ],
  [
    "objectGetOwnPropertyDescriptor",
    "const objectGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;",
    /reflectApply\(objectGetOwnPropertyDescriptor, Object,/,
  ],
  ["objectCreate", "const objectCreate = Object.create;", /reflectApply\(objectCreate, Object,/],
  ["objectKeys", "const objectKeys = Object.keys;", /reflectApply\(objectKeys, Object,/],
  [
    "objectDefineProperty",
    "const objectDefineProperty = Object.defineProperty;",
    /reflectApply\(objectDefineProperty, Object,/,
  ],
  ["objectPrototype", "const objectPrototype = Object.prototype;", /!== objectPrototype/],
  ["arrayPrototype", "const arrayPrototype = Array.prototype;", /!== arrayPrototype/],
  ["arrayIsArray", "const arrayIsArray = Array.isArray;", /reflectApply\(arrayIsArray, Array,/],
  ["SafeArray", "const SafeArray = Array;", /new SafeArray\(length\)/],
  ["arraySort", "const arraySort = Array.prototype.sort;", /reflectApply\(arraySort, keys,/],
  ["SafeWeakSet", "const SafeWeakSet = WeakSet;", /new SafeWeakSet<object>\(\)/],
  ["weakSetHas", "const weakSetHas = WeakSet.prototype.has;", /reflectApply\(weakSetHas,/],
  ["weakSetAdd", "const weakSetAdd = WeakSet.prototype.add;", /reflectApply\(weakSetAdd,/],
  [
    "numberIsSafeInteger",
    "const numberIsSafeInteger = Number.isSafeInteger;",
    /reflectApply\(numberIsSafeInteger, Number,/,
  ],
  ["objectIs", "const objectIs = Object.is;", /reflectApply\(objectIs, Object,/],
  ["mathMin", "const mathMin = Math.min;", /reflectApply\(mathMin, Math,/],
  ["SafeString", "const SafeString = String;", /reflectApply\(SafeString, undefined,/],
  [
    "stringIsWellFormed",
    "const stringIsWellFormed = String.prototype.isWellFormed;",
    /reflectApply\(stringIsWellFormed, value,/,
  ],
  [
    "stringCharCodeAt",
    "const stringCharCodeAt = String.prototype.charCodeAt;",
    /reflectApply\(stringCharCodeAt, value,/,
  ],
  [
    "stringSlice",
    "const stringSlice = String.prototype.slice;",
    /reflectApply\(stringSlice, value,/,
  ],
  [
    "stringPadStart",
    "const stringPadStart = String.prototype.padStart;",
    /reflectApply\(stringPadStart, hexadecimal,/,
  ],
  [
    "numberToString",
    "const numberToString = Number.prototype.toString;",
    /reflectApply\(numberToString, code,/,
  ],
  [
    "bufferByteLength",
    "const bufferByteLength = Buffer.byteLength;",
    /reflectApply\(bufferByteLength, Buffer,/,
  ],
  [
    "bufferAllocUnsafe",
    "const bufferAllocUnsafe = Buffer.allocUnsafe;",
    /reflectApply\(bufferAllocUnsafe, Buffer,/,
  ],
  [
    "bufferWrite",
    "const bufferWrite = Buffer.prototype.write;",
    /reflectApply\(bufferWrite, output,/,
  ],
  [
    "bufferEquals",
    "const bufferEquals = Buffer.prototype.equals;",
    /reflectApply\(bufferEquals, canonical,/,
  ],
  [
    "SafeUint8Array",
    "const SafeUint8Array = Uint8Array;",
    /new SafeUint8Array\(buffer, byteOffset, byteLength\)/,
  ],
  [
    "uint8ArrayPrototype",
    "const uint8ArrayPrototype = SafeUint8Array.prototype;",
    /!== uint8ArrayPrototype/,
  ],
  [
    "SafeArrayBuffer",
    "const SafeArrayBuffer = ArrayBuffer;",
    /const arrayBufferPrototype = SafeArrayBuffer\.prototype;/,
  ],
  [
    "arrayBufferPrototype",
    "const arrayBufferPrototype = SafeArrayBuffer.prototype;",
    /arrayBufferPrototype,\n {2}"byteLength",/,
  ],
  ["jsonParse", "const jsonParse = JSON.parse;", /reflectApply\(jsonParse, JSON,/],
  ["SafeTextDecoder", "const SafeTextDecoder = TextDecoder;", /new SafeTextDecoder\(/],
  [
    "textDecoderDecode",
    "const textDecoderDecode = TextDecoder.prototype.decode;",
    /reflectApply\(textDecoderDecode, decoder,/,
  ],
  ["maxBufferLength", "const maxBufferLength = constants.MAX_LENGTH;", /next > maxBufferLength/],
  ["typedArrayPrototype", "const typedArrayPrototype =", /typedArrayPrototype,\n {2}"buffer",/],
  [
    "typedArrayBufferGetter",
    "const typedArrayBufferGetter =",
    /reflectApply\(typedArrayBufferGetter, view,/,
  ],
  [
    "typedArrayByteLengthGetter",
    "const typedArrayByteLengthGetter =",
    /reflectApply\(typedArrayByteLengthGetter, view,/,
  ],
  [
    "typedArrayByteOffsetGetter",
    "const typedArrayByteOffsetGetter =",
    /reflectApply\(typedArrayByteOffsetGetter, view,/,
  ],
  [
    "arrayBufferByteLengthGetter",
    "const arrayBufferByteLengthGetter =",
    /reflectApply\(arrayBufferByteLengthGetter, buffer,/,
  ],
  [
    "typedArrayIntrinsicNames",
    "const typedArrayIntrinsicNames =",
    /typedArrayIntrinsicNames\[index\]/,
  ],
];

const forbiddenCanonicalDispatches = [
  /\b(?:Object|Reflect|Array|Buffer|JSON|Number|Math|String)\s*(?:\.|\[)/,
  /\bnew\s+(?:Array|WeakSet|Uint8Array|TextDecoder)\b/,
  /(?:\.|\[\s*["'])(?:sort|padStart|write|equals|call|apply|has|add)(?:\s*\]|)\s*\(/,
  /\b(?:Symbol\s*(?:\.|\[\s*["'])(?:iterator|species|hasInstance)|instanceof)\b/,
  /\.\.\.|\bfor\s*\(\s*(?:const|let|var)\s+[^;]*\s+of\s+/,
];

test("audits canonical-owned captures and bans mutable dispatch outside the import-time capture block", () => {
  const source = canonicalSource();
  const captureEnd = source.indexOf(canonicalImportCaptureEnd);
  assert.notEqual(captureEnd, -1, "import-time capture block end");
  const uncommentedSource = sourceWithoutComments(source);
  const implementation = sourceWithoutComments(
    source.slice(captureEnd + canonicalImportCaptureEnd.length),
  );
  for (let index = 0; index < canonicalCaptureToUse.length; index += 1) {
    const [name, declaration, use] = canonicalCaptureToUse[index];
    assert.equal(uncommentedSource.includes(declaration), true, `${name}: declaration`);
    assert.equal(use.test(uncommentedSource), true, `${name}: captured or manual use`);
  }
  for (let index = 0; index < forbiddenCanonicalDispatches.length; index += 1) {
    assert.equal(
      forbiddenCanonicalDispatches[index].test(implementation),
      false,
      `${forbiddenCanonicalDispatches[index]}`,
    );
  }
  assert.equal(implementation.includes("schema.safeParse"), true);
  assert.equal(uncommentedSource.includes("const jsonParse = JSON.parse;"), true);
});

test("resists canonical-owned post-import poisoning while leaving Zod internals as a boundary", () => {
  const validRecord = fixture();
  validRecord.environment = [
    { key: "control", value: "\u0001surrogate \ud83d\ude00" },
    { key: "second", value: "value" },
  ];
  validRecord.metadata = [
    { key: "first", value: "value" },
    { key: "second", value: "value" },
  ];
  const expectedBytes = canonicalizeRecordPayload("experience", validRecord);
  const expectedParsed = parseCanonicalRecordPayload("experience", trustedView(expectedBytes));
  const validBytes = trustedView(expectedBytes);
  const malformed = trustedView(Buffer.from([0xc3, 0x28]));
  const noncanonical = trustedView(Buffer.concat([expectedBytes, Buffer.from(" ")]));
  const accessorRecord = fixture();
  const arrayProbeRecord = fixture();
  arrayProbeRecord.arrayProbe = [1, Symbol("invalid")];
  let accessorCalls = 0;
  Object.defineProperty(accessorRecord, "producerId", {
    configurable: true,
    enumerable: true,
    get: () => {
      accessorCalls += 1;
      return "producer";
    },
  });
  const inheritedAccessorRecord = Object.create(fixture());
  let inheritedAccessorCalls = 0;
  Object.defineProperty(Object.getPrototypeOf(inheritedAccessorRecord), "producerId", {
    configurable: true,
    enumerable: true,
    get: () => {
      inheritedAccessorCalls += 1;
      return "producer";
    },
  });
  let proxyTraps = 0;
  const proxiedRecord = new Proxy(fixture(), {
    get: () => {
      proxyTraps += 1;
      return undefined;
    },
    getPrototypeOf: () => {
      proxyTraps += 1;
      return Object.prototype;
    },
    ownKeys: () => {
      proxyTraps += 1;
      return [];
    },
  });
  const oversized = new Uint8Array(32 * 1024 * 1024 + 1);
  const proxyBytes = new Proxy(validBytes, {});
  const mutations = [];
  const zodBoundaryMutations = [];
  const callbacks = { count: 0, names: Object.create(null) };
  const typesForTest = testBuiltin("node:util").types;
  const actualArray = Array;
  const actualArrayPrototype = Array.prototype;
  const actualArrayBuffer = ArrayBuffer;
  const actualArrayBufferPrototype = ArrayBuffer.prototype;
  const actualStringPrototype = String.prototype;
  const actualUint8Array = Uint8Array;
  const actualWeakSet = WeakSet;
  let outcomes;
  let malformedCallbackNames;
  let preSchemaCallbackNames;
  let validCallbackNames;
  try {
    // All entries here are canonical-owned except the two isolated Zod internals below.
    installPoison(mutations, callbacks, typesForTest, "isProxy");
    installPoison(mutations, callbacks, Object, "hasOwn");
    installPoison(mutations, callbacks, Object, "getPrototypeOf");
    installPoison(mutations, callbacks, Object, "getOwnPropertyDescriptor");
    installPoison(mutations, callbacks, Object, "create");
    installPoison(mutations, callbacks, Object, "keys");
    installPoison(mutations, callbacks, Object, "defineProperty");
    installPoison(mutations, callbacks, Reflect, "apply");
    installPoison(mutations, callbacks, Reflect, "ownKeys");
    installPoison(zodBoundaryMutations, callbacks, globalThis, "Array");
    installPoison(zodBoundaryMutations, callbacks, globalThis, "WeakSet");
    installPoison(mutations, callbacks, actualWeakSet.prototype, "has");
    installPoison(mutations, callbacks, actualWeakSet.prototype, "add");
    installPoison(mutations, callbacks, Number, "isSafeInteger");
    installPoison(mutations, callbacks, Object, "is");
    installPoison(mutations, callbacks, Math, "min");
    installPoison(mutations, callbacks, globalThis, "String");
    installPoison(mutations, callbacks, actualStringPrototype, "isWellFormed");
    installPoison(mutations, callbacks, actualStringPrototype, "charCodeAt");
    installPoison(mutations, callbacks, actualStringPrototype, "slice");
    installPoison(mutations, callbacks, actualStringPrototype, "padStart");
    installPoison(mutations, callbacks, Number.prototype, "toString");
    installPoison(mutations, callbacks, Buffer, "byteLength");
    installPoison(mutations, callbacks, Buffer, "allocUnsafe");
    installPoison(mutations, callbacks, Buffer, "from");
    installPoison(mutations, callbacks, Buffer.prototype, "write");
    installPoison(mutations, callbacks, Buffer.prototype, "equals");
    installPoison(mutations, callbacks, actualArrayPrototype, "sort");
    installPoison(mutations, callbacks, JSON, "parse");
    installPoison(mutations, callbacks, TextDecoder.prototype, "decode");
    installPoison(mutations, callbacks, globalThis, "Uint8Array");
    installPoison(mutations, callbacks, globalThis, "ArrayBuffer");
    installPoison(mutations, callbacks, globalThis, "SharedArrayBuffer");
    installPoison(mutations, callbacks, globalThis, "TextDecoder");
    installPoison(mutations, callbacks, actualArrayBuffer, Symbol.species);
    installPoison(mutations, callbacks, actualArrayBufferPrototype, "constructor");
    installPoison(mutations, callbacks, actualArrayBufferPrototype, "slice");
    installPoison(mutations, callbacks, actualUint8Array, Symbol.hasInstance);
    outcomes = {
      malformed: recordOutcome(() => parseCanonicalRecordPayload("experience", malformed)),
    };
    malformedCallbackNames = snapshotCallbackNames(callbacks);
    installPoison(mutations, callbacks, Error.prototype, "name");
    installPoison(mutations, callbacks, TypeError.prototype, "name");
    installSetterPoison(mutations, callbacks, Object.prototype, "code");
    installPoison(mutations, callbacks, CanonicalJsonError, Symbol.hasInstance);

    // Zod owns Array and WeakSet allocation plus array dispatch, so these boundary poisons suspend for parsing.
    installPoison(zodBoundaryMutations, callbacks, actualArray, "isArray");
    installPoison(zodBoundaryMutations, callbacks, actualArrayPrototype, Symbol.iterator);
    installSetterPoison(zodBoundaryMutations, callbacks, actualArrayPrototype, "0");
    outcomes.preSchema = {
      accessor: recordOutcome(() => canonicalizeRecordPayload("experience", accessorRecord)),
      inheritedAccessor: recordOutcome(() =>
        canonicalizeRecordPayload("experience", inheritedAccessorRecord),
      ),
      invalidKind: recordOutcome(() => canonicalizeRecordPayload("unknown", validRecord)),
      invalidPrimitive: recordOutcome(() => canonicalizeRecordPayload("experience", () => {})),
      arrayProbe: recordOutcome(() => canonicalizeRecordPayload("experience", arrayProbeRecord)),
      oversized: recordOutcome(() => parseCanonicalRecordPayload("experience", oversized)),
      proxy: recordOutcome(() => canonicalizeRecordPayload("experience", proxiedRecord)),
      proxyBytes: recordOutcome(() => parseCanonicalRecordPayload("experience", proxyBytes)),
      stableError: recordOutcome(
        () => new CanonicalJsonError("invalid-record", { cause: "cause" }),
      ),
    };
    preSchemaCallbackNames = snapshotCallbackNames(callbacks);

    // Zod-owned allocation and array dispatch suspend here, all other canonical poisons stay active.
    suspendPoisons(zodBoundaryMutations);
    outcomes.canonical = recordOutcome(() => canonicalizeRecordPayload("experience", validRecord));
    outcomes.parsed = recordOutcome(() => parseCanonicalRecordPayload("experience", validBytes));
    outcomes.noncanonical = recordOutcome(() =>
      parseCanonicalRecordPayload("experience", noncanonical),
    );
    validCallbackNames = snapshotCallbackNames(callbacks);
  } finally {
    restorePoisons(zodBoundaryMutations);
    restorePoisons(mutations);
  }

  assert.deepEqual(Object.keys(malformedCallbackNames), []);
  assert.deepEqual(Object.keys(preSchemaCallbackNames), []);
  assert.deepEqual(Object.keys(validCallbackNames), []);
  assert.equal(callbacks.count, 0);
  assert.equal(accessorCalls, 0);
  assert.equal(inheritedAccessorCalls, 0);
  assert.equal(proxyTraps, 0);
  assert.deepEqual(outcomes.canonical.value, expectedBytes);
  assert.deepEqual(outcomes.parsed.value, expectedParsed);
  assert.equal(Object.getPrototypeOf(outcomes.parsed.value), null);
  for (const [name, code] of [
    ["accessor", "invalid-json-value"],
    ["inheritedAccessor", "invalid-json-value"],
    ["invalidKind", "invalid-record-kind"],
    ["invalidPrimitive", "invalid-json-value"],
    ["arrayProbe", "invalid-json-value"],
    ["oversized", "resource-limit"],
    ["proxy", "invalid-json-value"],
    ["proxyBytes", "invalid-record"],
  ]) {
    const failure = outcomes.preSchema[name].error;
    assert.equal(failure.value instanceof CanonicalJsonError, true);
    assert.equal(failure.code, code);
    assert.equal(failure.name, "CanonicalJsonError");
    assert.equal(failure.message, `canonical JSON ${code}`);
  }
  const malformedFailure = outcomes.malformed.error;
  assert.equal(malformedFailure.value instanceof CanonicalJsonError, true);
  assert.equal(malformedFailure.code, "non-canonical-bytes");
  const noncanonicalFailure = outcomes.noncanonical.error;
  assert.equal(noncanonicalFailure.value instanceof CanonicalJsonError, true);
  assert.equal(noncanonicalFailure.code, "non-canonical-bytes");
  assert.equal(outcomes.preSchema.stableError.error, undefined);
  assert.equal(outcomes.preSchema.stableError.value.code, "invalid-record");
  assert.equal(outcomes.preSchema.stableError.value.name, "CanonicalJsonError");
  assert.equal(outcomes.preSchema.stableError.value.cause, "cause");
  const codeDescriptor = Object.getOwnPropertyDescriptor(
    outcomes.preSchema.stableError.value,
    "code",
  );
  const nameDescriptor = Object.getOwnPropertyDescriptor(
    outcomes.preSchema.stableError.value,
    "name",
  );
  const causeDescriptor = Object.getOwnPropertyDescriptor(
    outcomes.preSchema.stableError.value,
    "cause",
  );
  assert.deepEqual(codeDescriptor, {
    configurable: true,
    enumerable: true,
    value: "invalid-record",
    writable: true,
  });
  assert.deepEqual(nameDescriptor, {
    configurable: true,
    enumerable: true,
    value: "CanonicalJsonError",
    writable: true,
  });
  assert.equal(causeDescriptor.writable, true);
  assert.equal(causeDescriptor.enumerable, false);
  assert.equal(causeDescriptor.configurable, true);
});
