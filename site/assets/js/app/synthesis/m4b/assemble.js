/**
 * Audiobook assembly: checkpointed PCM chunks → single M4B Blob.
 *
 * Sections become chapters (one per section, v1 parity: 1.5 s silence
 * between sections, 64 kbps AAC, chapter start at the section's first
 * audio sample). Per-section files are the same pipeline with one section
 * and no chapters.
 *
 * Sections are streaming sources: chunks are pulled one at a time through
 * `readChunk`, so assembly never holds the whole paper's PCM in memory —
 * only the current chunk plus the encoded AAC output.
 */
import { createAacEncoder, EncodingUnsupported } from "./encode.js";
import { buildM4B } from "./muxer.js";

export { EncodingUnsupported };

export const SECTION_PAUSE_SECONDS = 1.5;
export const AAC_BITRATE = 64_000;

/**
 * @typedef {Object} AudioSectionSource
 * @property {string} title chapter title (section label or heading)
 * @property {number} chunkCount number of stored chunks for this section
 * @property {(index: number) => Promise<ArrayBuffer | null>} readChunk
 *   headerless int16 mono PCM, or null when the checkpoint is missing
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
 * @param {AudioSectionSource[]} sections
 * @param {AssembleOptions} options
 * @returns {Promise<{ blob: Blob, durationSeconds: number, chapters: { title: string, startSeconds: number }[] }>}
 */
export async function assembleAudiobook(sections, options) {
  return assemble(sections, { ...options, chapters: true });
}

/**
 * Assemble a single-section file without chapters.
 *
 * @param {AudioSectionSource} section
 * @param {AssembleOptions} options
 * @returns {Promise<{ blob: Blob, durationSeconds: number }>}
 */
export async function assembleSectionAudio(section, options) {
  const result = await assemble([section], { ...options, chapters: false });
  return { blob: result.blob, durationSeconds: result.durationSeconds };
}

/**
 * @param {AudioSectionSource[]} sections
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

  const usable = (sections ?? []).filter(
    (section) => (section?.chunkCount ?? 0) > 0,
  );

  if (usable.length === 0) {
    throw new Error("No audio to assemble.");
  }

  const gapSamples = Math.max(0, Math.round(gapSeconds * sampleRate));
  const silence = gapSamples > 0 ? new Int16Array(gapSamples).buffer : null;

  const totalPieces = usable.reduce(
    (sum, section) =>
      sum +
      section.chunkCount +
      (silence !== null && section !== usable[0] ? 1 : 0),
    0,
  );

  /** @type {{ title: string, startSample: number }[]} */
  const chapters = [];
  /** @type {{ title: string, startSeconds: number }[]} */
  const chapterMarks = [];
  let sampleCursor = 0;
  let done = 0;

  const encoder = await encoderFactory({ sampleRate, bitrate });

  const pushPcm = (pcm) => {
    if (!pcm || pcm.byteLength === 0) return;

    encoder.push(pcm);
    sampleCursor += pcm.byteLength / 2;
  };

  for (const [sectionIndex, section] of usable.entries()) {
    if (silence !== null && sectionIndex > 0) {
      pushPcm(silence);
      done += 1;
      onProgress({ done, total: totalPieces });
    }

    chapters.push({ title: section.title, startSample: sampleCursor });
    chapterMarks.push({
      title: section.title,
      startSeconds: sampleCursor / sampleRate,
    });

    for (let index = 0; index < section.chunkCount; index += 1) {
      const pcm = await section.readChunk(index);

      if (!pcm) {
        throw Object.assign(
          new Error("A saved audio chunk is missing from this browser."),
          { code: "checkpoint_missing" },
        );
      }

      pushPcm(pcm);
      done += 1;
      onProgress({ done, total: totalPieces });
    }
  }

  const encoded = await encoder.flush();

  const blob = buildM4B({
    sampleRate,
    frames: encoded.frames,
    chapters: options.chapters ? chapters : [],
    asc: encoded.asc,
    metadata: { title, author },
    bitrate,
  });

  const durationSeconds =
    encoded.frames.reduce((sum, frame) => sum + frame.durationSamples, 0) /
    sampleRate;

  return { blob, durationSeconds, chapters: chapterMarks };
}
