import { config } from "./config.js";

/**
 * The extraction service contract (see paper2audio-extraction).
 *
 * @typedef {Object} ExtractedSection
 * @property {string} id
 * @property {string} kind
 * @property {string} label
 * @property {string} title
 * @property {number} level
 * @property {number} start_page
 * @property {number} end_page
 * @property {string} text
 * @property {string[]} chunk_texts
 * @property {number} chars
 * @property {number} estimated_minutes
 *
 * @typedef {Object} ExtractionDocument
 * @property {number} analysis_version
 * @property {string} title
 * @property {string} authors
 * @property {string} abstract
 * @property {string} keywords
 * @property {string} slug
 * @property {Record<string, string>} metadata
 * @property {{ ocr_used: boolean, fallback_title: boolean, warnings: string[] }} report
 * @property {number} estimated_minutes
 * @property {ExtractedSection[]} sections
 */

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string, retryable?: boolean, details?: any, retryAfterSeconds?: number | null }} [options]
   */
  constructor(message, options = {}) {
    super(message);
    this.name = "ApiError";
    this.status = options.status ?? 0;
    this.code = options.code ?? "http_error";
    this.retryable = Boolean(options.retryable);
    this.details = options.details ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

/**
 * @param {string} path
 * @returns {string}
 */
export function apiUrl(path) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${config.apiBase}${clean}`;
}

/**
 * @param {any} payload
 * @param {number} status
 * @param {Response | XMLHttpRequest} response
 * @returns {ApiError}
 */
function errorFromPayload(payload, status, response) {
  const envelope = payload?.error ?? {};
  const isXhr =
    typeof XMLHttpRequest !== "undefined" && response instanceof XMLHttpRequest;
  const rawRetryAfter = isXhr
    ? /** @type {XMLHttpRequest} */ (response).getResponseHeader("retry-after")
    : /** @type {Response} */ (response).headers?.get("retry-after");
  const retryAfter =
    rawRetryAfter && Number.isFinite(Number(rawRetryAfter))
      ? Number(rawRetryAfter)
      : null;

  const fallback =
    status === 413
      ? "The upload is larger than the service accepts."
      : status === 502 || status === 503 || status === 504
        ? "The extraction service is temporarily unavailable."
        : `The service returned ${status}.`;

  return new ApiError(envelope.message || fallback, {
    status,
    code: envelope.code || "http_error",
    retryable: Boolean(envelope.retryable),
    details: envelope.details ?? null,
    retryAfterSeconds: retryAfter,
  });
}

/**
 * @param {Response | XMLHttpRequest} response
 * @returns {Promise<any>}
 */
async function parseJsonBody(response) {
  if (response instanceof XMLHttpRequest) {
    try {
      return response.responseText ? JSON.parse(response.responseText) : null;
    } catch {
      return null;
    }
  }
  const type = response.headers?.get("content-type") ?? "";
  if (!type.includes("application/json")) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Generic JSON request helper. Only the feedback page still uses it; the
 * feedback endpoint itself needs wiring to the v2 service in its own pass.
 *
 * @param {string} path
 * @param {{ method?: string, body?: any, headers?: Record<string, string>, signal?: AbortSignal, timeoutMs?: number }} [options]
 * @returns {Promise<any>}
 */
export async function request(path, options = {}) {
  const {
    method = "GET",
    body,
    headers = {},
    signal,
    timeoutMs = 20_000,
  } = options;
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  /** @type {RequestInit} */
  const init = {
    method,
    cache: "no-store",
    headers: { Accept: "application/json", ...headers },
    signal: controller.signal,
  };
  if (body !== undefined) {
    init.headers = {
      ...init.headers,
      "Content-Type": "application/json",
    };
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(apiUrl(path), init);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timedOut) {
      throw new ApiError("The extraction service took too long to respond.", {
        code: "timeout",
        retryable: true,
      });
    }
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Could not reach the extraction service.", {
      code: "network_error",
      retryable: true,
    });
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }

  const payload = await parseJsonBody(response);
  if (!response.ok) {
    throw errorFromPayload(payload, response.status, response);
  }
  return payload;
}

/**
 * Upload a PDF for extraction with upload progress. XHR is still the
 * portable way to get upload progress; fetch does not expose it in most
 * browsers.
 *
 * @param {File} file
 * @param {{ turnstileToken?: string | null, onProgress?: (fraction: number) => void, signal?: AbortSignal }} [options]
 * @returns {Promise<ExtractionDocument>}
 */
export function extractDocument(file, options = {}) {
  const { turnstileToken, onProgress, signal } = options;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/extract"));
    xhr.responseType = "text";
    xhr.setRequestHeader("Accept", "application/json");
    if (turnstileToken) {
      xhr.setRequestHeader("X-Turnstile-Token", turnstileToken);
    }

    const abort = () => xhr.abort();
    signal?.addEventListener("abort", abort, { once: true });

    xhr.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      onProgress?.(event.loaded / event.total);
    });

    xhr.addEventListener("load", () => {
      signal?.removeEventListener("abort", abort);
      let payload = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(/** @type {ExtractionDocument} */ (payload));
        return;
      }
      reject(errorFromPayload(payload, xhr.status, xhr));
    });

    xhr.addEventListener("error", () => {
      signal?.removeEventListener("abort", abort);
      reject(
        new ApiError("Could not reach the extraction service.", {
          code: "network_error",
          retryable: true,
        }),
      );
    });

    xhr.addEventListener("abort", () => {
      signal?.removeEventListener("abort", abort);
      reject(new DOMException("Upload cancelled", "AbortError"));
    });

    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });
}
