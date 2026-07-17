"""Reproduces checked-in record checksum vectors using only struct and hashlib."""

import hashlib
import struct

HEADER = b"HLS-LF1\0"


def frame(domain, *fields):
    """Returns one independently encoded HLS-LF1 frame."""
    encoded_domain = domain.encode("ascii")
    result = (
        HEADER
        + struct.pack(">I", len(fields) + 1)
        + struct.pack(">Q", len(encoded_domain))
        + encoded_domain
    )
    for field_value in fields:
        result += struct.pack(">Q", len(field_value)) + field_value
    return result


def scalar(tag, content):
    """Returns direct tag and raw bytes for one projection scalar."""
    return bytes([tag]), content


def field(name, scalar_value):
    """Returns one independently encoded direct-scalar projection field frame."""
    tag, raw = scalar_value
    return frame("hls:projection-field:v1", name.encode("ascii"), tag, raw)


def emit(label, value):
    """Prints one stable label and lowercase hexadecimal literal."""
    print(f"{label}={value.hex()}")


def main():
    """Prints every committed scalar, nesting, envelope, and checksum literal."""
    values = {
        "NULL_SCALAR": scalar(0, b""),
        "FALSE_SCALAR": scalar(3, b"\0"),
        "TRUE_SCALAR": scalar(3, b"\1"),
        "EMPTY_TEXT_SCALAR": scalar(1, b""),
        "TEXT_SCALAR": scalar(1, "é".encode("utf-8")),
        "BLOB_SCALAR": scalar(4, b"\x00\xff\x7f"),
        "NEGATIVE_INTEGER_SCALAR": scalar(2, struct.pack(">q", -42)),
        "MIN_SAFE_INTEGER_SCALAR": scalar(2, struct.pack(">q", -(2**53 - 1))),
        "MAX_SAFE_INTEGER_SCALAR": scalar(2, struct.pack(">q", 2**53 - 1)),
    }
    for label, value in values.items():
        emit(label, value[0] + value[1])
    member_field = field("kind", scalar(1, b"x"))
    member = frame("hls:projection-member:v1", member_field)
    relation = frame("hls:projection-relation-set:v1", b"links", member)
    envelope = frame(
        "hls:projection-envelope:v1",
        field("a", scalar(2, struct.pack(">q", 42))),
        relation,
        field("z", scalar(1, b"hi")),
    )
    emit("MEMBER_FIELD", member_field)
    emit("MEMBER", member)
    emit("RELATION_SET", relation)
    emit("ENVELOPE", envelope)
    payload = (
        b'{"attempt":1,"createdAt":"2026-01-02T03:04:05.000Z","evidencePacketHash":"'
        + b"a" * 64
        + b'","id":"123e4567-e89b-42d3-a456-426614174000","schemaVersion":1,"state":"queued"}'
    )
    checksum = frame(
        "hls:record-checksum:v1",
        b"investigation",
        b"hls-canonical-json-v1",
        payload,
        envelope,
    )
    emit("CHECKSUM", hashlib.sha256(checksum).digest())


if __name__ == "__main__":
    main()
