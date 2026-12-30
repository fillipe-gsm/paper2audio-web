import { el } from "../dom.js";
import { icon } from "../icons.js";

/**
 * App header: brand, primary nav, and history shortcut. There is no account
 * concept in v2 - everything runs without sign-in.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderHeader(state) {
  const historyCount = state.history.length;

  return el(
    "div",
    { class: "header-inner" },
    el(
      "a",
      { class: "brand", href: "/" },
      el(
        "span",
        { class: "brand-mark", "aria-hidden": "true" },
        icon("book", { size: 24 }),
      ),
      el(
        "span",
        { class: "brand-text" },
        el("strong", {}, "Paper to Audio"),
        el("span", {}, "Scientific PDFs, narrated"),
      ),
    ),
    el("span", { class: "beta-badge" }, "Public beta"),
    el(
      "nav",
      { class: "header-nav", "aria-label": "Primary" },
      el(
        "a",
        {
          class: "nav-link is-current",
          href: "/app/",
          "aria-current": "page",
        },
        "Converter",
      ),
      el(
        "button",
        {
          class: "nav-link",
          type: "button",
          "data-action": "history",
        },
        icon("history"),
        "History",
        historyCount > 0
          ? el("span", { class: "nav-link__count" }, String(historyCount))
          : null,
      ),
    ),
  );
}
