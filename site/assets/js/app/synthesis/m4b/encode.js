/**
 * AAC-LC encoding via WebCodecs AudioEncoder.
 *
 * Chrome, Firefox (130+), and Safari (16.4+) ship AAC encoding; when a
 * browser does not, callers fall back to the WAV download that synthesis
 * already produces.
 */

export const AAC_CODEC = "mp4a.40.2";

/** Thrown when the browser has no usable AAC encoder. */
export class EncodingUnsupported extends Error {
  constructor() {
    super("This browser cannot encode AAC audio (WebCodecs unavailable).");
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
 *   audioEncoderCtor?: typeof AudioEncoder,
 * }} options
 * @returns {Promise<AacEncoder>}
 */
export async function createAacEncoder(options) {
  const { sampleRate, bitrate = 64_000 } = options;
  const Encoder = options.audioEncoderCtor ?? globalThis.AudioEncoder;

  if (!Encoder) throw new EncodingUnsupported();

  /** @type {AudioEncoderConfig} */
  const config = {
    codec: AAC_CODEC,
    sampleRate,
    numberOfChannels: 1,
    bitrate,
  };

  const support = await Encoder.isConfigSupported(config);
  if (!support?.supported) throw new EncodingUnsupported();

  /** @type {{ data: Uint8Array, durationSamples: number }[]} */
  const frames = [];
  /** @type {Uint8Array | null} */
  let asc = null;
  /** @type {(reason: any) => void} */
  let fail = () => {};
  const failure = new Promise((_, reject) => {
    fail = reject;
  });

  const encoder = new Encoder({
    output: (chunk, metadata) => {
      const description = metadata?.decoderConfig?.description;
      if (description && !asc) {
        asc = new Uint8Array(
          description instanceof ArrayBuffer
            ? description.slice(0)
            : new Uint8Array(
                /** @type {ArrayBuffer} */ (
                  /** @type {ArrayBufferView} */ (description).buffer
                ).slice(
                  /** @type {ArrayBufferView} */ (description).byteOffset,
                  /** @type {ArrayBufferView} */ (description).byteOffset +
                    /** @type {ArrayBufferView} */ (description).byteLength,
                ),
              ),
        );
      }

      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);

      // AAC-LC frames carry 1024 samples; fall back to the reported duration.
      const durationSamples = chunk.duration
        ? Math.round((chunk.duration * sampleRate) / 1e6)
        : 1024;

      frames.push({ data, durationSamples: Math.max(1, durationSamples) });
    },
    error: (error) => fail(error),
  });
  encoder.configure(config);

  /** @type {number} */
  let timestampUs = 0;
  /** @type {number} */
  let pushedSamples = 0;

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

      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate,
        numberOfFrames: samples.length,
        numberOfChannels: 1,
        timestamp: timestampUs,
        data: planar,
      });
      timestampUs += Math.round((samples.length / sampleRate) * 1e6);
      pushedSamples += samples.length;
      encoder.encode(audioData);
      audioData.close();
    },

    async flush() {
      await Promise.race([encoder.flush(), failure]);
      encoder.close();

      if (frames.length === 0) {
        throw new EncodingUnsupported();
      }

      return {
        frames,
        asc:
          asc ??
          (await import("./asc.js")).audioSpecificConfig(sampleRate, 1),
        totalSamples: pushedSamples,
      };
    },
  };
}
