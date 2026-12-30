import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  clearConversions,
  closeDatabase,
  deleteConversion,
  deleteDatabase,
  getConversion,
  listConversions,
  patchConversion,
  pruneExpired,
  putConversion,
} from "../../site/assets/js/app/storage.js";

function record(documentId, overrides = {}) {
  return {
    documentId,
    title: `Paper ${documentId}`,
    authors: "Ada Lovelace",
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2099-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    pdf: null,
    pdfName: null,
    pdfType: "application/pdf",
    pdfSize: null,
    document: { document_id: documentId },
    estimate: null,
    analysis: {},
    voice: "af_heart",
    maxMinutes: "",
    formats: ["m4b"],
    jobId: null,
    job: null,
    audio: {},
    audioMeta: {},
    ...overrides,
  };
}

describe("history storage", () => {
  beforeEach(async () => {
    await deleteDatabase();
  });

  afterAll(async () => {
    await deleteDatabase();
    await closeDatabase();
  });

  it("stores and reads a conversion", async () => {
    await putConversion(record("doc_a"));

    const stored = await getConversion("doc_a");
    expect(stored).toMatchObject({
      documentId: "doc_a",
      title: "Paper doc_a",
      voice: "af_heart",
    });
  });

  it("stores binary PDF and audio data as ArrayBuffers", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.4").buffer;
    const audio = new TextEncoder().encode("audio").buffer;
    await putConversion(
      record("doc_a", {
        pdf,
        pdfSize: 8,
        audio: { m4b: audio },
        audioMeta: {
          m4b: {
            filename: "paper.m4b",
            contentType: "audio/mp4",
            bytes: 5,
            savedAt: "2026-01-01T00:00:00.000Z",
          },
        },
      }),
    );

    const stored = await getConversion("doc_a");
    expect(stored?.pdf).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(stored.pdf).byteLength).toBe(8);
    expect(stored?.audio.m4b).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(stored.audio.m4b).byteLength).toBe(5);
  });

  it("patches a conversion without losing other fields", async () => {
    await putConversion(record("doc_a"));

    const patched = await patchConversion("doc_a", {
      estimate: { selection: { selected_sections: 2 } },
      job: { job_id: "job_a", status: "running" },
    });

    expect(patched?.title).toBe("Paper doc_a");
    expect(patched?.estimate.selection.selected_sections).toBe(2);
    expect(patched?.job.job_id).toBe("job_a");
  });

  it("lists newest first and deletes by id", async () => {
    await putConversion(record("doc_a", { updatedAt: "2026-01-01T00:00:00.000Z" }));
    await putConversion(record("doc_b", { updatedAt: "2026-02-01T00:00:00.000Z" }));

    const listed = await listConversions();
    expect(listed.map((item) => item.documentId)).toEqual(["doc_b", "doc_a"]);

    await deleteConversion("doc_b");
    expect(await getConversion("doc_b")).toBeNull();
  });

  it("prunes expired records", async () => {
    await putConversion(
      record("expired", { expiresAt: "2000-01-01T00:00:00.000Z" }),
    );
    await putConversion(record("valid"));

    const result = await pruneExpired(Date.parse("2030-01-01T00:00:00.000Z"), 20);

    expect(result.removed).toBe(1);
    expect(result.kept.map((item) => item.documentId)).toEqual(["valid"]);
    expect(await getConversion("expired")).toBeNull();
  });

  it("keeps only the newest N records", async () => {
    await putConversion(record("old", { updatedAt: "2026-01-01T00:00:00.000Z" }));
    await putConversion(record("middle", { updatedAt: "2026-02-01T00:00:00.000Z" }));
    await putConversion(record("new", { updatedAt: "2026-03-01T00:00:00.000Z" }));

    const result = await pruneExpired(Date.parse("2030-01-01T00:00:00.000Z"), 2);

    expect(result.removed).toBe(1);
    expect(result.kept.map((item) => item.documentId)).toEqual(["new", "middle"]);
    expect(await getConversion("old")).toBeNull();
  });

  it("clears everything", async () => {
    await putConversion(record("doc_a"));
    await putConversion(record("doc_b"));

    await clearConversions();
    expect(await listConversions()).toEqual([]);
  });
});
