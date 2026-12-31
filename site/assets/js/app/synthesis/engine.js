/**
 * Synthesis engine wrapper.
 *
 * The default engine is `kitten-tts-2-web` (KittenTTS 2, English), decided in
 * the synthesis-engine spike (docs/synthesis-engine.md): nano int4 is the
 * default everywhere, pico int4 is the low-end/battery option. The port
 * already runs the ONNX graph inside its own module Web Worker, so synthesis
 * never blocks the main thread; this wrapper just resolves self-hosted
 * resource URLs and exposes a minimal, engine-agnostic surface so a
 * non-English fallback (kokoro-js) can slot in later.
 *
 * Models are self-hosted from this origin: Hugging Face's edge behaves
 * inconsistently for cross-origin browser fetches from the branch-preview
 * *.workers.dev domains, which broke first-load there (see the spike's
 * field note in docs/synthesis-engine.md).
 */
import { KittenTTS } from "../../../kitten/index.js";

export const ENGINE_ID = "kitten-tts-2-web";

const KITTEN_BASE = "../../../kitten/";

/**
 * @typedef {Object} EngineHandle
 * @property {string} engine
 * @property {"nano" | "pico"} variant
 * @property {"int4" | "int8"} weights
 * @property {string | undefined} voice
 * @property {number} sampleRate
 * @property {(text: string, options?: { signal?: AbortSignal }) => Promise<Float32Array>} synthesize
 * @property {() => void} dispose
 */

/**
 * @param {Object} [options]
 * @param {"nano" | "pico"} [options.variant]
 * @param {"int4" | "int8"} [options.weights]
 * @returns {Promise<EngineHandle>}
 */
export async function createEngine(options = {}) {
  const variant = options.variant ?? "nano";
  const weights = options.weights ?? "int4";
  const tts = await KittenTTS.load({
    model: variant,
    weights,
    hub: new URL(`${KITTEN_BASE}models/`, import.meta.url).href,
    // The vendored dist sits one level deeper than upstream's dist/, so the
    // default `../assets/` resolution needs an explicit path.
    assets: new URL(`${KITTEN_BASE}assets/`, import.meta.url).href,
  });

  const voice = tts.voices?.[0]?.key ?? undefined;

  return {
    engine: ENGINE_ID,
    variant,
    weights,
    voice,
    sampleRate: tts.sampleRate,

    /**
     * @param {string} text
     * @param {{ signal?: AbortSignal }} [runOptions]
     * @returns {Promise<Float32Array>}
     */
    async synthesize(text, runOptions = {}) {
      const { audio } = await tts.generate(text, {
        voice,
        speed: 1,
        signal: runOptions.signal,
      });
      return audio;
    },

    dispose() {
      tts.dispose();
    },
  };
}
