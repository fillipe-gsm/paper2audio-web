import { describe, expect, it } from "vitest";

import { ApiError } from "../../site/assets/js/app/api.js";
import {
  buildFeedbackPayload,
  describeFeedbackError,
  parseFeedbackContext,
} from "../../site/assets/js/feedback.js";

describe("parseFeedbackContext", () => {
  it("reads an extraction report from a fragment without a job", () => {
    const context = parseFeedbackContext(
      "#stage=extraction&document_id=doc_123",
    );

    expect(context).toEqual({
      documentId: "doc_123",
      jobId: null,
      stage: "extraction",
      error: null,
    });
  });

  it("reads an audio report with both ids", () => {
    const context = parseFeedbackContext(
      "?stage=audio&document_id=doc_123&job_id=job_456",
    );

    expect(context).toEqual({
      documentId: "doc_123",
      jobId: "job_456",
      stage: "audio",
      error: null,
    });
  });

  it("infers audio when a job id is present but the stage is missing", () => {
    const context = parseFeedbackContext(
      "?document_id=doc_123&job_id=job_456",
    );

    expect(context.stage).toBe("audio");
    expect(context.error).toBeNull();
  });

  it("rejects an audio link without a job id", () => {
    const context = parseFeedbackContext(
      "?stage=audio&document_id=doc_123",
    );

    expect(context.error).toBe("missing_job");
  });

  it("rejects a link without a document id", () => {
    expect(parseFeedbackContext("?stage=extraction").error).toBe(
      "missing_document",
    );
    expect(parseFeedbackContext("?job_id=job_456").error).toBe(
      "missing_document",
    );
  });

  it("distinguishes a bare visit from an incomplete link", () => {
    expect(parseFeedbackContext("").error).toBe("missing_context");
  });

  it("ignores an unknown stage and falls back to extraction", () => {
    const context = parseFeedbackContext(
      "?stage=banana&document_id=doc_123",
    );

    expect(context.stage).toBe("extraction");
    expect(context.error).toBeNull();
  });

  it("trims ids and rejects ids longer than the API allows", () => {
    expect(
      parseFeedbackContext("?document_id=%20doc_123%20").documentId,
    ).toBe("doc_123");
    expect(
      parseFeedbackContext(`?document_id=${"x".repeat(65)}`).error,
    ).toBe("missing_document");
  });
});

describe("buildFeedbackPayload", () => {
  const extraction = {
    documentId: "doc_123",
    jobId: "job_456",
    stage: "extraction",
    error: null,
  };

  it("omits the job id for extraction even when the link has one", () => {
    const payload = buildFeedbackPayload(extraction, "extraction", {
      category: "wrong_sections",
      message: " Section 2 is missing. ",
      contact: " reader@example.com ",
    });

    expect(payload).toEqual({
      document_id: "doc_123",
      stage: "extraction",
      category: "wrong_sections",
      message: "Section 2 is missing.",
      contact: "reader@example.com",
    });
    expect(payload).not.toHaveProperty("job_id");
  });

  it("includes the job id and omits empty optional fields for audio", () => {
    const payload = buildFeedbackPayload(
      { ...extraction, stage: "audio" },
      "audio",
      { category: "audio_glitch", message: "  ", contact: "" },
    );

    expect(payload).toEqual({
      document_id: "doc_123",
      job_id: "job_456",
      stage: "audio",
      category: "audio_glitch",
    });
    expect(payload).not.toHaveProperty("message");
    expect(payload).not.toHaveProperty("contact");
  });
});

describe("describeFeedbackError", () => {
  it("explains an expired document or job", () => {
    const message = describeFeedbackError(
      new ApiError("unknown document", { status: 404 }),
    );

    expect(message).toMatch(/could not be found/i);
    expect(message).toMatch(/upload is still available/i);
  });

  it("uses the daily reset time for a rate limit", () => {
    const message = describeFeedbackError(
      new ApiError("limit", {
        status: 429,
        details: { resets_at: "2026-12-06T00:00:00.000000Z" },
      }),
    );

    expect(message).toMatch(/today's feedback limit/i);
    expect(message).toMatch(/try again after/i);
  });

  it("falls back to tomorrow when the reset time is missing", () => {
    const message = describeFeedbackError(
      new ApiError("limit", { status: 429, details: {} }),
    );

    expect(message).toMatch(/tomorrow/i);
  });

  it("explains a validation failure", () => {
    const message = describeFeedbackError(
      new ApiError("invalid", { status: 422 }),
    );

    expect(message).toMatch(/category and comment/i);
  });

  it("explains a network failure", () => {
    const message = describeFeedbackError(
      new ApiError("offline", { status: 0 }),
    );

    expect(message).toMatch(/check your connection/i);
  });

  it("falls back to the API message for other failures", () => {
    expect(
      describeFeedbackError(
        new ApiError("The service is unavailable.", { status: 503 }),
      ),
    ).toBe("The service is unavailable.");
  });
});
