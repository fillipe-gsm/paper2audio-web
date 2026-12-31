import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  apiUrl,
  extractDocument,
  request,
} from "../../site/assets/js/app/api.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiUrl", () => {
  it("keeps same-origin paths root-relative", () => {
    expect(apiUrl("/extract")).toBe("/extract");
    expect(apiUrl("extract")).toBe("/extract");
  });
});

/** A minimal recording XHR double for the upload path. */
class FakeXhr {
  constructor() {
    this.status = 0;
    this.responseText = "";
    this.upload = { addEventListener: vi.fn() };
    this.headers = new Map();
    this.open = vi.fn();
    this.setRequestHeader = vi.fn();
    this.send = vi.fn((body) => {
      this.requestBody = body;
    });
    this.addEventListener = (name, handler) => {
      this.handlers ??= {};
      (this.handlers[name] ??= []).push(handler);
    };
    this.removeEventListener = vi.fn();
    this.getResponseHeader = (name) => this.headers.get(name) ?? null;
  }

  emit(name, event) {
    for (const handler of this.handlers?.[name] ?? []) handler(event);
  }

  respondWith(status, body, headers = []) {
    this.status = status;
    this.responseText = body;
    for (const [name, value] of headers) this.headers.set(name, value);
    this.emit("load", {});
  }
}

const FILE = /** @type {any} */ (
  new File(["%PDF-1.4\n% test\n"], "paper.pdf", { type: "application/pdf" })
);

describe("extractDocument", () => {
  it("posts the file to /extract and resolves the document", async () => {
    const xhr = new FakeXhr();
    vi.stubGlobal("XMLHttpRequest", /** @type {any} */ (function () {
      return xhr;
    }));
    const document = { title: "A paper", sections: [] };

    const pending = extractDocument(FILE, {
      turnstileToken: "tok",
    });
    xhr.respondWith(200, JSON.stringify(document));

    await expect(pending).resolves.toStrictEqual(document);
    expect(xhr.open).toHaveBeenCalledWith("POST", "/extract");
    expect(xhr.setRequestHeader).toHaveBeenCalledWith(
      "X-Turnstile-Token",
      "tok",
    );
    expect(xhr.requestBody).toBeInstanceOf(FormData);
  });

  it("omits the Turnstile header when there is no token", async () => {
    const xhr = new FakeXhr();
    vi.stubGlobal("XMLHttpRequest", /** @type {any} */ (function () {
      return xhr;
    }));

    const pending = extractDocument(FILE);
    xhr.respondWith(200, JSON.stringify({ sections: [] }));

    await pending;
    const headerCalls = xhr.setRequestHeader.mock.calls.map((call) => call[0]);
    expect(headerCalls).not.toContain("X-Turnstile-Token");
  });

  it("turns the error envelope into ApiError", async () => {
    const xhr = new FakeXhr();
    vi.stubGlobal("XMLHttpRequest", /** @type {any} */ (function () {
      return xhr;
    }));

    const pending = extractDocument(FILE);
    xhr.respondWith(
      422,
      JSON.stringify({
        error: {
          code: "no_text_layer",
          message: "This PDF has no text layer.",
          retryable: false,
          details: { pages: 0 },
        },
      }),
    );

    await expect(pending).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      code: "no_text_layer",
      retryable: false,
      details: { pages: 0 },
    });
  });

  it("surfaces network failures as retryable", async () => {
    const xhr = new FakeXhr();
    vi.stubGlobal("XMLHttpRequest", /** @type {any} */ (function () {
      return xhr;
    }));

    const pending = extractDocument(FILE);
    xhr.emit("error", {});

    await expect(pending).rejects.toMatchObject({
      name: "ApiError",
      code: "network_error",
      retryable: true,
    });
  });
});

describe("request", () => {
  it("posts JSON bodies and parses JSON responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(request("/feedback", { method: "POST", body: { stage: "x" } }))
      .resolves.toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "/feedback",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("keeps the error envelope mapping for fetch failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "rate_limited", message: "Slow down.", retryable: true },
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": "7",
            },
          },
        ),
      ),
    );

    await expect(request("/feedback", { method: "POST", body: {} })).rejects
      .toMatchObject({
        name: "ApiError",
        status: 429,
        code: "rate_limited",
        retryable: true,
        retryAfterSeconds: 7,
      });
  });
});

describe("ApiError", () => {
  it("defaults to a non-retryable http error", () => {
    const error = new ApiError("boom");
    expect(error.status).toBe(0);
    expect(error.code).toBe("http_error");
    expect(error.retryable).toBe(false);
  });
});
