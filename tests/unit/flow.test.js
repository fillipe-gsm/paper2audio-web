import { describe, expect, it } from "vitest";

import {
  DEFAULT_ANALYSIS,
  defaultOptions,
  initialState,
  viewOf,
} from "../../site/assets/js/app/flow.js";

const capabilities = {
  defaults: { voice: "af_heart", formats: ["m4b"] },
  languages: [
    {
      code: "a",
      label: "American English",
      default_voice: "af_heart",
      voices: ["af_heart", "am_adam"],
    },
  ],
};

describe("viewOf", () => {
  it("shows the boot screen first", () => {
    expect(viewOf(initialState())).toBe("boot");
  });

  it("derives the view from the document and job", () => {
    const state = initialState();
    state.boot = "ready";
    expect(viewOf(state)).toBe("upload");

    state.document = { document_id: "doc_a" };
    expect(viewOf(state)).toBe("paper");

    state.job = { job_id: "job_a", status: "running" };
    expect(viewOf(state)).toBe("job");

    state.job.status = "succeeded";
    expect(viewOf(state)).toBe("result");
  });

  it("treats failed and cancelled jobs as finished", () => {
    const state = initialState();
    state.boot = "ready";
    state.job = { job_id: "job_a", status: "failed" };
    expect(viewOf(state)).toBe("result");
    state.job.status = "cancelled";
    expect(viewOf(state)).toBe("result");
  });
});

describe("defaultOptions", () => {
  it("uses the configured default voice and formats", () => {
    const options = defaultOptions(capabilities, [
      { id: "af_heart" },
      { id: "am_adam" },
    ]);

    expect(options.voice).toBe("af_heart");
    expect(options.formats).toEqual(["m4b"]);
    expect(options.maxMinutes).toBe("");
    expect(options.analysis).toEqual(DEFAULT_ANALYSIS);
    expect(options.analysis).not.toBe(DEFAULT_ANALYSIS);
  });

  it("falls back to the first available voice", () => {
    const options = defaultOptions(
      { ...capabilities, defaults: { voice: "pf_dora", formats: ["mp3", "m4b"] } },
      [{ id: "af_heart" }],
    );

    expect(options.voice).toBe("af_heart");
    expect(options.formats).toEqual(["mp3", "m4b"]);
  });

  it("falls back to the capability default when the catalog is empty", () => {
    const options = defaultOptions(capabilities, []);
    expect(options.voice).toBe("af_heart");
  });
});
