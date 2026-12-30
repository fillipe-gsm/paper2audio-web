import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/**
 * @param {string} websiteId
 */
function installLoader(websiteId) {
  const script = document.createElement("script");
  script.type = "module";
  script.src = "/assets/js/analytics.js";
  script.setAttribute("data-analytics-loader", "");
  script.setAttribute("data-website-id", websiteId);
  document.head.append(script);
}

async function loadAnalytics() {
  vi.resetModules();
  const analytics = await import("../../site/assets/js/analytics.js");
  analytics.initAnalytics();
  return analytics;
}

describe("analytics", () => {
  beforeEach(() => {
    const happyDom = /** @type {any} */ (window).happyDOM;
    if (happyDom?.settings) {
      happyDom.settings.handleDisabledFileLoadingAsSuccess = true;
    }
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    localStorage.clear();
    sessionStorage.clear();
    delete (/** @type {any} */ (window).umami);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("stays disabled when the website id placeholder is not replaced", async () => {
    installLoader("__UMAMI_WEBSITE_ID__");
    const analytics = await loadAnalytics();

    analytics.track("upload-started");

    expect(document.querySelector('script[src="/analytics/script.js"]')).toBe(
      null,
    );
  });

  test("loads the same-origin tracker and flushes queued events", async () => {
    installLoader("11111111-2222-3333-4444-555555555555");
    const analytics = await loadAnalytics();

    const trackerScript = document.querySelector(
      'script[src="/analytics/script.js"]',
    );
    expect(trackerScript).toBeTruthy();
    expect(trackerScript?.getAttribute("data-website-id")).toBe(
      "11111111-2222-3333-4444-555555555555",
    );
    expect(trackerScript?.getAttribute("data-do-not-track")).toBe("true");

    analytics.track("upload-started");
    const track = vi.fn().mockResolvedValue(undefined);
    (/** @type {any} */ (window)).umami = { track };
    trackerScript?.dispatchEvent(new Event("load"));

    expect(track).toHaveBeenCalledWith("upload-started", undefined);
  });

  test("tracks converter clicks and completed sign-ins", async () => {
    installLoader("11111111-2222-3333-4444-555555555555");
    const analytics = await loadAnalytics();
    const track = vi.fn().mockResolvedValue(undefined);
    (/** @type {any} */ (window)).umami = { track };

    const converterLink = document.createElement("a");
    converterLink.href = "/app/";
    document.body.append(converterLink);
    converterLink.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(track).toHaveBeenCalledWith("open-converter", undefined);

    const signInLink = document.createElement("a");
    signInLink.href = "/login?next=/app/";
    document.body.append(signInLink);
    signInLink.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    analytics.trackSignInIfPending({ anonymous: false });
    expect(track).toHaveBeenCalledWith("sign-in", undefined);
  });

  test("tracks plays of the landing-page demo audio", async () => {
    installLoader("11111111-2222-3333-4444-555555555555");
    const analytics = await loadAnalytics();
    const track = vi.fn().mockResolvedValue(undefined);
    (/** @type {any} */ (window)).umami = { track };

    const audio = document.createElement("audio");
    audio.setAttribute("data-analytics-demo", "true");
    document.body.append(audio);
    audio.dispatchEvent(new Event("play"));

    expect(track).toHaveBeenCalledWith("demo-audio-play", undefined);
  });
});
