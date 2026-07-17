import assert from "node:assert/strict";
import test from "node:test";
import {
  authorityRemovalSidecarSchema,
  browserUseGlobalOptionEffectSchema,
  conflictSchema,
  databaseGenerationMetadataSchema,
  experienceSchema,
  feedbackSchema,
  generatedProposalSchema,
  generationLeaseSchema,
  generationPointerSchema,
  governanceActionSchema,
  investigationSchema,
  layeredClassificationEffectSchema,
  lessonVersionSchema,
  policySnapshotSchema,
  producerPacketSchema,
  recoveryJournalSchema,
  sessionRunSchema,
  textEntrySchema,
} from "../../dist/core/schemas.js";

const ID = "123e4567-e89b-42d3-a456-426614174000";
const OTHER_ID = "123e4567-e89b-42d3-a456-426614174001";
const HASH = "a".repeat(64);
const TIME = "2026-07-17T12:00:00.000Z";
const LATER_TIME = "2026-07-17T12:01:00.000Z";
const PI_CALL_ID =
  "call_RGWV9TdTiqKm6ZM3Cih29kaG|fc_0bbdf99876805455016a5920778c548191a8ca296d14492430";

const browserEffect = {
  adapter: "browser-use-global-option-v1",
  distribution: "browser-use",
  version: "0.12.2",
  inputExecutableToken: "browser-use",
  renderExecutable: "verified-absolute-canonical-target",
  subcommand: "doctor",
  option: "-b",
  value: "chromium",
};

const layeredEffect = {
  adapter: "layered-classification-v1",
  producer: "pi-subagents",
  workflow: "review-only",
  acceptanceContractVersion: "1",
  source: {
    substantive: "clean",
    modelProcess: "succeeded",
    outerAcceptance: "rejected",
  },
  output: "clean_review_rejected_by_outer_acceptance",
};

test("accepts only the two architecture-locked effect families", () => {
  assert.deepEqual(browserUseGlobalOptionEffectSchema.parse(browserEffect), browserEffect);
  assert.deepEqual(layeredClassificationEffectSchema.parse(layeredEffect), layeredEffect);

  assert.throws(() =>
    browserUseGlobalOptionEffectSchema.parse({ ...browserEffect, value: "real" }),
  );
  assert.throws(() =>
    layeredClassificationEffectSchema.parse({
      ...layeredEffect,
      source: { ...layeredEffect.source, outerAcceptance: "succeeded" },
    }),
  );
  assert.throws(() => browserUseGlobalOptionEffectSchema.parse({ ...browserEffect, extra: true }));
});

test("rejects malformed lifecycle values, unknown keys, and unsupported schema versions", () => {
  const experience = {
    schemaVersion: 1,
    id: ID,
    producerNamespace: "pi",
    producerId: "pi-runtime",
    eventType: "tool-result",
    layer: "tool",
    category: "failure",
    correlationId: OTHER_ID,
    capturedAt: TIME,
    trust: "local",
    environment: [],
    selectionLimits: [],
    metadata: [{ key: "exit-code", value: "2" }],
    hashes: [{ kind: "payload", hash: HASH }],
  };

  assert.equal(experienceSchema.safeParse(experience).success, true);
  assert.equal(experienceSchema.safeParse({ ...experience, schemaVersion: 2 }).success, false);
  assert.equal(experienceSchema.safeParse({ ...experience, id: "not-an-id" }).success, false);
  assert.equal(
    experienceSchema.safeParse({ ...experience, capturedAt: "yesterday" }).success,
    false,
  );
  assert.equal(
    experienceSchema.safeParse({ ...experience, hashes: [{ kind: "payload", hash: "bad" }] })
      .success,
    false,
  );
  assert.equal(experienceSchema.safeParse({ ...experience, unexpected: true }).success, false);
  assert.equal(
    experienceSchema.safeParse({
      ...experience,
      metadata: [{ key: "x", value: "x".repeat(4_097) }],
    }).success,
    false,
  );
});

test("keeps generated proposals and imported producer packets inert", () => {
  const proposal = {
    schemaVersion: 1,
    id: ID,
    investigationId: OTHER_ID,
    effect: browserEffect,
    authority: "inert",
    generatedAt: TIME,
  };
  const packet = {
    schemaVersion: 1,
    packetId: ID,
    producer: "pi-subagents",
    workflow: "review-only",
    acceptanceContractVersion: "1",
    authority: "inert",
    generated: false,
    importedAt: TIME,
    sourceHashes: [{ kind: "artifact", hash: HASH }],
    layers: [{ name: "substantive", status: "clean", detailHash: HASH }],
  };

  assert.equal(generatedProposalSchema.safeParse(proposal).success, true);
  assert.equal(producerPacketSchema.safeParse(packet).success, true);
  assert.equal(
    generatedProposalSchema.safeParse({ ...proposal, authority: "active" }).success,
    false,
  );
  assert.equal(producerPacketSchema.safeParse({ ...packet, authority: "eligible" }).success, false);
  assert.equal(producerPacketSchema.safeParse({ ...packet, producer: "unknown" }).success, false);
});

test("requires a human TUI actor and bounded governance record fields", () => {
  const action = {
    schemaVersion: 1,
    id: ID,
    action: "approve",
    lessonVersionId: OTHER_ID,
    effectHash: HASH,
    scopeHash: HASH,
    priorState: "validated",
    resultingState: "approved",
    reason: "The validation evidence supports this exact effect.",
    actor: "local-human-tui",
    decidedAt: TIME,
  };

  assert.equal(governanceActionSchema.safeParse(action).success, true);
  assert.equal(governanceActionSchema.safeParse({ ...action, actor: "cli" }).success, false);
  assert.equal(governanceActionSchema.safeParse({ ...action, action: "enable" }).success, false);
  assert.equal(governanceActionSchema.safeParse({ ...action, reason: " " }).success, false);
});

test("rejects unknown and malformed authority-removal sidecar data", () => {
  const sidecar = {
    schemaVersion: 1,
    generation: ID,
    state: "reserved",
    reservation: {
      schemaVersion: 1,
      generation: ID,
      reservationId: OTHER_ID,
      effectHash: HASH,
      snapshotId: ID,
      toolCallId: OTHER_ID,
      reservedAt: TIME,
    },
    updatedAt: TIME,
  };

  assert.equal(authorityRemovalSidecarSchema.safeParse(sidecar).success, true);
  assert.equal(
    authorityRemovalSidecarSchema.safeParse({ ...sidecar, state: "pending" }).success,
    false,
  );
  assert.equal(
    authorityRemovalSidecarSchema.safeParse({
      ...sidecar,
      reservation: { ...sidecar.reservation, effectHash: "bad" },
    }).success,
    false,
  );
  assert.equal(
    authorityRemovalSidecarSchema.safeParse({ ...sidecar, unexpected: true }).success,
    false,
  );
});

test("accepts real Pi opaque IDs but rejects unsafe or oversized identifiers", () => {
  const experience = {
    schemaVersion: 1,
    id: ID,
    producerNamespace: "pi",
    producerId: "pi-runtime@0.80.7",
    producerEventId: PI_CALL_ID,
    eventType: "tool-result",
    layer: "tool",
    category: "failure",
    correlationId: PI_CALL_ID,
    capturedAt: TIME,
    trust: "local",
    environment: [],
    selectionLimits: [],
    metadata: [],
    hashes: [{ kind: "payload", hash: HASH }],
  };
  assert.equal(experienceSchema.safeParse(experience).success, true);
  assert.equal(
    experienceSchema.safeParse({ ...experience, correlationId: "bad id" }).success,
    false,
  );
  assert.equal(
    experienceSchema.safeParse({ ...experience, correlationId: "x\nnext" }).success,
    false,
  );
  assert.equal(
    experienceSchema.safeParse({ ...experience, correlationId: "x".repeat(257) }).success,
    false,
  );

  const sidecar = {
    schemaVersion: 1,
    generation: ID,
    state: "reserved",
    reservation: {
      schemaVersion: 1,
      generation: ID,
      reservationId: OTHER_ID,
      effectHash: HASH,
      snapshotId: ID,
      toolCallId: PI_CALL_ID,
      reservedAt: TIME,
    },
    updatedAt: TIME,
  };
  assert.equal(authorityRemovalSidecarSchema.safeParse(sidecar).success, true);
  assert.equal(
    authorityRemovalSidecarSchema.safeParse({
      ...sidecar,
      reservation: { ...sidecar.reservation, generation: OTHER_ID },
    }).success,
    false,
  );
});

test("preserves bounded text bytes and requires typed feedback authority and scope", () => {
  const feedback = {
    schemaVersion: 1,
    id: ID,
    experienceId: OTHER_ID,
    rejectedClaimId: "assistant-message-7",
    user: { kind: "local-operator", id: "joaquin" },
    scope: { taskId: "task-42", sessionRunId: ID },
    executionOutcome: "reopened",
    reason: "  The completion claim missed the required workflow.  ",
    reopenExecution: true,
    submitForEvolution: false,
    capturedAt: TIME,
  };
  const parsed = feedbackSchema.parse(feedback);
  assert.equal(parsed.reason, feedback.reason);
  assert.equal(feedbackSchema.safeParse({ ...feedback, reason: "   " }).success, false);
  assert.equal(feedbackSchema.safeParse({ ...feedback, user: undefined }).success, false);
  assert.equal(
    feedbackSchema.safeParse({ ...feedback, scope: { taskId: "bad task" } }).success,
    false,
  );
});

test("requires all four authority gates and binds snapshot effects to lessons and hashes", () => {
  const lesson = {
    schemaVersion: 1,
    id: ID,
    state: "proposed",
    challengedAssumption: "The global browser option may follow the subcommand.",
    improvedModel: "This exact version requires the option before doctor.",
    scope: [{ key: "version", value: "0.12.2" }],
    supportingEvidence: [{ kind: "reproduction", hash: HASH }],
    conflictingEvidence: [],
    selectionAuditId: OTHER_ID,
    effect: browserEffect,
    reconsiderationConditions: ["The browser-use version changes."],
    authorityGates: {
      evidenceStrength: "strong",
      scopeBreadth: "exact",
      reversibility: "reversible",
      risk: "low",
    },
    createdAt: TIME,
  };
  assert.equal(lessonVersionSchema.safeParse(lesson).success, true);
  assert.equal(
    lessonVersionSchema.safeParse({ ...lesson, authorityGates: undefined }).success,
    false,
  );

  const snapshot = {
    schemaVersion: 1,
    id: ID,
    sessionRunId: OTHER_ID,
    generation: ID,
    authorityRemovalGeneration: OTHER_ID,
    effects: [{ lessonVersionId: ID, effect: browserEffect, effectHash: HASH, scopeHash: HASH }],
    environment: [],
    createdAt: TIME,
  };
  assert.equal(policySnapshotSchema.safeParse(snapshot).success, true);
  assert.equal(
    policySnapshotSchema.safeParse({ ...snapshot, effects: [{ effect: browserEffect }] }).success,
    false,
  );
});

test("enforces terminal lifecycle shapes for investigations, conflicts, and governance", () => {
  const investigation = {
    schemaVersion: 1,
    id: ID,
    evidencePacketHash: HASH,
    state: "completed",
    attempt: 1,
    createdAt: TIME,
    completedAt: LATER_TIME,
  };
  assert.equal(investigationSchema.safeParse(investigation).success, true);
  assert.equal(
    investigationSchema.safeParse({ ...investigation, completedAt: undefined }).success,
    false,
  );
  assert.equal(
    investigationSchema.safeParse({ ...investigation, state: "running", completedAt: LATER_TIME })
      .success,
    false,
  );

  const unresolvedConflict = {
    schemaVersion: 1,
    id: ID,
    state: "unresolved",
    kind: "selector-overlap",
    severity: "moderate",
    affectedLessonVersionIds: [ID, OTHER_ID],
    selectors: [{ effectHash: HASH, scopeHash: HASH }],
    actions: [{ lessonVersionId: ID, action: "apply-browser-effect" }],
    evidence: [{ kind: "overlap", hash: HASH }],
    noAuthorityFallback: "deny-new-snapshots",
    createdAt: TIME,
  };
  assert.equal(conflictSchema.safeParse(unresolvedConflict).success, true);
  assert.equal(
    conflictSchema.safeParse({ ...unresolvedConflict, resolvedAt: LATER_TIME }).success,
    false,
  );
  assert.equal(
    conflictSchema.safeParse({
      ...unresolvedConflict,
      state: "resolved",
      resolvedAt: LATER_TIME,
      resolution: {
        action: "suspended",
        detail: "Overlapping authority was withdrawn.",
        resolvedBy: "local-human-tui",
      },
    }).success,
    true,
  );

  const approve = {
    schemaVersion: 1,
    id: ID,
    action: "approve",
    lessonVersionId: OTHER_ID,
    effectHash: HASH,
    scopeHash: HASH,
    priorState: "validated",
    resultingState: "approved",
    reason: "The exact validated effect is eligible.",
    actor: "local-human-tui",
    decidedAt: TIME,
  };
  assert.equal(governanceActionSchema.safeParse(approve).success, true);
  assert.equal(
    governanceActionSchema.safeParse({ ...approve, effectHash: undefined }).success,
    false,
  );
  assert.equal(
    governanceActionSchema.safeParse({
      schemaVersion: 1,
      id: ID,
      action: "disable",
      priorState: "healthy",
      resultingState: "disabled",
      reason: "Operator disabled new influence.",
      actor: "local-human-tui",
      decidedAt: TIME,
    }).success,
    true,
  );
});

test("validates strict database generation, session, and recovery records", () => {
  const generation = {
    schemaVersion: 1,
    generation: ID,
    databaseSchemaVersion: 1,
    databaseHashKind: "generation-manifest-v1",
    databaseHash: HASH,
    createdAt: TIME,
  };
  assert.equal(databaseGenerationMetadataSchema.safeParse(generation).success, true);
  assert.equal(
    databaseGenerationMetadataSchema.safeParse({ ...generation, databaseSchemaVersion: 2 }).success,
    false,
  );
  assert.equal(
    databaseGenerationMetadataSchema.safeParse({ ...generation, databaseHashKind: undefined })
      .success,
    false,
  );
  assert.equal(
    databaseGenerationMetadataSchema.safeParse({ ...generation, databaseHashKind: "file-v1" })
      .success,
    false,
  );

  const pointer = {
    schemaVersion: 1,
    generation: ID,
    databaseHashKind: "generation-manifest-v1",
    databaseHash: HASH,
    createdAt: TIME,
  };
  assert.equal(generationPointerSchema.safeParse(pointer).success, true);
  assert.equal(
    generationPointerSchema.safeParse({ ...pointer, databaseHashKind: undefined }).success,
    false,
  );
  assert.equal(
    generationPointerSchema.safeParse({ ...pointer, databaseHashKind: "content-v1" }).success,
    false,
  );

  const activeRun = {
    schemaVersion: 1,
    id: ID,
    generation: OTHER_ID,
    leaseNonce: ID,
    state: "active",
    startedAt: TIME,
  };
  assert.equal(sessionRunSchema.safeParse(activeRun).success, true);
  assert.equal(sessionRunSchema.safeParse({ ...activeRun, endedAt: LATER_TIME }).success, false);
  assert.equal(
    sessionRunSchema.safeParse({ ...activeRun, state: "closed", endedAt: LATER_TIME }).success,
    true,
  );

  const recovery = {
    schemaVersion: 1,
    id: ID,
    oldGeneration: ID,
    newGeneration: OTHER_ID,
    reason: "Restored the latest verified backup while offline.",
    lostEventWindow: { startedAt: TIME, endedAt: LATER_TIME },
    createdAt: LATER_TIME,
  };
  assert.equal(recoveryJournalSchema.safeParse(recovery).success, true);
  assert.equal(recoveryJournalSchema.safeParse({ ...recovery, unexpected: true }).success, false);
});

test("bounds text by UTF-8 bytes without changing accepted strings", () => {
  const boundedAtLimit = "😀".repeat(1_024);
  const boundedOverLimit = `${boundedAtLimit}😀`;
  const entry = { key: "note", value: boundedAtLimit };
  assert.deepEqual(textEntrySchema.parse(entry), entry);
  assert.equal(textEntrySchema.safeParse({ ...entry, value: boundedOverLimit }).success, false);
  assert.equal(textEntrySchema.safeParse({ ...entry, value: "\u2003" }).success, false);

  const shortAtLimit = "é".repeat(128);
  const lease = {
    schemaVersion: 1,
    generation: ID,
    pid: 42,
    processStartDiscriminator: shortAtLimit,
    nonce: OTHER_ID,
    acquiredAt: TIME,
    heartbeatAt: LATER_TIME,
  };
  assert.equal(generationLeaseSchema.parse(lease).processStartDiscriminator, shortAtLimit);
  assert.equal(
    generationLeaseSchema.safeParse({
      ...lease,
      processStartDiscriminator: `${shortAtLimit}é`,
    }).success,
    false,
  );
});

test("rejects fields that belong to a different discriminated state", () => {
  const reservation = {
    schemaVersion: 1,
    generation: ID,
    reservationId: OTHER_ID,
    effectHash: HASH,
    snapshotId: ID,
    toolCallId: PI_CALL_ID,
    reservedAt: TIME,
  };
  assert.equal(
    authorityRemovalSidecarSchema.safeParse({
      schemaVersion: 1,
      generation: ID,
      state: "clear",
      reservation,
      updatedAt: TIME,
    }).success,
    false,
  );
  assert.equal(
    authorityRemovalSidecarSchema.safeParse({
      schemaVersion: 1,
      generation: ID,
      state: "quarantined",
      updatedAt: TIME,
    }).success,
    false,
  );

  const failedInvestigation = {
    schemaVersion: 1,
    id: ID,
    evidencePacketHash: HASH,
    state: "failed",
    attempt: 1,
    createdAt: TIME,
    completedAt: LATER_TIME,
  };
  assert.equal(investigationSchema.safeParse(failedInvestigation).success, false);

  assert.equal(
    governanceActionSchema.safeParse({
      schemaVersion: 1,
      id: ID,
      action: "disable",
      lessonVersionId: OTHER_ID,
      effectHash: HASH,
      scopeHash: HASH,
      priorState: "healthy",
      resultingState: "disabled",
      reason: "Operator disabled new influence.",
      actor: "local-human-tui",
      decidedAt: TIME,
    }).success,
    false,
  );
});
