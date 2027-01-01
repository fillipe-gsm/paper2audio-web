// Deploy-time build step for Cloudflare Pages. Pages runs this (build
// command: `node build.mjs`, output directory: `site-dist`) and deploys the
// result. The source tree in `site/` always stays pristine.
//
// Deployments configure two optional environment variables:
//
//   UMAMI_WEBSITE_ID    - self-hosted Umami website id; replaces the
//                         __UMAMI_WEBSITE_ID__ placeholder. When unset, the
//                         placeholder stays and analytics stays disabled
//                         (see site/assets/js/analytics.js).
//   PTA_API_BASE        - extraction API origin (e.g. https://api.paper2audio.dev);
//                         injected as window.__PTA_CONFIG__ so config.js
//                         picks it up. When unset, the app keeps its
//                         same-origin default (see app/config.js).
//   TURNSTILE_SITE_KEY  - Turnstile widget site key; unset keeps the widget
//                         unrendered and extraction token-less (local/dev).
//   ETHICALADS_ID       - EthicalAds publisher id; unset keeps the ad slot
//                         as a house placeholder (no third-party script).
//   CARBONADS_ID        - Carbon Ads placement id; same fallback as above.
//
// All are no-ops when unset: the deploy output is then an untouched copy
// of the source tree.

import {
  cpSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const SRC = "site";
const DIST = "site-dist";

const SAFE_VALUE = /^[A-Za-z0-9._:/-]+$/;

/**
 * Collect every .html file under a directory root.
 *
 * @param {string} dir
 * @returns {string[]}
 */
function* htmlFiles(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      yield* htmlFiles(path);
    } else if (entry.endsWith(".html")) {
      yield path;
    }
  }
}

/**
 * @param {string} name
 * @param {string | undefined} value
 * @returns {string}
 */
function requireSafe(name, value) {
  if (value === undefined || value === "") return "";
  if (!SAFE_VALUE.test(value)) {
    throw new Error(`${name} contains unsupported characters: ${value}`);
  }

  return value;
}

const umamiId = requireSafe("UMAMI_WEBSITE_ID", process.env.UMAMI_WEBSITE_ID);
const apiBase = requireSafe("PTA_API_BASE", process.env.PTA_API_BASE);
const turnstileKey = requireSafe(
  "TURNSTILE_SITE_KEY",
  process.env.TURNSTILE_SITE_KEY,
);
const ethicaladsId = requireSafe("ETHICALADS_ID", process.env.ETHICALADS_ID);
const carbonadsId = requireSafe("CARBONADS_ID", process.env.CARBONADS_ID);

rmSync(DIST, { force: true, recursive: true });
cpSync(SRC, DIST, { recursive: true });

if (umamiId || apiBase || turnstileKey || ethicaladsId || carbonadsId) {
  let touched = 0;
  for (const file of htmlFiles(DIST)) {
    const original = readFileSync(file, "utf8");
    let html = original;

    if (umamiId) {
      html = html.replaceAll("__UMAMI_WEBSITE_ID__", umamiId);
    }

    if (apiBase || turnstileKey || ethicaladsId || carbonadsId) {
      /** @type {Record<string, string>} */
      const values = {};
      if (apiBase) values.apiBase = apiBase;
      if (turnstileKey) values.turnstileSiteKey = turnstileKey;
      if (ethicaladsId || carbonadsId) {
        values.ads = {};
        if (ethicaladsId) values.ads.ethicaladsId = ethicaladsId;
        if (carbonadsId) values.ads.carbonadsId = carbonadsId;
      }
      const config = `<script>window.__PTA_CONFIG__ = ${JSON.stringify(values)};</script>`;
      if (!html.includes("__PTA_CONFIG__")) {
        html = html.replace("</head>", `  ${config}\n  </head>`);
      }
    }

    if (html !== original) {
      writeFileSync(file, html);
      touched += 1;
    }
  }
  console.log(`build.mjs: injections applied to ${touched} files`);
} else {
  console.log("build.mjs: no injections configured");
}

console.log(
  `build.mjs: umami=${umamiId ? "injected" : "disabled"}, ` +
    `apiBase=${apiBase ? "injected" : "same-origin"}, ` +
    `turnstile=${turnstileKey ? "injected" : "off"}, ` +
    `ads=${ethicaladsId ? "ethicalads" : ""}${carbonadsId ? " carbonads" : ""}` +
      `${ethicaladsId || carbonadsId ? "" : " off"}`,
);
