import { el } from "../dom.js";
import { formatDuration } from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/**
 * Step 3 while the conversion runs: engine load, per-chunk progress with the
 * current section, pause/resume. Chunk checkpoints live in IndexedDB, so a
 * pause or a crash resumes where it stopped.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderConvert(state) {
  const synthesis = state.synthesis;
  const running = synthesis.status === "loading" || synthesis.status === "running";
  const paused = synthesis.status === "paused";

  const fraction =
    synthesis.total > 0
      ? Math.min(100, Math.round((synthesis.completed / synthesis.total) * 100))
      : 0;

  const head = el(
    "div",
    { class: "card-head" },
    el(
      "div",
      {},
      el("p", { class: "eyebrow" }, "Step 3"),
      el(
        "h1",
        { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
        running ? "Converting to audio" : "Conversion paused",
      ),
      el(
        "p",
        { class: "card-lede" },
        running
          ? "Everything runs in this browser tab — you can leave the page open and come back."
          : "Progress is saved in this browser. Resume whenever you like.",
      ),
    ),
  );

  const progressBlock = el(
    "div",
    { class: "convert-progress", role: "status" },
    el(
      "div",
      { class: "convert-progress__row" },
      el(
        "span",
        { class: "convert-progress__label" },
        running && synthesis.status === "loading"
          ? "Loading the speech engine…"
          : paused
            ? `Paused at chunk ${synthesis.completed} of ${synthesis.total}`
            : `Chunk ${Math.min(synthesis.completed + 1, synthesis.total)} of ${synthesis.total}`,
      ),
      el(
        "span",
        { class: "convert-progress__percent" },
        `${fraction}%`,
      ),
    ),
    el(
      "div",
      {
        class: "convert-progress__bar",
        role: "progressbar",
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-valuenow": String(fraction),
      },
      el("div", { class: "convert-progress__fill", style: `width:${fraction}%` }),
    ),
    synthesis.sectionTitle
      ? el(
          "p",
          { class: "convert-progress__section small" },
          "Section: ",
          el("span", { dir: "auto" }, synthesis.sectionTitle),
        )
      : null,
    synthesis.seconds > 0
      ? el(
          "p",
          { class: "convert-progress__meta small" },
          `${formatDuration(synthesis.seconds)} of audio so far`,
        )
      : null,
  );

  const actions = el(
    "div",
    { class: "card-actions" },
    running
      ? el(
          "button",
          {
            class: "button button--secondary",
            type: "button",
            "data-action": "pause-conversion",
          },
          icon("pause"),
          "Pause and save progress",
        )
      : null,
    paused
      ? el(
          "button",
          {
            class: "button button--primary",
            type: "button",
            "data-action": "resume-conversion",
          },
          icon("play"),
          "Resume conversion",
        )
      : null,
    paused
      ? el(
          "button",
          {
            class: "button button--ghost",
            type: "button",
            "data-action": "close-audio",
          },
          "Back to review",
        )
      : null,
  );

  return el(
    "section",
    { class: "card" },
    stepper(3),
    head,
    progressBlock,
    actions,
  );
}
