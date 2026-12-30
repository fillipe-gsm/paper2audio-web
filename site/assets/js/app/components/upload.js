import { el } from "../dom.js";
import { formatBytes, formatPercent } from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/**
 * @param {string} name
 * @param {string} label
 * @param {{ value: string, label: string }[]} choices
 * @param {string} value
 * @param {boolean} disabled
 * @returns {HTMLElement}
 */
function selectField(name, label, choices, value, disabled) {
  return el(
    "label",
    { class: "field" },
    el("span", {}, label),
    el(
      "select",
      {
        "data-analysis": name,
        "data-focus-key": `analysis-${name}`,
        disabled,
      },
      choices.map((choice) =>
        el(
          "option",
          { value: choice.value, selected: choice.value === value },
          choice.label,
        ),
      ),
    ),
  );
}

/**
 * @param {string} name
 * @param {string} label
 * @param {boolean} checked
 * @param {boolean} disabled
 * @returns {HTMLElement}
 */
function checkField(name, label, checked, disabled) {
  return el(
    "label",
    { class: "check" },
    el("input", {
      type: "checkbox",
      "data-analysis": name,
      "data-focus-key": `analysis-${name}`,
      checked,
      disabled,
    }),
    el("span", {}, label),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderUpload(state) {
  const capabilities = state.capabilities;
  const upload = state.upload;
  const analysis = state.options.analysis;
  const file = upload.file;
  const maxMb = capabilities?.max_upload_mb ?? 50;
  const maxPages = capabilities?.max_pages ?? 60;
  const uploadLimit =
    state.account?.anonymous === false
      ? (capabilities?.max_uploads_per_day ?? 20)
      : (capabilities?.max_anonymous_uploads_per_day ?? 10);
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
      el(
        "span",
        { class: "chip chip--accent" },
        state.account?.anonymous === false ? "Signed in" : "Anonymous friendly",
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
            : `or choose a file · up to ${maxMb} MB, ${maxPages} pages, ${uploadLimit} uploads per day`,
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
      el(
        "details",
        { class: "disclosure", open: false },
        el(
          "summary",
          {},
          "Extraction settings",
          el("span", { class: "muted small" }, "Advanced"),
        ),
        el(
          "div",
          { class: "disclosure__body settings-grid" },
          selectField(
            "section_level",
            "Section level",
            [
              { value: "1", label: "Top-level sections" },
              { value: "2", label: "Sections and subsections" },
              { value: "3", label: "Deep subsections" },
            ],
            String(analysis.section_level),
            disabled,
          ),
          selectField(
            "citations",
            "Numeric citations",
            [
              { value: "drop", label: "Drop [12], [3, 7]" },
              { value: "keep", label: "Read them aloud" },
            ],
            analysis.citations,
            disabled,
          ),
          selectField(
            "urls",
            "URLs",
            [
              { value: "drop", label: "Drop them" },
              { value: "keep", label: "Read them aloud" },
            ],
            analysis.urls,
            disabled,
          ),
          selectField(
            "captions",
            "Figure and table captions",
            [
              { value: "keep", label: "Read captions" },
              { value: "skip", label: "Skip captions" },
            ],
            analysis.captions,
            disabled,
          ),
          selectField(
            "pdftotext_mode",
            "PDF text mode",
            [
              { value: "bbox", label: "bbox layout (recommended)" },
              { value: "layout", label: "layout fallback" },
              { value: "raw", label: "raw text" },
              { value: "default", label: "pdftotext default" },
            ],
            analysis.pdftotext_mode,
            disabled,
          ),
          el(
            "div",
            { class: "field" },
            el("span", {}, "Content"),
            el(
              "div",
              { class: "settings-grid" },
              checkField(
                "include_front_matter",
                "Include title and abstract",
                analysis.include_front_matter,
                disabled,
              ),
              checkField(
                "include_references",
                "Include references",
                analysis.include_references,
                disabled,
              ),
              checkField(
                "include_acknowledgments",
                "Include acknowledgments",
                analysis.include_acknowledgments,
                disabled,
              ),
              checkField(
                "read_headings",
                "Read section headings",
                analysis.read_headings,
                disabled,
              ),
              checkField(
                "skip_symbol_lines",
                "Skip equation fragments",
                analysis.skip_symbol_lines,
                disabled,
              ),
              checkField(
                "annotate_scripts",
                "Annotate sub/superscripts",
                analysis.annotate_scripts,
                disabled,
              ),
            ),
          ),
          el(
            "p",
            { class: "form-note" },
            el("strong", {}, "Note:"),
            " These options are applied during text extraction. Changing them later requires a new upload.",
          ),
        ),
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
          upload.active ? "Working…" : "Analyze PDF",
        ),
      ),
    ),
  );
}
