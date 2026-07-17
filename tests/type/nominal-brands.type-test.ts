import type { output } from "zod";
import type { experienceSchema } from "../../src/core/schemas.js";
import type { HlsId, OpaqueId, Sha256Hash, Timestamp } from "../../src/core/types.js";

type ParsedExperience = output<typeof experienceSchema>;

declare const parsedHlsId: ParsedExperience["id"];
declare const parsedOpaqueId: ParsedExperience["producerId"];
declare const parsedSha256Hash: ParsedExperience["hashes"][number]["hash"];
declare const parsedTimestamp: ParsedExperience["capturedAt"];

const hlsIdFromSchema: HlsId = parsedHlsId;
const opaqueIdFromSchema: OpaqueId = parsedOpaqueId;
const sha256HashFromSchema: Sha256Hash = parsedSha256Hash;
const timestampFromSchema: Timestamp = parsedTimestamp;

// @ts-expect-error An opaque external ID is not an HLS UUID domain ID.
const hlsIdFromOpaqueId: HlsId = parsedOpaqueId;
// @ts-expect-error A digest is not an HLS UUID domain ID.
const hlsIdFromSha256Hash: HlsId = parsedSha256Hash;
// @ts-expect-error A timestamp is not an HLS UUID domain ID.
const hlsIdFromTimestamp: HlsId = parsedTimestamp;

// @ts-expect-error An HLS UUID domain ID is not an opaque external ID.
const opaqueIdFromHlsId: OpaqueId = parsedHlsId;
// @ts-expect-error A digest is not an opaque external ID.
const opaqueIdFromSha256Hash: OpaqueId = parsedSha256Hash;
// @ts-expect-error A timestamp is not an opaque external ID.
const opaqueIdFromTimestamp: OpaqueId = parsedTimestamp;

// @ts-expect-error An HLS UUID domain ID is not a digest.
const sha256HashFromHlsId: Sha256Hash = parsedHlsId;
// @ts-expect-error An opaque external ID is not a digest.
const sha256HashFromOpaqueId: Sha256Hash = parsedOpaqueId;
// @ts-expect-error A timestamp is not a digest.
const sha256HashFromTimestamp: Sha256Hash = parsedTimestamp;

// @ts-expect-error An HLS UUID domain ID is not a timestamp.
const timestampFromHlsId: Timestamp = parsedHlsId;
// @ts-expect-error An opaque external ID is not a timestamp.
const timestampFromOpaqueId: Timestamp = parsedOpaqueId;
// @ts-expect-error A digest is not a timestamp.
const timestampFromSha256Hash: Timestamp = parsedSha256Hash;

void hlsIdFromSchema;
void opaqueIdFromSchema;
void sha256HashFromSchema;
void timestampFromSchema;
void hlsIdFromOpaqueId;
void hlsIdFromSha256Hash;
void hlsIdFromTimestamp;
void opaqueIdFromHlsId;
void opaqueIdFromSha256Hash;
void opaqueIdFromTimestamp;
void sha256HashFromHlsId;
void sha256HashFromOpaqueId;
void sha256HashFromTimestamp;
void timestampFromHlsId;
void timestampFromOpaqueId;
void timestampFromSha256Hash;
