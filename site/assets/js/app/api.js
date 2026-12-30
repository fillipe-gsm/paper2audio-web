import { config } from "./config.js";

/**
 * @typedef {import("./api-schema.js").components["schemas"]["Capabilities"]} Capabilities
 * @typedef {import("./api-schema.js").components["schemas"]["AccountResponse"]} AccountResponse
 * @typedef {import("./api-schema.js").components["schemas"]["VoicesResponse"]} VoicesResponse
 * @typedef {import("./api-schema.js").components["schemas"]["DocumentResponse"]} DocumentResponse
 * @typedef {import("./api-schema.js").components["schemas"]["EstimateResponse"]} EstimateResponse
 * @typedef {import("./api-schema.js").components["schemas"]["JobResponse"]} JobResponse
 * @typedef {{ documentId: string, voice: string, maxSeconds: number | null, formats: string[], idempotencyKey: string }} CreateJobInput
 * @typedef {{ blob: Blob, filename: string, contentType: string }} AudioFile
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
 * @param {Response} response
 * @returns {Promise<any>}
 */
async function parseJsonBody(response) {
  if (response.status === 204) return null;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * @param {Response} response
 * @returns {number | null}
 */
function retryAfterSeconds(response) {
  const raw = response.headers.get("retry-after");
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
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
  const retryAfter = isXhr
    ? numberOrNull(
        /** @type {XMLHttpRequest} */ (response).getResponseHeader("retry-after"),
      )
    : retryAfterSeconds(/** @type {Response} */ (response));

  const fallback =
    status === 413
      ? "The upload is larger than the service accepts."
      : status === 502 || status === 503 || status === 504
        ? "The conversion service is temporarily unavailable."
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
 * @param {string | null} raw
 * @returns {number | null}
 */
function numberOrNull(raw) {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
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
    credentials: "same-origin",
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
      throw new ApiError("The conversion service took too long to respond.", {
        code: "timeout",
        retryable: true,
      });
    }
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Could not reach the conversion service.", {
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
 * Upload a PDF with progress. XHR is still the portable way to get upload
 * progress; fetch does not expose it in most browsers.
 *
 * @param {File} file
 * @param {Record<string, any> | null} analysis
 * @param {{ onProgress?: (fraction: number) => void, signal?: AbortSignal }} [options]
 * @returns {Promise<DocumentResponse>}
 */
export function uploadDocument(file, analysis, options = {}) {
  const { onProgress, signal } = options;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/v1/documents"));
    xhr.responseType = "text";
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");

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
        resolve(/** @type {DocumentResponse} */ (payload));
        return;
      }
      reject(errorFromPayload(payload, xhr.status, xhr));
    });

    xhr.addEventListener("error", () => {
      signal?.removeEventListener("abort", abort);
      reject(
        new ApiError("Could not reach the conversion service.", {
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
    if (analysis) form.append("analysis", JSON.stringify(analysis));
    xhr.send(form);
  });
}

/**
 * @param {string} jobId
 * @param {string} format
 * @returns {string}
 */
export function audioUrl(jobId, format) {
  return apiUrl(
    `/v1/jobs/${encodeURIComponent(jobId)}/audio?format=${encodeURIComponent(format)}`,
  );
}

/**
 * @param {string | null} header
 * @returns {string | null}
 */
function filenameFromDisposition(header) {
  if (!header) return null;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim());
    } catch {
      return utf8[1].trim();
    }
  }
  const quoted = /filename="([^"]+)"/i.exec(header);
  if (quoted?.[1]) return quoted[1].trim();
  const plain = /filename=([^;]+)/i.exec(header);
  return plain?.[1]?.trim() ?? null;
}

/**
 * @param {string} jobId
 * @param {string} format
 * @returns {Promise<AudioFile>}
 */
export async function fetchAudio(jobId, format) {
  let response;
  try {
    response = await fetch(audioUrl(jobId, format), {
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Could not download the audio.", {
      code: "network_error",
      retryable: true,
    });
  }

  if (!response.ok) {
    const payload = await parseJsonBody(response);
    throw errorFromPayload(payload, response.status, response);
  }

  const blob = await response.blob();
  return {
    blob,
    filename: filenameFromDisposition(
      response.headers.get("content-disposition"),
    ) ?? `audiobook.${format}`,
    contentType: response.headers.get("content-type") ?? "",
  };
}

export const api = {
  /** @returns {Promise<Capabilities>} */
  capabilities: () => request("/v1/capabilities"),

  /** @returns {Promise<AccountResponse>} */
  account: () => request("/v1/account"),

  /** @returns {Promise<null>} */
  logout: () => request("/auth/logout", { method: "POST" }),

  /** @returns {Promise<VoicesResponse>} */
  voices: () => request("/v1/voices"),

  /**
   * @param {string} documentId
   * @returns {Promise<DocumentResponse>}
   */
  document: (documentId) =>
    request(`/v1/documents/${encodeURIComponent(documentId)}`),

  /**
   * @param {string} documentId
   * @param {{ voice: string, maxSeconds: number | null, signal?: AbortSignal }} input
   * @returns {Promise<EstimateResponse>}
   */
  estimate: (documentId, { voice, maxSeconds, signal }) =>
    request(`/v1/documents/${encodeURIComponent(documentId)}/estimate`, {
      method: "POST",
      body: { voice, max_seconds: maxSeconds },
      signal,
    }),

  /**
   * @param {CreateJobInput} input
   * @returns {Promise<JobResponse>}
   */
  createJob: ({ documentId, voice, maxSeconds, formats, idempotencyKey }) =>
    request("/v1/jobs", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: {
        document_id: documentId,
        voice,
        max_seconds: maxSeconds,
        formats,
      },
    }),

  /**
   * @param {string} jobId
   * @returns {Promise<JobResponse>}
   */
  job: (jobId) => request(`/v1/jobs/${encodeURIComponent(jobId)}`),

  /**
   * @param {string} jobId
   * @returns {Promise<JobResponse>}
   */
  cancelJob: (jobId) =>
    request(`/v1/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    }),

  /**
   * @param {string} documentId
   * @returns {Promise<null>}
   */
  deleteDocument: (documentId) =>
    request(`/v1/documents/${encodeURIComponent(documentId)}`, {
      method: "DELETE",
    }),

  fetchAudio,
  audioUrl,
  uploadDocument,
};
