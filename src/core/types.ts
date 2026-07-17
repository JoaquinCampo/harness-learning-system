export const HLS_SCHEMA_VERSION = 1 as const;

export type SchemaVersion = typeof HLS_SCHEMA_VERSION;

declare const hlsIdBrand: unique symbol;
declare const opaqueIdBrand: unique symbol;
declare const sha256HashBrand: unique symbol;
declare const timestampBrand: unique symbol;

export type HlsId = string & Readonly<{ [hlsIdBrand]: "HlsId" }>;
export type OpaqueId = string & Readonly<{ [opaqueIdBrand]: "OpaqueId" }>;
export type Sha256Hash = string & Readonly<{ [sha256HashBrand]: "Sha256Hash" }>;
export type Timestamp = string & Readonly<{ [timestampBrand]: "Timestamp" }>;

export type TextEntry = Readonly<{ key: string; value: string }>;
export type HashReference = Readonly<{ kind: string; hash: Sha256Hash }>;

export type BrowserUseGlobalOptionEffect = Readonly<{
  adapter: "browser-use-global-option-v1";
  distribution: "browser-use";
  version: "0.12.2";
  inputExecutableToken: "browser-use";
  renderExecutable: "verified-absolute-canonical-target";
  subcommand: "doctor";
  option: "-b";
  value: "chromium";
}>;

export type LayeredClassificationEffect = Readonly<{
  adapter: "layered-classification-v1";
  producer: "pi-subagents";
  workflow: "review-only";
  acceptanceContractVersion: "1";
  source: Readonly<{
    substantive: "clean";
    modelProcess: "succeeded";
    outerAcceptance: "rejected";
  }>;
  output: "clean_review_rejected_by_outer_acceptance";
}>;

export type Effect = BrowserUseGlobalOptionEffect | LayeredClassificationEffect;

export type Experience = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  producerNamespace: string;
  producerId: OpaqueId;
  producerEventId?: OpaqueId | undefined;
  eventType: string;
  layer: "tool" | "wrapper" | "feedback" | "outcome" | "environment" | "external";
  category: "failure" | "success" | "rejection" | "inefficiency" | "drift" | "observation";
  correlationId: OpaqueId;
  capturedAt: Timestamp;
  trust: "local" | "imported" | "generated" | "untrusted";
  environment: readonly TextEntry[];
  selectionLimits: readonly TextEntry[];
  metadata: readonly TextEntry[];
  hashes: readonly HashReference[];
}>;

export type Feedback = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  experienceId: HlsId;
  rejectedClaimId: OpaqueId;
  user: Readonly<{ kind: "local-operator"; id: OpaqueId }>;
  scope: Readonly<{ taskId: OpaqueId; sessionRunId?: HlsId | undefined }>;
  executionOutcome: "reopened" | "not-reopened" | "unknown";
  reason: string;
  reopenExecution: boolean;
  submitForEvolution: boolean;
  capturedAt: Timestamp;
}>;

export type IncidentCluster = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  fingerprint: Sha256Hash;
  occurrenceIds: readonly HlsId[];
  createdAt: Timestamp;
}>;

export type SelectionAudit = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  observed: readonly HashReference[];
  unavailable: readonly TextEntry[];
  expectedAbsent: readonly TextEntry[];
  filtered: readonly TextEntry[];
  counterexamples: readonly HashReference[];
  silentDegradationRisks: readonly TextEntry[];
  scopeConstraint: string;
  createdAt: Timestamp;
}>;

type InvestigationBase = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  evidencePacketHash: Sha256Hash;
  attempt: number;
  createdAt: Timestamp;
}>;

export type Investigation = InvestigationBase &
  (
    | Readonly<{ state: "queued" | "running" }>
    | Readonly<{ state: "completed"; completedAt: Timestamp }>
    | Readonly<{
        state: "failed" | "cancelled";
        completedAt: Timestamp;
        quarantineReason: string;
      }>
  );

export type Validation = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  lessonVersionId: HlsId;
  method:
    | "reproduction"
    | "authoritative-confirmation"
    | "behavioral-comparison"
    | "user-owned-clarification";
  claim: string;
  expectation: string;
  observation: string;
  actor: "human" | "system" | "external-authority";
  environment: readonly TextEntry[];
  evidence: readonly HashReference[];
  validatedAt: Timestamp;
}>;

export type AuthorityGates = Readonly<{
  evidenceStrength: "weak" | "moderate" | "strong";
  scopeBreadth: "exact" | "narrow" | "broad";
  reversibility: "reversible" | "partially-reversible" | "irreversible";
  risk: "low" | "moderate" | "high";
}>;

export type LessonVersion = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  predecessorId?: HlsId | undefined;
  state:
    | "proposed"
    | "deferred"
    | "rejected"
    | "validated"
    | "approved"
    | "suspended"
    | "retired"
    | "superseded";
  challengedAssumption: string;
  improvedModel: string;
  scope: readonly TextEntry[];
  supportingEvidence: readonly HashReference[];
  conflictingEvidence: readonly HashReference[];
  selectionAuditId: HlsId;
  effect: Effect;
  reconsiderationConditions: readonly string[];
  authorityGates: AuthorityGates;
  createdAt: Timestamp;
}>;

export type ConflictSelector = Readonly<{ effectHash: Sha256Hash; scopeHash: Sha256Hash }>;
export type ConflictAction = Readonly<{ lessonVersionId: HlsId; action: string }>;
export type ConflictResolution = Readonly<{
  action: "narrowed-scope" | "suspended" | "revised" | "retired" | "activated-predecessor";
  detail: string;
  resolvedBy: "local-human-tui";
}>;

type ConflictBase = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  kind: "selector-overlap" | "incompatible-action" | "contradiction" | "post-execution-uncertainty";
  severity: "low" | "moderate" | "high";
  affectedLessonVersionIds: readonly HlsId[];
  selectors: readonly ConflictSelector[];
  actions: readonly ConflictAction[];
  evidence: readonly HashReference[];
  noAuthorityFallback: "deny-new-snapshots" | "quarantine-effect";
  createdAt: Timestamp;
}>;

export type Conflict = ConflictBase &
  (
    | Readonly<{ state: "unresolved" }>
    | Readonly<{
        state: "resolved";
        resolvedAt: Timestamp;
        resolution: ConflictResolution;
      }>
  );

type GovernanceActionBase = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  priorState: string;
  resultingState: string;
  reason: string;
  actor: "local-human-tui";
  decidedAt: Timestamp;
}>;

export type GovernanceAction = GovernanceActionBase &
  (
    | Readonly<{
        action:
          | "approve"
          | "activate"
          | "reject"
          | "defer"
          | "suspend"
          | "revise"
          | "retire"
          | "rollback";
        lessonVersionId: HlsId;
        effectHash: Sha256Hash;
        scopeHash: Sha256Hash;
      }>
    | Readonly<{ action: "disable" | "recover" | "purge" }>
  );

export type PolicySnapshotEntry = Readonly<{
  lessonVersionId: HlsId;
  effect: Effect;
  effectHash: Sha256Hash;
  scopeHash: Sha256Hash;
}>;

export type PolicySnapshot = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  sessionRunId: HlsId;
  generation: HlsId;
  authorityRemovalGeneration: HlsId;
  effects: readonly PolicySnapshotEntry[];
  environment: readonly TextEntry[];
  createdAt: Timestamp;
}>;

export type Influence = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  snapshotId: HlsId;
  lessonVersionId: HlsId;
  effect: Effect;
  original: string;
  final: string;
  rationale: string;
  state: "matched" | "applied" | "denied" | "uncertain";
  createdAt: Timestamp;
}>;

export type Outcome = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  influenceId: HlsId;
  result: "success" | "failure" | "unknown";
  benefit: string;
  regression: string;
  interactionEvidence: readonly HashReference[];
  observedAt: Timestamp;
}>;

export type GeneratedProposal = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  investigationId: HlsId;
  effect: Effect;
  authority: "inert";
  generatedAt: Timestamp;
}>;

export type ProducerPacket = Readonly<{
  schemaVersion: SchemaVersion;
  packetId: HlsId;
  producer: "pi-subagents" | "external";
  workflow: "review-only" | "other";
  acceptanceContractVersion: "1";
  authority: "inert";
  generated: boolean;
  importedAt: Timestamp;
  sourceHashes: readonly HashReference[];
  layers: readonly Readonly<{
    name: "substantive" | "model_process" | "outer_acceptance";
    status: "clean" | "succeeded" | "rejected" | "failed" | "unknown";
    detailHash: Sha256Hash;
  }>[];
}>;

export type DatabaseGenerationMetadata = Readonly<{
  schemaVersion: SchemaVersion;
  generation: HlsId;
  databaseSchemaVersion: 1;
  databaseHashKind: "generation-manifest-v1";
  databaseHash: Sha256Hash;
  createdAt: Timestamp;
}>;

export type GenerationPointer = Readonly<{
  schemaVersion: SchemaVersion;
  generation: HlsId;
  databaseHashKind: "generation-manifest-v1";
  databaseHash: Sha256Hash;
  createdAt: Timestamp;
}>;

export type GenerationLease = Readonly<{
  schemaVersion: SchemaVersion;
  generation: HlsId;
  pid: number;
  processStartDiscriminator: string;
  nonce: HlsId;
  acquiredAt: Timestamp;
  heartbeatAt: Timestamp;
}>;

export type AuthorityReservation = Readonly<{
  schemaVersion: SchemaVersion;
  generation: HlsId;
  reservationId: HlsId;
  effectHash: Sha256Hash;
  snapshotId: HlsId;
  toolCallId: OpaqueId;
  reservedAt: Timestamp;
}>;

type AuthorityRemovalSidecarBase = Readonly<{
  schemaVersion: SchemaVersion;
  generation: HlsId;
  updatedAt: Timestamp;
}>;

export type AuthorityRemovalSidecar = AuthorityRemovalSidecarBase &
  (
    | Readonly<{ state: "clear" }>
    | Readonly<{ state: "reserved"; reservation: AuthorityReservation }>
    | Readonly<{
        state: "quarantined";
        quarantineEvidence: readonly HashReference[];
      }>
  );

type SessionRunBase = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  generation: HlsId;
  leaseNonce: HlsId;
  startedAt: Timestamp;
}>;

export type SessionRun = SessionRunBase &
  (Readonly<{ state: "active" }> | Readonly<{ state: "closed"; endedAt: Timestamp }>);

export type RecoveryJournal = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  oldGeneration: HlsId;
  newGeneration: HlsId;
  reason: string;
  lostEventWindow: Readonly<{ startedAt: Timestamp; endedAt: Timestamp }>;
  createdAt: Timestamp;
}>;

export type AuditRecord = Readonly<{
  schemaVersion: SchemaVersion;
  id: HlsId;
  event: "governance" | "influence" | "outcome" | "recovery" | "quarantine";
  subjectId: HlsId;
  details: readonly TextEntry[];
  createdAt: Timestamp;
}>;
