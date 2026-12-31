import { config } from "./config.js";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";

/** @type {Promise<any> | null} */
let scriptPromise = null;
/** @type {string | null} */
let widgetId = null;

/**
 * The widget only renders when a site key is configured. Without one (local
 * development, tests), extraction proceeds without a token; the service
 * rejects requests when its own verification is enabled, which keeps a
 * misconfigured deployment loud rather than broken.
 *
 * @returns {boolean}
 */
export function turnstileEnabled() {
  return config.turnstileSiteKey !== "";
}

/**
 * @returns {Promise<any>}
 */
function loadTurnstile() {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("No window"));
      return;
    }
    const existing = /** @type {any} */ (window).turnstile;
    if (existing) {
      resolve(existing);
      return;
    }

    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => {
      const api = /** @type {any} */ (window).turnstile;
      api ? resolve(api) : reject(new Error("Turnstile failed to load"));
    });
    script.addEventListener("error", () =>
      reject(new Error("Turnstile failed to load")),
    );
    document.head.append(script);
  });
  return scriptPromise;
}

/**
 * Render (or re-render) the widget into a container element. Resolves to the
 * widget id, or null when the widget is not configured.
 *
 * @param {HTMLElement} container
 * @returns {Promise<string | null>}
 */
export async function renderTurnstile(container) {
  if (!turnstileEnabled()) return null;
  const api = await loadTurnstile();

  if (widgetId !== null) {
    try {
      api.remove(widgetId);
    } catch {
      // The container may already be gone; rendering a fresh widget is fine.
    }
  }
  widgetId = api.render(container, {
    sitekey: config.turnstileSiteKey,
    theme: "light",
  });
  return widgetId;
}

/**
 * @returns {string}
 */
export function getTurnstileToken() {
  if (!turnstileEnabled() || widgetId === null) return "";
  try {
    return /** @type {any} */ (window).turnstile?.getResponse(widgetId) ?? "";
  } catch {
    return "";
  }
}

/**
 * @returns {void}
 */
export function resetTurnstile() {
  if (!turnstileEnabled() || widgetId === null) return;
  try {
    /** @type {any} */ (window).turnstile?.reset(widgetId);
  } catch {
    // A stale widget id is harmless; the next render replaces it.
  }
}
