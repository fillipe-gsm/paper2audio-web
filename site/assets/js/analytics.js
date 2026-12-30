/**
 * Privacy-friendly analytics loader and event helpers for the self-hosted
 * Umami instance served at /analytics.
 *
 * The website id is injected at image build time by replacing
 * __UMAMI_WEBSITE_ID__ in the HTML files. If it is missing (local previews and
 * tests), analytics stays completely disabled and no tracker is requested.
 */

const PLACEHOLDER = "__UMAMI_WEBSITE_ID__";
const SIGN_IN_PENDING_KEY = "paper-to-audio.sign-in-pending";
const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
const MAX_QUEUED_EVENTS = 50;

/** @type {Array<{ name: string, data?: Record<string, any> }>} */
const queue = [];

let enabled = false;
let initialized = false;

/**
 * @returns {string}
 */
function configuredWebsiteId() {
  if (typeof document === "undefined") return "";
  const loader = document.querySelector("script[data-analytics-loader]");
  const value = loader?.getAttribute("data-website-id")?.trim() ?? "";
  if (!value || value === PLACEHOLDER || value.startsWith("__")) return "";
  return value;
}

/**
 * @returns {{ track: (name: string, data?: Record<string, any>) => Promise<void> } | null}
 */
function tracker() {
  if (typeof window === "undefined") return null;
  const candidate = /** @type {any} */ (window).umami;
  if (!candidate || typeof candidate.track !== "function") return null;
  return candidate;
}

function flushQueue() {
  const umami = tracker();
  if (!umami || !enabled) return;
  while (queue.length > 0) {
    const event = queue.shift();
    if (event) void umami.track(event.name, event.data);
  }
}

/**
 * Track a custom Umami event. No-ops when analytics is disabled; events fired
 * before the tracker script finishes loading are queued and flushed on load.
 *
 * @param {string} name
 * @param {Record<string, any>} [data]
 * @returns {void}
 */
export function track(name, data) {
  if (!name || !enabled) return;
  const umami = tracker();
  if (umami) {
    void umami.track(name, data);
    return;
  }
  if (queue.length < MAX_QUEUED_EVENTS) queue.push({ name, data });
}

/**
 * Remember that a visitor clicked a sign-in link. OAuth leaves the site, so
 * the completed sign-in is reported when the visitor returns authenticated.
 *
 * @returns {void}
 */
function markSignInPending() {
  try {
    window.sessionStorage.setItem(SIGN_IN_PENDING_KEY, String(Date.now()));
  } catch {
    // Storage can be unavailable in private browsing; sign-in still works.
  }
}

/**
 * Report a completed sign-in when the browser is returning from OAuth.
 *
 * @param {any} account
 * @returns {void}
 */
export function trackSignInIfPending(account) {
  if (!enabled || !account || account.anonymous !== false) return;
  try {
    const raw = window.sessionStorage.getItem(SIGN_IN_PENDING_KEY);
    if (!raw) return;
    window.sessionStorage.removeItem(SIGN_IN_PENDING_KEY);
    const startedAt = Number(raw);
    if (
      Number.isFinite(startedAt) &&
      Date.now() - startedAt <= SIGN_IN_WINDOW_MS
    ) {
      track("sign-in");
    }
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * @param {MouseEvent} event
 * @returns {void}
 */
function handleClick(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return;

  let url;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return;
  }
  if (url.origin !== window.location.origin) return;

  if (url.pathname === "/app" || url.pathname === "/app/") {
    track("open-converter");
  } else if (url.pathname === "/login") {
    markSignInPending();
  }
}

/**
 * @param {Event} event
 * @returns {void}
 */
function handleMediaPlay(event) {
  const target = event.target;
  if (
    target instanceof HTMLAudioElement &&
    target.matches("[data-analytics-demo]")
  ) {
    track("demo-audio-play");
  }
}

/**
 * Load the same-origin Umami tracker when a website id is configured.
 *
 * @returns {void}
 */
export function initAnalytics() {
  if (initialized) return;
  initialized = true;
  if (typeof document === "undefined" || typeof window === "undefined") return;

  const websiteId = configuredWebsiteId();
  if (!websiteId) return;
  enabled = true;

  const script = document.createElement("script");
  script.src = "/analytics/script.js";
  script.defer = true;
  script.setAttribute("data-website-id", websiteId);
  script.setAttribute("data-do-not-track", "true");
  script.addEventListener("load", flushQueue);
  document.head.append(script);

  document.addEventListener("click", handleClick, true);
  document.addEventListener("play", handleMediaPlay, true);
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAnalytics, { once: true });
  } else {
    initAnalytics();
  }
}
