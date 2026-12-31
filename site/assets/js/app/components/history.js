import { el } from "../dom.js";
import {
  formatDateTime,
  formatDuration,
  formatRelative,
} from "../format.js";
import { icon } from "../icons.js";

/**
 * @param {any} record
 * @returns {string}
 */
function recordMeta(record) {
  const pieces = [formatRelative(record.updatedAt)];
  const sections = record.document?.sections?.length;
  if (Number.isFinite(Number(sections)) && Number(sections) > 0) {
    pieces.push(`${sections} sections`);
  }
  return pieces.join(" · ");
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderHistoryPreview(state) {
  const history = state.history.slice(0, 3);

  return el(
    "section",
    { class: "card card--compact" },
    el(
      "div",
      { class: "card-head" },
      el("h2", { class: "card-title" }, "Recent in this browser"),
      state.history.length > 0
        ? el(
            "button",
            {
              class: "link-button",
              type: "button",
              "data-action": "history",
            },
            "View all",
          )
        : null,
    ),
    !state.historyAvailable
      ? el(
          "p",
          { class: "muted small" },
          "Local history is unavailable in this browser.",
        )
      : history.length === 0
        ? el(
            "p",
            { class: "muted small" },
            "No conversions are stored here yet. Upload a PDF to start one.",
          )
        : el(
            "ul",
            { class: "history-preview" },
            history.map((record) =>
              el(
                "li",
                { class: "history-preview__item" },
                el(
                  "button",
                  {
                    class: "link-button",
                    type: "button",
                    "data-action": "restore",
                    "data-document-id": record.documentId,
                  },
                  el("span", { class: "history-preview__title", dir: "auto" }, record.title),
                ),
                el(
                  "span",
                  { class: "history-preview__meta" },
                  recordMeta(record),
                ),
              ),
            ),
          ),
    el(
      "p",
      { class: "form-note" },
      "Stored locally, never on another device.",
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderHistoryDialog(state) {
  const records = state.history;

  if (!state.historyAvailable) {
    return el(
      "div",
      {},
      el(
        "div",
        { class: "alert alert--warning", role: "status" },
        icon("alert"),
        el(
          "div",
          { class: "alert__body" },
          el("p", { class: "alert__title" }, "Local history is unavailable"),
          el(
            "p",
            { class: "small" },
            "This browser blocked IndexedDB (private mode, storage limits, or a policy). Conversions still work, but they cannot be reopened after a reload.",
          ),
        ),
      ),
    );
  }

  if (records.length === 0) {
    return el(
      "div",
      { class: "empty-state" },
      icon("history", { size: 28 }),
      el("p", {}, "No conversions are stored in this browser yet."),
      el(
        "p",
        { class: "small" },
        "Upload a PDF and it will appear here with its extracted sections.",
      ),
    );
  }

  return el(
    "div",
    {},
    el(
      "p",
      { class: "muted small" },
      "History is local to this browser. It contains the original PDF and the extracted sections; nothing is stored on the server. Anyone using this browser profile can open these records.",
    ),
    el(
      "ul",
      { class: "history-list" },
      records.map((record) =>
        el(
          "li",
          { class: "history-item" },
          el(
            "div",
            {},
            el("p", { class: "history-item__title", dir: "auto" }, record.title),
            el(
              "p",
              { class: "history-item__meta" },
              el("span", {}, formatRelative(record.updatedAt)),
              el(
                "span",
                {},
                `Saved ${formatDateTime(record.createdAt)}`,
              ),
              record.document?.sections?.length
                ? el(
                    "span",
                    {},
                    `${record.document.sections.length} sections`,
                  )
                : null,
              record.pdf
                ? el("span", { class: "chip" }, "PDF saved")
                : null,
              record.audioStatus === "done"
                ? el(
                    "span",
                    { class: "chip" },
                    `Audio · ${formatDuration((record.audioSeconds ?? 0) * 1)}`,
                  )
                : null,
            ),
          ),
          el(
            "div",
            { class: "history-item__actions" },
            el(
              "button",
              {
                class: "button button--secondary button--small",
                type: "button",
                "data-action": "restore",
                "data-document-id": record.documentId,
              },
              "Open",
            ),
            record.pdf
              ? el(
                  "button",
                  {
                    class: "button button--ghost button--small",
                    type: "button",
                    "data-action": "download-pdf",
                    "data-document-id": record.documentId,
                  },
                  icon("download"),
                  "PDF",
                )
              : null,
            el(
              "button",
              {
                class: "button button--ghost button--small",
                type: "button",
                "data-action": "delete-history",
                "data-document-id": record.documentId,
                "aria-label": `Delete ${record.title} from this browser`,
              },
              icon("trash"),
              "Delete",
            ),
          ),
        ),
      ),
    ),
    el(
      "div",
      { class: "dialog__actions" },
      el(
        "p",
        { class: "form-note" },
        "Forgetting removes the local PDFs and extracted text. There is no server copy.",
      ),
      el(
        "button",
        {
          class: "button button--danger button--small",
          type: "button",
          "data-action": "clear-history",
        },
        icon("trash"),
        "Forget this device",
      ),
    ),
  );
}
