import { Buffer, constants } from "node:buffer";
import { createHash } from "node:crypto";
import { types } from "node:util";

const reflectApply = Reflect.apply;
const getPrototypeOf = Object.getPrototypeOf;
const arrayIsArray = Array.isArray;
const arrayPrototype = Array.prototype;
const isProxy = types.isProxy;
const capturedUint8Array = Uint8Array;
const uint8ArrayPrototype = capturedUint8Array.prototype;
const uint8Set = uint8ArrayPrototype.set;
const uint8Length = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(capturedUint8Array.prototype),
  "byteLength",
)?.get;
const arrayPush = Array.prototype.push;
const stringIsWellFormed = String.prototype.isWellFormed;
const bufferFrom = Buffer.from.bind(Buffer);
const bufferAllocUnsafe = Buffer.allocUnsafe.bind(Buffer);
const bufferIsBuffer = Buffer.isBuffer.bind(Buffer);
const numberIsSafeInteger = Number.isSafeInteger;
const mathFloor = Math.floor;
const mathMin = Math.min;
const maxBufferLength = constants.MAX_LENGTH;
const hashPrototype = Object.getPrototypeOf(createHash("sha256")) as {
  update(bytes: Uint8Array): unknown;
  digest(encoding: "hex"): string;
};
const hashUpdate = hashPrototype.update;
const hashDigest = hashPrototype.digest;
const FRAME_HEADER = bufferFrom("HLS-LF1\0", "ascii");

/** Reads a captured Uint8Array byte length. */
function byteLength(value: Uint8Array): number {
  if (uint8Length === undefined) throw new TypeError("missing Uint8Array byteLength");
  return reflectApply(uint8Length, value, []) as number;
}
/** Appends one private implementation value without mutable array dispatch. */
function appendPrivate<T>(target: T[], value: T): void {
  reflectApply(arrayPush, target, [value]);
}
/** Rejects a size calculation that cannot be represented or allocated safely. */
function checkedSize(value: number): number {
  if (!numberIsSafeInteger(value) || value < 0 || value > maxBufferLength)
    throw new TypeError("invalid frame size");
  return value;
}
/** Adds two checked byte sizes. */
function checkedAdd(left: number, right: number): number {
  return checkedSize(checkedSize(left) + checkedSize(right));
}
/** Writes a safe nonnegative integer as an eight-byte big-endian length. */
function writeLength(output: Uint8Array, offset: number, length: number): number {
  checkedSize(length);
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
/** Writes a four-byte big-endian field count. */
function writeCount(output: Uint8Array, offset: number, count: number): number {
  output[offset] = mathFloor(count / 0x1_0000_00) & 255;
  output[offset + 1] = mathFloor(count / 0x1_0000) & 255;
  output[offset + 2] = mathFloor(count / 0x100) & 255;
  output[offset + 3] = count & 255;
  return offset + 4;
}
/** Encodes well-formed text as exact UTF-8 bytes. */
export function encodeWellFormedUtf8(value: string): Buffer {
  if (typeof value !== "string" || !reflectApply(stringIsWellFormed, value, []))
    throw new TypeError("text must be well-formed");
  return bufferFrom(value, "utf8");
}
/** Validates an exact ordinary Array without allowing proxy traps. */
function ordinaryArray<T>(value: unknown, message: string): readonly T[] {
  if (isProxy(value) || !arrayIsArray(value) || getPrototypeOf(value) !== arrayPrototype)
    throw new TypeError(message);
  return value as readonly T[];
}
/** Validates exact Uint8Array instances or captured Node Buffers without Symbol.hasInstance dispatch. */
function bytesField(value: unknown): value is Uint8Array {
  return (
    typeof value === "object" &&
    value !== null &&
    !isProxy(value) &&
    (getPrototypeOf(value) === uint8ArrayPrototype || bufferIsBuffer(value))
  );
}
/** Frames a domain and fields with the exact HLS-LF1 counted length-prefix format. */
export function frameHlsLf1(domainTag: string, fields: readonly Uint8Array[]): Buffer {
  const domain = encodeWellFormedUtf8(domainTag);
  if (byteLength(domain) === 0 || domainTag.length !== byteLength(domain))
    throw new TypeError("domain tag must be nonempty ASCII text");
  const frameFields = ordinaryArray<Uint8Array>(fields, "framed fields must be an ordinary array");
  if (frameFields.length > 0xffff_fffe) throw new TypeError("too many framed fields");
  let size = checkedAdd(byteLength(FRAME_HEADER), 12 + byteLength(domain));
  for (let index = 0; index < frameFields.length; index += 1) {
    const field = frameFields[index];
    if (!bytesField(field)) throw new TypeError("framed field must be bytes");
    size = checkedAdd(size, 8 + byteLength(field));
  }
  const frame = bufferAllocUnsafe(size);
  let offset = 0;
  reflectApply(uint8Set, frame, [FRAME_HEADER, offset]);
  offset += byteLength(FRAME_HEADER);
  offset = writeCount(frame, offset, frameFields.length + 1);
  offset = writeLength(frame, offset, byteLength(domain));
  reflectApply(uint8Set, frame, [domain, offset]);
  offset += byteLength(domain);
  for (let index = 0; index < frameFields.length; index += 1) {
    const field = frameFields[index];
    if (field === undefined) throw new TypeError("invalid framed field");
    offset = writeLength(frame, offset, byteLength(field));
    reflectApply(uint8Set, frame, [field, offset]);
    offset += byteLength(field);
  }
  return frame;
}
/** Computes a lowercase SHA-256 digest for exact bytes. */
export function sha256Hex(bytes: Uint8Array): string {
  if (isProxy(bytes)) throw new TypeError("bytes must not be a proxy");
  const hash = createHash("sha256");
  reflectApply(hashUpdate, hash, [bytes]);
  return reflectApply(hashDigest, hash, ["hex"]) as string;
}
/** Represents bytes that can be measured, written, compared, and hashed without materializing a frame. */
export interface VirtualBytes {
  readonly totalSize: number;
  writeInto(output: Uint8Array, offset: number): number;
  compareTo(other: VirtualBytes): number;
  updateHash(hash: ReturnType<typeof createHash>): void;
  forEachChunk(visitor: (bytes: Uint8Array) => void): void;
}
/** Represents a counted HLS-LF1 frame whose children remain virtual. */
export interface FramePlan extends VirtualBytes {}
/** Compares two chunk streams without collecting either complete stream. */
function compareVirtual(left: VirtualBytes, right: VirtualBytes): number {
  const leftChunks: Uint8Array[] = [];
  const rightChunks: Uint8Array[] = [];
  left.forEachChunk((chunk) => appendPrivate(leftChunks, chunk));
  right.forEachChunk((chunk) => appendPrivate(rightChunks, chunk));
  let li = 0;
  let ri = 0;
  let lo = 0;
  let ro = 0;
  while (li < leftChunks.length && ri < rightChunks.length) {
    const a = leftChunks[li];
    const b = rightChunks[ri];
    if (a === undefined || b === undefined) throw new TypeError("invalid frame plan");
    const length = mathMin(byteLength(a) - lo, byteLength(b) - ro);
    for (let index = 0; index < length; index += 1) {
      const difference = (a[lo + index] ?? 0) - (b[ro + index] ?? 0);
      if (difference !== 0) return difference;
    }
    lo += length;
    ro += length;
    if (lo === byteLength(a)) {
      li += 1;
      lo = 0;
    }
    if (ro === byteLength(b)) {
      ri += 1;
      ro = 0;
    }
  }
  return left.totalSize - right.totalSize;
}
/** Creates a module-owned immutable leaf plan from already private bytes. */
export function createLeafPlan(bytes: Uint8Array): VirtualBytes {
  if (isProxy(bytes)) throw new TypeError("leaf bytes must not be a proxy");
  const copied = bufferFrom(bytes);
  return {
    totalSize: byteLength(copied),
    writeInto(output, offset) {
      reflectApply(uint8Set, output, [copied, offset]);
      return offset + byteLength(copied);
    },
    compareTo(other) {
      return compareVirtual(this, other);
    },
    updateHash(hash) {
      reflectApply(hashUpdate, hash, [copied]);
    },
    forEachChunk(visitor) {
      visitor(copied);
    },
  };
}
/** Creates a virtual HLS-LF1 frame for bounded generic callers. */
export function createFramePlan(
  domainBytes: Uint8Array,
  fields: readonly VirtualBytes[],
): FramePlan {
  if (isProxy(domainBytes)) throw new TypeError("frame domain bytes must not be a proxy");
  const frameFields = ordinaryArray<VirtualBytes>(fields, "frame fields must be an ordinary array");
  const packedFields: VirtualBytes[] = [];
  const domain = bufferFrom(domainBytes);
  let totalSize = checkedAdd(byteLength(FRAME_HEADER), 12 + byteLength(domain));
  for (let index = 0; index < frameFields.length; index += 1) {
    const field = frameFields[index];
    if (field === undefined || isProxy(field)) throw new TypeError("invalid frame field");
    appendPrivate(packedFields, field);
    totalSize = checkedAdd(totalSize, 8 + field.totalSize);
  }
  const fieldCount = packedFields.length + 1;
  return {
    totalSize,
    writeInto(output, start) {
      let offset = start;
      reflectApply(uint8Set, output, [FRAME_HEADER, offset]);
      offset += byteLength(FRAME_HEADER);
      offset = writeCount(output, offset, fieldCount);
      offset = writeLength(output, offset, byteLength(domain));
      reflectApply(uint8Set, output, [domain, offset]);
      offset += byteLength(domain);
      for (let index = 0; index < packedFields.length; index += 1) {
        const field = packedFields[index];
        if (field === undefined) throw new TypeError("invalid frame field");
        offset = writeLength(output, offset, field.totalSize);
        offset = field.writeInto(output, offset);
      }
      return offset;
    },
    compareTo(other) {
      return compareVirtual(this, other);
    },
    updateHash(hash) {
      this.forEachChunk((chunk) => reflectApply(hashUpdate, hash, [chunk]));
    },
    forEachChunk(visitor) {
      const prefix = bufferAllocUnsafe(20);
      reflectApply(uint8Set, prefix, [FRAME_HEADER, 0]);
      writeCount(prefix, 8, fieldCount);
      writeLength(prefix, 12, byteLength(domain));
      visitor(prefix);
      visitor(domain);
      for (let index = 0; index < packedFields.length; index += 1) {
        const field = packedFields[index];
        if (field === undefined) throw new TypeError("invalid frame field");
        const length = bufferAllocUnsafe(8);
        writeLength(length, 0, field.totalSize);
        visitor(length);
        field.forEachChunk(visitor);
      }
    },
  };
}
/** Materializes one virtual frame through exactly one complete-frame allocation. */
export function materializeFrame(plan: FramePlan): Buffer {
  const output = bufferAllocUnsafe(checkedSize(plan.totalSize));
  if (plan.writeInto(output, 0) !== byteLength(output)) throw new TypeError("invalid frame plan");
  return output;
}
