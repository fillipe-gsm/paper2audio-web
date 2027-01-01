/**
 * AAC-LC encoding for M4B assembly.
 *
 * The vendored `@audio/encode-aac-fdk` probes WebCodecs first: browsers
 * with a real AAC encoder (Safari, branded Chrome on Windows/macOS) use
 * it natively; everywhere else (Firefox, unbranded Chromium — Linux
 * included) it transparently runs the Fraunhofer FDK AAC encoder compiled
 * to WebAssembly (~480 KB, fetched only on first use). Both paths output
 * ADTS-framed AAC, which we strip to the raw frames the muxer wants.
 */
import aac from "../../../../vendor/aac/aac-encode.js";
import { audioSpecificConfig } from "./asc.js";

export const AAC_CODEC = "mp4a.40.2";

/** Thrown when no AAC encoding path works at all (rare). */
export class EncodingUnsupported extends Error {
  constructor() {
    super("This browser cannot encode AAC audio.");
    this.name = "EncodingUnsupported";
    this.code = "encoding_unsupported";
  }
}

/**
 * @typedef {Object} AacEncoder
 * @property {(pcm: ArrayBuffer) => void} push headerless int16 mono PCM
 * @property {() => Promise<{ frames: { data: Uint8Array, durationSamples: number }[], asc: Uint8Array, totalSamples: number }>} flush
 */

/**
 * @param {{
 *   sampleRate: number,
 *   bitrate?: number,
 *   encoderFactory?: typeof aac,
 * }} options
 * @returns {Promise<AacEncoder>}
 */
export async function createAacEncoder(options) {
  const { sampleRate, bitrate = 64_000 } = options;
  const makeEncoder =
    options.encoderFactory ??
    (/** @type {typeof aac} */ (aac));

  /** @type {{ encode: (channels: Float32Array[]) => Uint8Array | Promise<Uint8Array>, flush: () => Uint8Array | Promise<Uint8Array>, free?: () => void, frameLength?: number }} */
  let encoder;
  try {
    encoder = await makeEncoder({
      sampleRate,
      channels: 1,
      bitrate: Math.round(bitrate / 1000),
      profile: "lc",
    });
  } catch (error) {
    throw new EncodingUnsupported();
  }

  const frameLength = encoder.frameLength ?? 1024;

  /** @type {{ data: Uint8Array, durationSamples: number }[]} */
  const frames = [];
  /** @type {number} */
  let pushedSamples = 0;

  const collect = async (output) => {
    for (const frame of stripAdts(await output)) {
      frames.push({ data: frame, durationSamples: frameLength });
    }
  };

  return {
    /**
     * @param {ArrayBuffer} pcm
     */
    push(pcm) {
      const samples = new Int16Array(pcm);
      const planar = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i += 1) {
        planar[i] = samples[i] / 0x8000;
      }

      pushedSamples += samples.length;
      // Frame appends happen in microtask order, so per-push output stays in
      // sequence even when the WebCodecs path resolves asynchronously.
      void collect(encoder.encode([planar]));
    },

    async flush() {
      await collect(encoder.flush());
      encoder.free?.();

      if (frames.length === 0) {
        throw new EncodingUnsupported();
      }

      return {
        frames,
        asc: audioSpecificConfig(sampleRate, 1),
        totalSamples: pushedSamples,
      };
    },
  };
}

/**
 * Split ADTS-framed AAC into raw frames (headers dropped).
 *
 * @param {Uint8Array} adts
 * @returns {Uint8Array[]}
 */
export function stripAdts(adts) {
  /** @type {Uint8Array[]} */
  const frames = [];
  let position = 0;

  while (position + 7 <= adts.length) {
    if (adts[position] !== 0xff || (adts[position + 1] & 0xf0) !== 0xf0) {
      throw new Error("Not an ADTS stream (bad syncword)");
    }

    const protectionAbsent = (adts[position + 1] & 0x01) === 1;
    const headerSize = protectionAbsent ? 7 : 9;
    const length =
      ((adts[position + 3] & 0x03) << 11) |
      (adts[position + 4] << 3) |
      (adts[position + 5] >> 5);

    if (length < headerSize + 1) {
      throw new Error("Corrupt ADTS frame length");
    }
    if (position + length > adts.length) {
      throw new Error("Truncated ADTS frame");
    }

    frames.push(adts.slice(position + headerSize, position + length));
    position += length;
  }

  if (frames.length === 0) {
    throw new Error("No ADTS frames found");
  }

  return frames;
}
