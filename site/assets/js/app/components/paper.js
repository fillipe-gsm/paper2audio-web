import { el } from "../dom.js";
import { feedbackUrl } from "../feedback-link.js";
import { formatDuration, formatMinutes, kindLabel } from "../format.js";
import { icon } from "../icons.js";
import {
  documentTextSignature,
  nonLatinShare,
} from "../synthesis/controller.js";
import { stepper } from "./stepper.js";

/**
 * The conversion CTA on the review view: variant choice, language guard, and
 * the state strip for finished or paused runs.
 *
 * @param {any} state
 * @param {any} document
 * @returns {HTMLElement}
 */
function convertCard(state, document) {
  const synthesis = state.synthesis;
  const unsupported = nonLatinShare(document) > 0.3;
  const synthesizable = (document.sections ?? []).some((section) =>
    (section.chunk_texts ?? []).some((text) => text && text.trim()),
  );
  // The audio was made from the text as it was when the run started; edits
  // since then make it stale. Re-converting reuses untouched paragraphs.
  const stale = Boolean(
    synthesis.textSignature && synthesis.textSignature !== documentTextSignature(document),
  );

  return el(
    "div",
    { class: "convert-card", "data-testid": "convert-card" },
    el(
      "div",
      { class: "convert-card__row" },
      el(
        "label",
        { class: "small", for: "variant-select" },
        "Voice model",
      ),
      el(
        "select",
        {
          id: "variant-select",
          class: "variant-select",
          "data-variant-select": "true",
        },
        el(
          "option",
          { value: "nano", selected: synthesis.variant === "nano" || undefined },
          "nano — best quality (default)",
        ),
        el(
          "option",
          { value: "pico", selected: synthesis.variant === "pico" || undefined },
          "pico — fastest, easier on the battery",
        ),
      ),
    ),
    unsupported
      ? el(
          "p",
          { class: "small muted" },
          "This paper does not look like English, and the current engine speaks English only.",
        )
      : null,
    !unsupported && !synthesizable
      ? el("p", { class: "small muted" }, "No readable text was detected in this PDF.")
      : null,
    stale && (synthesis.status === "done" || synthesis.status === "paused")
      ? el(
          "p",
          { class: "small muted", "data-testid": "stale-audio-note" },
          "The text was edited after this audio was made. Re-converting reuses the paragraphs you did not touch.",
        )
      : null,
    el(
      "div",
      { class: "card-actions" },
      synthesis.status === "done" && stale
        ? el(
            "button",
            {
              class: "button button--primary",
              type: "button",
              "data-action": "convert",
            },
            icon("volume"),
            "Re-convert edited sections",
          )
        : null,
      synthesis.status === "done"
        ? el(
            "button",
            {
              class: stale
                ? "button button--ghost"
                : "button button--primary",
              type: "button",
              "data-action": "open-audio",
            },
            icon("headphones"),
            stale
              ? `Open previous audio (${formatDuration(synthesis.seconds)})`
              : `Open audio (${formatDuration(synthesis.seconds)})`,
          )
        : null,
      synthesis.status !== "done"
        ? el(
            "button",
            {
              class: "button button--primary",
              type: "button",
              "data-action": "convert",
              disabled: unsupported || !synthesizable || undefined,
            },
            icon("volume"),
            synthesis.status === "paused"
              ? `Resume conversion (${synthesis.completed}/${synthesis.total})`
              : "Convert to audio",
          )
        : null,
    ),
    el(
      "p",
      { class: "small muted" },
      "Synthesis runs in this browser tab and the audio is saved locally. The first run loads a",
      " ~13 MB voice model from this site.",
    ),
  );
}

/**
 * One editable section: a collapsed summary with the section's metadata and
 * an expandable editor for the title and its paragraphs (the synthesis
 * chunks). Edits autosave to local history; re-converting reuses paragraphs
 * that were not touched.
 *
 * @param {any} section
 * @param {number} index
 * @param {number[]} expanded
 * @returns {HTMLElement}
 */
function sectionEditor(section, index, expanded) {
  const chunks = section.chunk_texts ?? [];
  const label = section.label || section.title || `Section ${index + 1}`;

  return el(
    "li",
    { class: "section-item section-item--editor" },
    el(
      "details",
      { class: "section-editor", open: expanded.includes(index) || undefined },
      el(
        "summary",
        {
          class: "section-editor__summary",
          "data-action": "toggle-section",
          dataset: { sectionIndex: String(index) },
        },
        el("span", { class: "section-index" }, String(index + 1)),
        el(
          "span",
          { class: "section-body" },
          el("span", { class: "section-label", dir: "auto" }, label),
          el(
            "span",
            { class: "section-meta" },
            el("span", {}, `p. ${section.start_page}–${section.end_page}`),
            el(
              "span",
              {},
              formatMinutes((section.estimated_minutes ?? 0) * 60),
            ),
            el("span", {}, `${chunks.length} chunks`),
          ),
        ),
      ),
      el(
        "div",
        { class: "section-editor__body" },
        el(
          "label",
          { class: "section-editor__field small" },
          "Section title",
          el("input", {
            type: "text",
            class: "section-editor__title",
            dir: "auto",
            value: label,
            placeholder: `Section ${index + 1}`,
            "aria-label": `Title of section ${index + 1}`,
            dataset: {
              editInput: "section-title",
              sectionIndex: String(index),
              focusKey: `section-title:${index}`,
            },
          }),
        ),
        el(
          "div",
          { class: "chunk-list" },
          chunks.length === 0
            ? el(
                "p",
                { class: "small muted" },
                "This section has no paragraphs. Add one with text to include it in the audio.",
              )
            : chunks.map((text, chunkIndex) =>
                el(
                  "div",
                  { class: "chunk-row" },
                  el("textarea", {
                    class: "chunk-row__text",
                    dir: "auto",
                    rows: 4,
                    value: text,
                    "aria-label": `Paragraph ${chunkIndex + 1} of section ${index + 1}`,
                    dataset: {
                      editInput: "chunk-text",
                      sectionIndex: String(index),
                      chunkIndex: String(chunkIndex),
                      focusKey: `chunk:${index}:${chunkIndex}`,
                    },
                  }),
                  el("button", {
                    class: "chunk-row__remove",
                    type: "button",
                    "aria-label": `Remove paragraph ${chunkIndex + 1} of section ${index + 1}`,
                    "data-action": "remove-chunk",
                    dataset: {
                      sectionIndex: String(index),
                      chunkIndex: String(chunkIndex),
                    },
                  }, icon("trash")),
                ),
              ),
        ),
        el(
          "button",
          {
            class: "button button--ghost button--small",
            type: "button",
            "data-action": "add-chunk",
            dataset: { sectionIndex: String(index) },
          },
          icon("plus"),
          "Add paragraph",
        ),
      ),
    ),
  );
}

/**
 * Step 2: review the extracted structure. All sections are read in reading
 * order and can be edited (title and paragraphs) before converting.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderPaper(state) {
  const document = state.document;
  const documentId = state.documentId;

  const sections = (document.sections ?? []).map((section, index) =>
    sectionEditor(section, index, state.expandedSections ?? []),
  );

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
        el("p", { class: "eyebrow" }, "Step 2"),
        el(
          "h1",
          { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
          "Review your paper",
        ),
        el(
          "p",
          { class: "card-lede" },
          "Check the detected sections, then convert — synthesis runs entirely in this browser.",
        ),
      ),
      el(
        "button",
        {
          class: "button button--ghost button--small",
          type: "button",
          "data-action": "new",
        },
        icon("upload"),
        "New PDF",
      ),
    ),
    el(
      "div",
      { class: "paper-hero" },
      el(
        "div",
        {},
        el(
          "h2",
          { class: "paper-title", dir: "auto" },
          document.title || "Untitled paper",
        ),
        document.authors
          ? el("p", { class: "paper-authors", dir: "auto" }, document.authors)
          : null,
      ),
      el("span", { class: "status-chip status-chip--success" }, "Extracted"),
    ),
    el(
      "ul",
      { class: "meta-list" },
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, String(document.metadata?.Pages ?? "—")),
        "pages",
      ),
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, String(document.sections?.length ?? 0)),
        "sections",
      ),
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, formatMinutes(document.estimated_minutes * 60)),
        "estimated",
      ),
      documentId
        ? el(
            "li",
            { class: "meta-item" },
            el(
              "button",
              {
                class: "link-button",
                type: "button",
                "data-action": "download-pdf",
                "data-document-id": documentId,
              },
              "Download the original PDF",
            ),
          )
        : null,
    ),
    document.abstract
      ? el(
          "details",
          { class: "disclosure abstract" },
          el("summary", {}, "Abstract"),
          el("div", { class: "abstract__body", dir: "auto" }, document.abstract),
        )
      : null,
    document.keywords
      ? el(
          "div",
          { class: "keywords" },
          String(document.keywords)
            .split(/[;,]/)
            .map((keyword) => keyword.trim())
            .filter(Boolean)
            .slice(0, 12)
            .map((keyword) => el("span", { class: "chip" }, keyword)),
        )
      : null,
    convertCard(state, document),
    el(
      "div",
      { class: "section-list-head" },
      el("h3", {}, "Detected sections"),
      el(
        "span",
        { class: "muted small" },
        "All sections are read in reading order. Expand a section to edit its text — changes are saved automatically.",
      ),
    ),
    sections.length > 0
      ? el("ol", { class: "section-list" }, sections)
      : el("div", { class: "empty-state" }, "No sections were detected."),
    el(
      "p",
      { class: "feedback-prompt" },
      el(
        "a",
        {
          href: feedbackUrl("extraction", document.slug || ""),
          target: "_blank",
          rel: "noreferrer",
        },
        "Something wrong with the extraction?",
      ),
      " Reports help us fix bad sections before you convert.",
    ),
  );
}
