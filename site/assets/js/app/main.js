import { createActions, initialState, viewOf } from "./flow.js";
import { createStore } from "./state.js";
import { el, focusSoon, qs, qsa } from "./dom.js";
import { icon } from "./icons.js";
import { renderAdSlot } from "./components/ads.js";
import { renderHeader } from "./components/header.js";
import { renderUpload } from "./components/upload.js";
import { renderPaper } from "./components/paper.js";
import { renderConvert } from "./components/convert.js";
import { renderAudio } from "./components/audio.js";
import { renderTurnstile } from "./turnstile.js";
import {
  renderHistoryDialog,
  renderHistoryPreview,
} from "./components/history.js";

/** @type {HTMLElement} */
const headerRoot = /** @type {HTMLElement} */ (qs("#app-header"));
/** @type {HTMLElement} */
const mainRoot = /** @type {HTMLElement} */ (qs("#app-main"));
/** @type {HTMLElement} */
const asideRoot = /** @type {HTMLElement} */ (qs("#app-aside"));
/** @type {HTMLDialogElement} */
const historyDialog = /** @type {HTMLDialogElement} */ (
  qs("#history-dialog")
);
/** @type {HTMLElement} */
const historyContent = /** @type {HTMLElement} */ (qs("#history-content"));
/** @type {HTMLDialogElement} */
const confirmDialog = /** @type {HTMLDialogElement} */ (
  qs("#confirm-dialog")
);
/** @type {HTMLElement} */
const confirmTitle = /** @type {HTMLElement} */ (qs("#confirm-title"));
/** @type {HTMLElement} */
const confirmMessage = /** @type {HTMLElement} */ (qs("#confirm-message"));
/** @type {HTMLButtonElement} */
const confirmOk = /** @type {HTMLButtonElement} */ (qs("#confirm-ok"));
/** @type {HTMLElement} */
const liveRegion = /** @type {HTMLElement} */ (qs("#live-region"));

const store = createStore(initialState());

/** @param {string} message */
function announce(message) {
  liveRegion.textContent = "";
  requestAnimationFrame(() => {
    liveRegion.textContent = message;
  });
}

const actions = createActions(store, { announce });

let lastView = null;
let lastMainKey = "";
let lastHeaderKey = "";
let lastAsideKey = "";
let lastHistoryKey = "";

/**
 * @param {any} state
 * @returns {string}
 */
function mainKey(state) {
  return [
    state.document?.slug ?? "",
    state.upload.file?.name ?? "",
    state.upload.active ? "1" : "0",
    state.upload.analyzing ? "1" : "0",
    state.synthesis.status,
    state.synthesis.completed,
    state.synthesis.total,
    state.synthesis.sectionTitle,
    state.audioOpen ? "1" : "0",
    state.audioUrl ? "1" : "0",
    state.exporting ? `${state.exporting.kind}:${state.exporting.done}/${state.exporting.total}` : "",
    state.error ? `${state.error.scope}:${state.error.code}` : "",
    state.notice ?? "",
    // Structural document edits (add/remove paragraph) re-render the view;
    // text edits update the store silently to keep the caret in place.
    state.documentEdits ?? 0,
  ].join("|");
}

/** @returns {string | null} */
function captureFocusKey() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  return active.dataset.focusKey ?? null;
}

/** @param {string | null} key */
function restoreFocus(key) {
  if (!key) return;
  const target = qsa("[data-focus-key]", mainRoot).find(
    (element) => element.dataset.focusKey === key,
  );
  if (target instanceof HTMLElement) target.focus({ preventScroll: true });
}

/**
 * @param {any} state
 * @returns {HTMLElement | null}
 */
function renderAlerts(state) {
  const items = [];

  if (state.error) {
    const error = state.error;
    items.push(
      el(
        "div",
        { class: "alert alert--error", role: "alert" },
        icon("alert"),
        el(
          "div",
          { class: "alert__body" },
          el("p", { class: "alert__title" }, errorTitle(error)),
          el("p", { class: "small" }, errorMessage(error)),
          error.details
            ? el(
                "details",
                {},
                el("summary", { class: "small" }, "Technical details"),
                el(
                  "pre",
                  { class: "small mono" },
                  JSON.stringify(error.details, null, 2),
                ),
              )
            : null,
          el(
            "div",
            { class: "alert__actions" },
            error.retryable
              ? el(
                  "button",
                  {
                    class: "button button--secondary button--small",
                    type: "button",
                    "data-action": "retry-error",
                  },
                  icon("refresh"),
                  "Try again",
                )
              : null,
            el(
              "button",
              {
                class: "button button--ghost button--small",
                type: "button",
                "data-action": "dismiss-error",
              },
              "Dismiss",
            ),
          ),
        ),
      ),
    );
  }

  if (state.notice) {
    items.push(
      el(
        "div",
        { class: "alert alert--success", role: "status" },
        icon("check"),
        el(
          "div",
          { class: "alert__body" },
          el("p", { class: "small" }, state.notice),
        ),
        el(
          "button",
          {
            class: "button button--ghost button--small",
            type: "button",
            "data-action": "dismiss-notice",
            "aria-label": "Dismiss message",
          },
          "×",
        ),
      ),
    );
  }

  if (items.length === 0) return null;
  return el("div", { class: "notice-stack" }, items);
}

/**
 * @param {any} error
 * @returns {string}
 */
function errorMessage(error) {
  if (error.code === "rate_limited" && error.details?.retry_after) {
    return `${error.message} Try again in ${error.details.retry_after}s.`;
  }
  return error.message;
}

/**
 * @param {any} error
 * @returns {string}
 */
function errorTitle(error) {
  switch (error.code) {
    case "payload_too_large":
      return "File too large";
    case "invalid_pdf":
      return "This is not a readable PDF";
    case "too_many_pages":
      return "Too many pages";
    case "language_unsupported":
      return "English only for now";
    case "engine_load_failed":
      return "Could not load the speech engine";
    case "encoding_unsupported":
      return "M4B not supported here";
    case "checkpoint_missing":
      return "Saved audio incomplete";
    case "export_failed":
      return "Could not assemble the audiobook";
    case "no_chunks":
      return "Nothing to convert";
    case "no_text_layer":
      return "This PDF has no text layer";
    case "encrypted_pdf":
      return "This PDF is password-protected";
    case "extraction_failed":
      return "Could not read the PDF";
    case "extraction_timeout":
      return "The extraction took too long";
    case "turnstile_failed":
    case "turnstile_missing":
      return "Verification failed";
    case "rate_limited":
      return "Too many requests";
    case "network_error":
      return "The service is unreachable";
    case "timeout":
      return "The service is taking too long";
    case "history_unavailable":
      return "Local history is unavailable";
    default:
      return error.scope === "upload"
        ? "Could not extract the PDF"
        : "Something went wrong";
  }
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
function renderMainView(state) {
  const view = viewOf(state);
  if (view === "review") {
    return el("div", { class: "main-stack" }, renderPaper(state));
  }
  if (view === "convert") {
    // The single ad slot lives on the conversion/wait screen only.
    return el("div", { class: "main-stack" }, renderConvert(state), renderAdSlot());
  }
  if (view === "audio") {
    return el("div", { class: "main-stack" }, renderAudio(state));
  }
  return renderUpload(state);
}

/**
 * @param {any} state
 */
function renderMain(state) {
  const key = mainKey(state);
  const view = viewOf(state);
  const focusKey = captureFocusKey();

  if (key !== lastMainKey) {
    lastMainKey = key;
    const alert = renderAlerts(state);
    const viewNode = renderMainView(state);
    mainRoot.replaceChildren(...[alert, viewNode].filter(Boolean));
    if (view === "upload") {
      const box = mainRoot.querySelector("[data-turnstile-box]");
      if (box instanceof HTMLElement) void renderTurnstile(box);
    }
  }

  if (lastView && lastView !== view) {
    focusSoon(
      /** @type {HTMLElement | null} */ (
        mainRoot.querySelector("[data-view-heading]")
      ),
    );
  } else {
    restoreFocus(focusKey);
  }

  lastView = view;
}

/**
 * @param {any} state
 * @returns {HTMLElement[]}
 */
function renderAsideContent(state) {
  return [
    renderHistoryPreview(state),
    el(
      "section",
      { class: "card card--compact" },
      el("h2", { class: "card-title" }, "How it works"),
      el(
        "ol",
        { class: "steps" },
        el(
          "li",
          {},
          el("span", {}, el("strong", {}, "Upload a PDF."), "Sections are extracted and you can review them before moving on."),
        ),
        el(
          "li",
          {},
          el("span", {}, el("strong", {}, "Listen."), "Conversion runs entirely in your browser and the audio is saved locally."),
        ),
      ),
    ),
  ];
}

/**
 * @param {any} state
 */
function syncHeader(state) {
  const key = [state.history.length].join("|");
  if (key === lastHeaderKey) return;
  lastHeaderKey = key;
  headerRoot.replaceChildren(renderHeader(state));
}

/**
 * @param {any} state
 */
function syncAside(state) {
  const key = [
    state.history
      .map(
        (record) =>
          `${record.documentId}:${record.updatedAt}:${record.audioStatus ?? ""}`,
      )
      .join(","),
    state.historyAvailable,
  ].join("|");

  if (key === lastAsideKey) return;
  lastAsideKey = key;
  asideRoot.replaceChildren(...renderAsideContent(state));
}

/**
 * @param {any} state
 */
function syncHistoryContent(state) {
  const key = [
    state.historyAvailable,
    state.history
      .map(
        (record) =>
          `${record.documentId}:${record.updatedAt}:${record.audioStatus ?? ""}`,
      )
      .join(","),
  ].join("|");
  if (key === lastHistoryKey) return;
  lastHistoryKey = key;
  historyContent.replaceChildren(renderHistoryDialog(state));
}

/**
 * @param {any} state
 */
function syncDialogs(state) {
  if (state.historyOpen && !historyDialog.open) {
    historyDialog.showModal();
  } else if (!state.historyOpen && historyDialog.open) {
    historyDialog.close();
  }
}

function render(state) {
  syncHeader(state);
  renderMain(state);
  syncAside(state);
  syncHistoryContent(state);
  syncDialogs(state);
}

store.subscribe(render);

/** @type {((value: boolean) => void) | null} */
let confirmResolve = null;

/**
 * @param {{ title: string, message: string, confirmLabel?: string, danger?: boolean }} options
 * @returns {Promise<boolean>}
 */
function askConfirm({
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
}) {
  if (confirmDialog.open) confirmDialog.close("cancel");
  confirmDialog.returnValue = "";

  return new Promise((resolve) => {
    confirmResolve = resolve;
    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    confirmOk.textContent = confirmLabel;
    confirmOk.className = danger
      ? "button button--danger"
      : "button button--primary";
    confirmDialog.showModal();
  });
}

confirmDialog.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest("[data-confirm]");
  if (!(button instanceof HTMLElement)) return;
  confirmDialog.close(button.dataset.confirm === "ok" ? "ok" : "cancel");
});

confirmDialog.addEventListener("close", () => {
  const resolve = confirmResolve;
  confirmResolve = null;
  resolve?.(confirmDialog.returnValue === "ok");
});

historyDialog.addEventListener("close", () => {
  if (store.get().historyOpen) actions.closeHistory();
});

historyDialog.addEventListener("click", (event) => {
  if (event.target === historyDialog) actions.closeHistory();
});

/**
 * @param {MouseEvent} event
 */
async function handleClick(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const element = target.closest("[data-action]");
  if (!(element instanceof HTMLElement)) return;
  if (element instanceof HTMLButtonElement && element.disabled) return;

  const action = element.dataset.action;
  const documentId = element.dataset.documentId;
  const state = store.get();

  switch (action) {
    case "history":
      actions.openHistory();
      break;

    case "close-history":
      actions.closeHistory();
      break;

    case "remove-file":
      actions.removeFile();
      break;

    case "retry-error": {
      if (state.error?.scope === "upload") await actions.extract();
      else if (state.error?.scope === "synthesis") await actions.convert();
      else actions.dismissError();
      break;
    }

    case "convert":
      await actions.convert();
      break;

    case "toggle-section":
      actions.toggleSection(Number(element.dataset.sectionIndex));
      break;

    case "add-chunk":
      actions.addChunk(Number(element.dataset.sectionIndex));
      break;

    case "remove-chunk": {
      const sectionIndex = Number(element.dataset.sectionIndex);
      const chunkIndex = Number(element.dataset.chunkIndex);
      const confirmed = await askConfirm({
        title: "Remove this paragraph?",
        message:
          "The paragraph is removed from the document before conversion. If you already converted, re-converting updates the audio.",
        confirmLabel: "Remove paragraph",
        danger: true,
      });
      if (confirmed) actions.removeChunk(sectionIndex, chunkIndex);
      break;
    }

    case "pause-conversion":
      actions.pauseConversion();
      break;

    case "resume-conversion":
      await actions.resumeConversion();
      break;

    case "open-audio":
      actions.openAudio();
      break;

    case "close-audio":
      actions.closeAudio();
      break;

    case "download-audio":
      await actions.downloadAudio();
      break;

    case "download-audiobook":
      await actions.downloadAudiobook();
      break;

    case "download-section-audio": {
      const select = mainRoot.querySelector("[data-section-select]");
      const index = Number(
        select instanceof HTMLSelectElement ? select.value : "0",
      );
      await actions.downloadSectionM4B(Number.isInteger(index) ? index : 0);
      break;
    }

    case "delete-audio": {
      if (!documentId) break;
      const confirmed = await askConfirm({
        title: "Remove the audio?",
        message:
          "The generated audio and its checkpoints are removed from this browser. The PDF and extracted text stay.",
        confirmLabel: "Remove audio",
        danger: true,
      });
      if (confirmed) await actions.deleteAudio(documentId);
      break;
    }

    case "new":
      actions.newConversion();
      break;

    case "download-pdf":
      if (documentId) await actions.downloadPdf(documentId);
      break;

    case "restore":
      if (documentId) await actions.restore(documentId);
      break;

    case "delete-history": {
      if (!documentId) break;
      const confirmed = await askConfirm({
        title: "Remove local history?",
        message:
          "This removes the local PDF and extracted text for this conversion.",
        confirmLabel: "Remove",
        danger: true,
      });
      if (confirmed) await actions.deleteHistory(documentId);
      break;
    }

    case "clear-history": {
      const confirmed = await askConfirm({
        title: "Forget this device?",
        message:
          "All locally stored PDFs and extracted text are removed, and the current view is cleared.",
        confirmLabel: "Forget everything",
        danger: true,
      });
      if (confirmed) await actions.clearHistory();
      break;
    }

    case "dismiss-error":
      actions.dismissError();
      break;

    case "dismiss-notice":
      actions.dismissNotice();
      break;

    default:
      break;
  }
}

/**
 * @param {Event} event
 */
function handleChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;

  if (target.matches("[data-file-input]")) {
    const file = target.files?.[0] ?? null;
    target.value = "";
    void actions.chooseFile(file);
    return;
  }

  if (target.matches("[data-variant-select]")) {
    actions.setVariant(/** @type {"nano" | "pico"} */ (target.value));
  }
}

/**
 * Live edits from the review view's section editors. Runs on every
 * keystroke (input) and again on blur (change); the store update is silent
 * for the main view, so the textarea keeps its caret while typing. A short
 * while after the blur, the view re-renders (expanded sections stay open)
 * to refresh the convert card's stale-audio note and button states — the
 * delay keeps an edit-followed-by-click from landing on a replaced node.
 *
 * @param {Event} event
 */
function handleEditInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (!target.matches("[data-edit-input]")) return;

  const sectionIndex = Number(target.dataset.sectionIndex);
  const text = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    ? target.value
    : "";

  if (target.dataset.editInput === "section-title") {
    actions.editSectionTitle(sectionIndex, text);
  } else if (target.dataset.editInput === "chunk-text") {
    actions.editChunkText(sectionIndex, Number(target.dataset.chunkIndex), text);
  }

  if (event.type === "change") {
    setTimeout(() => actions.refreshEdits(), 120);
  }
}

document.addEventListener("click", (event) => {
  void handleClick(/** @type {MouseEvent} */ (event));
});
document.addEventListener("change", handleChange);
document.addEventListener("change", handleEditInput);
document.addEventListener("input", handleEditInput);

document.addEventListener("submit", (event) => {
  const target = event.target;
  if (target instanceof HTMLFormElement && target.id === "upload-form") {
    event.preventDefault();
    void actions.extract();
  }
});

mainRoot.addEventListener("dragover", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const zone = target.closest("#dropzone");
  if (!zone) return;
  event.preventDefault();
  zone.classList.add("is-dragging");
});

mainRoot.addEventListener("dragleave", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const zone = target.closest("#dropzone");
  if (zone) zone.classList.remove("is-dragging");
});

mainRoot.addEventListener("drop", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const zone = target.closest("#dropzone");
  if (!zone) return;
  event.preventDefault();
  zone.classList.remove("is-dragging");
  const file = event.dataTransfer?.files?.[0];
  if (file) void actions.chooseFile(file);
});

window.addEventListener("beforeunload", (event) => {
  const state = store.get();
  if (
    state.upload.active ||
    state.synthesis.status === "running" ||
    state.exporting?.active
  ) {
    event.preventDefault();
    event.returnValue = "";
  }
});

render(store.get());
void actions.boot();
