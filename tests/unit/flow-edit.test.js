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

const { createActions, initialState } = await import(
  "../../site/assets/js/app/flow.js"
);
const { createStore } = await import("../../site/assets/js/app/state.js");
const storage = await import("../../site/assets/js/app/storage.js");

async function bootstrap() {
  const store = createStore(initialState());
  const actions = createActions(store);
  // The record exists in local history, as it would after extraction.
  await storage.putConversion({
    documentId: "tiny-paper-abc12345",
    title: "Tiny paper",
    authors: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    pdf: null,
    pdfName: null,
    pdfType: null,
    pdfSize: null,
    document: {
      slug: "tiny-paper",
      title: "Tiny paper",
      estimated_minutes: 0.1,
      sections: [
        { label: "Abstract", chunk_texts: ["Hello world.", "Second paragraph."] },
        { label: "1 Introduction", chunk_texts: ["Third paragraph."] },
      ],
    },
  });
  store.set({
    document: {
      slug: "tiny-paper",
      title: "Tiny paper",
      estimated_minutes: 0.1,
      sections: [
        {
          label: "Abstract",
          chunk_texts: ["Hello world.", "Second paragraph."],
        },
        { label: "1 Introduction", chunk_texts: ["Third paragraph."] },
      ],
    },
    documentId: "tiny-paper-abc12345",
  });
  return { store, actions };
}

beforeEach(async () => {
  runSynthesis.mockReset();
  await storage.deleteDatabase();
});

describe("review edit actions", () => {
  it("edits chunk texts and section titles without touching other data", async () => {
    const { store, actions } = await bootstrap();

    actions.editChunkText(0, 1, "Second paragraph, fixed.");
    actions.editSectionTitle(1, "1 Background");

    const document = store.get().document;
    expect(document.sections[0].chunk_texts[1]).toBe(
      "Second paragraph, fixed.",
    );
    expect(document.sections[0].chunk_texts[0]).toBe("Hello world.");
    expect(document.sections[1].label).toBe("1 Background");
  });

  it("adds and removes paragraphs structurally", async () => {
    const { store, actions } = await bootstrap();

    actions.addChunk(0);
    expect(store.get().document.sections[0].chunk_texts).toHaveLength(3);

    actions.removeChunk(0, 0);
    expect(store.get().document.sections[0].chunk_texts).toEqual([
      "Second paragraph.",
      "",
    ]);
    expect(store.get().documentEdits).toBeGreaterThan(0);
  });

  it("recomputes duration estimates from the edited text", async () => {
    const { store, actions } = await bootstrap();

    // The extraction service models 15 characters per second of audio.
    actions.editChunkText(0, 0, "x".repeat(900)); // 60 s
    actions.editChunkText(0, 1, "y".repeat(450)); // 30 s

    const sections = store.get().document.sections;
    expect(sections[0].estimated_minutes).toBe(1.5);
    expect(sections[1].estimated_minutes).toBe(0); // 15 chars ≈ 1 s
    expect(store.get().document.estimated_minutes).toBe(1.5);
  });

  it("autosaves edits to local history (debounced)", async () => {
    const { actions } = await bootstrap();

    actions.editChunkText(0, 0, "Autosaved text.");
    // The persist is debounced; IndexedDB needs real timers in this suite.
    await new Promise((resolve) => setTimeout(resolve, 700));

    const record = await storage.getConversion("tiny-paper-abc12345");
    expect(record?.document.sections[0].chunk_texts[0]).toBe(
      "Autosaved text.",
    );
    expect(record?.document.sections[1].chunk_texts).toEqual([
      "Third paragraph.",
    ]);
  });

  it("does not persist edits after the document changed", async () => {
    const { store, actions } = await bootstrap();

    actions.editChunkText(0, 0, "Text for the old document.");
    // A new extraction replaces the active document before the timer fires.
    store.set({
      documentId: "other-paper-xyz",
      document: { slug: "other-paper", title: "Other", sections: [] },
    });
    await new Promise((resolve) => setTimeout(resolve, 700));

    const old = await storage.getConversion("tiny-paper-abc12345");
    expect(old?.document.sections[0].chunk_texts[0]).toBe("Hello world.");
  });

  it("tracks which section editors are expanded without re-rendering", async () => {
    const { store, actions } = await bootstrap();

    actions.toggleSection(1);
    expect(store.get().expandedSections).toEqual([1]);

    actions.toggleSection(1);
    expect(store.get().expandedSections).toEqual([]);
  });
});
