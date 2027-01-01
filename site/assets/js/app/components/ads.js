/**
 * The single ad slot, shown below the conversion card on the wait screen.
 *
 * Until a network approves the site (ids configured at build time), the slot
 * is a quiet house placeholder and no third-party script is loaded. Once an
 * id is set, the network's embed loads inside the slot — one unit, no
 * pre-roll video, no forced clicks.
 *
 * Cross-origin note: production serves no COOP/COEP headers, so ad iframes
 * load normally. If the credentialless experiment is ever re-enabled, the
 * network iframes must stay loadable under `credentialless` (they are
 * third-party frames without credentials) — see docs/ads.md.
 */
import { config } from "../config.js";
import { el } from "../dom.js";

/**
 * @typedef {{ ethicaladsId?: string, carbonadsId?: string }} AdConfig
 */

/**
 * @param {AdConfig} [ads] injectable for tests; defaults to deployment config
 * @returns {HTMLElement | null} null when the environment has no DOM to
 *   attach scripts to (SSR-ish contexts are not expected, but tests use it)
 */
export function renderAdSlot(ads = config.ads) {
  const ethicalads = ads.ethicaladsId ?? "";
  const carbonads = ads.carbonadsId ?? "";

  if (ethicalads) {
    return el(
      "aside",
      { class: "ad-slot", "aria-label": "Advertisement", "data-testid": "ad-slot" },
      el("div", {
        class: "ad-slot__unit",
        "data-ea-publisher": ethicalads,
        // "image" = a tasteful static unit; EthicalAds decides the fill.
        "data-ea-type": "image",
        "data-ea-style": "stickybox",
      }),
    );
  }

  if (carbonads) {
    const slot = el(
      "aside",
      { class: "ad-slot", "aria-label": "Advertisement", "data-testid": "ad-slot" },
      el("div", { class: "ad-slot__unit", id: "carbonads" }),
    );
    // Carbon's embed is a single script that fills #carbonads in place.
    const script = document.createElement("script");
    script.src = `https://cdn.carbonads.com/carbon.js?serve=${encodeURIComponent(carbonads)}&placement=paper2audio`;
    script.async = true;
    script.referrerPolicy = "no-referrer";
    slot.querySelector(".ad-slot__unit")?.append(script);
    return slot;
  }

  // No network yet: keep the slot visible but quiet, with no third-party
  // script of any kind loaded.
  return el(
    "aside",
    { class: "ad-slot ad-slot--house", "data-testid": "ad-slot" },
    el(
      "p",
      { class: "ad-slot__house small muted" },
      "This space stays ad-free until we find a sponsor whose ads we would read ourselves.",
    ),
  );
}
