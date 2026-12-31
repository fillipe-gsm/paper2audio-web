/**
 * Deployment configuration.
 *
 * Keep this file dependency-free: a deployment injects `__PTA_CONFIG__`
 * (build.mjs, from environment variables) to point at a different API origin
 * and to configure the Turnstile widget. The defaults — same-origin API, no
 * site key — match local development against a service with Turnstile
 * verification disabled.
 *
 * @typedef {{ apiBase?: string, turnstileSiteKey?: string, history?: { maxRecords?: number } }} UiConfig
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
});
