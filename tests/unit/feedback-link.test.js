import { describe, expect, it } from "vitest";

import { feedbackUrl } from "../../site/assets/js/app/feedback-link.js";

describe("feedbackUrl", () => {
  it("links an extraction report with only the document id", () => {
    expect(feedbackUrl("extraction", "doc_test")).toBe(
      "/feedback/#stage=extraction&document_id=doc_test",
    );
  });

  it("links an audio report with the document and job ids", () => {
    expect(feedbackUrl("audio", "doc_test", "job_test")).toBe(
      "/feedback/#stage=audio&document_id=doc_test&job_id=job_test",
    );
  });

  it("encodes ids instead of concatenating them raw", () => {
    expect(feedbackUrl("extraction", "doc /?#&")).toBe(
      "/feedback/#stage=extraction&document_id=doc+%2F%3F%23%26",
    );
  });

  it("omits a missing job id", () => {
    expect(feedbackUrl("audio", "doc_test")).toBe(
      "/feedback/#stage=audio&document_id=doc_test",
    );
  });
});
