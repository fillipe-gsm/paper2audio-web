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

/** A synthesis failure with a stable UI-facing code. */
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
 * A cheap rolling signature over the flattened chunk texts. The synthesis
 * state stores the signature it was made from; the review view compares it
 * against the document's current signature to flag stale audio, and a run
 * whose signature matches the stored one can skip the engine entirely.
 *
 * @param {any} document
 * @returns {string}
 */
export function documentTextSignature(document) {
  const text = flattenChunks(document)
    .map((chunk) => chunk.text)
    .join("\u0000");

  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = (((hash << 5) + hash) ^ text.charCodeAt(i)) >>> 0;
  }
  return `t${hash.toString(16)}`;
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
  const signature = documentTextSignature(document);
  const prior = await store.getSynthesisState(documentId);
  const shapeMatches =
    prior != null && prior.totalChunks === chunks.length;

  // A paused run keeps the engine variant it started with; anything else
  // (fresh run, or re-running after an edit) uses the variant chosen now.
  const resumable = prior?.status === "in_progress" && shapeMatches;
  const variant = resumable
    ? /** @type {"nano" | "pico"} */ (prior.variant)
    : (conversion.variant ?? "nano");

  /**
   * A stored checkpoint is reusable only when it was made for the same text
   * (edits invalidate it) with the same engine variant (voices must not
   * mix). This is what makes re-converting after an edit skip unchanged
   * paragraphs instead of starting over.
   *
   * @param {{ index: number, text?: string, variant?: string, seconds?: number } | null} meta
   * @param {number} index
   * @returns {boolean}
   */
  function checkpointIsCurrent(meta, index) {
    return (
      meta != null &&
      meta.index === index &&
      meta.text === chunks[index].text &&
      meta.variant === variant &&
      (meta.seconds ?? 0) > 0
    );
  }

  // If a finished run matches the document exactly, there is nothing to
  // synthesize: assemble straight from the checkpoints without loading the
  // ~13 MB engine again (e.g. converting again after a page reload).
  if (
    prior?.status === "done" &&
    shapeMatches &&
    prior.textSignature === signature
  ) {
    /** @type {boolean[]} */
    const reusable = [];
    for (let i = 0; i < chunks.length; i += 1) {
      reusable.push(
        checkpointIsCurrent(await store.getAudioChunkMeta(documentId, i), i),
      );
    }

    if (reusable.every(Boolean)) {
      const rows = await store.listAudioChunks(documentId);
      const sampleRate = /** @type {number} */ (prior.sampleRate);
      const parts = rows.map((row) => row.pcm);
      const wav = wavBlobFromPcmParts(parts, sampleRate);
      const seconds = rows.reduce(
        (sum, row) => sum + (row.seconds ?? 0),
        0,
      );

      await store.putSynthesisState({
        documentId,
        engine: prior.engine,
        variant: prior.variant,
        weights: prior.weights,
        voice: prior.voice,
        totalChunks: chunks.length,
        sampleRate,
        textSignature: signature,
        status: "done",
        completedChunks: chunks.length,
        seconds,
      });

      return {
        wav,
        seconds,
        sampleRate,
        engine: prior.engine,
        variant: prior.variant,
        voice: prior.voice || undefined,
        totalChunks: chunks.length,
      };
    }
  }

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
      variant,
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
    textSignature: signature,
  };

  if (!shapeMatches) {
    // A partial run from a different shape cannot be reused; drop it.
    await store.deleteAudioChunks(documentId);
  }

  if (!resumable) {
    // Record the run up front so a refresh or crash mid-chunk still leaves
    // a resumable state (the per-chunk walk updates it as it goes).
    await store.putSynthesisState({
      ...base,
      status: "in_progress",
      completedChunks: 0,
      seconds: 0,
    });
  }

  try {
    let secondsSoFar = 0;
    let completed = 0;

    for (let i = 0; i < chunks.length; i += 1) {
      throwIfAborted(signal);
      const chunk = chunks[i];

      const stored = await store.getAudioChunkMeta(documentId, i);
      if (checkpointIsCurrent(stored, i)) {
        // Unchanged since the last run: skip synthesis for this chunk.
        secondsSoFar += /** @type {number} */ (stored.seconds);
        completed += 1;
        onProgress({
          phase: "synthesizing",
          completed,
          total: chunks.length,
          sectionTitle: chunk.sectionTitle,
        });
        continue;
      }

      onProgress({
        phase: "synthesizing",
        completed,
        total: chunks.length,
        sectionTitle: chunk.sectionTitle,
      });

      const audio = await engine.synthesize(chunk.text, { signal });
      if (signal.aborted) throw new SynthesisAbort();

      await store.putAudioChunk({
        documentId,
        index: i,
        text: chunk.text,
        variant,
        pcm: toInt16Pcm(audio),
        seconds: audio.length / engine.sampleRate,
      });
      secondsSoFar += audio.length / engine.sampleRate;
      completed += 1;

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
