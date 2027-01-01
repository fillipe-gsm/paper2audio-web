import { el } from "../dom.js";
import { formatDuration } from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/**
 * Step 3 when the audio is ready: player, download, and the local-only
 * framing. Nothing here talks to a server.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderAudio(state) {
  const synthesis = state.synthesis;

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
          "data-action": "download-audio",
        },
        icon("download"),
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
  );
}
