import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { types } from "node:util";
import {
  HLS_CANONICAL_JSON_VERSION,
  canonicalizeRecordPayload,
  type RecordKind,
} from "../core/canonical-json.js";
import type { Sha256Hash } from "../core/types.js";
import { materializeFrame, type FramePlan } from "./internal/framing.js";

/** Defines the closed discriminated scalar grammar accepted in a projection field. */
export type ProjectionScalar =
  | { readonly type: "null" }
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "integer"; readonly value: number }
  | { readonly type: "boolean"; readonly value: boolean }
  | { readonly type: "blob"; readonly value: ArrayBuffer };
/** Defines one named scalar projection field. */
export interface ProjectionField {
  readonly name: string;
  readonly value: ProjectionScalar;
}
/** Defines a relation member containing named scalar fields. */
export interface ProjectionRelationMember {
  readonly fields: readonly ProjectionField[];
}
/** Defines one top-level projection entry. */
export type ProjectionEntry =
  | { readonly kind: "field"; readonly name: string; readonly value: ProjectionScalar }
  | {
      readonly kind: "relation-set";
      readonly name: string;
      readonly members: readonly ProjectionRelationMember[];
    };
/** Defines the caller-facing projection envelope grammar. */
export interface ProjectionEnvelope {
  readonly entries: readonly ProjectionEntry[];
}

type ProjectionEnvelopeErrorCode = "invalid-envelope" | "resource-limit";
const MAX_ENVELOPE = 16 * 1024 * 1024;
const MAX_BLOB = 1024 * 1024;
const MAX_TEXT = 4096;
const MAX_ENTRIES = 256;
const MAX_SETS = 64;
const MAX_MEMBERS_PER_SET = 4096;
const MAX_MEMBERS = 65_536;
const MAX_FIELDS_PER_MEMBER = 32;
const MAX_MEMBER_FIELDS = 131_072;
const MAX_LOGICAL = 128 * 1024 * 1024;
const reflectApply = Reflect.apply;
const getPrototypeOf = Object.getPrototypeOf;
const ownKeys = Reflect.ownKeys;
const getDescriptor = Object.getOwnPropertyDescriptor;
const objectPrototype = Object.prototype;
const arrayPrototype = Array.prototype;
const arrayBufferPrototype = ArrayBuffer.prototype;
const weakSetHas = WeakSet.prototype.has;
const weakSetAdd = WeakSet.prototype.add;
const numberIsSafeInteger = Number.isSafeInteger;
const numberIs = Object.is;
const mathFloor = Math.floor;
const mathMin = Math.min;
const stringIsWellFormed = String.prototype.isWellFormed;
const stringCharCodeAt = String.prototype.charCodeAt;
const arrayIndexOf = Array.prototype.indexOf;
const uint8Set = Uint8Array.prototype.set;
const bufferByteLength = Buffer.byteLength.bind(Buffer);
const bufferFrom = Buffer.from.bind(Buffer);
const bufferAllocUnsafe = Buffer.allocUnsafe.bind(Buffer);
const arrayBufferLength = Object.getOwnPropertyDescriptor(arrayBufferPrototype, "byteLength")?.get;
const uint8Array = Uint8Array;
const uint32Array = Uint32Array;
const uint8ArrayLength = Object.getOwnPropertyDescriptor(
  getPrototypeOf(Uint8Array.prototype),
  "byteLength",
)?.get;
const HEADER = bufferFrom("HLS-LF1\0", "ascii");
const DOMAIN_FIELD = bufferFrom("hls:projection-field:v1", "ascii");
const DOMAIN_MEMBER = bufferFrom("hls:projection-member:v1", "ascii");
const DOMAIN_SET = bufferFrom("hls:projection-relation-set:v1", "ascii");
const DOMAIN_ENVELOPE = bufferFrom("hls:projection-envelope:v1", "ascii");
const DOMAIN_CHECKSUM = bufferFrom("hls:record-checksum:v1", "ascii");
const isProxy = types.isProxy;
const arrayPush = Array.prototype.push;
const arraySort = Array.prototype.sort;
const safeWeakSet = WeakSet;
const defineProperty = Object.defineProperty;
const projectionEnvelopeErrorBrands = new safeWeakSet<object>();
const recordChecksumInternalErrorBrands = new safeWeakSet<object>();
const hashPrototype = Object.getPrototypeOf(createHash("sha256")) as {
  update(bytes: Uint8Array): unknown;
  digest(encoding: "hex"): string;
};
const hashUpdate = hashPrototype.update;
const hashDigest = hashPrototype.digest;

/** Reads a captured Uint8Array byte length without dynamic prototype dispatch. */
function bytesLength(value: Uint8Array): number {
  if (uint8ArrayLength === undefined) throw new RecordChecksumInternalError();
  return reflectApply(uint8ArrayLength, value, []) as number;
}
/** Appends one private implementation value without consulting mutable array methods. */
function appendPrivate<T>(target: T[], value: T): void {
  reflectApply(arrayPush, target, [value]);
}

/** Sorts private numeric references without consulting mutable array methods. */
function sortPrivate(target: number[], compare: (left: number, right: number) => number): void {
  reflectApply(arraySort, target, [compare]);
}

/** Reports a content-free caller projection failure. */
export class ProjectionEnvelopeError extends TypeError {
  public declare readonly code: ProjectionEnvelopeErrorCode;
  /** Creates a stable projection envelope failure. */
  public constructor(code: ProjectionEnvelopeErrorCode) {
    super(`projection envelope ${code}`);
    reflectApply(weakSetAdd, projectionEnvelopeErrorBrands, [this]);
    defineProperty(this, "code", {
      value: code,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    defineProperty(this, "name", {
      value: "ProjectionEnvelopeError",
      writable: false,
      enumerable: false,
      configurable: false,
    });
  }
}
/** Represents an unexpected trusted-runtime failure without caller data. */
class RecordChecksumInternalError extends Error {
  public declare readonly code: "internal-failure";
  /** Creates a stable internal checksum failure. */
  public constructor(code: "internal-failure" = "internal-failure") {
    super("record checksum internal-failure");
    reflectApply(weakSetAdd, recordChecksumInternalErrorBrands, [this]);
    defineProperty(this, "code", {
      value: code,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    defineProperty(this, "name", {
      value: "RecordChecksumInternalError",
      writable: false,
      enumerable: false,
      configurable: false,
    });
  }
}
interface State {
  readonly seen: WeakSet<object>;
  projectedEnvelopeBytes: number;
  copiedBytes: number;
  objects: number;
  arrays: number;
  slots: number;
  nodes: number;
  frameFields: number;
  sortIndexes: number;
  members: number;
  memberFields: number;
  sets: number;
}
/** Throws one stable caller-controlled envelope failure. */
function fail(code: ProjectionEnvelopeErrorCode): never {
  throw new ProjectionEnvelopeError(code);
}
/** Registers every grammar reference before inspecting it recursively. */
function register(value: unknown, state: State): object {
  if (
    typeof value !== "object" ||
    value === null ||
    isProxy(value) ||
    reflectApply(weakSetHas, state.seen, [value])
  )
    fail("invalid-envelope");
  reflectApply(weakSetAdd, state.seen, [value]);
  return value;
}
/** Validates an ASCII projection name without mutable regular-expression dispatch. */
function validName(value: string): boolean {
  if (value.length < 1 || value.length > 64) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = reflectApply(stringCharCodeAt, value, [index]) as number;
    if (
      !((code >= 97 && code <= 122) || (index > 0 && ((code >= 48 && code <= 57) || code === 95)))
    )
      return false;
  }
  return true;
}
/** Validates exact own keys without reading caller properties. */
function exactKeys(actual: readonly PropertyKey[], expected: readonly string[]): void {
  if (actual.length !== expected.length) fail("invalid-envelope");
  for (let index = 0; index < actual.length; index += 1) {
    const key = actual[index];
    if (typeof key !== "string" || reflectApply(arrayIndexOf, expected, [key]) < 0)
      fail("invalid-envelope");
  }
}
/** Reads an exact writable enumerable configurable own data property. */
function property(object: object, name: string): unknown {
  const descriptor = getDescriptor(object, name);
  if (
    descriptor === undefined ||
    !("value" in descriptor) ||
    descriptor.writable !== true ||
    descriptor.enumerable !== true ||
    descriptor.configurable !== true
  )
    fail("invalid-envelope");
  return descriptor.value;
}
/** Validates an exact ordinary object with no accessors or symbols. */
function objectShape(value: unknown, keys: readonly string[], state: State): object {
  const object = register(value, state);
  if (getPrototypeOf(object) !== objectPrototype) fail("invalid-envelope");
  exactKeys(ownKeys(object), keys);
  state.objects += 1;
  return object;
}
/** Validates a dense ordinary array and returns its descriptor-backed length. */
function arrayLength(value: unknown, state: State): number {
  const array = register(value, state);
  if (getPrototypeOf(array) !== arrayPrototype) fail("invalid-envelope");
  const descriptor = getDescriptor(array, "length");
  if (
    descriptor === undefined ||
    !("value" in descriptor) ||
    typeof descriptor.value !== "number" ||
    !numberIsSafeInteger(descriptor.value) ||
    descriptor.value < 0 ||
    descriptor.writable !== true ||
    descriptor.enumerable !== false ||
    descriptor.configurable !== false
  )
    fail("invalid-envelope");
  if (ownKeys(array).length !== descriptor.value + 1) fail("invalid-envelope");
  state.arrays += 1;
  state.slots += descriptor.value;
  return descriptor.value;
}
/** Reads a dense array element by descriptor without invoking indexed access. */
function arrayElement(array: object, index: number): unknown {
  const descriptor = getDescriptor(array, String(index));
  if (
    descriptor === undefined ||
    !("value" in descriptor) ||
    descriptor.writable !== true ||
    descriptor.enumerable !== true ||
    descriptor.configurable !== true
  )
    fail("invalid-envelope");
  return descriptor.value;
}
/** Stores owned leaf bytes in fixed chunks, never a composed grammar frame. */
class ByteArena {
  private readonly chunks: Buffer[] = [];
  private length = 0;
  /** Appends one byte and returns its arena offset. */
  public appendByte(value: number): number {
    const offset = this.length;
    this.ensure(1);
    const chunk = this.chunks[this.chunks.length - 1];
    if (chunk === undefined) throw new RecordChecksumInternalError();
    chunk[this.length % 4096] = value;
    this.length += 1;
    return offset;
  }
  /** Appends a UTF-8 string without creating a per-name Buffer wrapper. */
  public appendText(value: string): [number, number] {
    const bytes = bufferFrom(value, "utf8");
    return this.appendBytes(bytes);
  }
  /** Appends caller bytes into owned chunks. */
  public appendBytes(value: Uint8Array): [number, number] {
    const offset = this.length;
    const length = bytesLength(value);
    for (let index = 0; index < length; index += 1) this.appendByte(value[index] ?? 0);
    return [offset, length];
  }
  /** Writes an owned byte range into output. */
  public write(offset: number, length: number, output: Uint8Array, target: number): number {
    for (let index = 0; index < length; index += 1) {
      const chunk = this.chunks[mathFloor((offset + index) / 4096)];
      if (chunk === undefined) throw new RecordChecksumInternalError();
      output[target + index] = chunk[(offset + index) % 4096] ?? 0;
    }
    return target + length;
  }
  /** Compares two owned byte ranges lexicographically. */
  public compare(left: number, leftLength: number, right: number, rightLength: number): number {
    const length = mathMin(leftLength, rightLength);
    for (let index = 0; index < length; index += 1) {
      const a = this.byte(left + index);
      const b = this.byte(right + index);
      if (a !== b) return a - b;
    }
    return leftLength - rightLength;
  }
  /** Returns one owned byte. */
  private byte(offset: number): number {
    const chunk = this.chunks[mathFloor(offset / 4096)];
    if (chunk === undefined) throw new RecordChecksumInternalError();
    return chunk[offset % 4096] ?? 0;
  }
  /** Allocates another bounded owned leaf chunk when needed. */
  private ensure(amount: number): void {
    while (this.length + amount > this.chunks.length * 4096)
      appendPrivate(this.chunks, bufferAllocUnsafe(4096));
  }
}
/** Stores numeric metadata in bounded typed chunks without geometric reallocation. */
class U32Table {
  private readonly chunks: Uint32Array[] = [];
  public count = 0;
  /** Appends one nonnegative metadata integer. */
  public push(value: number): number {
    if (!numberIsSafeInteger(value) || value < 0 || value > 0xffff_ffff)
      throw new RecordChecksumInternalError();
    const index = this.count;
    const chunkIndex = mathFloor(index / 1024);
    if (this.chunks[chunkIndex] === undefined) appendPrivate(this.chunks, new uint32Array(1024));
    const chunk = this.chunks[chunkIndex];
    if (chunk === undefined) throw new RecordChecksumInternalError();
    chunk[index % 1024] = value;
    this.count += 1;
    return index;
  }
  /** Reads one numeric metadata value. */
  public get(index: number): number {
    const chunk = this.chunks[mathFloor(index / 1024)];
    const value = chunk?.[index % 1024];
    if (value === undefined) throw new RecordChecksumInternalError();
    return value;
  }
}
/** Calculates an HLS-LF1 frame size from its domain and child sizes. */
function frameSize(domain: Uint8Array, fields: readonly number[]): number {
  let size = 20 + bytesLength(domain);
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (field === undefined) throw new RecordChecksumInternalError();
    size += 8 + field;
  }
  return size;
}
/** Writes an HLS-LF1 header and domain. */
function writeFrameStart(
  output: Uint8Array,
  offset: number,
  domain: Uint8Array,
  count: number,
): number {
  reflectApply(uint8Set, output, [HEADER, offset]);
  offset += 8;
  output[offset] = mathFloor((count + 1) / 0x1_0000_00) & 255;
  output[offset + 1] = mathFloor((count + 1) / 0x1_0000) & 255;
  output[offset + 2] = mathFloor((count + 1) / 0x100) & 255;
  output[offset + 3] = (count + 1) & 255;
  offset += 4;
  const domainLength = bytesLength(domain);
  offset = writeLength(output, offset, domainLength);
  reflectApply(uint8Set, output, [domain, offset]);
  return offset + domainLength;
}
/** Writes a counted child length. */
function writeLength(output: Uint8Array, offset: number, length: number): number {
  const high = mathFloor(length / 0x1_0000_0000);
  const low = length - high * 0x1_0000_0000;
  output[offset] = mathFloor(high / 0x1_0000_00) & 255;
  output[offset + 1] = mathFloor(high / 0x1_0000) & 255;
  output[offset + 2] = mathFloor(high / 0x100) & 255;
  output[offset + 3] = high & 255;
  output[offset + 4] = mathFloor(low / 0x1_0000_00) & 255;
  output[offset + 5] = mathFloor(low / 0x1_0000) & 255;
  output[offset + 6] = mathFloor(low / 0x100) & 255;
  output[offset + 7] = low & 255;
  return offset + 8;
}
/** Builds compact projection metadata and writes its sole composed envelope. */
class PackedProjection {
  private readonly arena = new ByteArena();
  private readonly fieldNameOffset = new U32Table();
  private readonly fieldNameLength = new U32Table();
  private readonly fieldTag = new U32Table();
  private readonly fieldRawOffset = new U32Table();
  private readonly fieldRawLength = new U32Table();
  private readonly fieldSize = new U32Table();
  private readonly fieldOrder = new U32Table();
  private readonly memberFirst = new U32Table();
  private readonly memberCount = new U32Table();
  private readonly memberSize = new U32Table();
  private readonly memberOrder = new U32Table();
  private readonly setNameOffset = new U32Table();
  private readonly setNameLength = new U32Table();
  private readonly setFirst = new U32Table();
  private readonly setCount = new U32Table();
  private readonly setSize = new U32Table();
  private readonly topKind = new U32Table();
  private readonly topRef = new U32Table();
  private readonly topNameOffset = new U32Table();
  private readonly topNameLength = new U32Table();
  private readonly topOrder = new U32Table();
  /** Creates a compact projection builder. */
  public constructor(private readonly state: State) {}
  /** Reserves unavoidable final-envelope bytes before copying any caller leaf bytes. */
  private reserveProjected(delta: number): void {
    if (
      !numberIsSafeInteger(delta) ||
      delta < 0 ||
      !numberIsSafeInteger(this.state.projectedEnvelopeBytes + delta) ||
      this.state.projectedEnvelopeBytes + delta > MAX_ENVELOPE
    )
      fail("resource-limit");
    this.state.projectedEnvelopeBytes += delta;
  }
  /** Appends one signed safe integer as eight two's-complement big-endian bytes. */
  private appendInteger(value: number): number {
    const bytes = [0, 0, 0, 0, 0, 0, 0, 0];
    let magnitude = value < 0 ? -value : value;
    for (let index = 7; index >= 0; index -= 1) {
      bytes[index] = magnitude % 256;
      magnitude = mathFloor(magnitude / 256);
    }
    if (value < 0) {
      let carry = 1;
      for (let index = 7; index >= 0; index -= 1) {
        const next = 255 - (bytes[index] ?? 0) + carry;
        bytes[index] = next & 255;
        carry = next > 255 ? 1 : 0;
      }
    }
    const first = bytes[0];
    if (first === undefined) throw new RecordChecksumInternalError();
    const offset = this.arena.appendByte(first);
    for (let index = 1; index < 8; index += 1) this.arena.appendByte(bytes[index] ?? 0);
    return offset;
  }
  /** Validates a scalar and returns its tag, raw length, and uncopied source. */
  private inspectScalar(value: unknown): [number, number, unknown] {
    if (typeof value !== "object" || value === null || isProxy(value)) fail("invalid-envelope");
    const typeDescriptor = getDescriptor(value, "type");
    if (
      typeDescriptor === undefined ||
      !("value" in typeDescriptor) ||
      typeof typeDescriptor.value !== "string"
    )
      fail("invalid-envelope");
    const type = typeDescriptor.value;
    if (type === "null") {
      objectShape(value, ["type"], this.state);
      return [0, 0, undefined];
    }
    const object = objectShape(value, ["type", "value"], this.state);
    const scalar = property(object, "value");
    if (type === "text" && typeof scalar === "string") {
      if (!reflectApply(stringIsWellFormed, scalar, [])) fail("invalid-envelope");
      const length = bufferByteLength(scalar, "utf8");
      if (length > MAX_TEXT) fail("resource-limit");
      return [1, length, scalar];
    }
    if (type === "integer" && typeof scalar === "number") {
      if (!numberIsSafeInteger(scalar) || numberIs(scalar, -0)) fail("invalid-envelope");
      return [2, 8, scalar];
    }
    if (type === "boolean" && typeof scalar === "boolean") return [3, 1, scalar];
    if (type === "blob") {
      const buffer = register(scalar, this.state);
      if (
        getPrototypeOf(buffer) !== arrayBufferPrototype ||
        ownKeys(buffer).length !== 0 ||
        arrayBufferLength === undefined
      )
        fail("invalid-envelope");
      this.state.objects += 1;
      let length: number;
      try {
        length = reflectApply(arrayBufferLength, buffer, []) as number;
      } catch {
        fail("invalid-envelope");
      }
      if (!numberIsSafeInteger(length) || length < 0) fail("invalid-envelope");
      if (length > MAX_BLOB) fail("resource-limit");
      return [4, length, buffer];
    }
    fail("invalid-envelope");
  }
  /** Copies a previously validated scalar after its final envelope bytes are reserved. */
  private copyScalar(tag: number, rawLength: number, source: unknown): number {
    if (tag === 0) return 0;
    if (tag === 1) return this.arena.appendText(source as string)[0];
    if (tag === 2) return this.appendInteger(source as number);
    if (tag === 3) return this.arena.appendByte(source === true ? 1 : 0);
    try {
      const lengthGetter = arrayBufferLength;
      if (lengthGetter === undefined) throw new RecordChecksumInternalError();
      const buffer = source as ArrayBuffer;
      const result = this.arena.appendBytes(new uint8Array(buffer));
      if (result[1] !== rawLength || reflectApply(lengthGetter, buffer, []) !== rawLength)
        fail("invalid-envelope");
      return result[0];
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        reflectApply(weakSetHas, projectionEnvelopeErrorBrands, [error])
      )
        throw error;
      fail("invalid-envelope");
    }
  }
  /** Appends one named field metadata record. */
  private appendField(value: unknown, topLevel = false): number {
    const object = objectShape(
      value,
      topLevel ? ["kind", "name", "value"] : ["name", "value"],
      this.state,
    );
    if (topLevel && property(object, "kind") !== "field") fail("invalid-envelope");
    const name = property(object, "name");
    if (typeof name !== "string" || !validName(name)) fail("invalid-envelope");
    const nameLength = bufferByteLength(name, "utf8");
    const [tag, rawLength, source] = this.inspectScalar(property(object, "value"));
    const size = frameSize(DOMAIN_FIELD, [nameLength, 1, rawLength]);
    this.reserveProjected(8 + size);
    const [nameOffset] = this.arena.appendText(name);
    const rawOffset = this.copyScalar(tag, rawLength, source);
    this.state.copiedBytes += nameLength + rawLength;
    const index = this.fieldSize.count;
    this.fieldNameOffset.push(nameOffset);
    this.fieldNameLength.push(nameLength);
    this.fieldTag.push(tag);
    this.fieldRawOffset.push(rawOffset);
    this.fieldRawLength.push(rawLength);
    this.fieldSize.push(size);
    this.state.nodes += 1;
    this.state.frameFields += 3;
    return index;
  }
  /** Appends one sorted relation member metadata record. */
  private appendMember(value: unknown): number {
    const object = objectShape(value, ["fields"], this.state);
    const fieldsValue = property(object, "fields");
    const length = arrayLength(fieldsValue, this.state);
    if (length > MAX_FIELDS_PER_MEMBER) fail("resource-limit");
    this.state.memberFields += length;
    if (this.state.memberFields > MAX_MEMBER_FIELDS) fail("resource-limit");
    this.reserveProjected(8 + 20 + bytesLength(DOMAIN_MEMBER));
    const fields: number[] = [];
    for (let index = 0; index < length; index += 1)
      appendPrivate(fields, this.appendField(arrayElement(fieldsValue as object, index)));
    sortPrivate(fields, (left, right) => this.compareFieldNames(left, right));
    for (let index = 1; index < fields.length; index += 1)
      if (this.compareFieldNames(fields[index - 1] ?? 0, fields[index] ?? 0) === 0)
        fail("invalid-envelope");
    const first = this.fieldOrder.count;
    let size = 20 + bytesLength(DOMAIN_MEMBER);
    for (let position = 0; position < fields.length; position += 1) {
      const field = fields[position];
      if (field === undefined) throw new RecordChecksumInternalError();
      this.fieldOrder.push(field);
      size += 8 + this.fieldSize.get(field);
    }
    const index = this.memberSize.count;
    this.memberFirst.push(first);
    this.memberCount.push(length);
    this.memberSize.push(size);
    this.state.sortIndexes += length;
    this.state.nodes += 1;
    this.state.frameFields += length;
    return index;
  }
  /** Appends one sorted relation-set metadata record. */
  private appendRelation(value: unknown): number {
    const object = objectShape(value, ["kind", "name", "members"], this.state);
    if (property(object, "kind") !== "relation-set") fail("invalid-envelope");
    const name = property(object, "name");
    if (typeof name !== "string" || !validName(name)) fail("invalid-envelope");
    const membersValue = property(object, "members");
    const length = arrayLength(membersValue, this.state);
    if (length > MAX_MEMBERS_PER_SET) fail("resource-limit");
    this.state.sets += 1;
    this.state.members += length;
    if (this.state.sets > MAX_SETS || this.state.members > MAX_MEMBERS) fail("resource-limit");
    const nameLength = bufferByteLength(name, "utf8");
    this.reserveProjected(8 + 20 + bytesLength(DOMAIN_SET) + 8 + nameLength);
    const [nameOffset] = this.arena.appendText(name);
    this.state.copiedBytes += nameLength;
    const members: number[] = [];
    for (let index = 0; index < length; index += 1)
      appendPrivate(members, this.appendMember(arrayElement(membersValue as object, index)));
    sortPrivate(members, (left, right) => this.compareMembers(left, right));
    for (let index = 1; index < members.length; index += 1)
      if (this.compareMembers(members[index - 1] ?? 0, members[index] ?? 0) === 0)
        fail("invalid-envelope");
    const first = this.memberOrder.count;
    let size = frameSize(DOMAIN_SET, [nameLength]);
    for (let position = 0; position < members.length; position += 1) {
      const member = members[position];
      if (member === undefined) throw new RecordChecksumInternalError();
      this.memberOrder.push(member);
      size += 8 + this.memberSize.get(member);
    }
    const index = this.setSize.count;
    this.setNameOffset.push(nameOffset);
    this.setNameLength.push(nameLength);
    this.setFirst.push(first);
    this.setCount.push(length);
    this.setSize.push(size);
    this.state.sortIndexes += length;
    this.state.nodes += 1;
    this.state.frameFields += length + 1;
    return index;
  }
  /** Appends one top-level entry. */
  public appendEntry(value: unknown): void {
    if (typeof value !== "object" || value === null || isProxy(value)) fail("invalid-envelope");
    const kind = getDescriptor(value, "kind");
    if (kind === undefined || !("value" in kind)) fail("invalid-envelope");
    let reference: number;
    let entryKind: number;
    if (kind.value === "field") {
      reference = this.appendField(value, true);
      entryKind = 0;
    } else if (kind.value === "relation-set") {
      reference = this.appendRelation(value);
      entryKind = 1;
    } else fail("invalid-envelope");
    const nameOffset =
      entryKind === 0 ? this.fieldNameOffset.get(reference) : this.setNameOffset.get(reference);
    const nameLength =
      entryKind === 0 ? this.fieldNameLength.get(reference) : this.setNameLength.get(reference);
    this.topKind.push(entryKind);
    this.topRef.push(reference);
    this.topNameOffset.push(nameOffset);
    this.topNameLength.push(nameLength);
  }
  /** Finalizes top-level ordering and returns the packed envelope plan. */
  public plan(): FramePlan {
    const entries: number[] = [];
    for (let index = 0; index < this.topRef.count; index += 1) appendPrivate(entries, index);
    sortPrivate(entries, (left, right) =>
      this.arena.compare(
        this.topNameOffset.get(left),
        this.topNameLength.get(left),
        this.topNameOffset.get(right),
        this.topNameLength.get(right),
      ),
    );
    for (let index = 1; index < entries.length; index += 1)
      if (
        this.arena.compare(
          this.topNameOffset.get(entries[index - 1] ?? 0),
          this.topNameLength.get(entries[index - 1] ?? 0),
          this.topNameOffset.get(entries[index] ?? 0),
          this.topNameLength.get(entries[index] ?? 0),
        ) === 0
      )
        fail("invalid-envelope");
    let size = 20 + bytesLength(DOMAIN_ENVELOPE);
    for (let position = 0; position < entries.length; position += 1) {
      const entry = entries[position];
      if (entry === undefined) throw new RecordChecksumInternalError();
      this.topOrder.push(entry);
      size += 8 + this.topSize(entry);
    }
    this.state.sortIndexes += entries.length;
    this.state.nodes += 1;
    this.state.frameFields += entries.length;
    if (size !== this.state.projectedEnvelopeBytes) throw new RecordChecksumInternalError();
    return {
      totalSize: size,
      writeInto: (output, offset) => this.writeEnvelope(output, offset),
      compareTo: () => {
        throw new RecordChecksumInternalError();
      },
      updateHash: () => {
        throw new RecordChecksumInternalError();
      },
      forEachChunk: () => {
        throw new RecordChecksumInternalError();
      },
    };
  }
  /** Compares field names by owned UTF-8 ASCII bytes. */
  private compareFieldNames(left: number, right: number): number {
    return this.arena.compare(
      this.fieldNameOffset.get(left),
      this.fieldNameLength.get(left),
      this.fieldNameOffset.get(right),
      this.fieldNameLength.get(right),
    );
  }
  /** Compares complete virtual member bytes without materializing frames or chunk lists. */
  private compareMembers(left: number, right: number): number {
    const leftCount = this.memberCount.get(left);
    const rightCount = this.memberCount.get(right);
    if (leftCount !== rightCount) return leftCount - rightCount;
    const firstLeft = this.memberFirst.get(left);
    const firstRight = this.memberFirst.get(right);
    for (let index = 0; index < leftCount; index += 1) {
      const leftField = this.fieldOrder.get(firstLeft + index);
      const rightField = this.fieldOrder.get(firstRight + index);
      const sizeDifference = this.fieldSize.get(leftField) - this.fieldSize.get(rightField);
      if (sizeDifference !== 0) return sizeDifference;
      const result = this.compareFields(leftField, rightField);
      if (result !== 0) return result;
    }
    return 0;
  }
  /** Compares equal-sized field frames after their common fixed prefix. */
  private compareFields(left: number, right: number): number {
    const nameLength = this.fieldNameLength.get(left) - this.fieldNameLength.get(right);
    if (nameLength !== 0) return nameLength;
    const name = this.arena.compare(
      this.fieldNameOffset.get(left),
      this.fieldNameLength.get(left),
      this.fieldNameOffset.get(right),
      this.fieldNameLength.get(right),
    );
    if (name !== 0) return name;
    const tag = this.fieldTag.get(left) - this.fieldTag.get(right);
    if (tag !== 0) return tag;
    const rawLength = this.fieldRawLength.get(left) - this.fieldRawLength.get(right);
    if (rawLength !== 0) return rawLength;
    return this.arena.compare(
      this.fieldRawOffset.get(left),
      this.fieldRawLength.get(left),
      this.fieldRawOffset.get(right),
      this.fieldRawLength.get(right),
    );
  }
  /** Returns one top entry frame size. */
  private topSize(index: number): number {
    return this.topKind.get(index) === 0
      ? this.fieldSize.get(this.topRef.get(index))
      : this.setSize.get(this.topRef.get(index));
  }
  /** Writes the complete packed envelope directly into the final allocation. */
  private writeEnvelope(output: Uint8Array, offset: number): number {
    offset = writeFrameStart(output, offset, DOMAIN_ENVELOPE, this.topOrder.count);
    for (let index = 0; index < this.topOrder.count; index += 1) {
      const entry = this.topOrder.get(index);
      const size = this.topSize(entry);
      offset = writeLength(output, offset, size);
      offset =
        this.topKind.get(entry) === 0
          ? this.writeField(this.topRef.get(entry), output, offset)
          : this.writeSet(this.topRef.get(entry), output, offset);
    }
    return offset;
  }
  /** Writes one compact field frame. */
  private writeField(index: number, output: Uint8Array, offset: number): number {
    offset = writeFrameStart(output, offset, DOMAIN_FIELD, 3);
    const nameLength = this.fieldNameLength.get(index);
    offset = writeLength(output, offset, nameLength);
    offset = this.arena.write(this.fieldNameOffset.get(index), nameLength, output, offset);
    offset = writeLength(output, offset, 1);
    output[offset] = this.fieldTag.get(index);
    offset += 1;
    const rawLength = this.fieldRawLength.get(index);
    offset = writeLength(output, offset, rawLength);
    return this.arena.write(this.fieldRawOffset.get(index), rawLength, output, offset);
  }
  /** Writes one compact member frame. */
  private writeMember(index: number, output: Uint8Array, offset: number): number {
    const count = this.memberCount.get(index);
    offset = writeFrameStart(output, offset, DOMAIN_MEMBER, count);
    const first = this.memberFirst.get(index);
    for (let field = 0; field < count; field += 1) {
      const reference = this.fieldOrder.get(first + field);
      offset = writeLength(output, offset, this.fieldSize.get(reference));
      offset = this.writeField(reference, output, offset);
    }
    return offset;
  }
  /** Writes one compact relation-set frame. */
  private writeSet(index: number, output: Uint8Array, offset: number): number {
    const count = this.setCount.get(index);
    offset = writeFrameStart(output, offset, DOMAIN_SET, count + 1);
    const nameLength = this.setNameLength.get(index);
    offset = writeLength(output, offset, nameLength);
    offset = this.arena.write(this.setNameOffset.get(index), nameLength, output, offset);
    const first = this.setFirst.get(index);
    for (let member = 0; member < count; member += 1) {
      const reference = this.memberOrder.get(first + member);
      offset = writeLength(output, offset, this.memberSize.get(reference));
      offset = this.writeMember(reference, output, offset);
    }
    return offset;
  }
}
/** Enforces deterministic logical admission accounting before the final allocation. */
function checkLogical(state: State, finalSize: number): void {
  const logical =
    state.copiedBytes +
    finalSize +
    state.objects * 64 +
    state.arrays * 32 +
    state.slots * 8 +
    state.nodes * 64 +
    state.frameFields * 16 +
    state.sortIndexes * 8 +
    4096;
  if (!numberIsSafeInteger(logical) || logical > MAX_LOGICAL) fail("resource-limit");
}
/** Validates and encodes a projection envelope into mutable non-authoritative bytes. Later trusted code must privately copy these bytes and atomically bind them with payload and checksum bytes. */
export function encodeProjectionEnvelope(value: unknown): Buffer {
  const state: State = {
    seen: new safeWeakSet(),
    projectedEnvelopeBytes: 20 + bytesLength(DOMAIN_ENVELOPE),
    copiedBytes: 0,
    objects: 0,
    arrays: 0,
    slots: 0,
    nodes: 0,
    frameFields: 0,
    sortIndexes: 0,
    members: 0,
    memberFields: 0,
    sets: 0,
  };
  try {
    const envelope = objectShape(value, ["entries"], state);
    const entriesValue = property(envelope, "entries");
    const length = arrayLength(entriesValue, state);
    if (length > MAX_ENTRIES) fail("resource-limit");
    const packed = new PackedProjection(state);
    for (let index = 0; index < length; index += 1)
      packed.appendEntry(arrayElement(entriesValue as object, index));
    const plan = packed.plan();
    checkLogical(state, plan.totalSize);
    return materializeFrame(plan);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (reflectApply(weakSetHas, projectionEnvelopeErrorBrands, [error]) ||
        reflectApply(weakSetHas, recordChecksumInternalErrorBrands, [error]))
    )
      throw error;
    fail("invalid-envelope");
  }
}
/** Updates a SHA-256 hash with one HLS-LF1 frame without allocating that frame. */
function updateFrameHash(
  hash: ReturnType<typeof createHash>,
  domain: Uint8Array,
  fields: readonly Uint8Array[],
): void {
  const prefix = bufferAllocUnsafe(20);
  reflectApply(uint8Set, prefix, [HEADER, 0]);
  prefix[8] = mathFloor((fields.length + 1) / 0x1_0000_00) & 255;
  prefix[9] = mathFloor((fields.length + 1) / 0x1_0000) & 255;
  prefix[10] = mathFloor((fields.length + 1) / 0x100) & 255;
  prefix[11] = (fields.length + 1) & 255;
  writeLength(prefix, 12, bytesLength(domain));
  reflectApply(hashUpdate, hash, [prefix]);
  reflectApply(hashUpdate, hash, [domain]);
  const length = bufferAllocUnsafe(8);
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (field === undefined) throw new RecordChecksumInternalError();
    writeLength(length, 0, bytesLength(field));
    reflectApply(hashUpdate, hash, [length]);
    reflectApply(hashUpdate, hash, [field]);
  }
}
/** Computes an incremental record checksum after payload-first canonical validation. */
export function computeRecordChecksum(
  recordKind: RecordKind,
  payload: unknown,
  envelope: unknown,
): Sha256Hash {
  const canonical = canonicalizeRecordPayload(recordKind, payload);
  const encodedEnvelope = encodeProjectionEnvelope(envelope);
  try {
    const hash = createHash("sha256");
    updateFrameHash(hash, DOMAIN_CHECKSUM, [
      bufferFrom(recordKind, "utf8"),
      bufferFrom(HLS_CANONICAL_JSON_VERSION, "utf8"),
      canonical,
      encodedEnvelope,
    ]);
    return reflectApply(hashDigest, hash, ["hex"]) as Sha256Hash;
  } catch {
    throw new RecordChecksumInternalError();
  }
}
