import { beforeEach, describe, expect, it, vi } from "vitest";

const assembleAudiobook = vi.fn();
const assembleSectionAudio = vi.fn();

vi.mock("../../site/assets/js/app/synthesis/m4b/assemble.js", () => ({
  assembleAudiobook: (...args) => assembleAudiobook(...args),
  assembleSectionAudio: (...args) => assembleSectionAudio(...args),
  SECTION_PAUSE_SECONDS: 1.5,
  AAC_BITRATE: 64_000,
}));

const { createActions, initialState } = await import(
  "../../site/assets/js/app/flow.js"
);
const { createStore } = await import("../../site/assets/js/app/state.js");
const storage = await import("../../site/assets/js/app/storage.js");

const DOCUMENT = {
  slug: "export-paper",
  title: "Export paper",
  authors: "Ada Lovelace",
  sections: [
    { label: "1. Intro", chunk_texts: ["a", "b"] },
    { label: "2. Method", chunk_texts: ["c"] },
  ],
};

async function bootstrap() {
  const store = createStore(initialState());
  const actions = createActions(store);
  store.set({
    document: DOCUMENT,
    documentId: "export-paper-abc12345",
    synthesis: {
      status: "done",
      completed: 3,
      total: 3,
      seconds: 12,
      sectionTitle: "",
      variant: "nano",
    },
    audioOpen: true,
    audioUrl: "blob:x",
  });
  await storage.putSynthesisState({
    documentId: "export-paper-abc12345",
    status: "done",
    engine: "kitten-tts-2-web",
    variant: "nano",
    weights: "int4",
    voice: "en-us-calm",
    totalChunks: 3,
    completedChunks: 3,
    sampleRate: 24000,
    seconds: 12,
  });

  return { store, actions };
}

beforeEach(async () => {
  assembleAudiobook.mockReset();
  assembleSectionAudio.mockReset();
  await storage.deleteDatabase();
});

describe("export flow actions", () => {
  it("exports the full audiobook with streaming section sources", async () => {
    assembleAudiobook.mockResolvedValue({
      blob: new Blob(["M4B"]),
      durationSeconds: 12,
      chapters: [],
    });
    const { store, actions } = await bootstrap();

    await actions.downloadAudiobook();

    expect(assembleAudiobook).toHaveBeenCalledTimes(1);
    const [sources, options] = assembleAudiobook.mock.calls[0];
    expect(sources.map((source) => source.title)).toEqual([
      "1. Intro",
      "2. Method",
    ]);
    expect(sources.map((source) => source.chunkCount)).toEqual([2, 1]);
    expect(options.sampleRate).toBe(24000);
    expect(options.title).toBe("Export paper");

    // Sources read checkpoints through IndexedDB.
    const chunk = {
      documentId: "export-paper-abc12345",
      index: 1,
      pcm: new Int16Array([1, 2]).buffer,
      seconds: 0.1,
    };
    await storage.putAudioChunk(chunk);
    const read = await sources[0].readChunk(1);
    expect(new Int16Array(read)[0]).toBe(1);

    expect(store.get().exporting).toBeNull();
    expect(store.get().notice).toContain("downloaded");
  });

  it("exports one section without chapters", async () => {
    assembleSectionAudio.mockResolvedValue({
      blob: new Blob(["M4B"]),
      durationSeconds: 4,
    });
    const { store, actions } = await bootstrap();

    await actions.downloadSectionM4B(1);

    expect(assembleSectionAudio).toHaveBeenCalledTimes(1);
    const [source, options] = assembleSectionAudio.mock.calls[0];
    expect(source.title).toBe("2. Method");
    expect(source.chunkCount).toBe(1);
    expect(options.title).toBe("Export paper");
    expect(store.get().exporting).toBeNull();
  });

  it("shows progress while exporting", async () => {
    assembleAudiobook.mockImplementation(async (_sources, options) => {
      options.onProgress({ done: 1, total: 3 });
      const during = store.get().exporting;
      options.onProgress({ done: 2, total: 3 });
      return { blob: new Blob(["M4B"]), durationSeconds: 1, chapters: [] };
    });
    let store;
    let during;
    assembleAudiobook.mockImplementation(async (_sources, options) => {
      options.onProgress({ done: 1, total: 3 });
      during = store.get().exporting;
      options.onProgress({ done: 3, total: 3 });
      return { blob: new Blob(["M4B"]), durationSeconds: 1, chapters: [] };
    });
    const boot = await bootstrap();
    store = boot.store;
    await boot.actions.downloadAudiobook();

    expect(during).toMatchObject({ active: true, done: 1, total: 3 });
    expect(store.get().exporting).toBeNull();
  });

  it("surfaces the encoding-unsupported fallback", async () => {
    const error = new Error("no aac");
    error.code = "encoding_unsupported";
    assembleAudiobook.mockRejectedValue(error);
    const { store, actions } = await bootstrap();

    await actions.downloadAudiobook();

    expect(store.get().error).toMatchObject({
      code: "encoding_unsupported",
      scope: "synthesis",
      retryable: false,
    });
    expect(store.get().exporting).toBeNull();
  });

  it("refuses to export while conversion is not done", async () => {
    const { store, actions } = await bootstrap();
    store.set({
      synthesis: {
        status: "paused",
        completed: 1,
        total: 3,
        seconds: 3,
        sectionTitle: "",
        variant: "nano",
      },
    });

    await actions.downloadAudiobook();

    expect(assembleAudiobook).not.toHaveBeenCalled();
    expect(store.get().exporting).toBeNull();
  });

  it("blocks re-entry while an export is running", async () => {
    let release;
    assembleAudiobook.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { store, actions } = await bootstrap();

    const first = actions.downloadAudiobook();
    await vi.waitFor(() => expect(assembleAudiobook).toHaveBeenCalledTimes(1));
    await actions.downloadSectionM4B(0);
    expect(assembleSectionAudio).not.toHaveBeenCalled();
    expect(store.get().exporting?.active).toBe(true);

    release({ blob: new Blob(["M4B"]), durationSeconds: 1, chapters: [] });
    await first;
    expect(store.get().exporting).toBeNull();
  });
});
