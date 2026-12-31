import { readFileSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

// Playwright only supports Debian/Ubuntu dependency names. On Fedora, the
// playwright-fedora project supplies compatible ICU/JPEG libraries and patches
// the WebKit wrappers. It also sets this flag in its `pw` wrapper; setting it
// here means plain `npx playwright test` / npm scripts work too.
try {
  if (/^ID=fedora$/m.test(readFileSync("/etc/os-release", "utf8"))) {
    process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
  }
} catch {
  // Not Linux, or /etc/os-release is unavailable.
}

export default defineConfig({
  testDir: "./tests/e2e",
  // The conversion tests run the real synthesis engine, which competes for
  // CPU with everything running in parallel.
  timeout: 45_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  // The conversion tests run the real synthesis engine in every project.
  // Two workers keeps that CPU load from starving the other tests (and
  // matches the CI runner's core count).
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: {
    command: "node tests/support/server.mjs",
    url: "http://127.0.0.1:4173/",
    reuseExistingServer: !process.env.CI,
    timeout: 10_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
