import { Buffer, constants } from "node:buffer";
import { types } from "node:util";
import type { z } from "zod";
import {
  auditRecordSchema,
  conflictSchema,
  databaseGenerationMetadataSchema,
  experienceSchema,
  feedbackSchema,
  generatedProposalSchema,
  governanceActionSchema,
  incidentClusterSchema,
  influenceSchema,
  investigationSchema,
  lessonVersionSchema,
  outcomeSchema,
  policySnapshotSchema,
  producerPacketSchema,
  recoveryJournalSchema,
  selectionAuditSchema,
  sessionRunSchema,
  validationSchema,
} from "./schemas.js";

/** Identifies the immutable restricted canonical JSON profile. */
export const HLS_CANONICAL_JSON_VERSION = "hls-canonical-json-v1" as const;

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_UNITS = 262_144;
const MAX_MEMBERS = 4_096;

/* Capture every intrinsic used on untrusted or detached values before application code runs. */
const isProxy = types.isProxy;
const reflectApply = Reflect.apply;
const reflectOwnKeys = Reflect.ownKeys;
const objectHasOwn = Object.hasOwn;
const objectGetPrototypeOf = Object.getPrototypeOf;
const objectGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const objectCreate = Object.create;
const objectKeys = Object.keys;
const objectDefineProperty = Object.defineProperty;
const objectPrototype = Object.prototype;
const arrayPrototype = Array.prototype;
const arrayIsArray = Array.isArray;
const SafeArray = Array;
const arraySort = Array.prototype.sort;
const SafeWeakSet = WeakSet;
const weakSetHas = WeakSet.prototype.has;
const weakSetAdd = WeakSet.prototype.add;
const numberIsSafeInteger = Number.isSafeInteger;
const objectIs = Object.is;
const mathMin = Math.min;
const SafeString = String;
const stringIsWellFormed = String.prototype.isWellFormed;
const stringCharCodeAt = String.prototype.charCodeAt;
const stringSlice = String.prototype.slice;
const stringPadStart = String.prototype.padStart;
const numberToString = Number.prototype.toString;
const bufferByteLength = Buffer.byteLength;
const bufferAllocUnsafe = Buffer.allocUnsafe;
const bufferWrite = Buffer.prototype.write;
const bufferEquals = Buffer.prototype.equals;
const SafeUint8Array = Uint8Array;
const uint8ArrayPrototype = SafeUint8Array.prototype;
const SafeArrayBuffer = ArrayBuffer;
const arrayBufferPrototype = SafeArrayBuffer.prototype;
const jsonParse = JSON.parse;
const SafeTextDecoder = TextDecoder;
const textDecoderDecode = TextDecoder.prototype.decode;
const maxBufferLength = constants.MAX_LENGTH;
const typedArrayPrototype = reflectApply(objectGetPrototypeOf, Object, [uint8ArrayPrototype]);
const typedArrayBufferGetter = reflectApply(objectGetOwnPropertyDescriptor, Object, [
  typedArrayPrototype,
  "buffer",
])?.get;
const typedArrayByteLengthGetter = reflectApply(objectGetOwnPropertyDescriptor, Object, [
  typedArrayPrototype,
  "byteLength",
])?.get;
const typedArrayByteOffsetGetter = reflectApply(objectGetOwnPropertyDescriptor, Object, [
  typedArrayPrototype,
  "byteOffset",
])?.get;
const arrayBufferByteLengthGetter = reflectApply(objectGetOwnPropertyDescriptor, Object, [
  arrayBufferPrototype,
  "byteLength",
])?.get;
const canonicalErrorBrand = new SafeWeakSet<object>();
const typedArrayIntrinsicNames = ["buffer", "byteLength", "byteOffset", "length"] as const;

/** Captures one schema's exposed parser while leaving Zod internals as a trusted boundary. */
function schemaEntry(schema: z.ZodType): {
  readonly schema: z.ZodType;
  readonly safeParse: (value: unknown) => unknown;
} {
  return { schema, safeParse: schema.safeParse };
}

const schemas = {
  experience: schemaEntry(experienceSchema),
  feedback: schemaEntry(feedbackSchema),
  "incident-cluster": schemaEntry(incidentClusterSchema),
  "selection-audit": schemaEntry(selectionAuditSchema),
  investigation: schemaEntry(investigationSchema),
  validation: schemaEntry(validationSchema),
  "lesson-version": schemaEntry(lessonVersionSchema),
  conflict: schemaEntry(conflictSchema),
  "governance-action": schemaEntry(governanceActionSchema),
  "policy-snapshot": schemaEntry(policySnapshotSchema),
  influence: schemaEntry(influenceSchema),
  outcome: schemaEntry(outcomeSchema),
  "generated-proposal": schemaEntry(generatedProposalSchema),
  "producer-packet": schemaEntry(producerPacketSchema),
  "database-generation-metadata": schemaEntry(databaseGenerationMetadataSchema),
  "session-run": schemaEntry(sessionRunSchema),
  "recovery-journal": schemaEntry(recoveryJournalSchema),
  "audit-record": schemaEntry(auditRecordSchema),
} as const;

/** Names a registered, schema-bound record payload. */
export type RecordKind = keyof typeof schemas;

/** Enumerates stable public canonical JSON failure categories. */
type CanonicalJsonErrorCode =
  | "invalid-record-kind"
  | "invalid-record"
  | "invalid-json-value"
  | "resource-limit"
  | "non-canonical-bytes";

/** Reports a non-authoritative payload validation or canonicalization failure. */
export class CanonicalJsonError extends TypeError {
  /** Creates a stable, content-free canonical JSON error. */
  public constructor(code: CanonicalJsonErrorCode, options?: ErrorOptions) {
    super(`canonical JSON ${code}`, options);
    reflectApply(objectDefineProperty, Object, [
      this,
      "code",
      { configurable: true, enumerable: true, value: code, writable: true },
    ]);
    reflectApply(objectDefineProperty, Object, [
      this,
      "name",
      { configurable: true, enumerable: true, value: "CanonicalJsonError", writable: true },
    ]);
    reflectApply(weakSetAdd, canonicalErrorBrand, [this]);
  }

  /** Exposes the stable public failure code with the original property descriptor. */
  public declare readonly code: CanonicalJsonErrorCode;
}

/** Tracks global structural limits and aliases during one detached snapshot. */
interface SnapshotState {
  readonly seen: WeakSet<object>;
  units: number;
}

/** Throws a stable typed failure without exposing caller-controlled data. */
function fail(code: CanonicalJsonErrorCode): never {
  throw new CanonicalJsonError(code);
}

/** Returns whether an error was constructed by this module's captured error constructor path. */
function isCanonicalJsonError(error: unknown): error is CanonicalJsonError {
  return (
    typeof error === "object" &&
    error !== null &&
    reflectApply(weakSetHas, canonicalErrorBrand, [error])
  );
}

/** Validates a runtime record kind without reflecting or echoing caller data. */
function getSchema(kind: unknown): (typeof schemas)[RecordKind] {
  if (typeof kind !== "string" || !reflectApply(objectHasOwn, Object, [schemas, kind])) {
    return fail("invalid-record-kind");
  }
  return schemas[kind as RecordKind];
}

/** Counts one bounded structural unit before recursively processing it. */
function consumeUnit(state: SnapshotState): void {
  state.units += 1;
  if (state.units > MAX_UNITS) fail("resource-limit");
}

/** Returns whether a string contains only Unicode scalar values. */
function isWellFormed(value: string): boolean {
  return reflectApply(stringIsWellFormed, value, []);
}

/** Converts a value using the import-time String intrinsic. */
function stringify(value: unknown): string {
  return reflectApply(SafeString, undefined, [value]);
}

/** Compares names by unsigned UTF-16 code units, as required by RFC 8785. */
function compareUtf16(left: string, right: string): number {
  const length = reflectApply(mathMin, Math, [left.length, right.length]);
  for (let index = 0; index < length; index += 1) {
    const difference =
      reflectApply(stringCharCodeAt, left, [index]) -
      reflectApply(stringCharCodeAt, right, [index]);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

/** Identifies an own enumerable data descriptor without reading its property value. */
function hasEnumerableDataValue(
  descriptor: PropertyDescriptor | undefined,
): descriptor is PropertyDescriptor & { readonly value: unknown } {
  return descriptor !== undefined && descriptor.enumerable === true && "value" in descriptor;
}

/** Allocates a dense array whose indexes are own data properties despite inherited setters. */
function makeDenseArray(length: number): unknown[] {
  const array = new SafeArray(length) as unknown[];
  for (let index = 0; index < length; index += 1) {
    reflectApply(objectDefineProperty, Object, [
      array,
      stringify(index),
      { configurable: true, enumerable: true, value: undefined, writable: true },
    ]);
  }
  return array;
}

/** Assigns an own dense-array data property without consulting inherited setters. */
function setDenseArrayValue(array: unknown[], index: number, value: unknown): void {
  reflectApply(objectDefineProperty, Object, [
    array,
    stringify(index),
    { configurable: true, enumerable: true, value, writable: true },
  ]);
}

/** Copies one JSON-profile value without invoking caller getters or proxy traps. */
function snapshotValue(value: unknown, state: SnapshotState, depth: number): unknown {
  const kind = typeof value;
  if (kind === "object" && value !== null && reflectApply(isProxy, types, [value])) {
    fail("invalid-json-value");
  }
  consumeUnit(state);
  if (depth > MAX_DEPTH) fail("resource-limit");
  if (typeof value === "string") {
    if (!isWellFormed(value)) fail("invalid-json-value");
    return value;
  }
  if (typeof value === "number") {
    if (
      !reflectApply(numberIsSafeInteger, Number, [value]) ||
      reflectApply(objectIs, Object, [value, -0])
    ) {
      fail("invalid-json-value");
    }
    return value;
  }
  if (typeof value === "boolean" || value === null) return value;
  if (kind !== "object") fail("invalid-json-value");
  const objectValue = value as object;
  if (reflectApply(weakSetHas, state.seen, [objectValue])) fail("invalid-json-value");
  reflectApply(weakSetAdd, state.seen, [objectValue]);

  if (reflectApply(arrayIsArray, Array, [objectValue])) {
    if (reflectApply(objectGetPrototypeOf, Object, [objectValue]) !== arrayPrototype) {
      fail("invalid-json-value");
    }
    const lengthDescriptor = reflectApply(objectGetOwnPropertyDescriptor, Object, [
      objectValue,
      "length",
    ]);
    if (
      lengthDescriptor?.value === undefined ||
      !reflectApply(numberIsSafeInteger, Number, [lengthDescriptor.value])
    ) {
      fail("invalid-json-value");
    }
    const length = lengthDescriptor.value;
    if (length > MAX_MEMBERS) fail("resource-limit");
    const keys = reflectApply(reflectOwnKeys, Reflect, [objectValue]);
    if (keys.length !== length + 1) fail("invalid-json-value");
    const copied = makeDenseArray(length);
    for (let index = 0; index < length; index += 1) {
      const descriptor = reflectApply(objectGetOwnPropertyDescriptor, Object, [
        objectValue,
        stringify(index),
      ]);
      if (!hasEnumerableDataValue(descriptor)) fail("invalid-json-value");
      setDenseArrayValue(copied, index, snapshotValue(descriptor.value, state, depth + 1));
    }
    return copied;
  }

  if (reflectApply(objectGetPrototypeOf, Object, [objectValue]) !== objectPrototype) {
    fail("invalid-json-value");
  }
  const keys = reflectApply(reflectOwnKeys, Reflect, [objectValue]);
  if (keys.length > MAX_MEMBERS) fail("resource-limit");
  const copied = reflectApply(objectCreate, Object, [null]) as Record<string, unknown>;
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (typeof key !== "string" || !isWellFormed(key)) fail("invalid-json-value");
    consumeUnit(state);
    const descriptor = reflectApply(objectGetOwnPropertyDescriptor, Object, [objectValue, key]);
    if (!hasEnumerableDataValue(descriptor)) fail("invalid-json-value");
    reflectApply(objectDefineProperty, Object, [
      copied,
      key,
      {
        configurable: true,
        enumerable: true,
        value: snapshotValue(descriptor.value, state, depth + 1),
        writable: true,
      },
    ]);
  }
  return copied;
}

/** Builds a detached JSON-profile snapshot with fresh alias tracking. */
function snapshot(value: unknown): unknown {
  return snapshotValue(value, { seen: new SafeWeakSet<object>(), units: 0 }, 0);
}

/** Validates a detached value with a fixed schema while concealing schema diagnostics. */
function parseSchema(entry: (typeof schemas)[RecordKind], value: unknown): unknown {
  const result = reflectApply(entry.safeParse, entry.schema, [value]) as {
    readonly success: boolean;
    readonly data?: unknown;
  };
  if (!result.success) fail("invalid-record");
  return result.data;
}

/** Adds a checked byte count while preserving the canonical output limit. */
function addSize(total: number, addition: number): number {
  const next = total + addition;
  if (
    !reflectApply(numberIsSafeInteger, Number, [next]) ||
    next > MAX_BYTES ||
    next > maxBufferLength
  ) {
    fail("resource-limit");
  }
  return next;
}

/** Measures a well-formed string's canonical JSON representation. */
function stringSize(value: string): number {
  let size = 2;
  for (let index = 0; index < value.length; index += 1) {
    const code = reflectApply(stringCharCodeAt, value, [index]);
    if (
      code === 0x22 ||
      code === 0x5c ||
      code === 8 ||
      code === 9 ||
      code === 10 ||
      code === 12 ||
      code === 13
    ) {
      size = addSize(size, 2);
    } else if (code <= 0x1f) {
      size = addSize(size, 6);
    } else if (code >= 0xd800 && code <= 0xdbff) {
      size = addSize(
        size,
        reflectApply(bufferByteLength, Buffer, [
          reflectApply(stringSlice, value, [index, index + 2]),
          "utf8",
        ]),
      );
      index += 1;
    } else {
      size = addSize(size, reflectApply(bufferByteLength, Buffer, [value[index] ?? "", "utf8"]));
    }
  }
  return size;
}

/** Sorts detached object names through the import-time Array sort intrinsic. */
function sortedKeys(value: Record<string, unknown>): string[] {
  const keys = reflectApply(objectKeys, Object, [value]);
  return reflectApply(arraySort, keys, [compareUtf16]);
}

/** Measures a detached JSON-profile value's exact canonical byte count. */
function valueSize(value: unknown): number {
  if (value === null) return 4;
  if (typeof value === "boolean") return value ? 4 : 5;
  if (typeof value === "number") return stringify(value).length;
  if (typeof value === "string") return stringSize(value);
  if (reflectApply(arrayIsArray, Array, [value])) {
    const array = value as unknown[];
    let size = 2;
    for (let index = 0; index < array.length; index += 1) {
      if (index > 0) size = addSize(size, 1);
      size = addSize(size, valueSize(array[index]));
    }
    return size;
  }
  const object = value as Record<string, unknown>;
  const keys = sortedKeys(object);
  let size = 2;
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (key === undefined) fail("invalid-json-value");
    if (index > 0) size = addSize(size, 1);
    size = addSize(size, stringSize(key));
    size = addSize(size, 1);
    size = addSize(size, valueSize(object[key]));
  }
  return size;
}

/** Writes ASCII punctuation or escape bytes into a preallocated output buffer. */
function writeAscii(output: Buffer, offset: number, text: string): number {
  reflectApply(bufferWrite, output, [text, offset, "ascii"]);
  return offset + text.length;
}

/** Writes one well-formed string in exact canonical JSON form. */
function writeString(output: Buffer, offset: number, value: string): number {
  offset = writeAscii(output, offset, '"');
  for (let index = 0; index < value.length; index += 1) {
    const code = reflectApply(stringCharCodeAt, value, [index]);
    if (code === 0x22) offset = writeAscii(output, offset, '\\"');
    else if (code === 0x5c) offset = writeAscii(output, offset, "\\\\");
    else if (code === 8) offset = writeAscii(output, offset, "\\b");
    else if (code === 9) offset = writeAscii(output, offset, "\\t");
    else if (code === 10) offset = writeAscii(output, offset, "\\n");
    else if (code === 12) offset = writeAscii(output, offset, "\\f");
    else if (code === 13) offset = writeAscii(output, offset, "\\r");
    else if (code <= 0x1f) {
      const hexadecimal = reflectApply(numberToString, code, [16]);
      offset = writeAscii(
        output,
        offset,
        `\\u00${reflectApply(stringPadStart, hexadecimal, [2, "0"])}`,
      );
    } else {
      let character = value[index] ?? "";
      if (code >= 0xd800 && code <= 0xdbff) {
        character = reflectApply(stringSlice, value, [index, index + 2]);
        index += 1;
      }
      offset += reflectApply(bufferWrite, output, [character, offset, "utf8"]) as number;
    }
  }
  return writeAscii(output, offset, '"');
}

/** Writes a detached JSON-profile value into its exact preallocated byte range. */
function writeValue(output: Buffer, offset: number, value: unknown): number {
  if (value === null) return writeAscii(output, offset, "null");
  if (typeof value === "boolean") return writeAscii(output, offset, value ? "true" : "false");
  if (typeof value === "number") return writeAscii(output, offset, stringify(value));
  if (typeof value === "string") return writeString(output, offset, value);
  if (reflectApply(arrayIsArray, Array, [value])) {
    const array = value as unknown[];
    offset = writeAscii(output, offset, "[");
    for (let index = 0; index < array.length; index += 1) {
      if (index > 0) offset = writeAscii(output, offset, ",");
      offset = writeValue(output, offset, array[index]);
    }
    return writeAscii(output, offset, "]");
  }
  const object = value as Record<string, unknown>;
  const keys = sortedKeys(object);
  offset = writeAscii(output, offset, "{");
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (key === undefined) fail("invalid-json-value");
    if (index > 0) offset = writeAscii(output, offset, ",");
    offset = writeString(output, offset, key);
    offset = writeAscii(output, offset, ":");
    offset = writeValue(output, offset, object[key]);
  }
  return writeAscii(output, offset, "}");
}

/** Serializes a checked detached value with one exact output allocation. */
function encode(value: unknown): Buffer {
  const size = valueSize(value);
  const output = reflectApply(bufferAllocUnsafe, Buffer, [size]);
  if (writeValue(output, 0, value) !== size) fail("invalid-json-value");
  return output;
}

/** Converts an unexpected internal exception to a stable canonical failure. */
function mapUnexpected(error: unknown): never {
  if (isCanonicalJsonError(error)) throw error;
  throw new CanonicalJsonError("invalid-record");
}

/** Canonicalizes one schema-authorized payload into a fresh, mutable non-authoritative buffer. */
export function canonicalizeRecordPayload(recordKind: RecordKind, value: unknown): Buffer {
  try {
    const entry = getSchema(recordKind);
    const parsed = parseSchema(entry, snapshot(value));
    return encode(snapshot(parsed));
  } catch (error) {
    return mapUnexpected(error);
  }
}

/** Returns whether captured typed-array and ArrayBuffer getters are available in the trusted runtime. */
function hasTypedArrayIntrinsics(): boolean {
  return (
    typedArrayBufferGetter !== undefined &&
    typedArrayByteLengthGetter !== undefined &&
    typedArrayByteOffsetGetter !== undefined &&
    arrayBufferByteLengthGetter !== undefined
  );
}

/** Rejects typed-array intrinsic property shadows without reading caller-controlled values. */
function rejectTypedArrayShadows(view: object): void {
  for (let index = 0; index < typedArrayIntrinsicNames.length; index += 1) {
    const name = typedArrayIntrinsicNames[index];
    if (reflectApply(objectGetOwnPropertyDescriptor, Object, [view, name]) !== undefined) {
      fail("invalid-record");
    }
  }
}

/** Copies and validates an exact non-subclass Uint8Array trusted-byte candidate. */
function copyTrustedBytes(bytes: unknown): { readonly bytes: Buffer; readonly length: number } {
  if (typeof bytes !== "object" || bytes === null || reflectApply(isProxy, types, [bytes])) {
    fail("invalid-record");
  }
  try {
    if (
      reflectApply(objectGetPrototypeOf, Object, [bytes]) !== uint8ArrayPrototype ||
      !hasTypedArrayIntrinsics() ||
      typedArrayBufferGetter === undefined ||
      typedArrayByteLengthGetter === undefined ||
      typedArrayByteOffsetGetter === undefined ||
      arrayBufferByteLengthGetter === undefined
    ) {
      fail("invalid-record");
    }
    const view = bytes as Uint8Array;
    rejectTypedArrayShadows(view);
    const buffer = reflectApply(typedArrayBufferGetter, view, []) as ArrayBuffer;
    const byteLength = reflectApply(typedArrayByteLengthGetter, view, []) as number;
    const byteOffset = reflectApply(typedArrayByteOffsetGetter, view, []) as number;
    const backingLength = reflectApply(arrayBufferByteLengthGetter, buffer, []) as number;
    if (
      !reflectApply(numberIsSafeInteger, Number, [byteLength]) ||
      !reflectApply(numberIsSafeInteger, Number, [byteOffset]) ||
      !reflectApply(numberIsSafeInteger, Number, [backingLength]) ||
      byteLength < 0 ||
      byteOffset < 0 ||
      backingLength < 0 ||
      byteOffset + byteLength > backingLength
    ) {
      fail("invalid-record");
    }
    if (byteLength > MAX_BYTES) fail("resource-limit");
    // The captured constructor rejects a detached backing buffer without consulting species.
    const attachmentProbe = new SafeUint8Array(buffer, byteOffset, byteLength);
    void attachmentProbe;
    const copied = reflectApply(bufferAllocUnsafe, Buffer, [byteLength]);
    for (let index = 0; index < byteLength; index += 1) copied[index] = view[index] ?? 0;
    const afterBuffer = reflectApply(typedArrayBufferGetter, view, []) as ArrayBuffer;
    const afterLength = reflectApply(typedArrayByteLengthGetter, view, []) as number;
    const afterOffset = reflectApply(typedArrayByteOffsetGetter, view, []) as number;
    const afterBackingLength = reflectApply(arrayBufferByteLengthGetter, afterBuffer, []) as number;
    if (
      afterBuffer !== buffer ||
      afterLength !== byteLength ||
      afterOffset !== byteOffset ||
      afterBackingLength !== backingLength ||
      afterOffset + afterLength > afterBackingLength
    ) {
      fail("invalid-record");
    }
    return { bytes: copied, length: byteLength };
  } catch (error) {
    if (isCanonicalJsonError(error)) throw error;
    fail("invalid-record");
  }
}

/** Parses exact canonical trusted bytes and returns only the registered schema output. */
export function parseCanonicalRecordPayload(recordKind: RecordKind, bytes: Uint8Array): unknown {
  try {
    const entry = getSchema(recordKind);
    const copied = copyTrustedBytes(bytes);
    if (
      copied.length >= 3 &&
      copied.bytes[0] === 0xef &&
      copied.bytes[1] === 0xbb &&
      copied.bytes[2] === 0xbf
    ) {
      fail("non-canonical-bytes");
    }
    let raw: unknown;
    try {
      const decoder = new SafeTextDecoder("utf-8", { fatal: true, ignoreBOM: true });
      raw = reflectApply(jsonParse, JSON, [
        reflectApply(textDecoderDecode, decoder, [copied.bytes]),
      ]);
    } catch {
      fail("non-canonical-bytes");
    }
    const parsed = parseSchema(entry, snapshot(raw));
    const detached = snapshot(parsed);
    const canonical = encode(detached);
    if (!reflectApply(bufferEquals, canonical, [copied.bytes])) fail("non-canonical-bytes");
    return detached;
  } catch (error) {
    return mapUnexpected(error);
  }
}
