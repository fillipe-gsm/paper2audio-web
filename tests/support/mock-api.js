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
 * The one v2 scenario: a successful extraction returning three sections.
 *
 * @returns {{ document: any }}
 */
export function fullScenario() {
  return { document: clone(fixture("extract.json")) };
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
 * Install a deterministic fake of the extraction API on a Playwright page.
 * The real server is not started for these tests; the upload and its
 * response stay inside the browser.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{ document?: any }} [scenario]
 * @returns {Promise<{ requests: string[], feedbacks: any[] }>}
 */
export async function installMockApi(page, scenario = {}) {
  const state = {
    document: scenario.document ?? clone(fixture("extract.json")),
    feedbacks: [],
  };
  const requests = [];

  await page.route("**/extract", async (route) => {
    const request = route.request();
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    return await json(route, state.document, 200);
  });

  await page.route("**/v1/feedback", async (route) => {
    const request = route.request();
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
  });

  return { requests, feedbacks: state.feedbacks };
}
