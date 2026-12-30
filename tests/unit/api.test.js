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
    expect(apiUrl("/v1/account")).toBe("/v1/account");
    expect(apiUrl("v1/account")).toBe("/v1/account");
  });
});

describe("request", () => {
  it("returns parsed JSON and sends same-origin credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        anonymous: true,
        email: null,
        free_credits_remaining: 1,
        purchased_credits: 0,
        available_credits: 1,
        credits_per_day: 1,
        max_pending_jobs: null,
        resets_at: "2026-01-02T00:00:00.000Z",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const account = await api.account();

    expect(account.available_credits).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/v1/account",
      expect.objectContaining({
        credentials: "same-origin",
        method: "GET",
      }),
    );
  });

  it("posts to logout and accepts an empty response", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.logout()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/auth/logout",
      expect.objectContaining({
        credentials: "same-origin",
        method: "POST",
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
              code: "insufficient_credits",
              message: "No credits for even the first section.",
              retryable: false,
              details: { available_credits: 0 },
            },
          },
          402,
        ),
      ),
    );

    await expect(api.estimate("doc_a", { voice: "af_heart", maxSeconds: null }))
      .rejects.toMatchObject({
        name: "ApiError",
        status: 402,
        code: "insufficient_credits",
        retryable: false,
        details: { available_credits: 0 },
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
