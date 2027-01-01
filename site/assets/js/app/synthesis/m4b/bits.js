/**
 * Minimal ISO base media file format (ISO-BMFF / QuickTime atom) writer.
 *
 * Only what an M4B audiobook needs: big-endian primitives, plain and full
 * boxes, and the constant byte templates observed in FFmpeg's ipod muxer
 * output (the layout Apple's players expect for chapter tracks).
 */

export class ByteWriter {
  constructor() {
    /** @type {Uint8Array<ArrayBuffer>[]} */
    this.parts = [];
    /** @type {number} */
    this.length = 0;
  }

  /**
   * @param {Uint8Array | number[]} bytes
   * @returns {this}
   */
  bytes(bytes) {
    /** @type {Uint8Array<ArrayBuffer>} */
    const part =
      bytes instanceof Uint8Array
        ? new Uint8Array(
            new Uint8Array(bytes).buffer,
          )
        : new Uint8Array(/** @type {number[]} */ (bytes));
    this.parts.push(part);
    this.length += part.length;
    return this;
  }

  /**
   * @param {number} value
   * @returns {this}
   */
  u8(value) {
    return this.bytes([value & 0xff]);
  }

  /**
   * @param {number} value
   * @returns {this}
   */
  u16(value) {
    return this.bytes([(value >>> 8) & 0xff, value & 0xff]);
  }

  /**
   * @param {number} value
   * @returns {this}
   */
  u24(value) {
    return this.bytes([(value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
  }

  /**
   * @param {number} value
   * @returns {this}
   */
  u32(value) {
    return this.bytes([
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    ]);
  }

  /**
   * @param {bigint} value
   * @returns {this}
   */
  u64(value) {
    const high = Number((value >> 32n) & 0xffffffffn);
    return this.u32(high).u32(Number(value & 0xffffffffn));
  }

  /**
   * FourCC, exactly four latin1 characters.
   *
   * @param {string} text
   * @returns {this}
   */
  fourcc(text) {
    if (text.length !== 4) throw new Error(`FourCC must be 4 characters: ${text}`);
    return this.bytes([
      text.charCodeAt(0),
      text.charCodeAt(1),
      text.charCodeAt(2),
      text.charCodeAt(3),
    ]);
  }

  /** @returns {Uint8Array<ArrayBuffer>} */
  toBytes() {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const part of this.parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }
}

/**
 * A plain box: 32-bit size, FourCC type, payload. Null payloads are skipped.
 *
 * @param {string} type
 * @param {(Uint8Array | null | undefined)[]} payloads
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function box(type, ...payloads) {
  const parts = payloads.filter(
    /** @returns {payload is Uint8Array} */ (payload) => payload instanceof Uint8Array,
  );
  const size =
    8 + parts.reduce((sum, payload) => sum + payload.length, 0);
  const writer = new ByteWriter().u32(size).fourcc(type);
  for (const payload of parts) writer.bytes(payload);
  return writer.toBytes();
}

/**
 * A versioned box: size, type, 1-byte version, 3-byte flags, payload.
 *
 * @param {string} type
 * @param {number} version
 * @param {number} flags
 * @param {(Uint8Array | null | undefined)[]} payloads
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function fullBox(type, version, flags, ...payloads) {
  const parts = payloads.filter(
    /** @returns {payload is Uint8Array} */ (payload) => payload instanceof Uint8Array,
  );
  const size =
    12 + parts.reduce((sum, payload) => sum + payload.length, 0);
  const writer = new ByteWriter().u32(size).fourcc(type).u8(version).u24(flags);
  for (const payload of parts) writer.bytes(payload);
  return writer.toBytes();
}

/** Unity matrix from the spec, shared by mvhd/tkhd. */
export const UNITY_MATRIX = new ByteWriter()
  .u32(0x00010000)
  .u32(0)
  .u32(0)
  .u32(0)
  .u32(0x00010000)
  .u32(0)
  .u32(0)
  .u32(0)
  .u32(0x40000000)
  .toBytes();

/**
 * The 12-byte 'encd' trailer FFmpeg appends to QuickTime chapter text
 * samples; players expect this shape.
 */
export const ENCD_TRAILER = /** @type {Uint8Array<ArrayBuffer>} */ (
  new ByteWriter().u32(12).fourcc("encd").u32(0x00000100).toBytes()
);

/**
 * Constant QuickTime text sample description used for the chapter track —
 * byte-identical to FFmpeg's ipod muxer output.
 */
export const TEXT_SAMPLE_DESCRIPTION = /** @type {Uint8Array<ArrayBuffer>} */ (
  new Uint8Array(
    hexBytes(
      "0000004b7374736400000000000000010000003b7465787400000000000000010000000100000000000000000000000000000000000000010000000000000000000d667461620001000100",
    ),
  )
);

/** Constant 'gmin' + inline text description for the chapter track's gmhd. */
export const GENERIC_MEDIA_HEADER = /** @type {Uint8Array<ArrayBuffer>} */ (
  new Uint8Array(
    hexBytes(
      "0000004c676d686400000018676d696e000000000040800080008000000000000000002c74657874000100000000000000000000000000000001000000000000000000000000000040000000",
    ),
  )
);

/**
 * Constant meta/hdlr that introduces the iTunes-style 'ilst' metadata.
 */
export const META_HANDLER = /** @type {Uint8Array<ArrayBuffer>} */ (
  new Uint8Array(
    hexBytes(
      "0000002168646c7200000000000000006d6469726170706c000000000000000000",
    ),
  )
);

/**
 * @param {string} hex
 * @returns {number[]}
 */
function hexBytes(hex) {
  if (hex.length % 2 !== 0) throw new Error("hex string must be even");
  /** @type {number[]} */
  const out = [];
  for (let i = 0; i < hex.length; i += 2) {
    out.push(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  return out;
}

/**
 * iTunes metadata item: a ©-prefixed fourcc wrapping a 'data' box.
 *
 * @param {string} fourcc like "©nam"
 * @param {string} value
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function ilstItem(fourcc, value) {
  const text = new TextEncoder().encode(value);
  const data = box(
    "data",
    new ByteWriter().u32(1).u32(0).bytes(text).toBytes(),
  );
  return box(fourcc, data);
}

/**
 * @param {string} text
 * @returns {Uint8Array}
 */
export function utf8(text) {
  return new TextEncoder().encode(text);
}
