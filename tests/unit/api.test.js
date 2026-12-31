import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  api,
  apiUrl,
  fetchAudio,
  request,
} from "../../site/assets/js/app/api.js";

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("apiUrl", () => {
  it("keeps same-origin paths root-relative", () => {
    expect(apiUrl("/v1/voices")).toBe("/v1/voices");
    expect(apiUrl("v1/voices")).toBe("/v1/voices");
  });
});

describe("request", () => {
  it("returns parsed JSON and sends same-origin credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        voices: [{ id: "af_heart", name: "Heart", language: "en_US" }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const catalog = await api.voices();

    expect(catalog.voices[0].id).toBe("af_heart");
    expect(fetchMock).toHaveBeenCalledWith(
      "/v1/voices",
      expect.objectContaining({
        credentials: "same-origin",
        method: "GET",
      }),
    );
  });

  it("turns the API error envelope into ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "invalid_pdf",
              message: "This PDF has no text layer.",
              retryable: false,
              details: { pages: 0 },
            },
          },
          422,
        ),
      ),
    );

    await expect(api.estimate("doc_a", { voice: "af_heart", maxSeconds: null }))
      .rejects.toMatchObject({
        name: "ApiError",
        status: 422,
        code: "invalid_pdf",
        retryable: false,
        details: { pages: 0 },
      });
  });

  it("tolerates a missing details field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "job_not_found",
              message: "unknown job",
              retryable: false,
            },
          },
          404,
        ),
      ),
    );

    await expect(request("/v1/jobs/missing")).rejects.toMatchObject({
      code: "job_not_found",
      details: null,
    });
  });

  it("handles a non-JSON proxy error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<html>bad gateway</html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
      ),
    );

    await expect(request("/v1/capabilities")).rejects.toMatchObject({
      status: 502,
      code: "http_error",
      message: "The conversion service is temporarily unavailable.",
    });
  });

  it("parses Retry-After", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "upload_limit_reached",
              message: "too many uploads",
              retryable: false,
            },
          },
          429,
          { "Retry-After": "3600" },
        ),
      ),
    );

    const error = await request("/v1/documents", { method: "POST" }).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.retryAfterSeconds).toBe(3600);
  });

  it("returns null for 204", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );

    await expect(api.deleteDocument("doc_a")).resolves.toBeNull();
  });

  it("reports a network error as retryable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));

    await expect(api.capabilities()).rejects.toMatchObject({
      code: "network_error",
      retryable: true,
    });
  });

  it("times out a request that never settles", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      ),
    );

    const pending = request("/v1/capabilities", { timeoutMs: 1000 });
    const assertion = expect(pending).rejects.toMatchObject({
      code: "timeout",
      retryable: true,
    });

    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });
});

describe("fetchAudio", () => {
  it("returns the blob and filename", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new Blob(["fake-audio"]), {
          status: 200,
          headers: {
            "Content-Type": "audio/mp4",
            "Content-Disposition": 'attachment; filename="deep-learning.m4b"',
          },
        }),
      ),
    );

    const file = await fetchAudio("job_a", "m4b");
    expect(file.filename).toBe("deep-learning.m4b");
    expect(file.contentType).toBe("audio/mp4");
    expect(file.blob.size).toBeGreaterThan(0);
  });
});
