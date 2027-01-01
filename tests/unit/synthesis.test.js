import { describe, expect, it } from "vitest";

import {
  SynthesisAbort,
  SynthesisFailure,
  documentIsSynthesizable,
  documentTextSignature,
  flattenChunks,
  nonLatinShare,
  runSynthesis,
} from "../../site/assets/js/app/synthesis/controller.js";
import { toInt16Pcm, wavBlobFromPcmParts, wavHeader } from "../../site/assets/js/app/synthesis/wav.js";

function document(overrides = {}) {
  return {
    title: "A tiny model for tiny machines",
    abstract: "We show that small models suffice for speech.",
    sections: [
      {
        label: "Abstract",
        title: "Abstract",
        chunk_texts: ["First spoken chunk.", "Second spoken chunk."],
      },
      {
        label: "1 Introduction",
        title: "Introduction",
        chunk_texts: ["Third spoken chunk.", "  ", "Fourth spoken chunk."],
      },
    ],
    ...overrides,
  };
}

/** A fake engine that synthesizes a deterministic two-sample tone. */
function fakeEngine(variant = "nano") {
  return {
    engine: "kitten-tts-2-web",
    variant,
    weights: "int4",
    voice: "en-us-calm",
    sampleRate: 24000,
    /** @type {string[]} */
    texts: [],
    async synthesize(text) {
      this.texts.push(text);
      return new Float32Array([0.5, -0.5]);
    },
    dispose() {},
  };
}

function memoryStore() {
  const chunks = new Map();
  const states = new Map();
  return {
    async putAudioChunk(row) {
      chunks.set(row.id ?? `${row.documentId}:${row.index}`, { ...row });
    },
    async listAudioChunks(documentId) {
      return [...chunks.values()]
        .filter((row) => row.documentId === documentId)
        .sort((a, b) => a.index - b.index);
    },
    async getAudioChunkMeta(documentId, index) {
      const row = [...chunks.values()].find(
        (candidate) =>
          candidate.documentId === documentId && candidate.index === index,
      );
      if (!row) return null;

      return {
        index: row.index,
        text: row.text,
        variant: row.variant,
        seconds: row.seconds ?? 0,
      };
    },
    async completedChunkCount(documentId, totalChunks) {
      let count = 0;
      for (const row of await this.listAudioChunks(documentId)) {
        if (row.index !== count) break;

        count += 1;
      }
      return Math.min(count, Math.max(0, totalChunks));
    },
    async deleteAudioChunks(documentId) {
      for (const [key, row] of [...chunks]) {
        if (row.documentId === documentId) chunks.delete(key);
      }
    },
    async putSynthesisState(state) {
      states.set(state.documentId, { ...state });
    },
    async getSynthesisState(documentId) {
      return states.get(documentId) ?? null;
    },
    async deleteSynthesisState(documentId) {
      states.delete(documentId);
    },
  };
}

describe("wav assembly", () => {
  it("writes a mono 16-bit PCM header sized to the parts", () => {
    const header = new DataView(wavHeader(100, 24000));
    expect(header.getUint32(24, true)).toBe(24000);
    expect(header.getUint32(40, true)).toBe(200);
    expect(header.getUint32(4, true)).toBe(36 + 200);
  });

  it("assembles parts into a playable blob", async () => {
    const pcm = toInt16Pcm(new Float32Array([0.5, -0.5]));
    const blob = wavBlobFromPcmParts([pcm, pcm], 24000);
    expect(blob.size).toBe(44 + 8);
    const bytes = new Int16Array(await blob.arrayBuffer());
    // Header occupies the first 22 int16 slots; then the two sample pairs.
    expect(bytes[22]).toBe(Math.round(0.5 * 0x7fff));
    expect(bytes[23]).toBe(Math.round(-0.5 * 0x7fff));
    expect(bytes[24]).toBe(bytes[22]);
  });

  it("converts float32 to clamped int16", () => {
    const pcm = new Int16Array(toInt16Pcm(new Float32Array([1.5, -1.5, 0.25])));
    expect([...pcm]).toEqual([0x7fff, -0x7fff, Math.round(0.25 * 0x7fff)]);
  });
});

describe("chunk flattening", () => {
  it("walks sections in reading order and skips blank chunks", () => {
    const chunks = flattenChunks(document());
    expect(chunks.map((chunk) => chunk.index)).toEqual([0, 1, 2, 3]);
    expect(chunks[2].sectionTitle).toBe("1 Introduction");
  });

  it("reports synthesizability", () => {
    expect(documentIsSynthesizable(document())).toBe(true);
    expect(documentIsSynthesizable(document({ sections: [] }))).toBe(false);
    expect(
      documentIsSynthesizable(
        document({ sections: [{ chunk_texts: ["   "] }] }),
      ),
    ).toBe(false);
  });
});

describe("language sniffing", () => {
  it("accepts English text", () => {
    expect(nonLatinShare(document())).toBeLessThan(0.3);
  });

  it("rejects a heavily non-Latin document", () => {
    const chinese = document({
      title: "小型语音合成模型",
      sections: [
        { label: "摘要", chunk_texts: ["这篇论文提出了一种小型语音合成模型，用于在浏览器中运行。"] },
      ],
    });
    expect(nonLatinShare(chinese)).toBeGreaterThan(0.3);
  });

  it("allows latin-script non-English text through", () => {
    const german = document({
      title: "Kleine Sprachmodelle",
      sections: [{ label: "Zusammenfassung", chunk_texts: ["Wir zeigen, dass kleine Modelle genügen."] }],
    });
    expect(nonLatinShare(german)).toBeLessThan(0.3);
  });
});

describe("synthesis run", () => {
  it("synthesizes every chunk in order and checkpoints state", async () => {
    const engine = fakeEngine();
    const store = memoryStore();
    const progress = [];
    const result = await runSynthesis(
      { document: document(), documentId: "doc-1" },
      {
        signal: new AbortController().signal,
        engineFactory: () => engine,
        store,
        onProgress: (p) => progress.push(p),
      },
    );

    expect(engine.texts).toHaveLength(4);
    expect(engine.texts[0]).toBe("First spoken chunk.");
    expect(result.totalChunks).toBe(4);
    expect(result.variant).toBe("nano");
    expect(result.seconds).toBeCloseTo(8 / 24000);
    expect(result.wav.size).toBe(44 + 4 * 4);

    expect((await store.getSynthesisState("doc-1"))?.status).toBe("done");
    expect(progress.filter((p) => p.phase === "loading")).toHaveLength(1);
    expect(progress.at(-1)).toMatchObject({ completed: 4, total: 4 });
  });

  it("resumes from the stored checkpoint and keeps the stored variant", async () => {
    const store = memoryStore();
    await store.putSynthesisState({
      documentId: "doc-1",
      status: "in_progress",
      engine: "kitten-tts-2-web",
      variant: "pico",
      weights: "int4",
      voice: "en-us-calm",
      totalChunks: 4,
      completedChunks: 2,
      sampleRate: 24000,
      seconds: 4 / 24000,
      textSignature: "tabsent",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await store.putAudioChunk({
      documentId: "doc-1",
      index: 0,
      text: "First spoken chunk.",
      variant: "pico",
      pcm: new Int16Array([7, 7]).buffer,
      seconds: 2 / 24000,
    });
    await store.putAudioChunk({
      documentId: "doc-1",
      index: 1,
      text: "Second spoken chunk.",
      variant: "pico",
      pcm: new Int16Array([7, 7]).buffer,
      seconds: 2 / 24000,
    });

    const progress = [];
    let engine;
    const result = await runSynthesis(
      { document: document(), documentId: "doc-1", variant: "nano" },
      {
        signal: new AbortController().signal,
        engineFactory: (options) => {
          expect(options?.variant).toBe("pico");
          engine = fakeEngine(options?.variant);
          return engine;
        },
        store,
        onProgress: (p) => progress.push(p),
      },
    );

    // Only the two remaining chunks were synthesized.
    expect(engine.texts).toEqual(["Third spoken chunk.", "Fourth spoken chunk."]);
    expect(result.variant).toBe("pico");
    expect(result.wav.size).toBe(44 + 4 * 4);
    expect((await store.getSynthesisState("doc-1"))?.status).toBe("done");
  });

  it("drops a stale checkpoint whose shape no longer matches", async () => {
    const store = memoryStore();
    await store.putSynthesisState({
      documentId: "doc-1",
      status: "in_progress",
      engine: "kitten-tts-2-web",
      variant: "nano",
      weights: "int4",
      voice: "en-us-calm",
      totalChunks: 99,
      completedChunks: 40,
      sampleRate: 24000,
      seconds: 10,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await store.putAudioChunk({
      documentId: "doc-1",
      index: 0,
      pcm: new Int16Array([7]).buffer,
      seconds: 1,
    });

    const engine = fakeEngine();
    const result = await runSynthesis(
      { document: document(), documentId: "doc-1" },
      {
        signal: new AbortController().signal,
        engineFactory: () => engine,
        store,
      },
    );

    expect(engine.texts).toHaveLength(4);
    expect((await store.getSynthesisState("doc-1"))?.totalChunks).toBe(4);
    expect(result.totalChunks).toBe(4);
  });

  it("pauses mid-run on abort and leaves a resumable checkpoint", async () => {
    const store = memoryStore();
    const controller = new AbortController();
    const engine = {
      ...fakeEngine(),
      async synthesize(text) {
        this.texts.push(text);
        controller.abort();
        return new Float32Array([0.5, -0.5]);
      },
    };

    await expect(
      runSynthesis(
        { document: document(), documentId: "doc-1" },
        {
          signal: controller.signal,
          engineFactory: () => engine,
          store,
        },
      ),
    ).rejects.toBeInstanceOf(SynthesisAbort);

    // The in-flight chunk is discarded on abort (its audio may be partial),
    // so the checkpoint stays at zero and resume re-synthesizes chunk 0.
    const state = await store.getSynthesisState("doc-1");
    expect(state?.status).toBe("in_progress");
    expect(state?.completedChunks).toBe(0);
    expect(await store.completedChunkCount("doc-1", 4)).toBe(0);
    expect(engine.texts).toHaveLength(1);
  });

  it("maps failures to coded errors", async () => {
    await expect(
      runSynthesis(
        { document: document({ sections: [] }), documentId: "doc-1" },
        {
          signal: new AbortController().signal,
          engineFactory: () => fakeEngine(),
          store: memoryStore(),
        },
      ),
    ).rejects.toMatchObject({ code: "no_chunks" });

    await expect(
      runSynthesis(
        {
          document: document({
            abstract: "",
            sections: [{ chunk_texts: ["这篇论文提出了一种小型语音合成模型，用于在浏览器中运行。"] }],
          }),
          documentId: "doc-1",
        },
        {
          signal: new AbortController().signal,
          engineFactory: () => fakeEngine(),
          store: memoryStore(),
        },
      ),
    ).rejects.toMatchObject({ code: "language_unsupported" });

    await expect(
      runSynthesis(
        { document: document(), documentId: "doc-1" },
        {
          signal: new AbortController().signal,
          engineFactory: () => {
            throw new Error("wasm exploded");
          },
          store: memoryStore(),
        },
      ),
    ).rejects.toMatchObject({ code: "engine_load_failed", retryable: true });
  });

  it("refuses non-synthesizable documents before touching the engine", async () => {
    let called = false;
    await expect(
      runSynthesis(
        { document: document({ sections: [] }), documentId: "doc-1" },
        {
          signal: new AbortController().signal,
          engineFactory: () => {
            called = true;
            return fakeEngine();
          },
          store: memoryStore(),
        },
      ),
    ).rejects.toBeInstanceOf(SynthesisFailure);
    expect(called).toBe(false);
  });
});

describe("text signature", () => {
  it("changes when chunk texts change and is stable otherwise", () => {
    const before = documentTextSignature(document());
    expect(documentTextSignature(document())).toBe(before);
    expect(
      documentTextSignature(
        document({
          sections: [{ label: "Abstract", chunk_texts: ["Edited text."] }],
        }),
      ),
    ).not.toBe(before);
  });
});

describe("editing and re-conversion", () => {
  /** Run synthesis once and return { engine, store }. */
  async function firstRun() {
    const engine = fakeEngine();
    const store = memoryStore();
    await runSynthesis(
      { document: document(), documentId: "doc-1", variant: "nano" },
      {
        signal: new AbortController().signal,
        engineFactory: () => engine,
        store,
      },
    );
    return { engine, store };
  }

  it("reuses a finished run when nothing changed, without loading the engine", async () => {
    const { store } = await firstRun();
    let engineLoads = 0;

    const result = await runSynthesis(
      { document: document(), documentId: "doc-1", variant: "nano" },
      {
        signal: new AbortController().signal,
        engineFactory: () => {
          engineLoads += 1;
          return fakeEngine();
        },
        store,
      },
    );

    expect(engineLoads).toBe(0);
    expect(result.totalChunks).toBe(4);
    expect(result.seconds).toBeCloseTo(8 / 24000);
    expect(result.variant).toBe("nano");
  });

  it("re-synthesizes only the chunks whose text changed", async () => {
    const { store } = await firstRun();
    const edited = document();
    edited.sections[0].chunk_texts[1] = "Second chunk, edited.";

    const engine = fakeEngine();
    const result = await runSynthesis(
      { document: edited, documentId: "doc-1", variant: "nano" },
      {
        signal: new AbortController().signal,
        engineFactory: () => engine,
        store,
      },
    );

    expect(engine.texts).toEqual(["Second chunk, edited."]);
    expect(result.totalChunks).toBe(4);
    expect(result.wav.size).toBe(44 + 4 * 4);
    expect((await store.getSynthesisState("doc-1"))?.status).toBe("done");
  });

  it("re-synthesizes everything when the engine variant changes", async () => {
    const { store } = await firstRun();

    const engine = fakeEngine("pico");
    await runSynthesis(
      { document: document(), documentId: "doc-1", variant: "pico" },
      {
        signal: new AbortController().signal,
        engineFactory: () => engine,
        store,
      },
    );

    expect(engine.texts).toHaveLength(4);
    expect(
      (await store.getAudioChunkMeta("doc-1", 0))?.variant,
    ).toBe("pico");
  });

  it("keeps valid chunks when a paused run resumes with edited text", async () => {
    const { engine: firstEngine, store } = await firstRun();
    // Pause: pretend the run stopped after the first two chunks.
    await store.putSynthesisState({
      documentId: "doc-1",
      status: "in_progress",
      engine: firstEngine.engine,
      variant: "nano",
      weights: "int4",
      voice: "en-us-calm",
      totalChunks: 4,
      completedChunks: 4,
      sampleRate: 24000,
      seconds: 8 / 24000,
      textSignature: documentTextSignature(document()),
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const edited = document();
    edited.sections[1].chunk_texts[2] = "Fourth chunk, edited.";

    const engine = fakeEngine();
    await runSynthesis(
      { document: edited, documentId: "doc-1", variant: "pico" },
      {
        signal: new AbortController().signal,
        engineFactory: () => engine,
        store,
      },
    );

    // The paused run's variant (nano) is kept for the resume, so only the
    // edited chunk is invalid; everything else stays.
    expect(engine.texts).toEqual(["Fourth chunk, edited."]);
    expect((await store.getAudioChunkMeta("doc-1", 0))?.variant).toBe("nano");
  });
});
