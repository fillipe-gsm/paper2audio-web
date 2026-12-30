import { api } from "./api.js";
import { createActions, initialState, viewOf } from "./flow.js";
import { createStore } from "./state.js";
import { el, focusSoon, qs, qsa } from "./dom.js";
import { formatCredits } from "./format.js";
import { icon } from "./icons.js";
import {
  renderAccountCard,
  renderHeader as renderHeaderContent,
} from "./components/credits.js";
import { renderUpload } from "./components/upload.js";
import { renderPaper } from "./components/paper.js";
import {
  renderConvertButton,
  renderEstimateSummary,
  renderOptions,
} from "./components/estimate.js";
import { applyJobProgress, renderJob } from "./components/job.js";
import { renderResult } from "./components/player.js";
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
  const view = viewOf(state);
  const estimateSignature = state.estimate
    ? [
        state.estimate.voice,
        state.estimate.selection?.selected_sections,
        state.estimate.selection?.selected_seconds,
        state.estimate.selection?.selected_credits,
        state.estimate.selection?.truncated,
        state.estimate.selection?.stops_after,
      ].join(":")
    : "";

  return [
    state.boot,
    view,
    state.document?.document_id ?? "",
    state.job?.job_id ?? "",
    state.job?.status ?? "",
    (state.job?.sections ?? []).map((section) => section.status).join(","),
    state.upload.file?.name ?? "",
    state.upload.active ? "1" : "0",
    state.account?.available_credits ?? "",
    estimateSignature,
    state.estimateBusy ? "1" : "0",
    state.jobStarting ? "1" : "0",
    state.cancelRequested ? "1" : "0",
    state.error ? `${state.error.scope}:${state.error.code}` : "",
    state.notice ?? "",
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
    const retryable =
      error.scope === "upload" ||
      error.scope === "estimate" ||
      error.scope === "voices" ||
      (error.scope === "job" && (Boolean(state.job) || error.retryable));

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
            retryable
              ? el(
                  "button",
                  {
                    class: "button button--secondary button--small",
                    type: "button",
                    "data-action": "retry-error",
                  },
                  icon("refresh"),
                  error.scope === "job" && state.job
                    ? "Resume polling"
                    : "Try again",
                )
              : null,
            error.code === "insufficient_credits" ||
            error.code === "free_tier_exhausted"
              ? el(
                  "button",
                  {
                    class: "button button--secondary button--small",
                    type: "button",
                    "data-action": "refresh-account",
                  },
                  "Refresh balance",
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
  if (error.code === "upload_limit_reached") {
    const limit = error.details?.limit;
    return `You have reached the daily upload limit${limit ? ` of ${limit}` : ""}. The counter resets at UTC midnight.`;
  }
  return error.message;
}

/**
 * @param {any} error
 * @returns {string}
 */
function errorTitle(error) {
  switch (error.code) {
    case "insufficient_credits":
      return "Not enough credits";
    case "free_tier_exhausted":
      return "Free tier used up for today";
    case "payload_too_large":
      return "File too large";
    case "invalid_pdf":
      return "This is not a readable PDF";
    case "too_many_pages":
      return "Too many pages";
    case "no_text_layer":
      return "This PDF has no text layer";
    case "extraction_failed":
      return "Could not read the PDF";
    case "upload_limit_reached":
      return "Daily upload limit reached";
    case "too_many_pending_jobs":
      return "Too many pending jobs";
    case "unknown_voice":
      return "That voice is unavailable";
    case "job_finished":
      return "The job already finished";
    case "format_not_available":
      return "That format was not rendered";
    case "document_expired":
    case "artifact_expired":
      return "This document expired";
    case "network_error":
      return "The service is unreachable";
    case "timeout":
      return "The service is taking too long";
    case "invalid_budget":
      return "That budget is not valid";
    case "no_formats":
      return "Choose an output format";
    case "history_unavailable":
      return "Local history is unavailable";
    default:
      return error.scope === "upload"
        ? "Could not analyze the PDF"
        : error.scope === "estimate"
          ? "Could not estimate this paper"
          : "Something went wrong";
  }
}

/**
 * @returns {HTMLElement}
 */
function renderBootScreen() {
  return el(
    "section",
    { class: "card boot-screen", "aria-busy": "true" },
    el("span", { class: "spinner", "aria-hidden": "true" }),
    el("p", {}, "Loading the converter…"),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
function renderBootError(state) {
  const error = state.bootError;
  return el(
    "section",
    { class: "card" },
    el("p", { class: "eyebrow" }, "Service"),
    el(
      "h1",
      { class: "card-title", tabindex: "-1", "data-view-heading": "true" },
      "The conversion service is unavailable",
    ),
    el(
      "p",
      { class: "card-lede" },
      error?.message ||
        "The page could not load the API capabilities. Check that the API is running on the same origin.",
    ),
    el(
      "div",
      { class: "alert alert--error", role: "alert" },
      icon("alert"),
      el(
        "div",
        { class: "alert__body" },
        el("p", { class: "alert__title" }, errorTitle(error ?? { code: "network_error" })),
        el(
          "p",
          { class: "small" },
          "Run the API and the worker, then try again. The static page does not need a reload.",
        ),
      ),
    ),
    el(
      "div",
      { class: "form-actions" },
      el(
        "p",
        { class: "form-note" },
        "The API should be reachable at /v1/capabilities on this origin.",
      ),
      el(
        "button",
        {
          class: "button button--primary",
          type: "button",
          "data-action": "retry-boot",
        },
        icon("refresh"),
        "Try again",
      ),
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement | null}
 */
function renderMainView(state) {
  switch (viewOf(state)) {
    case "boot":
      return renderBootScreen();
    case "boot-error":
      return renderBootError(state);
    case "upload":
      return renderUpload(state);
    case "paper":
      return el(
        "div",
        { class: "main-stack" },
        renderPaper(state),
        renderOptions(state),
      );
    case "job":
      return renderJob(state);
    case "result":
      return renderResult(state);
    default:
      return null;
  }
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
    const alert =
      view === "boot" || view === "boot-error" ? null : renderAlerts(state);
    const viewNode = renderMainView(state);
    mainRoot.replaceChildren(...[alert, viewNode].filter(Boolean));
  }

  syncDynamic(state);

  if (lastView && lastView !== "boot" && lastView !== view) {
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
 */
function syncDynamic(state) {
  const progress = /** @type {HTMLProgressElement | null} */ (
    mainRoot.querySelector("[data-upload-progress]")
  );
  if (progress) progress.value = Number(state.upload.progress ?? 0);

  const uploadStatus = mainRoot.querySelector("[data-upload-status]");
  if (uploadStatus) {
    uploadStatus.textContent = state.upload.analyzing
      ? "Upload complete. Extracting text and sections…"
      : `Uploading… ${Math.round(state.upload.progress * 100)}%`;
  }

  const estimateSummary = mainRoot.querySelector("[data-estimate-summary]");
  if (estimateSummary) {
    estimateSummary.replaceWith(renderEstimateSummary(state));
  }

  const convertSlot = mainRoot.querySelector("[data-convert-slot]");
  if (convertSlot) {
    convertSlot.replaceChildren(renderConvertButton(state));
  }

  if (state.job) applyJobProgress(mainRoot, state);
}

/**
 * @param {any} state
 * @returns {HTMLElement[]}
 */
function renderAsideContent(state) {
  return [
    renderAccountCard(state),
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
          el("span", {}, el("strong", {}, "Review and budget."), "The estimate is free. Credits are only expended after a successful conversion."),
        ),
        el(
          "li",
          {},
          el("span", {}, el("strong", {}, "Listen or download."), "M4B files carry one chapter per detected section."),
        ),
      ),
    ),
  ];
}

/**
 * @param {any} state
 */
function syncHeader(state) {
  const key = [
    state.boot,
    state.account?.available_credits,
    state.account?.free_credits_remaining,
    state.account?.purchased_credits,
    state.account?.resets_at,
    state.account?.anonymous,
    state.account?.email,
    state.history.length,
  ].join("|");
  if (key === lastHeaderKey) return;
  lastHeaderKey = key;
  headerRoot.replaceChildren(renderHeaderContent(state));
}

/**
 * @param {any} state
 */
function syncAside(state) {
  if (state.boot !== "ready") {
    if (lastAsideKey !== "empty") {
      lastAsideKey = "empty";
      asideRoot.replaceChildren();
    }
    return;
  }

  const key = [
    state.account?.available_credits,
    state.account?.free_credits_remaining,
    state.account?.purchased_credits,
    state.account?.resets_at,
    state.account?.anonymous,
    state.account?.email,
    state.capabilities?.retention_days,
    state.history
      .map((record) => `${record.documentId}:${record.updatedAt}:${record.job?.status ?? ""}`)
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
      .map((record) => `${record.documentId}:${record.updatedAt}:${record.job?.status ?? ""}`)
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

/**
 * @param {any} state
 */
function syncFooter(state) {
  const retention = state.capabilities?.retention_days;
  if (!retention) return;
  for (const node of qsa("[data-retention]")) {
    node.textContent = `${retention} days`;
  }
}

/**
 * @param {any} state
 */
function render(state) {
  syncHeader(state);
  renderMain(state);
  syncAside(state);
  syncHistoryContent(state);
  syncDialogs(state);
  syncFooter(state);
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

    case "convert": {
      const selection = state.estimate?.selection;
      const cost = selection
        ? formatCredits(selection.selected_credits)
        : "the quoted amount";
      const partial = selection?.truncated
        ? " This will be a partial conversion; the remaining sections are not rendered."
        : "";
      const confirmed = await askConfirm({
        title: "Start the conversion?",
        message: `${selection?.selected_sections ?? "The selected"} sections will be rendered for ${cost} credits. Credits are reserved when the job starts.${partial}`,
        confirmLabel: "Start conversion",
      });
      if (confirmed) await actions.convert();
      break;
    }

    case "retry-job": {
      const confirmed = await askConfirm({
        title: "Start a new conversion?",
        message:
          "The failed job produced no complete audiobook. A new job starts from the beginning; the API does not resume a previous job's cache.",
        confirmLabel: "Try again",
      });
      if (confirmed) await actions.retryJob();
      break;
    }

    case "cancel": {
      const confirmed = await askConfirm({
        title: "Cancel the conversion?",
        message:
          "The worker stops at the next section boundary and keeps the audio it already produced. The partial result can still be downloaded.",
        confirmLabel: "Cancel conversion",
        danger: true,
      });
      if (confirmed) await actions.cancel();
      break;
    }

    case "new": {
      if (state.job && !["succeeded", "failed", "cancelled"].includes(state.job.status)) {
        const confirmed = await askConfirm({
          title: "Leave this conversion?",
          message:
            "The job continues on the server. You can reopen it from local history in this browser.",
          confirmLabel: "Start a new PDF",
        });
        if (!confirmed) return;
      }
      actions.newConversion();
      break;
    }

    case "delete-document": {
      const confirmed = await askConfirm({
        title: "Delete this document?",
        message:
          "The PDF, its jobs, and every derived audio file are removed from the server immediately. A file downloaded and saved in this browser remains.",
        confirmLabel: "Delete from server",
        danger: true,
      });
      if (confirmed) await actions.deleteCurrent();
      break;
    }

    case "download":
      if (element.dataset.format) await actions.download(element.dataset.format);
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
          "This removes the local PDF and saved audio for this conversion. The server copy is untouched.",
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
          "All locally stored PDFs and audio are removed, and the current view is cleared. The server copy is untouched until it expires or you delete it.",
        confirmLabel: "Forget everything",
        danger: true,
      });
      if (confirmed) await actions.clearHistory();
      break;
    }

    case "retry-boot":
      await actions.boot();
      break;

    case "refresh-account":
      await actions.refreshAccount();
      break;

    case "sign-out":
      if (element instanceof HTMLButtonElement) element.disabled = true;
      try {
        await api.logout();
        window.location.assign("/app/");
      } catch {
        if (element instanceof HTMLButtonElement) element.disabled = false;
        announce("Could not sign out. Please try again.");
      }
      break;

    case "refresh-voices":
      await actions.refreshVoices();
      break;

    case "resume-job":
      actions.resumeCurrentJob();
      break;

    case "retry-error": {
      const scope = state.error?.scope;
      if (scope === "upload") await actions.upload();
      else if (scope === "estimate") await actions.estimate();
      else if (scope === "voices") await actions.refreshVoices();
      else if (scope === "job") {
        if (state.job) actions.resumeCurrentJob();
        else await actions.retryJob();
      } else actions.dismissError();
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
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) {
    return;
  }

  if (target.matches("[data-file-input]")) {
    if (!(target instanceof HTMLInputElement)) return;
    const file = target.files?.[0] ?? null;
    target.value = "";
    void actions.chooseFile(file);
    return;
  }

  if (target.matches('[data-option="voice"]')) {
    actions.setOption("voice", target.value);
    return;
  }

  if (target.matches("[data-format]")) {
    if (!(target instanceof HTMLInputElement)) return;
    actions.toggleFormat(target.value, target.checked);
    return;
  }

  if (target.matches("[data-analysis]")) {
    const key = target.dataset.analysis;
    if (!key) return;
    const value =
      target instanceof HTMLInputElement && target.type === "checkbox"
        ? target.checked
        : key === "section_level"
          ? Number(target.value)
          : target.value;
    actions.setAnalysis(key, value);
  }
}

/**
 * @param {Event} event
 */
function handleInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.matches('[data-option="maxMinutes"]')) {
    actions.setOption("maxMinutes", target.value);
  }
}

document.addEventListener("click", (event) => {
  void handleClick(/** @type {MouseEvent} */ (event));
});
document.addEventListener("change", handleChange);
document.addEventListener("input", handleInput);

document.addEventListener("submit", (event) => {
  const target = event.target;
  if (target instanceof HTMLFormElement && target.id === "upload-form") {
    event.preventDefault();
    void actions.upload();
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
  if (store.get().upload.active) {
    event.preventDefault();
    event.returnValue = "";
  }
});

render(store.get());
void actions.boot();
