import { beforeEach, describe, expect, it, vi } from "vitest";

const runSynthesis = vi.fn();

vi.mock("../../site/assets/js/app/synthesis/controller.js", () => ({
  SynthesisAbort: class SynthesisAbort extends Error {
    constructor() {
      super("Synthesis aborted");
      this.name = "SynthesisAbort";
    }
  },
  SynthesisFailure: class SynthesisFailure extends Error {
    /**
     * @param {string} code
     * @param {string} message
     * @param {boolean} [retryable]
     */
    constructor(code, message, retryable = false) {
      super(message);
      this.code = code;
      this.retryable = retryable;
    }
  },
  runSynthesis: (...args) => runSynthesis(...args),
  documentTextSignature: () => "t0",
}));

const { createActions, initialState, viewOf } = await import(
  "../../site/assets/js/app/flow.js"
);
const { createStore } = await import("../../site/assets/js/app/state.js");
const storage = await import("../../site/assets/js/app/storage.js");

function bootstrap() {
  const store = createStore(initialState());
  const actions = createActions(store);
  store.set({
    document: {
      slug: "tiny-paper",
      title: "Tiny paper",
      sections: [{ label: "Abstract", chunk_texts: ["Hello world."] }],
    },
    documentId: "tiny-paper-abc12345",
  });
  return { store, actions };
}

beforeEach(async () => {
  runSynthesis.mockReset();
  await storage.deleteDatabase();
});

describe("synthesis flow actions", () => {
  it("converts and lands on the audio view", async () => {
    runSynthesis.mockResolvedValue({
      wav: new Blob(["RIFF"]),
      seconds: 12.5,
      sampleRate: 24000,
      engine: "kitten-tts-2-web",
      variant: "nano",
      voice: "en-us-calm",
      totalChunks: 1,
    });
    const { store, actions } = bootstrap();

    await actions.convert();

    const state = store.get();
    expect(state.synthesis.status).toBe("done");
    expect(state.synthesis.seconds).toBe(12.5);
    expect(state.audioOpen).toBe(true);
    expect(state.audioUrl).toMatch(/^blob:/);
    expect(viewOf(state)).toBe("audio");
  });

  it("surfaces the language refusal as a non-retryable error", async () => {
    const failure = new (await import("../../site/assets/js/app/synthesis/controller.js")).SynthesisFailure(
      "language_unsupported",
      "This paper does not look like English, and the current engine speaks English only.",
      false,
    );
    runSynthesis.mockRejectedValue(failure);
    const { store, actions } = bootstrap();

    await actions.convert();

    const state = store.get();
    expect(state.error).toMatchObject({
      code: "language_unsupported",
      scope: "synthesis",
      retryable: false,
    });
    expect(state.synthesis.status).toBe("error");
  });

  it("pauses on abort and keeps a resumable state", async () => {
    runSynthesis.mockRejectedValue(
      new (await import("../../site/assets/js/app/synthesis/controller.js")).SynthesisAbort(),
    );
    const { store, actions } = bootstrap();

    await actions.convert();

    const state = store.get();
    expect(state.synthesis.status).toBe("paused");
    expect(viewOf(state)).toBe("convert");
    expect(state.notice).toContain("paused");

    // Resuming calls the controller again; a matching checkpoint resumes.
    runSynthesis.mockResolvedValue({
      wav: new Blob(["RIFF"]),
      seconds: 5,
      sampleRate: 24000,
      engine: "kitten-tts-2-web",
      variant: "nano",
      voice: "en-us-calm",
      totalChunks: 1,
    });
    await actions.resumeConversion();
    expect(runSynthesis).toHaveBeenCalledTimes(2);
    expect(store.get().synthesis.status).toBe("done");
  });

  it("surfaces coded failures with a retryable synthesis error", async () => {
    const failure = new (await import("../../site/assets/js/app/synthesis/controller.js")).SynthesisFailure(
      "engine_load_failed",
      "The synthesis engine could not be loaded.",
      true,
    );
    runSynthesis.mockRejectedValue(failure);
    const { store, actions } = bootstrap();

    await actions.convert();

    const state = store.get();
    expect(state.error).toMatchObject({
      code: "engine_load_failed",
      scope: "synthesis",
      retryable: true,
    });
    expect(state.synthesis.status).toBe("error");
    expect(viewOf(state)).toBe("review");
  });

  it("deletes audio and returns to idle", async () => {
    runSynthesis.mockResolvedValue({
      wav: new Blob(["RIFF"]),
      seconds: 1,
      sampleRate: 24000,
      engine: "kitten-tts-2-web",
      variant: "nano",
      voice: "en-us-calm",
      totalChunks: 1,
    });
    const { store, actions } = bootstrap();
    await actions.convert();
    await actions.deleteAudio("tiny-paper-abc12345");

    const state = store.get();
    expect(state.synthesis.status).toBe("idle");
    expect(state.audioUrl).toBeNull();
    expect(viewOf(state)).toBe("review");
    expect(await storage.getSynthesisState("tiny-paper-abc12345")).toBeNull();
  });
});
