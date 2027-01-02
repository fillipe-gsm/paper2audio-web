import { expect, test } from "@playwright/test";

/**
 * Console hygiene: our code must load every page without console errors,
 * warnings, or uncaught exceptions.
 *
 * Known, documented exceptions (see issue #30): everything logged from
 * `challenges.cloudflare.com` — Turnstile's script and challenge iframe
 * intentionally probe the browser (Permissions-Policy feature names,
 * `Window.fullScreen`/`InstallTrigger`/`onmozfullscreenchange` deprecation
 * probes, WebGL inside its sandbox) and Firefox logs those from the shared
 * console. They are Cloudflare's, not ours. Firefox's fingerprinting
 * protection and state-partitioning notices depend on the user's browser
 * profile and never appear in CI.
 */
const EXCLUDED_ORIGINS = ["challenges.cloudflare.com"];

const PAGES = ["/", "/app/", "/about/", "/privacy/", "/terms/", "/feedback/", "/404.html"];

for (const path of PAGES) {
  test(`no console errors or warnings on ${path}`, async ({ page }) => {
    /** @type {string[]} */
    const problems = [];

    page.on("console", (msg) => {
      if (msg.type() !== "error" && msg.type() !== "warning") return;
      const url = msg.location()?.url ?? "";
      if (EXCLUDED_ORIGINS.some((origin) => url.includes(origin))) return;
      problems.push(`[${msg.type()}] ${msg.text()} (${url || "no location"})`);
    });

    page.on("pageerror", (err) => {
      problems.push(`[pageerror] ${err.message}`);
    });

    await page.goto(path, { waitUntil: "networkidle" });

    // Give lazy listeners (analytics loader, app boot) a beat to settle.
    await page.waitForTimeout(500);

    expect(problems).toEqual([]);
  });
}
