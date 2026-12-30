import { el } from "../dom.js";
import { formatDuration, formatPercent } from "../format.js";
import { icon } from "../icons.js";
import { stepper } from "./stepper.js";

/** @type {Record<string, string>} */
const STATUS_LABELS = {
  queued: "Queued",
  running: "Running",
  succeeded: "Complete",
  failed: "Failed",
  cancelled: "Cancelled",
};

/** @type {Record<string, string>} */
const SECTION_LABELS = {
  pending: "Pending",
  running: "Reading",
  done: "Done",
  skipped: "Skipped",
  failed: "Failed",
};

/** @type {Record<string, string>} */
const STAGE_LABELS = {
  analyze: "Analyzing the PDF",
  synthesize: "Synthesizing speech",
  package: "Packaging the audiobook",
};

/**
 * @param {string} status
 * @returns {string}
 */
function statusClass(status) {
  if (status === "running") return "status-chip status-chip--running";
  if (status === "succeeded") return "status-chip status-chip--success";
  if (status === "cancelled") return "status-chip status-chip--warning";
  if (status === "failed") return "status-chip status-chip--danger";
  return "status-chip";
}

/**
 * @param {string} status
 * @returns {string}
 */
function sectionClass(status) {
  return `job-section is-${status}`;
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderJob(state) {
  const job = state.job;
  const document = state.document;
  const jobSections = new Map(
    (job.sections ?? []).map((section) => [section.section_id, section]),
  );
  const documentSections = document?.sections ?? [];
  const sections = documentSections.length > 0
    ? documentSections.map((section, index) => {
        const row = jobSections.get(section.id);
        return {
          id: section.id,
          position: index + 1,
          label: section.label || section.title,
          status: row?.status ?? "skipped",
          quotedSeconds: row?.quoted_seconds ?? section.seconds,
          renderedSeconds: row?.rendered_seconds ?? 0,
          included: Boolean(row),
        };
      })
    : (job.sections ?? []).map((section) => ({
        id: section.section_id,
        position: section.position + 1,
        label: section.label || `Section ${section.position + 1}`,
        status: section.status,
        quotedSeconds: section.quoted_seconds,
        renderedSeconds: section.rendered_seconds,
        included: true,
      }));

  const rows = sections.map((section) =>
    el(
      "li",
      { class: sectionClass(section.status), "data-section-id": section.id },
      el("span", { class: "section-index" }, String(section.position)),
      el(
        "span",
        { class: "section-body" },
        el("span", { class: "section-label", dir: "auto" }, section.label),
        el(
          "span",
          { class: "section-meta" },
          el(
            "span",
            {},
            section.status === "pending" || section.status === "running"
              ? section.included
                ? "Included in this job"
                : "Not included"
              : SECTION_LABELS[section.status] ?? section.status,
          ),
          section.renderedSeconds > 0
            ? el("span", {}, formatDuration(section.renderedSeconds))
            : el("span", {}, `~${formatDuration(section.quotedSeconds)}`),
        ),
      ),
      el(
        "span",
        { class: "section-state" },
        el(
          "span",
          {
            class:
              section.status === "done"
                ? "chip chip--success"
                : section.status === "failed"
                  ? "chip chip--danger"
                  : section.status === "running"
                    ? "chip chip--accent"
                    : "chip",
          },
          section.status === "skipped" && !section.included
            ? "Not included"
            : SECTION_LABELS[section.status] ?? section.status,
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
        el("p", { class: "eyebrow" }, "Converting"),
        el(
          "h1",
          { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
          document?.title || "Converting your paper",
        ),
      ),
      el("span", { class: statusClass(job.status) }, STATUS_LABELS[job.status] ?? job.status),
    ),
    el(
      "div",
      { class: "job-progress" },
      el(
        "div",
        { class: "job-progress__row" },
        el(
          "span",
          { class: "job-progress__stage", "data-job-stage": "true" },
          job.status === "queued"
            ? "Conversion is queued and will begin in a moment."
            : (STAGE_LABELS[job.stage] ?? "Working"),
        ),
        el(
          "span",
          { class: "job-progress__percent", "data-job-percent": "true" },
          formatPercent(job.progress),
        ),
      ),
      el("progress", {
        class: "progress",
        max: "1",
        value: String(job.progress ?? 0),
        "data-job-progress": "true",
        "aria-label": "Conversion progress",
      }),
      el(
        "div",
        { class: "job-progress__meta" },
        el(
          "span",
          { "data-job-sections": "true" },
          `${job.sections_done} of ${job.sections_total} sections`,
        ),
        el(
          "span",
          { "data-job-chars": "true" },
          `${formatPercent(job.progress)} of the text processed`,
        ),
        el("span", {}, `Voice: ${job.voice}`),
      ),
      state.cancelRequested
        ? el(
            "p",
            { class: "form-note" },
            "Cancellation requested. The worker stops at the next section boundary and keeps what it already produced.",
          )
        : null,
    ),
    el(
      "div",
      { class: "section-list-head" },
      el("h2", {}, "Sections"),
      el(
        "span",
        { class: "muted small" },
        job.partial
          ? "Only the sections covered by your credits are included."
          : "Sections are processed in reading order.",
      ),
    ),
    el("ol", { class: "job-section-list" }, rows),
    el(
      "div",
      { class: "form-actions" },
      el(
        "p",
        { class: "form-note" },
        "You can leave this page; the conversion will continue.",
      ),
      el(
        "button",
        {
          class: "button button--ghost",
          type: "button",
          "data-action": "cancel",
          "data-cancel-button": "true",
          disabled: state.cancelRequested,
        },
        state.cancelRequested ? "Cancelling…" : "Cancel conversion",
      ),
    ),
  );
}

/**
 * @param {HTMLElement} root
 * @param {any} state
 */
export function applyJobProgress(root, state) {
  const job = state.job;
  if (!job) return;

  const progress = /** @type {HTMLProgressElement | null} */ (
    root.querySelector("[data-job-progress]")
  );
  if (progress) progress.value = Number(job.progress ?? 0);

  const percent = root.querySelector("[data-job-percent]");
  if (percent) percent.textContent = formatPercent(job.progress);

  const stage = root.querySelector("[data-job-stage]");
  if (stage) {
    stage.textContent =
      job.status === "queued"
        ? "Conversion is queued and will begin in a moment."
        : (STAGE_LABELS[job.stage] ?? "Working");
  }

  const sections = root.querySelector("[data-job-sections]");
  if (sections) {
    sections.textContent = `${job.sections_done} of ${job.sections_total} sections`;
  }

  const chars = root.querySelector("[data-job-chars]");
  if (chars) {
    chars.textContent = `${formatPercent(job.progress)} of the text processed`;
  }

  const cancel = /** @type {HTMLButtonElement | null} */ (
    root.querySelector("[data-cancel-button]")
  );
  if (cancel) {
    cancel.disabled = state.cancelRequested;
    cancel.textContent = state.cancelRequested
      ? "Cancelling…"
      : "Cancel conversion";
  }
}
