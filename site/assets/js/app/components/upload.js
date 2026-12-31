import { el } from "../dom.js";
import { formatBytes, formatPercent } from "../format.js";
import { icon } from "../icons.js";
import { turnstileEnabled } from "../turnstile.js";
import { stepper } from "./stepper.js";

/**
 * Step 1: pick a PDF and extract its structured text. The extraction is one
 * stateless `POST /extract`; the Turnstile widget (when configured) guards
 * the request.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderUpload(state) {
  const upload = state.upload;
  const file = upload.file;
  const disabled = upload.active;
  const progressPercent = formatPercent(upload.progress);

  return el(
    "section",
    { class: "card" },
    stepper(1),
    el(
      "div",
      { class: "card-head" },
      el(
        "div",
        {},
        el("p", { class: "eyebrow" }, "Start here"),
        el(
          "h1",
          { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
          "Turn a paper into an audiobook",
        ),
        el(
          "p",
          { class: "card-lede" },
          "Upload a text-based PDF. We detect the title, sections, and references, then read the sections aloud with a human-like voice.",
        ),
      ),
    ),
    el(
      "form",
      { id: "upload-form", "aria-describedby": "upload-limits" },
      el(
        "label",
        {
          class: upload.active ? "dropzone is-busy" : "dropzone",
          id: "dropzone",
          for: "pdf-input",
        },
        el(
          "span",
          { class: "dropzone__icon", "aria-hidden": "true" },
          icon(upload.active ? "clock" : "upload", { size: 24 }),
        ),
        el(
          "span",
          { class: "dropzone__title" },
          upload.active ? "Working on your PDF…" : "Drop a PDF here",
        ),
        el(
          "span",
          { class: "dropzone__hint", id: "upload-limits" },
          upload.active
            ? "Uploading and extracting the text. Keep this tab open."
            : "or choose a file · up to 256 MB, 400 pages",
        ),
        el("input", {
          id: "pdf-input",
          class: "visually-hidden",
          type: "file",
          accept: "application/pdf,.pdf",
          "data-file-input": "true",
          disabled,
        }),
      ),
      file
        ? el(
            "div",
            { class: "file-chip" },
            el(
              "span",
              { class: "file-chip__icon", "aria-hidden": "true" },
              icon("file"),
            ),
            el(
              "span",
              { class: "file-chip__body" },
              el(
                "span",
                { class: "file-chip__name", title: file.name },
                file.name,
              ),
              el(
                "span",
                { class: "muted small" },
                `${formatBytes(file.size)} · PDF`,
              ),
            ),
            el(
              "button",
              {
                class: "button button--ghost button--small",
                type: "button",
                "data-action": "remove-file",
                disabled,
              },
              "Remove",
            ),
          )
        : null,
      upload.active
        ? el(
            "div",
            { class: "upload-progress" },
            el(
              "div",
              { class: "upload-progress__row" },
              el(
                "span",
                { "data-upload-status": "true" },
                upload.analyzing
                  ? "Upload complete. Extracting text and sections…"
                  : `Uploading… ${progressPercent}`,
              ),
              el("span", { class: "mono" }, progressPercent),
            ),
            el("progress", {
              class: "progress",
              max: "1",
              value: String(upload.progress),
              "data-upload-progress": "true",
              "aria-label": "PDF upload progress",
            }),
          )
        : null,
      el("div", {
        class: "turnstile-box",
        "data-turnstile-box": "true",
      }),
      turnstileEnabled()
        ? null
        : el(
            "p",
            { class: "form-note" },
            "Human verification is not configured in this environment.",
          ),
      el(
        "div",
        { class: "form-actions" },
        el(
          "p",
          { class: "form-note" },
          "Scanned PDFs are not supported yet.",
        ),
        el(
          "button",
          {
            class: "button button--primary",
            type: "submit",
            disabled: !file || upload.active,
          },
          upload.active
            ? el("span", { class: "spinner", "aria-hidden": "true" })
            : icon("sparkles"),
          upload.active ? "Working…" : "Extract text",
        ),
      ),
    ),
  );
}
