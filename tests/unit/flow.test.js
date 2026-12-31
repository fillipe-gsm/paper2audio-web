import { describe, expect, it } from "vitest";

import { initialState, viewOf } from "../../site/assets/js/app/flow.js";

describe("viewOf", () => {
  it("starts on the upload view without any server round trip", () => {
    expect(viewOf(initialState())).toBe("upload");
  });

  it("moves to the review view once a document is extracted", () => {
    const state = initialState();
    state.document = { slug: "some-paper", sections: [] };
    state.documentId = "some-paper-abc123";
    expect(viewOf(state)).toBe("review");
  });
});

describe("initialState", () => {
  it("tracks the local record id alongside the document", () => {
    const state = initialState();
    expect(state.document).toBeNull();
    expect(state.documentId).toBeNull();
    expect(state.upload.active).toBe(false);
    expect(state.history).toEqual([]);
  });
});
