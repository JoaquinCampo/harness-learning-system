import { Buffer } from "node:buffer";
import { z } from "zod";

const bufferByteLength = Buffer.byteLength;
import {
  HLS_SCHEMA_VERSION,
  type AuditRecord,
  type AuthorityGates,
  type AuthorityRemovalSidecar,
  type AuthorityReservation,
  type BrowserUseGlobalOptionEffect,
  type Conflict,
  type DatabaseGenerationMetadata,
  type Effect,
  type Experience,
  type Feedback,
  type GeneratedProposal,
  type GenerationLease,
  type GenerationPointer,
  type GovernanceAction,
  type HashReference,
  type HlsId,
  type IncidentCluster,
  type Influence,
  type Investigation,
  type LayeredClassificationEffect,
  type LessonVersion,
  type OpaqueId,
  type Outcome,
  type PolicySnapshot,
  type PolicySnapshotEntry,
  type ProducerPacket,
  type RecoveryJournal,
  type SelectionAudit,
  type SessionRun,
  type Sha256Hash,
  type TextEntry,
  type Timestamp,
  type Validation,
} from "./types.js";

/** Applies the nominal HLS ID brand after UUID validation without changing the runtime string. */
function toHlsId(value: string): HlsId {
  return value as HlsId;
}

/** Applies the nominal opaque ID brand after syntax validation without changing the runtime string. */
function toOpaqueId(value: string): OpaqueId {
  return value as OpaqueId;
}

/** Applies the nominal SHA-256 brand after digest validation without changing the runtime string. */
function toSha256Hash(value: string): Sha256Hash {
  return value as Sha256Hash;
}

/** Applies the nominal timestamp brand after ISO datetime validation without changing the runtime string. */
function toTimestamp(value: string): Timestamp {
  return value as Timestamp;
}

/** Returns whether text occupies no more than 4096 bytes in UTF-8. */
function hasBoundedTextByteLength(value: string): boolean {
  return bufferByteLength(value, "utf8") >= 1 && bufferByteLength(value, "utf8") <= 4_096;
}

/** Returns whether text occupies no more than 256 bytes in UTF-8. */
function hasShortTextByteLength(value: string): boolean {
  return bufferByteLength(value, "utf8") >= 1 && bufferByteLength(value, "utf8") <= 256;
}

const hlsId = z.uuid().transform(toHlsId);
const opaqueId = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/|+-]*$/u)
  .transform(toOpaqueId);
const sha256 = z
  .string()
  .regex(/^[a-f0-9]{64}$/u)
  .transform(toSha256Hash);
const timestamp = z.iso.datetime({ offset: true }).transform(toTimestamp);
const boundedText = z
  .string()
  .regex(/\S/u, "must contain non-whitespace text")
  .refine(hasBoundedTextByteLength, "must contain at most 4096 UTF-8 bytes");
const shortText = z
  .string()
  .regex(/\S/u, "must contain non-whitespace text")
  .refine(hasShortTextByteLength, "must contain at most 256 UTF-8 bytes");
const keyText = z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/u);
const schemaVersion = z.literal(HLS_SCHEMA_VERSION);

export const textEntrySchema = z.object({ key: keyText, value: boundedText }).strict().readonly();
export const hashReferenceSchema = z.object({ kind: keyText, hash: sha256 }).strict().readonly();

export const browserUseGlobalOptionEffectSchema = z
  .object({
    adapter: z.literal("browser-use-global-option-v1"),
    distribution: z.literal("browser-use"),
    version: z.literal("0.12.2"),
    inputExecutableToken: z.literal("browser-use"),
    renderExecutable: z.literal("verified-absolute-canonical-target"),
    subcommand: z.literal("doctor"),
    option: z.literal("-b"),
    value: z.literal("chromium"),
  })
  .strict()
  .readonly();

export const layeredClassificationEffectSchema = z
  .object({
    adapter: z.literal("layered-classification-v1"),
    producer: z.literal("pi-subagents"),
    workflow: z.literal("review-only"),
    acceptanceContractVersion: z.literal("1"),
    source: z
      .object({
        substantive: z.literal("clean"),
        modelProcess: z.literal("succeeded"),
        outerAcceptance: z.literal("rejected"),
      })
      .strict()
      .readonly(),
    output: z.literal("clean_review_rejected_by_outer_acceptance"),
  })
  .strict()
  .readonly();

export const effectSchema = z.discriminatedUnion("adapter", [
  browserUseGlobalOptionEffectSchema,
  layeredClassificationEffectSchema,
]);

export const experienceSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    producerNamespace: shortText,
    producerId: opaqueId,
    producerEventId: opaqueId.optional(),
    eventType: keyText,
    layer: z.enum(["tool", "wrapper", "feedback", "outcome", "environment", "external"]),
    category: z.enum(["failure", "success", "rejection", "inefficiency", "drift", "observation"]),
    correlationId: opaqueId,
    capturedAt: timestamp,
    trust: z.enum(["local", "imported", "generated", "untrusted"]),
    environment: z.array(textEntrySchema).max(64).readonly(),
    selectionLimits: z.array(textEntrySchema).max(64).readonly(),
    metadata: z.array(textEntrySchema).max(64).readonly(),
    hashes: z.array(hashReferenceSchema).min(1).max(64).readonly(),
  })
  .strict()
  .readonly();

export const feedbackSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    experienceId: hlsId,
    rejectedClaimId: opaqueId,
    user: z
      .object({ kind: z.literal("local-operator"), id: opaqueId })
      .strict()
      .readonly(),
    scope: z.object({ taskId: opaqueId, sessionRunId: hlsId.optional() }).strict().readonly(),
    executionOutcome: z.enum(["reopened", "not-reopened", "unknown"]),
    reason: boundedText,
    reopenExecution: z.boolean(),
    submitForEvolution: z.boolean(),
    capturedAt: timestamp,
  })
  .strict()
  .readonly();

export const incidentClusterSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    fingerprint: sha256,
    occurrenceIds: z.array(hlsId).min(1).max(4_096).readonly(),
    createdAt: timestamp,
  })
  .strict()
  .readonly();

export const selectionAuditSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    observed: z.array(hashReferenceSchema).max(256).readonly(),
    unavailable: z.array(textEntrySchema).max(256).readonly(),
    expectedAbsent: z.array(textEntrySchema).max(256).readonly(),
    filtered: z.array(textEntrySchema).max(256).readonly(),
    counterexamples: z.array(hashReferenceSchema).max(256).readonly(),
    silentDegradationRisks: z.array(textEntrySchema).max(256).readonly(),
    scopeConstraint: boundedText,
    createdAt: timestamp,
  })
  .strict()
  .readonly();

const queuedOrRunningInvestigationSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    evidencePacketHash: sha256,
    state: z.enum(["queued", "running"]),
    attempt: z.int().min(1).max(10_000),
    createdAt: timestamp,
  })
  .strict()
  .readonly();

const completedInvestigationSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    evidencePacketHash: sha256,
    state: z.literal("completed"),
    attempt: z.int().min(1).max(10_000),
    createdAt: timestamp,
    completedAt: timestamp,
  })
  .strict()
  .readonly();

const failedOrCancelledInvestigationSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    evidencePacketHash: sha256,
    state: z.enum(["failed", "cancelled"]),
    attempt: z.int().min(1).max(10_000),
    createdAt: timestamp,
    completedAt: timestamp,
    quarantineReason: boundedText,
  })
  .strict()
  .readonly();

export const investigationSchema = z.discriminatedUnion("state", [
  queuedOrRunningInvestigationSchema,
  completedInvestigationSchema,
  failedOrCancelledInvestigationSchema,
]);

export const validationSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    lessonVersionId: hlsId,
    method: z.enum([
      "reproduction",
      "authoritative-confirmation",
      "behavioral-comparison",
      "user-owned-clarification",
    ]),
    claim: boundedText,
    expectation: boundedText,
    observation: boundedText,
    actor: z.enum(["human", "system", "external-authority"]),
    environment: z.array(textEntrySchema).max(64).readonly(),
    evidence: z.array(hashReferenceSchema).min(1).max(256).readonly(),
    validatedAt: timestamp,
  })
  .strict()
  .readonly();

export const authorityGatesSchema = z
  .object({
    evidenceStrength: z.enum(["weak", "moderate", "strong"]),
    scopeBreadth: z.enum(["exact", "narrow", "broad"]),
    reversibility: z.enum(["reversible", "partially-reversible", "irreversible"]),
    risk: z.enum(["low", "moderate", "high"]),
  })
  .strict()
  .readonly();

export const lessonVersionSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    predecessorId: hlsId.optional(),
    state: z.enum([
      "proposed",
      "deferred",
      "rejected",
      "validated",
      "approved",
      "suspended",
      "retired",
      "superseded",
    ]),
    challengedAssumption: boundedText,
    improvedModel: boundedText,
    scope: z.array(textEntrySchema).min(1).max(64).readonly(),
    supportingEvidence: z.array(hashReferenceSchema).min(1).max(256).readonly(),
    conflictingEvidence: z.array(hashReferenceSchema).max(256).readonly(),
    selectionAuditId: hlsId,
    effect: effectSchema,
    reconsiderationConditions: z.array(boundedText).min(1).max(64).readonly(),
    authorityGates: authorityGatesSchema,
    createdAt: timestamp,
  })
  .strict()
  .readonly();

const conflictSelectorSchema = z
  .object({ effectHash: sha256, scopeHash: sha256 })
  .strict()
  .readonly();
const conflictActionSchema = z
  .object({ lessonVersionId: hlsId, action: shortText })
  .strict()
  .readonly();
const conflictResolutionSchema = z
  .object({
    action: z.enum(["narrowed-scope", "suspended", "revised", "retired", "activated-predecessor"]),
    detail: boundedText,
    resolvedBy: z.literal("local-human-tui"),
  })
  .strict()
  .readonly();

const unresolvedConflictObjectSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    state: z.literal("unresolved"),
    kind: z.enum([
      "selector-overlap",
      "incompatible-action",
      "contradiction",
      "post-execution-uncertainty",
    ]),
    severity: z.enum(["low", "moderate", "high"]),
    affectedLessonVersionIds: z.array(hlsId).min(1).max(64).readonly(),
    selectors: z.array(conflictSelectorSchema).min(1).max(64).readonly(),
    actions: z.array(conflictActionSchema).min(1).max(64).readonly(),
    evidence: z.array(hashReferenceSchema).min(1).max(256).readonly(),
    noAuthorityFallback: z.enum(["deny-new-snapshots", "quarantine-effect"]),
    createdAt: timestamp,
  })
  .strict();

const unresolvedConflictSchema = unresolvedConflictObjectSchema.readonly();
const resolvedConflictSchema = unresolvedConflictObjectSchema
  .omit({ state: true })
  .extend({
    state: z.literal("resolved"),
    resolvedAt: timestamp,
    resolution: conflictResolutionSchema,
  })
  .strict()
  .readonly();

export const conflictSchema = z.discriminatedUnion("state", [
  unresolvedConflictSchema,
  resolvedConflictSchema,
]);

const lessonGovernanceActionSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    action: z.enum([
      "approve",
      "activate",
      "reject",
      "defer",
      "suspend",
      "revise",
      "retire",
      "rollback",
    ]),
    lessonVersionId: hlsId,
    effectHash: sha256,
    scopeHash: sha256,
    priorState: shortText,
    resultingState: shortText,
    reason: boundedText,
    actor: z.literal("local-human-tui"),
    decidedAt: timestamp,
  })
  .strict()
  .readonly();

const systemGovernanceActionSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    action: z.enum(["disable", "recover", "purge"]),
    priorState: shortText,
    resultingState: shortText,
    reason: boundedText,
    actor: z.literal("local-human-tui"),
    decidedAt: timestamp,
  })
  .strict()
  .readonly();

export const governanceActionSchema = z.discriminatedUnion("action", [
  lessonGovernanceActionSchema,
  systemGovernanceActionSchema,
]);

export const policySnapshotEntrySchema = z
  .object({ lessonVersionId: hlsId, effect: effectSchema, effectHash: sha256, scopeHash: sha256 })
  .strict()
  .readonly();

export const policySnapshotSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    sessionRunId: hlsId,
    generation: hlsId,
    authorityRemovalGeneration: hlsId,
    effects: z.array(policySnapshotEntrySchema).max(16).readonly(),
    environment: z.array(textEntrySchema).max(64).readonly(),
    createdAt: timestamp,
  })
  .strict()
  .readonly();

export const influenceSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    snapshotId: hlsId,
    lessonVersionId: hlsId,
    effect: effectSchema,
    original: boundedText,
    final: boundedText,
    rationale: boundedText,
    state: z.enum(["matched", "applied", "denied", "uncertain"]),
    createdAt: timestamp,
  })
  .strict()
  .readonly();

export const outcomeSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    influenceId: hlsId,
    result: z.enum(["success", "failure", "unknown"]),
    benefit: boundedText,
    regression: boundedText,
    interactionEvidence: z.array(hashReferenceSchema).max(256).readonly(),
    observedAt: timestamp,
  })
  .strict()
  .readonly();

export const generatedProposalSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    investigationId: hlsId,
    effect: effectSchema,
    authority: z.literal("inert"),
    generatedAt: timestamp,
  })
  .strict()
  .readonly();

export const producerPacketSchema = z
  .object({
    schemaVersion,
    packetId: hlsId,
    producer: z.enum(["pi-subagents", "external"]),
    workflow: z.enum(["review-only", "other"]),
    acceptanceContractVersion: z.literal("1"),
    authority: z.literal("inert"),
    generated: z.boolean(),
    importedAt: timestamp,
    sourceHashes: z.array(hashReferenceSchema).min(1).max(256).readonly(),
    layers: z
      .array(
        z
          .object({
            name: z.enum(["substantive", "model_process", "outer_acceptance"]),
            status: z.enum(["clean", "succeeded", "rejected", "failed", "unknown"]),
            detailHash: sha256,
          })
          .strict()
          .readonly(),
      )
      .min(1)
      .max(3)
      .readonly(),
  })
  .strict()
  .readonly();

export const databaseGenerationMetadataSchema = z
  .object({
    schemaVersion,
    generation: hlsId,
    databaseSchemaVersion: z.literal(1),
    databaseHashKind: z.literal("generation-manifest-v1"),
    databaseHash: sha256,
    createdAt: timestamp,
  })
  .strict()
  .readonly();

export const generationPointerSchema = z
  .object({
    schemaVersion,
    generation: hlsId,
    databaseHashKind: z.literal("generation-manifest-v1"),
    databaseHash: sha256,
    createdAt: timestamp,
  })
  .strict()
  .readonly();

export const generationLeaseSchema = z
  .object({
    schemaVersion,
    generation: hlsId,
    pid: z.int().positive().max(2_147_483_647),
    processStartDiscriminator: shortText,
    nonce: hlsId,
    acquiredAt: timestamp,
    heartbeatAt: timestamp,
  })
  .strict()
  .readonly();

export const authorityReservationSchema = z
  .object({
    schemaVersion,
    generation: hlsId,
    reservationId: hlsId,
    effectHash: sha256,
    snapshotId: hlsId,
    toolCallId: opaqueId,
    reservedAt: timestamp,
  })
  .strict()
  .readonly();

/** Confirms that an active reservation belongs to the enclosing authority-removal generation. */
function hasMatchingReservationGeneration(sidecar: {
  readonly generation: string;
  readonly reservation?: { readonly generation: string };
}): boolean {
  return sidecar.reservation === undefined || sidecar.reservation.generation === sidecar.generation;
}

const clearAuthorityRemovalSidecarSchema = z
  .object({ schemaVersion, generation: hlsId, state: z.literal("clear"), updatedAt: timestamp })
  .strict()
  .readonly();
const reservedAuthorityRemovalSidecarSchema = z
  .object({
    schemaVersion,
    generation: hlsId,
    state: z.literal("reserved"),
    reservation: authorityReservationSchema,
    updatedAt: timestamp,
  })
  .strict()
  .readonly();
const quarantinedAuthorityRemovalSidecarSchema = z
  .object({
    schemaVersion,
    generation: hlsId,
    state: z.literal("quarantined"),
    quarantineEvidence: z.array(hashReferenceSchema).min(1).max(64).readonly(),
    updatedAt: timestamp,
  })
  .strict()
  .readonly();

export const authorityRemovalSidecarSchema = z
  .discriminatedUnion("state", [
    clearAuthorityRemovalSidecarSchema,
    reservedAuthorityRemovalSidecarSchema,
    quarantinedAuthorityRemovalSidecarSchema,
  ])
  .refine(hasMatchingReservationGeneration, "reservation generation must equal sidecar generation");

const activeSessionRunObjectSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    generation: hlsId,
    leaseNonce: hlsId,
    state: z.literal("active"),
    startedAt: timestamp,
  })
  .strict();
const activeSessionRunSchema = activeSessionRunObjectSchema.readonly();
const closedSessionRunSchema = activeSessionRunObjectSchema
  .omit({ state: true })
  .extend({ state: z.literal("closed"), endedAt: timestamp })
  .strict()
  .readonly();

export const sessionRunSchema = z.discriminatedUnion("state", [
  activeSessionRunSchema,
  closedSessionRunSchema,
]);

export const recoveryJournalSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    oldGeneration: hlsId,
    newGeneration: hlsId,
    reason: boundedText,
    lostEventWindow: z.object({ startedAt: timestamp, endedAt: timestamp }).strict().readonly(),
    createdAt: timestamp,
  })
  .strict()
  .readonly();

export const auditRecordSchema = z
  .object({
    schemaVersion,
    id: hlsId,
    event: z.enum(["governance", "influence", "outcome", "recovery", "quarantine"]),
    subjectId: hlsId,
    details: z.array(textEntrySchema).max(64).readonly(),
    createdAt: timestamp,
  })
  .strict()
  .readonly();

type Equivalent<Left, Right> = [Left] extends [Right]
  ? [Right] extends [Left]
    ? true
    : false
  : false;
type SchemaMatches<Schema extends z.ZodType, Domain> = Equivalent<z.output<Schema>, Domain>;
type AssertAllTrue<Checks extends { [Key in keyof Checks]: true }> = Checks;

type SchemaDomainChecks = {
  textEntry: SchemaMatches<typeof textEntrySchema, TextEntry>;
  hashReference: SchemaMatches<typeof hashReferenceSchema, HashReference>;
  browserUseGlobalOptionEffect: SchemaMatches<
    typeof browserUseGlobalOptionEffectSchema,
    BrowserUseGlobalOptionEffect
  >;
  layeredClassificationEffect: SchemaMatches<
    typeof layeredClassificationEffectSchema,
    LayeredClassificationEffect
  >;
  effect: SchemaMatches<typeof effectSchema, Effect>;
  experience: SchemaMatches<typeof experienceSchema, Experience>;
  feedback: SchemaMatches<typeof feedbackSchema, Feedback>;
  incidentCluster: SchemaMatches<typeof incidentClusterSchema, IncidentCluster>;
  selectionAudit: SchemaMatches<typeof selectionAuditSchema, SelectionAudit>;
  investigation: SchemaMatches<typeof investigationSchema, Investigation>;
  validation: SchemaMatches<typeof validationSchema, Validation>;
  authorityGates: SchemaMatches<typeof authorityGatesSchema, AuthorityGates>;
  lessonVersion: SchemaMatches<typeof lessonVersionSchema, LessonVersion>;
  conflict: SchemaMatches<typeof conflictSchema, Conflict>;
  governanceAction: SchemaMatches<typeof governanceActionSchema, GovernanceAction>;
  policySnapshotEntry: SchemaMatches<typeof policySnapshotEntrySchema, PolicySnapshotEntry>;
  policySnapshot: SchemaMatches<typeof policySnapshotSchema, PolicySnapshot>;
  influence: SchemaMatches<typeof influenceSchema, Influence>;
  outcome: SchemaMatches<typeof outcomeSchema, Outcome>;
  generatedProposal: SchemaMatches<typeof generatedProposalSchema, GeneratedProposal>;
  producerPacket: SchemaMatches<typeof producerPacketSchema, ProducerPacket>;
  databaseGenerationMetadata: SchemaMatches<
    typeof databaseGenerationMetadataSchema,
    DatabaseGenerationMetadata
  >;
  generationPointer: SchemaMatches<typeof generationPointerSchema, GenerationPointer>;
  generationLease: SchemaMatches<typeof generationLeaseSchema, GenerationLease>;
  authorityReservation: SchemaMatches<typeof authorityReservationSchema, AuthorityReservation>;
  authorityRemovalSidecar: SchemaMatches<
    typeof authorityRemovalSidecarSchema,
    AuthorityRemovalSidecar
  >;
  sessionRun: SchemaMatches<typeof sessionRunSchema, SessionRun>;
  recoveryJournal: SchemaMatches<typeof recoveryJournalSchema, RecoveryJournal>;
  auditRecord: SchemaMatches<typeof auditRecordSchema, AuditRecord>;
};

export type SchemaDomainConformance = AssertAllTrue<SchemaDomainChecks>;
