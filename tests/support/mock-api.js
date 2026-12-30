import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "..", "fixtures");

/**
 * @param {string} name
 * @returns {any}
 */
export function fixture(name) {
  return JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
}

/**
 * @param {any} value
 * @returns {any}
 */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * A full conversion: the account can afford the whole paper.
 * @returns {{ capabilities: any, account: any, voices: any, document: any, estimate: any, jobs: any[] }}
 */
export function fullScenario() {
  const account = {
    ...fixture("account.json"),
    anonymous: true,
    email: null,
    free_credits_remaining: 1,
    purchased_credits: 0,
    available_credits: 1,
    credits_per_day: 1,
    max_pending_jobs: null,
  };

  return {
    capabilities: clone(fixture("capabilities.json")),
    account,
    voices: clone(fixture("voices.json")),
    document: clone(fixture("document.json")),
    estimate: clone(fixture("estimate.json")),
    jobs: [
      clone(fixture("job-queued.json")),
      clone(fixture("job-running.json")),
      clone(fixture("job-succeeded.json")),
    ],
  };
}

/**
 * A credit-clamped conversion: two of three sections fit.
 * @returns {{ capabilities: any, account: any, voices: any, document: any, estimate: any, jobs: any[] }}
 */
export function partialScenario() {
  const estimate = clone(fixture("estimate.json"));
  estimate.available_credits = 0.42;
  estimate.selection = {
    mode: "all",
    max_seconds: 240,
    selected_sections: 2,
    selected_seconds: 240,
    selected_credits: 0.4,
    truncated: true,
    stops_after: "s2",
    fits_budget: false,
  };
  estimate.sections = estimate.sections.map((section) => ({
    ...section,
    selected: section.id !== "s3",
  }));

  const queued = clone(fixture("job-queued.json"));
  queued.partial = true;
  queued.sections_total = 2;
  queued.sections = queued.sections.slice(0, 2);
  queued.quoted_seconds = 240;
  queued.quoted_credits = 0.4;
  queued.chars_total = 7200;

  return {
    capabilities: clone(fixture("capabilities.json")),
    account: clone(fixture("account.json")),
    voices: clone(fixture("voices.json")),
    document: clone(fixture("document.json")),
    estimate,
    jobs: [queued, clone(fixture("job-partial.json"))],
  };
}

/**
 * @param {import("@playwright/test").Route} route
 * @param {any} json
 * @param {number} [status]
 * @param {Record<string, string>} [headers]
 */
async function json(route, jsonBody, status = 200, headers = {}) {
  await route.fulfill({
    status,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(jsonBody),
  });
}

/**
 * Install a deterministic fake of the paper-to-audio API on a Playwright page.
 * The real server is not started for these tests; uploads, polling, downloads,
 * and account refreshes all stay inside the browser.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{ capabilities?: any, account?: any, voices?: any, document?: any, estimate?: any, jobs?: any[] }} scenario
 * @returns {Promise<{ requests: string[], feedbacks: any[] }>}
 */
export async function installMockApi(page, scenario) {
  const now = Date.now();
  const expiresAt = new Date(now + 7 * 86_400_000).toISOString();
  const resetsAt = new Date(now);
  resetsAt.setUTCHours(24, 0, 0, 0);

  const state = {
    capabilities: scenario.capabilities ?? clone(fixture("capabilities.json")),
    account: scenario.account ?? clone(fixture("account.json")),
    voices: scenario.voices ?? clone(fixture("voices.json")),
    document: scenario.document ?? clone(fixture("document.json")),
    estimate: scenario.estimate ?? clone(fixture("estimate.json")),
    jobs: scenario.jobs ?? [clone(fixture("job-succeeded.json"))],
    pollIndex: 0,
    feedbacks: [],
  };
  state.document.expires_at = expiresAt;
  state.account.resets_at = resetsAt.toISOString();
  for (const job of state.jobs) job.expires_at = expiresAt;
  const requests = [];

  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    requests.push(`${method} ${path}${url.search}`);

    try {
      if (method === "GET" && path === "/v1/capabilities") {
        return await json(route, state.capabilities);
      }

      if (method === "GET" && path === "/v1/account") {
        return await json(route, state.account);
      }

      if (method === "GET" && path === "/v1/voices") {
        return await json(route, state.voices);
      }

      if (method === "POST" && path === "/v1/documents") {
        return await json(route, state.document, 201);
      }

      if (method === "POST" && path === "/v1/feedback") {
        const feedback = request.postDataJSON();
        state.feedbacks.push(feedback);
        return await json(
          route,
          {
            feedback_id: state.feedbacks.length,
            stage: feedback.stage,
            created_at: new Date().toISOString(),
          },
          201,
        );
      }

      if (
        method === "POST" &&
        path === `/v1/documents/${state.document.document_id}/estimate`
      ) {
        return await json(route, state.estimate);
      }

      if (method === "GET" && path === `/v1/documents/${state.document.document_id}`) {
        return await json(route, state.document);
      }

      if (
        method === "DELETE" &&
        path === `/v1/documents/${state.document.document_id}`
      ) {
        return await route.fulfill({ status: 204, body: "" });
      }

      if (method === "POST" && path === "/v1/jobs") {
        state.pollIndex = 0;
        const queued = state.jobs[0];
        return await json(route, queued, 202, {
          Location: `/v1/jobs/${queued.job_id}`,
        });
      }

      const jobMatch = /^\/v1\/jobs\/([^/]+)(\/audio|\/cancel)?$/.exec(path);
      if (jobMatch) {
        const jobId = jobMatch[1];
        const suffix = jobMatch[2];

        if (suffix === "/audio") {
          return await route.fulfill({
            status: 200,
            headers: {
              "Content-Type": "audio/mp4",
              "Content-Disposition": 'attachment; filename="deep-learning.m4b"',
            },
            body: Buffer.from("fake-m4b-bytes"),
          });
        }

        if (suffix === "/cancel") {
          const current =
            state.jobs[Math.min(state.pollIndex, state.jobs.length - 1)];
          return await json(route, current, 202);
        }

        state.pollIndex += 1;
        const job =
          state.jobs[Math.min(state.pollIndex, state.jobs.length - 1)];
        return await json(route, { ...job, job_id: jobId });
      }

      return await json(
        route,
        {
          error: {
            code: "not_found",
            message: `No mock for ${method} ${path}`,
            retryable: false,
          },
        },
        404,
      );
    } catch (error) {
      return await json(
        route,
        {
          error: {
            code: "mock_error",
            message: error instanceof Error ? error.message : String(error),
            retryable: false,
          },
        },
        500,
      );
    }
  });

  return { requests, feedbacks: state.feedbacks };
}
