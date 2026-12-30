import { el } from "../dom.js";
import { feedbackUrl } from "../feedback-link.js";
import {
  creditUnit,
  formatCredits,
  formatDateTime,
  formatDuration,
  kindLabel,
} from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderPaper(state) {
  const document = state.document;
  const estimate = state.estimate;
  const selected = new Map(
    (estimate?.sections ?? []).map((section) => [section.id, section]),
  );

  const sections = (document.sections ?? []).map((section, index) => {
    const estimateSection = selected.get(section.id);
    const isSelected = Boolean(estimateSection?.selected);
    const className = estimate
      ? isSelected
        ? "section-item is-selected"
        : "section-item is-excluded"
      : "section-item";

    return el(
      "li",
      { class: className },
      el("span", { class: "section-index" }, String(index + 1)),
      el(
        "span",
        { class: "section-body" },
        el("span", { class: "section-label", dir: "auto" }, section.label || section.title),
        el(
          "span",
          { class: "section-meta" },
          el("span", {}, `p. ${section.start_page}–${section.end_page}`),
          el("span", {}, formatDuration(section.seconds)),
          el(
            "span",
            {},
            `${formatCredits(section.credits)} ${creditUnit(section.credits)}`,
          ),
        ),
      ),
      el(
        "span",
        { class: "section-state" },
        estimate
          ? el(
              "span",
              {
                class: `chip ${isSelected ? "chip--success" : "chip--warning"}`,
              },
              isSelected ? "Included" : "After budget",
            )
          : el("span", { class: "chip" }, kindLabel(section.kind)),
      ),
    );
  });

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
          "Check the detected sections before choosing a voice and budget. Sections are always read in order; a budget can only trim from the end.",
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
      el("span", { class: "status-chip status-chip--success" }, "Analyzed"),
    ),
    el(
      "ul",
      { class: "meta-list" },
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, String(document.page_count ?? "—")),
        "pages",
      ),
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, String(document.totals?.sections ?? document.sections.length)),
        "sections",
      ),
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, formatDuration(document.totals?.seconds)),
        "estimated",
      ),
      el(
        "li",
        { class: "meta-item" },
        el("strong", {}, formatCredits(document.totals?.credits)),
        creditUnit(document.totals?.credits),
      ),
      el(
        "li",
        { class: "meta-item" },
        "available until ",
        el("strong", {}, formatDateTime(document.expires_at)),
      ),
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
        estimate
          ? "Selected sections are read; the rest are not rendered."
          : "The estimate below decides which sections fit your credits.",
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
          href: feedbackUrl("extraction", document.document_id),
          target: "_blank",
          rel: "noreferrer",
        },
        "Something wrong with the extraction?",
      ),
      " Reports help us fix bad sections before you spend credits.",
    ),
  );
}
