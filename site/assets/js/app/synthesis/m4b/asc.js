/**
 * MPEG-4 AudioSpecificConfig builder (ISO/IEC 14496-3).
 *
 * WebCodecs AAC encoders usually report the config in the first output
 * chunk's metadata; this builder is the fallback when a decoderConfig is
 * absent, and the unit-test oracle for the byte layout.
 */

const FREQUENCY_INDEX = new Map([
  [96000, 0],
  [88200, 1],
  [64000, 2],
  [48000, 3],
  [44100, 4],
  [32000, 5],
  [24000, 6],
  [22050, 7],
  [16000, 8],
  [12000, 9],
  [11025, 10],
  [8000, 11],
  [7350, 12],
]);

class BitWriter {
  constructor() {
    /** @type {number[]} */
    this.bits = [];
  }

  /**
   * @param {number} value
   * @param {number} count
   */
  write(value, count) {
    for (let i = count - 1; i >= 0; i -= 1) {
      this.bits.push((value >> i) & 1);
    }
  }

  /** @returns {Uint8Array} zero-padded to a whole byte */
  toBytes() {
    const padded = [...this.bits];
    while (padded.length % 8 !== 0) padded.push(0);

    const out = new Uint8Array(padded.length / 8);
    for (let i = 0; i < padded.length; i += 1) {
      out[i >> 3] = (out[i >> 3] << 1) | padded[i];
    }
    return out;
  }
}

/**
 * @param {number} sampleRate
 * @param {number} channels
 * @returns {Uint8Array}
 */
export function audioSpecificConfig(sampleRate, channels) {
  if (channels < 1 || channels > 7) {
    throw new Error(`Unsupported channel count: ${channels}`);
  }

  const writer = new BitWriter();
  writer.write(2, 5); // audioObjectType: AAC-LC

  const index = FREQUENCY_INDEX.get(sampleRate);
  if (index !== undefined) {
    writer.write(index, 4);
  } else if (sampleRate > 0 && sampleRate <= 0xffffff) {
    writer.write(0xf, 4); // escape: explicit 24-bit frequency
    writer.write(sampleRate, 24);
  } else {
    throw new Error(`Unsupported sample rate: ${sampleRate}`);
  }

  writer.write(channels, 4);
  return writer.toBytes();
}
