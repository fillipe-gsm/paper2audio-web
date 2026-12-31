/**
 * Resumable conversion orchestration.
 *
 * Synthesis walks the extraction's `chunk_texts[]` in reading order and
 * checkpoints every finished chunk (int16 PCM) to IndexedDB together with
 * job state, so a refresh, crash, or explicit pause resumes at the exact
 * chunk instead of starting over — the same resumable-by-chunk design as the
 * v1 pipeline, now fully client-side.
 */
import { toInt16Pcm, wavBlobFromPcmParts } from "./wav.js";
import * as storage from "../storage.js";
import { createEngine } from "./engine.js";

export class SynthesisAbort extends Error {
  constructor() {
    super("Synthesis aborted");
    this.name = "SynthesisAbort";
  }
}

/**
 * @typedef {Object} SynthesisFailure
 * @property {string} code
 * @property {string} message
 * @property {boolean} retryable
 */
export class SynthesisFailure extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {boolean} [retryable]
   */
  constructor(code, message, retryable = false) {
    super(message);
    this.name = "SynthesisFailure";
    this.code = code;
    this.retryable = retryable;
  }
}

/**
 * @typedef {Object} Progress
 * @property {"loading" | "synthesizing"} phase
 * @property {number} completed
 * @property {number} total
 * @property {string} sectionTitle
 */

/**
 * @typedef {Object} RunResult
 * @property {Blob} wav
 * @property {number} seconds
 * @property {number} sampleRate
 * @property {string} engine
 * @property {"nano" | "pico"} variant
 * @property {string | undefined} voice
 * @property {number} totalChunks
 */

/**
 * @param {any} document
 * @returns {{ index: number, text: string, sectionTitle: string }[]}
 */
export function flattenChunks(document) {
  const chunks = [];

  for (const section of document?.sections ?? []) {
    const sectionTitle = section.label || section.title || "";

    for (const text of section.chunk_texts ?? []) {
      if (!text || !text.trim()) continue;

      chunks.push({ index: chunks.length, text, sectionTitle });
    }
  }

  return chunks;
}

/**
 * Non-Latin scripts (CJK, Cyrillic, Arabic, Devanagari...) make up a share
 * of the sampled text; the default engine is English-only, so a heavily
 * non-Latin document is refused up front instead of producing gibberish
 * audio. Latin-script non-English documents are allowed through (the
 * English-biased G2P degrades gracefully) until a fallback engine ships.
 *
 * @param {any} document
 * @returns {number} share of non-Latin letters in the sampled text, 0..1
 */
export function nonLatinShare(document) {
  const sample = [
    document?.title ?? "",
    document?.abstract ?? "",
    ...(document?.sections ?? [])
      .slice(0, 3)
      .flatMap((section) => section.chunk_texts?.slice(0, 2) ?? []),
  ]
    .join(" ")
    .slice(0, 4000);

  const letters = sample.replace(/[^\p{L}]/gu, "");
  if (!letters) return 0;

  const nonLatin = letters.replace(/\p{Script=Latin}/gu, "");
  return nonLatin.length / letters.length;
}

/**
 * @param {any} document
 * @returns {boolean}
 */
export function documentIsSynthesizable(document) {
  return flattenChunks(document).length > 0;
}

/**
 * @param {{
 *   document: any,
 *   documentId: string,
 *   variant?: "nano" | "pico",
 * }} conversion
 * @param {{
 *   signal: AbortSignal,
 *   onProgress?: (progress: Progress) => void,
 *   engineFactory?: typeof createEngine,
 *   store?: typeof storage,
 * }} options
 * @returns {Promise<RunResult>}
 */
export async function runSynthesis(conversion, options) {
  const { document, documentId } = conversion;
  const {
    signal,
    onProgress = () => {},
    engineFactory = createEngine,
    store = storage,
  } = options;

  if (!documentIsSynthesizable(document)) {
    throw new SynthesisFailure(
      "no_chunks",
      "This document has no readable text to convert.",
      false,
    );
  }

  if (nonLatinShare(document) > 0.3) {
    throw new SynthesisFailure(
      "language_unsupported",
      "This paper does not look like English, and the current engine speaks English only.",
      false,
    );
  }

  const chunks = flattenChunks(document);
  const prior = await store.getSynthesisState(documentId);
  const resumable =
    prior?.status === "in_progress" && prior?.totalChunks === chunks.length;

  onProgress({
    phase: "loading",
    completed: 0,
    total: chunks.length,
    sectionTitle: "",
  });

  let engine;
  try {
    engine = await engineFactory({
      // A resumed run finishes in the engine it started with.
      variant: resumable ? prior.variant : conversion.variant,
      weights: resumable ? /** @type {"int4" | "int8"} */ (prior.weights) : "int4",
    });
  } catch (error) {
    if (signal.aborted) throw new SynthesisAbort();

    throw new SynthesisFailure(
      "engine_load_failed",
      error instanceof Error
        ? error.message
        : "The synthesis engine could not be loaded.",
      true,
    );
  }

  const base = {
    documentId,
    engine: engine.engine,
    variant: engine.variant,
    weights: engine.weights,
    voice: engine.voice ?? "",
    totalChunks: chunks.length,
    sampleRate: engine.sampleRate,
  };

  let completed = resumable
    ? await store.completedChunkCount(documentId, chunks.length)
    : 0;

  if (!resumable) {
    // A stale partial run from a different shape cannot be resumed; drop it.
    await store.deleteAudioChunks(documentId);
    await store.putSynthesisState({
      ...base,
      status: "in_progress",
      completedChunks: 0,
      seconds: 0,
    });
  }

  try {
    let secondsSoFar = resumable && prior ? prior.seconds : 0;

    for (let i = completed; i < chunks.length; i += 1) {
      throwIfAborted(signal);
      const chunk = chunks[i];
      onProgress({
        phase: "synthesizing",
        completed: i,
        total: chunks.length,
        sectionTitle: chunk.sectionTitle,
      });

      const audio = await engine.synthesize(chunk.text, { signal });
      if (signal.aborted) throw new SynthesisAbort();

      await store.putAudioChunk({
        documentId,
        index: i,
        pcm: toInt16Pcm(audio),
        seconds: audio.length / engine.sampleRate,
      });
      secondsSoFar += audio.length / engine.sampleRate;
      completed = i + 1;

      await store.putSynthesisState({
        ...base,
        status: "in_progress",
        completedChunks: completed,
        seconds: secondsSoFar,
      });
      onProgress({
        phase: "synthesizing",
        completed,
        total: chunks.length,
        sectionTitle: chunk.sectionTitle,
      });
    }

    const parts = (await store.listAudioChunks(documentId)).map(
      (row) => row.pcm,
    );
    const wav = wavBlobFromPcmParts(parts, engine.sampleRate);
    const seconds = parts.reduce(
      (sum, part) => sum + part.byteLength / 2 / engine.sampleRate,
      0,
    );

    await store.putSynthesisState({
      ...base,
      status: "done",
      completedChunks: chunks.length,
      seconds,
    });

    return {
      wav,
      seconds,
      sampleRate: engine.sampleRate,
      engine: engine.engine,
      variant: engine.variant,
      voice: engine.voice,
      totalChunks: chunks.length,
    };
  } finally {
    engine.dispose();
  }
}

/**
 * @param {AbortSignal} signal
 */
function throwIfAborted(signal) {
  if (signal.aborted) throw new SynthesisAbort();
}
