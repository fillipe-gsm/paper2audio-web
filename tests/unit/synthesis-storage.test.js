import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  clearConversions,
  deleteAudioChunks,
  deleteConversion,
  deleteSynthesisState,
  completedChunkCount,
  deleteDatabase,
  getSynthesisState,
  listAudioChunks,
  putAudioChunk,
  putConversion,
  putSynthesisState,
} from "../../site/assets/js/app/storage.js";

function chunk(documentId, index, overrides = {}) {
  return {
    documentId,
    index,
    pcm: new Int16Array([index + 1, index + 2]).buffer,
    seconds: 1.5 + index,
    ...overrides,
  };
}

function state(documentId, overrides = {}) {
  return {
    documentId,
    status: "in_progress",
    engine: "kitten-tts-2-web",
    variant: "nano",
    weights: "int4",
    voice: "en-us-calm",
    totalChunks: 4,
    completedChunks: 2,
    sampleRate: 24000,
    seconds: 12,
    ...overrides,
  };
}

describe("synthesis storage (db v3)", () => {
  beforeEach(async () => {
    await deleteDatabase();
  });

  afterAll(async () => {
    await deleteDatabase();
  });

  it("keeps v2 conversion records when upgrading to v3", async () => {
    // Opening on the old version first simulates an existing v2 install.
    const record = {
      documentId: "legacy-1",
      title: "Legacy paper",
      authors: "",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      pdf: null,
      pdfName: null,
      pdfType: "application/pdf",
      pdfSize: null,
      document: { slug: "legacy" },
    };
    await putConversion(record);
    expect(await getSynthesisState("legacy-1")).toBeNull();
    expect(await listAudioChunks("legacy-1")).toEqual([]);
  });

  it("stores and lists audio chunks in index order", async () => {
    await putAudioChunk(chunk("doc-1", 2));
    await putAudioChunk(chunk("doc-1", 0));
    await putAudioChunk(chunk("doc-1", 1));
    await putAudioChunk(chunk("doc-2", 0));

    const rows = await listAudioChunks("doc-1");
    expect(rows.map((row) => row.index)).toEqual([0, 1, 2]);
    expect(new Int16Array(rows[0].pcm)[0]).toBe(1);
    expect(rows[0].seconds).toBe(1.5);
  });

  it("counts contiguous completed chunks for resume", async () => {
    await putAudioChunk(chunk("doc-1", 0));
    await putAudioChunk(chunk("doc-1", 1));
    await putAudioChunk(chunk("doc-1", 3));

    expect(await completedChunkCount("doc-1", 4)).toBe(2);
    expect(await completedChunkCount("doc-1", 2)).toBe(2);
    expect(await completedChunkCount("doc-1", 0)).toBe(0);
    expect(await completedChunkCount("doc-9", 5)).toBe(0);
  });

  it("deletes chunks and synthesis state with the conversion", async () => {
    await putConversion({ documentId: "doc-1" });
    await putAudioChunk(chunk("doc-1", 0));
    await putSynthesisState(state("doc-1"));

    await deleteConversion("doc-1");

    expect(await listAudioChunks("doc-1")).toEqual([]);
    expect(await getSynthesisState("doc-1")).toBeNull();
  });

  it("round-trips synthesis state", async () => {
    await putSynthesisState(state("doc-1"));
    expect(await getSynthesisState("doc-1")).toMatchObject({
      status: "in_progress",
      completedChunks: 2,
    });

    await putSynthesisState(state("doc-1", { status: "done", completedChunks: 4 }));
    expect((await getSynthesisState("doc-1"))?.status).toBe("done");

    await deleteSynthesisState("doc-1");
    expect(await getSynthesisState("doc-1")).toBeNull();
  });

  it("removes only the requested document's chunks", async () => {
    await putAudioChunk(chunk("doc-1", 0));
    await putAudioChunk(chunk("doc-2", 0));

    await deleteAudioChunks("doc-1");

    expect(await listAudioChunks("doc-1")).toEqual([]);
    expect(await listAudioChunks("doc-2")).toHaveLength(1);
  });

  it("clears everything on clearConversions", async () => {
    await putConversion({ documentId: "doc-1" });
    await putAudioChunk(chunk("doc-1", 0));
    await putSynthesisState(state("doc-1"));

    await clearConversions();

    expect(await listAudioChunks("doc-1")).toEqual([]);
    expect(await getSynthesisState("doc-1")).toBeNull();
  });
});
