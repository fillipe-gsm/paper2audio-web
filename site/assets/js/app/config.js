/**
 * Deployment configuration.
 *
 * Keep this file dependency-free: a deployment may replace it to point at a
 * different API origin, but the default is same-origin (the recommended setup).
 *
 * @typedef {{ apiBase?: string, history?: { maxRecords?: number } }} UiConfig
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
  history: Object.freeze({
    maxRecords:
      Number.isInteger(injected.history?.maxRecords) &&
      Number(injected.history?.maxRecords) > 0
        ? Number(injected.history?.maxRecords)
        : 20,
  }),
});
