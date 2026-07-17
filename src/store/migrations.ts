import { z } from "zod";
import { PrivateStateUnavailableError, type OpenedPrivateDatabase } from "./database.js";
import { encodeWellFormedUtf8, frameHlsLf1, sha256Hex } from "./internal/framing.js";
import type { HlsId, Sha256Hash, Timestamp } from "../core/types.js";

/** The application identifier written by the later complete database migration. */
export const DATABASE_APPLICATION_ID = 0x484c5331 as const;

/** The schema version identified by the later complete database migration. */
export const DATABASE_SCHEMA_VERSION = 1 as const;

/** The hash-kind discriminator for a generation manifest fingerprint. */
export const DATABASE_HASH_KIND = "generation-manifest-v1" as const;

/** Matches only the lowercase RFC 4122 UUIDv4 generation filename grammar. */
export const GENERATION_FILE_PATTERN =
  /^generation-([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.sqlite$/u;

const HASH_PATTERN = /^[a-f0-9]{64}$/u;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const MAX_SOURCE_NAME_BYTES = 256;
const ACCEPTED_TIMESTAMP = z.iso.datetime({ offset: true });

/** Describes one source-controlled migration for deterministic hashing. */
interface MigrationDefinition {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

/** Describes one expected sqlite_schema object for deterministic live-schema hashing. */
interface LiveSchemaObject {
  readonly type: string;
  readonly name: string;
  readonly tbl_name: string;
  readonly sql: string;
}

/** Provides the values included in a generation manifest fingerprint. */
interface GenerationManifestInputs {
  readonly generation: HlsId;
  readonly migrationManifestHash: Sha256Hash;
  readonly createdAt: Timestamp;
}

/** Rejects a malformed public input with a deterministic validation error. */
function invalidInput(message: string): never {
  throw new TypeError(`invalid migration input: ${message}`);
}

/** Returns whether a value is a non-null object that is not an array. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns whether a string contains only well-formed Unicode scalar values. */
function isWellFormedString(value: string): boolean {
  return value.isWellFormed();
}

/** Validates a string before exact UTF-8 encoding. */
function validateText(value: unknown, label: string): string {
  if (typeof value !== "string" || !isWellFormedString(value)) {
    invalidInput(`${label} must be well-formed text`);
  }
  return value;
}

/** Encodes a validated string as its exact UTF-8 byte sequence. */
function utf8(value: unknown, label: string): Buffer {
  return encodeWellFormedUtf8(validateText(value, label));
}

/** Validates one strictly lowercase RFC 4122 UUIDv4 string. */
function validateGeneration(value: unknown): HlsId {
  const generation = validateText(value, "generation");
  if (!UUID_PATTERN.test(generation)) {
    invalidInput("generation must be a lowercase RFC 4122 UUIDv4");
  }
  return generation as HlsId;
}

/** Validates a lowercase SHA-256 hexadecimal digest and returns its raw bytes. */
function digestBytes(value: unknown, label: string): Buffer {
  const digest = validateText(value, label);
  if (!HASH_PATTERN.test(digest)) {
    invalidInput(`${label} must be lowercase SHA-256 hexadecimal`);
  }
  const bytes = Buffer.from(digest, "hex");
  if (bytes.byteLength !== 32) {
    invalidInput(`${label} must contain exactly 32 digest bytes`);
  }
  return bytes;
}

/** Returns a lowercase branded SHA-256 digest for exact framed bytes. */
function sha256(bytes: Uint8Array): Sha256Hash {
  return sha256Hex(bytes) as Sha256Hash;
}

/** Frames a domain tag and byte fields with the HLS-LF1 length-prefixed encoding. */
function frame(domainTag: string, ...fields: readonly Uint8Array[]): Buffer {
  try {
    return frameHlsLf1(domainTag, fields);
  } catch {
    invalidInput("framed fields must be valid bytes");
  }
}

/** Validates the source-controlled migration shape and its bounded source name. */
function validateMigration(value: unknown): MigrationDefinition {
  if (!isRecord(value)) {
    invalidInput("migration must be an object");
  }
  const version = value.version;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version <= 0) {
    invalidInput("migration version must be a positive safe integer");
  }
  const name = validateText(value.name, "migration source name");
  const nameBytes = Buffer.byteLength(name, "utf8");
  if (nameBytes === 0 || nameBytes > MAX_SOURCE_NAME_BYTES) {
    invalidInput("migration source name must be between 1 and 256 UTF-8 bytes");
  }
  const sql = validateText(value.sql, "migration SQL");
  return { version, name, sql };
}

/** Formats a validated generation identifier into its canonical SQLite filename. */
export function formatGenerationFilename(generation: HlsId): string {
  return `generation-${validateGeneration(generation)}.sqlite`;
}

/** Parses a canonical generation filename and returns its lowercase UUIDv4 identifier. */
export function parseGenerationFilename(filename: string): HlsId {
  const text = validateText(filename, "generation filename");
  const match = GENERATION_FILE_PATTERN.exec(text);
  if (match === null || match[1] === undefined) {
    invalidInput("generation filename does not match the lowercase UUIDv4 grammar");
  }
  return match[1] as HlsId;
}

/** Computes a domain-separated digest for one exact source-controlled migration. */
export function computeMigrationHash(migration: MigrationDefinition): Sha256Hash {
  const validated = validateMigration(migration);
  return sha256(
    frame(
      "hls:migration:v1",
      utf8(String(validated.version), "migration version"),
      utf8(validated.name, "migration source name"),
      utf8(validated.sql, "migration SQL"),
    ),
  );
}

/** Computes the ordered digest of a nonempty, strictly ascending migration sequence. */
export function computeMigrationManifestHash(
  migrations: readonly MigrationDefinition[],
): Sha256Hash {
  if (!Array.isArray(migrations) || migrations.length === 0) {
    invalidInput("migration manifest must be a nonempty array");
  }
  const validated = migrations.map(validateMigration);
  for (let index = 1; index < validated.length; index += 1) {
    const previous = validated[index - 1];
    const current = validated[index];
    if (previous === undefined || current === undefined || current.version <= previous.version) {
      invalidInput("migration versions must be strictly ascending and unique");
    }
  }
  const digests = validated.map((migration) =>
    digestBytes(computeMigrationHash(migration), "migration hash"),
  );
  return sha256(frame("hls:migration-manifest:v1", ...digests));
}

/** Compares text by exact UTF-8 bytes for SQLite-compatible deterministic ordering. */
function compareUtf8(left: string, right: string): number {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  const length = Math.min(leftBytes.byteLength, rightBytes.byteLength);
  for (let index = 0; index < length; index += 1) {
    const leftByte = leftBytes[index];
    const rightByte = rightBytes[index];
    if (leftByte !== rightByte) {
      return (leftByte ?? 0) - (rightByte ?? 0);
    }
  }
  return leftBytes.byteLength - rightBytes.byteLength;
}

/** Compares live-schema objects by the documented type-then-name order. */
function compareLiveSchemaObjects(left: LiveSchemaObject, right: LiveSchemaObject): number {
  return compareUtf8(left.type, right.type) || compareUtf8(left.name, right.name);
}

/** Validates one expected sqlite_schema object without normalizing its SQL bytes. */
function validateLiveSchemaObject(value: unknown): LiveSchemaObject {
  if (!isRecord(value)) {
    invalidInput("live schema object must be an object");
  }
  return {
    type: validateText(value.type, "live schema type"),
    name: validateText(value.name, "live schema name"),
    tbl_name: validateText(value.tbl_name, "live schema tbl_name"),
    sql: validateText(value.sql, "live schema SQL"),
  };
}

/** Computes an ordered digest of expected sqlite_schema objects without covering records or pages. */
export function computeLiveSchemaManifestHash(objects: readonly LiveSchemaObject[]): Sha256Hash {
  if (!Array.isArray(objects)) {
    invalidInput("live schema manifest must be an array");
  }
  const validated = objects.map(validateLiveSchemaObject);
  for (let index = 1; index < validated.length; index += 1) {
    const previous = validated[index - 1];
    const current = validated[index];
    if (previous === undefined || current === undefined) {
      invalidInput("live schema ordering could not be validated");
    }
    const ordering = compareLiveSchemaObjects(previous, current);
    if (ordering >= 0) {
      invalidInput(
        ordering === 0
          ? "live schema objects must not duplicate a type and name"
          : "live schema objects must be ordered by type then name",
      );
    }
  }
  const fields: Buffer[] = [];
  for (const object of validated) {
    fields.push(
      utf8(object.type, "live schema type"),
      utf8(object.name, "live schema name"),
      utf8(object.tbl_name, "live schema tbl_name"),
      utf8(object.sql, "live schema SQL"),
    );
  }
  return sha256(frame("hls:live-schema:v1", ...fields));
}

/** Computes the generation fingerprint over identity and manifest metadata only. */
export function computeGenerationManifestHash(inputs: GenerationManifestInputs): Sha256Hash {
  if (!isRecord(inputs)) {
    invalidInput("generation manifest inputs must be an object");
  }
  const generation = validateGeneration(inputs.generation);
  const migrationManifestHash = digestBytes(
    inputs.migrationManifestHash,
    "migration manifest hash",
  );
  const createdAt = validateText(inputs.createdAt, "generation createdAt");
  if (!ACCEPTED_TIMESTAMP.safeParse(createdAt).success) {
    invalidInput("generation createdAt must be an accepted U03 timestamp");
  }
  const applicationId = Buffer.allocUnsafe(4);
  applicationId.writeUInt32BE(DATABASE_APPLICATION_ID, 0);
  const schemaVersion = Buffer.allocUnsafe(4);
  schemaVersion.writeUInt32BE(DATABASE_SCHEMA_VERSION, 0);
  return sha256(
    frame(
      "hls:generation-manifest:v1",
      utf8(DATABASE_HASH_KIND, "database hash kind"),
      utf8(generation, "generation"),
      applicationId,
      schemaVersion,
      migrationManifestHash,
      utf8(createdAt, "generation createdAt"),
    ),
  );
}

/** Reads one fixed PRAGMA result and rejects missing or unexpected values. */
function readPragmaValue(opened: OpenedPrivateDatabase, sql: string, column: string): unknown {
  const row = opened.database.prepare(sql).get() as Record<string, unknown> | undefined;
  if (row === undefined || !(column in row)) {
    throw new Error(`missing SQLite PRAGMA result for ${column}`);
  }
  return row[column];
}

/** Configures and verifies the generation connection policy before any future transaction. */
export function configureAndVerifyGenerationConnection(opened: OpenedPrivateDatabase): void {
  try {
    if (!isRecord(opened) || !isRecord(opened.database)) {
      throw new TypeError("opened database handle is invalid");
    }
    opened.database.prepare("PRAGMA trusted_schema = OFF").run();
    if (readPragmaValue(opened, "PRAGMA trusted_schema", "trusted_schema") !== 0) {
      throw new Error("trusted_schema policy verification failed");
    }

    opened.database.prepare("PRAGMA foreign_keys = ON").run();
    if (readPragmaValue(opened, "PRAGMA foreign_keys", "foreign_keys") !== 1) {
      throw new Error("foreign_keys policy verification failed");
    }

    opened.database.prepare("PRAGMA busy_timeout = 25").run();
    if (readPragmaValue(opened, "PRAGMA busy_timeout", "timeout") !== 25) {
      throw new Error("busy_timeout policy verification failed");
    }

    opened.database.prepare("PRAGMA journal_mode = WAL").get();
    const journalMode = readPragmaValue(opened, "PRAGMA journal_mode", "journal_mode");
    if (journalMode !== "wal") {
      throw new Error("journal_mode policy verification failed");
    }

    opened.database.prepare("PRAGMA synchronous = FULL").run();
    if (readPragmaValue(opened, "PRAGMA synchronous", "synchronous") !== 2) {
      throw new Error("synchronous policy verification failed");
    }
  } catch (error) {
    if (error instanceof PrivateStateUnavailableError) {
      throw error;
    }
    throw new PrivateStateUnavailableError("configure generation connection policy", error);
  }
}
