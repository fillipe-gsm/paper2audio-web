import { api } from "../api.js";
import { el } from "../dom.js";
import { feedbackUrl } from "../feedback-link.js";
import {
  creditUnit,
  formatBytes,
  formatCredits,
  formatDateTime,
  formatDuration,
} from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/** @type {Record<string, string>} */
const FORMAT_LABELS = {
  m4b: "M4B",
  mp3: "MP3",
  ogg: "Ogg/Opus",
};

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
function renderFailed(state) {
  const job = state.job;
  const error = job.error ?? {};
  const retryable = Boolean(error.retryable);
  const artifacts = job.result?.artifacts ?? {};
  const formats = Object.keys(artifacts);

  return el(
    "section",
    { class: "card" },
    stepper(2),
    el(
      "div",
      { class: "card-head" },
      el(
        "div",
        {},
        el("p", { class: "eyebrow" }, "Conversion stopped"),
        el(
          "h1",
          { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
          "The conversion failed",
        ),
        el(
          "p",
          { class: "card-lede" },
          "The job stopped before producing a complete audiobook. The error below is safe to show; it contains no document contents.",
        ),
      ),
      el("span", { class: "status-chip status-chip--danger" }, "Failed"),
    ),
    el(
      "div",
      { class: "alert alert--error", role: "alert" },
      icon("alert"),
      el(
        "div",
        { class: "alert__body" },
        el(
          "p",
          { class: "alert__title" },
          error.message || "The conversion failed.",
        ),
        el(
          "p",
          { class: "small mono" },
          error.code || job.status,
        ),
        retryable
          ? el(
              "p",
              { class: "small" },
              "This error is marked retryable. Starting a new job may work.",
            )
          : null,
      ),
    ),
    formats.length > 0
      ? el(
          "div",
          {},
          el(
            "p",
            { class: "form-note" },
            "Some audio was produced before the failure. The partial files are available below.",
          ),
          el(
            "div",
            { class: "download-list" },
            formats.map((format) =>
              el(
                "button",
                {
                  class: "download-button",
                  type: "button",
                  "data-action": "download",
                  "data-format": format,
                },
                icon("download"),
                FORMAT_LABELS[format] ?? format.toUpperCase(),
                el("small", {}, formatBytes(artifacts[format]?.bytes)),
              ),
            ),
          ),
        )
      : null,
    el(
      "div",
      { class: "form-actions" },
      el(
        "p",
        { class: "form-note" },
        "If no audio was produced, the credit reservation is refunded at settlement.",
      ),
      el(
        "div",
        { class: "download-list" },
        retryable
          ? el(
              "button",
              {
                class: "button button--secondary",
                type: "button",
                "data-action": "retry-job",
              },
              icon("refresh"),
              "Try again",
            )
          : null,
        el(
          "button",
          {
            class: "button button--primary",
            type: "button",
            "data-action": "new",
          },
          icon("upload"),
          "New PDF",
        ),
      ),
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderResult(state) {
  const job = state.job;
  if (job.status === "failed") return renderFailed(state);

  const document = state.document;
  const artifacts = job.result?.artifacts ?? {};
  const formats = Object.keys(artifacts);
  const preferred = ["m4b", "mp3", "ogg"].find((format) =>
    formats.includes(format),
  );
  const partial = Boolean(job.partial) || job.status === "cancelled";
  const totalSections = Number(document?.totals?.sections ?? job.sections_total);
  const renderedSections = Number(job.sections_done);

  const downloadButtons = formats.map((format) => {
    const artifact = artifacts[format];
    return el(
      "button",
      {
        class: "download-button",
        type: "button",
        "data-action": "download",
        "data-format": format,
      },
      icon("download"),
      FORMAT_LABELS[format] ?? format.toUpperCase(),
      el("small", {}, formatBytes(artifact?.bytes)),
      state.savedAudio[format]
        ? el("span", { class: "chip chip--success" }, "Saved")
        : null,
    );
  });

  const renderedRows = (job.sections ?? []).map((section, index) =>
    el(
      "li",
      { class: "section-item" },
      el("span", { class: "section-index" }, String(index + 1)),
      el(
        "span",
        { class: "section-body" },
        el("span", { class: "section-label", dir: "auto" }, section.label || `Section ${index + 1}`),
        el(
          "span",
          { class: "section-meta" },
          el("span", {}, section.status),
          section.rendered_seconds > 0
            ? el("span", {}, formatDuration(section.rendered_seconds))
            : null,
        ),
      ),
      el(
        "span",
        { class: "section-state" },
        el(
          "span",
          { class: section.status === "done" ? "chip chip--success" : "chip" },
          section.status,
        ),
      ),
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
        el("p", { class: "eyebrow" }, "Done"),
        el(
          "h1",
          { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
          partial ? "Your partial audiobook is ready" : "Your audiobook is ready",
        ),
        el(
          "p",
          { class: "card-lede" },
          "Listen in the browser, or download an M4B with one chapter per detected section.",
        ),
      ),
      el(
        "span",
        {
          class: partial
            ? "status-chip status-chip--warning"
            : "status-chip status-chip--success",
        },
        partial ? "Partial" : "Complete",
      ),
    ),
    partial
      ? el(
          "div",
          { class: "partial-banner", role: "status" },
          icon("alert", { size: 22 }),
          el(
            "div",
            { class: "partial-banner__body" },
            el(
              "p",
              { class: "partial-banner__title" },
              job.status === "cancelled"
                ? "Conversion cancelled"
                : "This is a partial audiobook",
            ),
            el(
              "p",
              { class: "small" },
              `${renderedSections} of ${totalSections} sections were rendered. The remaining sections were not produced. `,
              "Starting a new job for the rest re-renders from the beginning; the API does not currently resume a previous job's cache.",
            ),
          ),
        )
      : null,
    el(
      "div",
      { class: "result-grid" },
      el(
        "div",
        { class: "result-player" },
        preferred
          ? el("audio", {
              controls: true,
              preload: "metadata",
              src: api.audioUrl(job.job_id, preferred),
              "aria-label": "Audiobook preview",
            })
          : el(
              "div",
              { class: "empty-state" },
              "No playable audio file was produced for this job.",
            ),
        el(
          "p",
          { class: "muted small" },
          preferred
            ? `Streaming the ${FORMAT_LABELS[preferred] ?? preferred} file. Seeking and resuming are supported.`
            : "Download any available file below.",
        ),
      ),
      el(
        "div",
        { class: "result-stats" },
        el(
          "div",
          { class: "stat" },
          el("span", { class: "stat__label" }, "Duration"),
          el(
            "span",
            { class: "stat__value" },
            formatDuration(job.result?.duration_seconds ?? job.rendered_seconds),
          ),
        ),
        el(
          "div",
          { class: "stat" },
          el("span", { class: "stat__label" }, "Charged"),
          el(
            "span",
            { class: "stat__value" },
            `${formatCredits(job.charged_credits)} ${creditUnit(job.charged_credits)}`,
          ),
        ),
        el(
          "div",
          { class: "stat" },
          el("span", { class: "stat__label" }, "Formats"),
          el(
            "span",
            { class: "stat__value stat__value--small" },
            formats.length > 0
              ? formats.map((format) => FORMAT_LABELS[format] ?? format.toUpperCase()).join(", ")
              : "None",
          ),
        ),
        el(
          "div",
          { class: "stat" },
          el("span", { class: "stat__label" }, "Available until"),
          el(
            "span",
            { class: "stat__value stat__value--small" },
            formatDateTime(job.expires_at),
          ),
        ),
      ),
    ),
    formats.length > 0
      ? el(
          "div",
          { class: "download-list" },
          downloadButtons,
        )
      : el(
          "div",
          { class: "alert alert--warning", role: "status" },
          icon("alert"),
          el(
            "div",
            { class: "alert__body" },
            el("p", { class: "alert__title" }, "No downloadable audio"),
            el("p", { class: "small" }, "The job finished without an audio artifact."),
          ),
        ),
    el(
      "p",
      { class: "form-note" },
      "Downloaded files are saved to this browser's local history. ",
      "If the server copy expires, the saved copy is still available while the history record exists.",
    ),
    formats.length > 0
      ? el(
          "p",
          { class: "feedback-prompt" },
          el(
            "a",
            {
              href: feedbackUrl("audio", job.document_id, job.job_id),
              target: "_blank",
              rel: "noreferrer",
            },
            "Something wrong with the audio?",
          ),
          " Reports help us fix narration and playback.",
        )
      : null,
    el(
      "details",
      { class: "disclosure section-disclosure" },
      el(
        "summary",
        {},
        "Sections in this audiobook",
        el("span", { class: "muted small" }, `${renderedSections} rendered`),
      ),
      el(
        "div",
        { class: "disclosure__body" },
        el("ol", { class: "section-list result-section-list" }, renderedRows),
      ),
    ),
    el(
      "div",
      { class: "danger-zone" },
      el(
        "p",
        {},
        "Deleting removes the PDF, jobs, and audio from the server immediately. ",
        "This cannot be undone, but a downloaded file saved in this browser remains.",
      ),
      el(
        "div",
        { class: "download-list" },
        el(
          "button",
          {
            class: "button button--primary",
            type: "button",
            "data-action": "new",
          },
          icon("upload"),
          "New conversion",
        ),
        el(
          "button",
          {
            class: "button button--danger",
            type: "button",
            "data-action": "delete-document",
          },
          icon("trash"),
          "Delete from server",
        ),
      ),
    ),
  );
}
