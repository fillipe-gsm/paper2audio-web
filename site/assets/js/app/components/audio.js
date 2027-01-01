import { el } from "../dom.js";
import { formatDuration } from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/**
 * Step 3 when the audio is ready: player, downloads (audiobook M4B with
 * chapters, per-section M4B, WAV), and the local-only framing. Nothing here
 * talks to a server.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderAudio(state) {
  const synthesis = state.synthesis;
  const exporting = state.exporting;

  const exportLabel =
    exporting?.active
      ? `Encoding… ${exporting.done}/${exporting.total}`
      : "Download audiobook (M4B)";

  const sections = (state.document?.sections ?? []).map(
    (section, index) =>
      el(
        "option",
        { value: String(index) },
        section.label || section.title || `Section ${index + 1}`,
      ),
  );

  return el(
    "section",
    { class: "card" },
    stepper(3),
    el(
      "div",
      { class: "card-head" },
      el(
        "div",
        {},
        el("p", { class: "eyebrow" }, "Step 3"),
        el(
          "h1",
          { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
          "Your audiobook is ready",
        ),
        el(
          "p",
          { class: "card-lede" },
          "Synthesized entirely in this browser. The audio lives in this browser's local storage only.",
        ),
      ),
    ),
    state.audioUrl
      ? el(
          "div",
          { class: "audio-player" },
          el("audio", {
            class: "audio-player__element",
            src: state.audioUrl,
            controls: true,
            preload: "metadata",
            "data-testid": "audio-player",
          }),
        )
      : null,
    el(
      "p",
      { class: "audio-meta small" },
      `${formatDuration(synthesis.seconds)} · ${synthesis.total} chunks · ${
        synthesis.variant === "pico" ? "KittenTTS 2 pico" : "KittenTTS 2 nano"
      } (English)`,
    ),
    el(
      "div",
      { class: "card-actions" },
      el(
        "button",
        {
          class: "button button--primary",
          type: "button",
          "data-action": "download-audiobook",
          disabled: exporting?.active || undefined,
        },
        icon("download"),
        exportLabel,
      ),
      el(
        "button",
        {
          class: "button button--secondary",
          type: "button",
          "data-action": "download-audio",
          disabled: exporting?.active || undefined,
        },
        "Download audio (WAV)",
      ),
      el(
        "button",
        {
          class: "button button--secondary",
          type: "button",
          "data-action": "close-audio",
        },
        "Back to review",
      ),
      el(
        "button",
        {
          class: "button button--danger",
          type: "button",
          "data-action": "delete-audio",
          "data-document-id": state.documentId ?? "",
        },
        "Remove audio",
      ),
    ),
    sections.length > 1
      ? el(
          "div",
          { class: "convert-card__row" },
          el(
            "label",
            { class: "small", for: "section-download-select" },
            "Per-section files",
          ),
          el(
            "select",
            {
              id: "section-download-select",
              class: "variant-select",
              "data-section-select": "true",
            },
            ...sections,
          ),
          el(
            "button",
            {
              class: "button button--secondary",
              type: "button",
              "data-action": "download-section-audio",
              disabled: exporting?.active || undefined,
            },
            "Download section (M4B)",
          ),
        )
      : null,
    el(
      "p",
      { class: "small muted" },
      "The M4B has one chapter per section (1.5 s pauses between sections),",
      " encoded at 64 kbps — ready for any audiobook player.",
    ),
  );
}
