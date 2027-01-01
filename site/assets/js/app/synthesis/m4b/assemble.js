/**
 * Audiobook assembly: checkpointed PCM chunks → single M4B Blob.
 *
 * Sections become chapters (one per section, v1 parity: 1.5 s silence
 * between sections, 64 kbps AAC, chapter start at the section's first
 * audio sample). Per-section files are the same pipeline with one section
 * and no chapters.
 */
import { createAacEncoder, EncodingUnsupported } from "./encode.js";
import { buildM4B } from "./muxer.js";

export { EncodingUnsupported };

export const SECTION_PAUSE_SECONDS = 1.5;
export const AAC_BITRATE = 64_000;

/**
 * @typedef {Object} AudioSection
 * @property {string} title chapter title (section label or heading)
 * @property {ArrayBuffer[]} pcmChunks headerless int16 mono PCM buffers
 */

/**
 * @typedef {Object} AssembleOptions
 * @property {number} sampleRate
 * @property {string} [title]
 * @property {string} [author]
 * @property {number} [gapSeconds]
 * @property {number} [bitrate]
 * @property {(progress: { done: number, total: number }) => void} [onProgress]
 * @property {typeof createAacEncoder} [encoderFactory]
 */

/**
 * Assemble a full audiobook (one chapter per section).
 *
 * @param {AudioSection[]} sections
 * @param {AssembleOptions} options
 * @returns {Promise<{ blob: Blob, durationSeconds: number, chapters: { title: string, startSeconds: number }[] }>}
 */
export async function assembleAudiobook(sections, options) {
  return assemble(sections, { ...options, chapters: true });
}

/**
 * Assemble a single-section file without chapters.
 *
 * @param {AudioSection} section
 * @param {AssembleOptions} options
 * @returns {Promise<{ blob: Blob, durationSeconds: number }>}
 */
export async function assembleSectionAudio(section, options) {
  const result = await assemble([section], { ...options, chapters: false });
  return { blob: result.blob, durationSeconds: result.durationSeconds };
}

/**
 * @param {AudioSection[]} sections
 * @param {AssembleOptions & { chapters: boolean }} options
 * @returns {Promise<{ blob: Blob, durationSeconds: number, chapters: { title: string, startSeconds: number }[] }>}
 */
async function assemble(sections, options) {
  const {
    sampleRate,
    title,
    author,
    gapSeconds = SECTION_PAUSE_SECONDS,
    bitrate = AAC_BITRATE,
    onProgress = () => {},
    encoderFactory = createAacEncoder,
  } = options;

  const usable = (sections ?? []).filter((section) =>
    (section?.pcmChunks ?? []).some((chunk) => chunk.byteLength > 0),
  );

  if (usable.length === 0) {
    throw new Error("No audio to assemble.");
  }

  const gapSamples = Math.max(
    0,
    Math.round(gapSeconds * sampleRate),
  );
  const silence = gapSamples > 0 ? new Int16Array(gapSamples).buffer : null;

  /** @type {{ title: string, startSample: number }[]} */
  const chapters = [];
  /** @type {{ title: string, startSeconds: number }[]} */
  const chapterMarks = [];
  let sampleCursor = 0;

  const encoder = await encoderFactory({ sampleRate, bitrate });

  try {
    /** @type {{ data: Uint8Array, durationSamples: number }[]} */
    const frames = [];

    const totalPieces = usable.reduce(
      (sum, section) =>
        sum + section.pcmChunks.length + (silence && section !== usable[0] ? 1 : 0),
      0,
    );
    let done = 0;

    for (const [sectionIndex, section] of usable.entries()) {
      if (silence && sectionIndex > 0) {
        encoder.push(silence);
        sampleCursor += gapSamples;
        done += 1;
        onProgress({ done, total: totalPieces });
      }

      chapters.push({
        title: section.title,
        startSample: sampleCursor,
      });
      chapterMarks.push({
        title: section.title,
        startSeconds: sampleCursor / sampleRate,
      });

      for (const pcm of section.pcmChunks) {
        if (pcm.byteLength === 0) continue;

        encoder.push(pcm);
        sampleCursor += pcm.byteLength / 2;
        done += 1;
        onProgress({ done, total: totalPieces });
      }
    }

    const encoded = await encoder.flush();
    frames.push(...encoded.frames);

    const blob = buildM4B({
      sampleRate,
      frames,
      chapters: options.chapters ? chapters : [],
      asc: encoded.asc,
      metadata: { title, author },
      bitrate,
    });

    const durationSeconds =
      encoded.frames.reduce((sum, frame) => sum + frame.durationSamples, 0) /
      sampleRate;

    return { blob, durationSeconds, chapters: chapterMarks };
  } finally {
    // The encoder closes itself on flush; nothing to clean up here.
  }
}
