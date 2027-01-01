/**
 * Deployment configuration.
 *
 * Keep this file dependency-free: a deployment injects `__PTA_CONFIG__`
 * (build.mjs, from environment variables) to point at a different API origin
 * and to configure the Turnstile widget and the ad networks. The defaults —
 * same-origin API, no site key, no ads — match local development against a
 * service with Turnstile verification disabled.
 *
 * @typedef {{
 *   apiBase?: string,
 *   turnstileSiteKey?: string,
 *   history?: { maxRecords?: number },
 *   ads?: { ethicaladsId?: string, carbonadsId?: string },
 * }} UiConfig
 */

/** @type {UiConfig} */
const injected =
  typeof globalThis.__PTA_CONFIG__ === "object" && globalThis.__PTA_CONFIG__
    ? globalThis.__PTA_CONFIG__
    : {};

export const config = Object.freeze({
  apiBase:
    typeof injected.apiBase === "string"
      ? injected.apiBase.replace(/\/+$/, "")
      : "",
  turnstileSiteKey:
    typeof injected.turnstileSiteKey === "string"
      ? injected.turnstileSiteKey
      : "",
  history: Object.freeze({
    maxRecords:
      Number.isInteger(injected.history?.maxRecords) &&
      Number(injected.history?.maxRecords) > 0
        ? Number(injected.history?.maxRecords)
        : 20,
  }),
  // EthicalAds publisher id / Carbon placement id. Empty (the default until
  // a network approves the site) keeps the slot as a quiet house placeholder
  // instead of loading any third-party script. See docs/ads.md.
  ads: Object.freeze({
    ethicaladsId:
      typeof injected.ads?.ethicaladsId === "string"
        ? injected.ads.ethicaladsId
        : "",
    carbonadsId:
      typeof injected.ads?.carbonadsId === "string"
        ? injected.ads.carbonadsId
        : "",
  }),
});
