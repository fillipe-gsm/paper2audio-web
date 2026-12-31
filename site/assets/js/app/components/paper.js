import { el } from "../dom.js";
import { feedbackUrl } from "../feedback-link.js";
import { formatDuration, formatMinutes, kindLabel } from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/**
 * Step 2: review the extracted structure. All sections are read in reading
 * order; per-section selection may return later if there is demand.
 *
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderPaper(state) {
  const document = state.document;
  const documentId = state.documentId;

  const sections = (document.sections ?? []).map((section, index) =>
    el(
      "li",
      { class: "section-item" },
      el("span", { class: "section-index" }, String(index + 1)),
      el(
        "span",
        { class: "section-body" },
        el("span", { class: "section-label", dir: "auto" }, section.label || section.title),
        el(
          "span",
          { class: "section-meta" },
          el("span", {}, `p. ${section.start_page}–${section.end_page}`),
          el(
            "span",
            {},
            formatMinutes(section.estimated_minutes * 60),
          ),
          el("span", {}, `${section.chunk_texts?.length ?? 0} chunks`),
        ),
      ),
    ),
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
          "Check the detected sections. Voice synthesis runs in your browser and arrives in the next update.",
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
    el(
      "div",
      { class: "section-list-head" },
      el("h3", {}, "Detected sections"),
      el(
        "span",
        { class: "muted small" },
        "All sections are read in reading order.",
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
