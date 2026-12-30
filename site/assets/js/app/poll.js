/** Job polling with the server's retry interval and a bounded backoff. */

export const TERMINAL_JOB_STATUSES = new Set([
  "succeeded",
  "failed",
  "cancelled",
]);

/**
 * @param {string | null | undefined} status
 * @returns {boolean}
 */
export function isTerminal(status) {
  return Boolean(status && TERMINAL_JOB_STATUSES.has(status));
}

/**
 * @param {number} milliseconds
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
export function defaultSleep(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Polling cancelled", "AbortError"));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Polling cancelled", "AbortError"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * @typedef {import("./api.js").ApiError} ApiError
 * @typedef {import("./api-schema.js").components["schemas"]["JobResponse"]} JobResponse
 *
 * @param {string} jobId
 * @param {{
 *   getJob: (jobId: string) => Promise<JobResponse>,
 *   onUpdate?: (job: JobResponse) => void,
 *   signal?: AbortSignal,
 *   sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>,
 *   maxBackoffMilliseconds?: number
 * }} options
 * @returns {Promise<JobResponse>}
 */
export async function pollJob(jobId, options) {
  const {
    getJob,
    onUpdate,
    signal,
    sleep = defaultSleep,
    maxBackoffMilliseconds = 30_000,
  } = options;

  let failures = 0;

  for (;;) {
    if (signal?.aborted) {
      throw new DOMException("Polling cancelled", "AbortError");
    }

    let job;
    try {
      job = await getJob(jobId);
      failures = 0;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }

      const status = Number(/** @type {any} */ (error)?.status ?? 0);
      if ([401, 403, 404, 410].includes(status)) throw error;

      failures += 1;
      const retryAfter = Number(
        /** @type {any} */ (error)?.retryAfterSeconds ?? 0,
      );
      const backoff = Math.min(
        maxBackoffMilliseconds,
        Math.max(retryAfter * 1000, 3_000 * 2 ** (failures - 1)),
      );
      await sleep(backoff, signal);
      continue;
    }

    onUpdate?.(job);
    if (isTerminal(job.status)) return job;

    const retrySeconds = Number(job.retry_after_seconds);
    const delay = Number.isFinite(retrySeconds) && retrySeconds > 0
      ? retrySeconds * 1000
      : 3_000;
    await sleep(Math.max(500, delay), signal);
  }
}
