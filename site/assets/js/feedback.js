import { track } from "./analytics.js";
import { ApiError, request } from "./app/api.js";
import { formatDateTime } from "./app/format.js";

const MAX_MESSAGE = 2000;
const MAX_ID = 64;

/**
 * @typedef {"extraction" | "audio"} FeedbackStage
 * @typedef {{ documentId: string | null, jobId: string | null, stage: FeedbackStage, error: string | null }} FeedbackContext
 * @typedef {{ category: string, message: string, contact: string }} FeedbackFields
 * @typedef {{ feedback_id: number, stage: FeedbackStage, created_at: string }} FeedbackResponse
 */

/** @type {Record<FeedbackStage, Array<[string, string]>>} */
const CATEGORIES = {
  extraction: [
    ["wrong_sections", "Sections are wrong or missing"],
    ["missing_text", "Text is missing"],
    ["duplicated_text", "Text is duplicated"],
    ["other", "Something else"],
  ],
  audio: [
    ["audio_glitch", "Audio glitch or wrong pronunciation"],
    ["other", "Something else"],
  ],
};

/**
 * Read the document/job context from the feedback link's fragment.
 * A leading `#` or `?` is accepted so callers can pass `location.hash`
 * directly; the fragment is never sent to the server or in a referrer.
 *
 * @param {string} rawContext
 * @returns {FeedbackContext}
 */
export function parseFeedbackContext(rawContext) {
  const raw = rawContext.replace(/^[#?]/, "");
  const params = new URLSearchParams(raw);
  const documentId = cleanId(params.get("document_id"));
  const jobId = cleanId(params.get("job_id"));
  const requestedStage = params.get("stage");
  const stage = /** @type {FeedbackStage} */ (
    requestedStage === "audio" || requestedStage === "extraction"
      ? requestedStage
      : jobId
        ? "audio"
        : "extraction"
  );

  if (!documentId) {
    const hasContext = Boolean(
      jobId || requestedStage || params.get("document_id"),
    );
    return {
      documentId: null,
      jobId,
      stage,
      error: hasContext ? "missing_document" : "missing_context",
    };
  }
  if (stage === "audio" && !jobId) {
    return { documentId, jobId: null, stage, error: "missing_job" };
  }
  return { documentId, jobId, stage, error: null };
}

/**
 * Build the exact request body accepted by `POST /v1/feedback`.
 * Empty optional values are omitted, and extraction reports never carry a
 * job id, even when the URL has one for switching stages.
 *
 * @param {FeedbackContext} context
 * @param {string} stage
 * @param {FeedbackFields} fields
 * @returns {Record<string, string>}
 */
export function buildFeedbackPayload(context, stage, fields) {
  /** @type {Record<string, string>} */
  const payload = {
    document_id: /** @type {string} */ (context.documentId),
    stage,
    category: fields.category,
  };

  if (stage === "audio") {
    payload.job_id = /** @type {string} */ (context.jobId);
  }

  const message = fields.message.trim();
  if (message) payload.message = message;

  const contact = fields.contact.trim();
  if (contact) payload.contact = contact;

  return payload;
}

/**
 * Turn an API failure into copy a reporter can act on.
 *
 * @param {unknown} error
 * @returns {string}
 */
export function describeFeedbackError(error) {
  if (!(error instanceof ApiError)) {
    return "The report could not be sent. Please try again.";
  }

  if (error.status === 404) {
    return "That document or job could not be found. Feedback can only be sent while the upload is still available.";
  }

  if (error.status === 429) {
    const resetsAt = error.details?.resets_at;
    const reset = resetsAt ? formatDateTime(resetsAt) : "";
    if (reset && reset !== "—") {
      return `You have reached today's feedback limit. Please try again after ${reset}.`;
    }
    return "You have reached today's feedback limit. Please try again tomorrow.";
  }

  if (error.status === 422) {
    return "The report could not be sent because something in it was invalid. Please check the category and comment, then try again.";
  }

  if (error.status === 0) {
    return "Could not reach the service. Check your connection and try again.";
  }

  return error.message || "The report could not be sent. Please try again.";
}

/**
 * @param {string | null} raw
 * @returns {string | null}
 */
function cleanId(raw) {
  if (!raw) return null;
  const value = raw.trim();
  return value && value.length <= MAX_ID ? value : null;
}

/**
 * @param {string} stage
 * @param {string} [selected]
 * @returns {string}
 */
function setCategoryOptions(stage, selected) {
  const select = /** @type {HTMLSelectElement | null} */ (
    document.getElementById("feedback-category")
  );
  if (!select) return "";

  const options = CATEGORIES[stage === "audio" ? "audio" : "extraction"];
  const keep = options.some(([value]) => value === selected);
  select.replaceChildren(
    ...options.map(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    }),
  );
  select.value = keep ? /** @type {string} */ (selected) : options[0][0];
  return select.value;
}

/**
 * @param {string} message
 */
function showStatus(message) {
  const status = document.getElementById("feedback-status");
  if (!status) return;
  status.textContent = message;
  status.className = "feedback-status feedback-status--error";
  status.hidden = false;
  status.focus();
}

/**
 * @param {string} reason
 */
function showEmpty(reason) {
  const workspace = document.getElementById("feedback-workspace");
  const empty = document.getElementById("feedback-empty");
  const copy = document.getElementById("feedback-empty-copy");
  if (!empty || !copy) return;

  if (workspace) workspace.hidden = true;
  empty.hidden = false;

  if (reason === "missing_job") {
    copy.textContent =
      "This audio report is missing its job id. Open the feedback link from the finished conversion so we know which audio to check.";
  } else if (reason === "missing_document") {
    copy.textContent =
      "This feedback link is incomplete. Open the feedback link from a conversion so we know which document to check.";
  } else {
    copy.textContent =
      "The report needs the document or job it refers to, so the form opens from the result page.";
  }
}

/**
 * @param {FeedbackContext} context
 */
function showForm(context) {
  const workspace = document.getElementById("feedback-workspace");
  const contextBox = document.getElementById("feedback-context");
  const documentId = document.getElementById("feedback-document-id");
  const jobContext = document.getElementById("feedback-job-context");
  const jobId = document.getElementById("feedback-job-id");
  const audioInput = /** @type {HTMLInputElement | null} */ (
    document.getElementById("feedback-stage-audio")
  );
  const extractionInput = /** @type {HTMLInputElement | null} */ (
    document.getElementById("feedback-stage-extraction")
  );
  const audioOption = document.getElementById("feedback-audio-option");

  if (!workspace || !documentId || !jobContext || !jobId) return;

  workspace.hidden = false;
  if (contextBox) contextBox.hidden = false;
  documentId.textContent = context.documentId ?? "";
  jobId.textContent = context.jobId ?? "";
  jobContext.hidden = context.stage !== "audio" || !context.jobId;

  if (extractionInput) extractionInput.checked = context.stage === "extraction";
  if (audioInput) {
    audioInput.disabled = !context.jobId;
    audioInput.checked = context.stage === "audio";
  }
  if (audioOption && !context.jobId) {
    audioOption.title = "Audio reports need a finished job id.";
  }

  setCategoryOptions(context.stage);
}

/**
 * Wire the static form once the page is parsed.
 *
 * @returns {void}
 */
export function initFeedbackPage() {
  const form = /** @type {HTMLFormElement | null} */ (
    document.getElementById("feedback-form")
  );
  if (!form) return;

  const context = parseFeedbackContext(window.location.hash);
  if (context.error) {
    showEmpty(context.error);
    return;
  }

  showForm(context);

  const message = /** @type {HTMLTextAreaElement | null} */ (
    document.getElementById("feedback-message")
  );
  const contact = /** @type {HTMLInputElement | null} */ (
    document.getElementById("feedback-contact")
  );
  const messageCount = document.getElementById("feedback-message-count");
  const submit = /** @type {HTMLButtonElement | null} */ (
    document.getElementById("feedback-submit")
  );
  const workspace = document.getElementById("feedback-workspace");
  const success = document.getElementById("feedback-success");
  const successCopy = document.getElementById("feedback-success-copy");
  const status = document.getElementById("feedback-status");

  /**
   * @returns {void}
   */
  const updateCount = () => {
    if (messageCount && message) {
      messageCount.textContent = `${message.value.length.toLocaleString()} / ${MAX_MESSAGE.toLocaleString()}`;
    }
  };
  message?.addEventListener("input", updateCount);
  updateCount();

  form.addEventListener("change", (event) => {
    const target = /** @type {HTMLInputElement} */ (event.target);
    if (target?.name !== "stage") return;

    setCategoryOptions(
      target.value,
      /** @type {HTMLSelectElement | null} */ (
        document.getElementById("feedback-category")
      )?.value,
    );
    const jobContext = document.getElementById("feedback-job-context");
    if (jobContext) {
      jobContext.hidden = target.value !== "audio" || !context.jobId;
    }
    if (status) {
      status.hidden = true;
      status.textContent = "";
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!submit) return;

    const stage = /** @type {HTMLInputElement | null} */ (
      form.querySelector('input[name="stage"]:checked')
    )?.value;
    const category = /** @type {HTMLSelectElement | null} */ (
      document.getElementById("feedback-category")
    )?.value;

    if (!stage || !category) {
      showStatus("Choose what you are reporting and a category.");
      return;
    }
    if (stage === "audio" && !context.jobId) {
      showStatus("Audio reports need a finished job. Open the link from the conversion result.");
      return;
    }

    if (status) {
      status.hidden = true;
      status.textContent = "";
    }

    const original = submit.textContent;
    submit.disabled = true;
    submit.textContent = "Sending…";
    form.setAttribute("aria-busy", "true");

    try {
      const result = /** @type {FeedbackResponse} */ (
        await request("/v1/feedback", {
          method: "POST",
          body: buildFeedbackPayload(context, stage, {
            category,
            message: message?.value ?? "",
            contact: contact?.value ?? "",
          }),
        })
      );

      track("feedback-submitted", { stage: result.stage });

      if (success && successCopy) {
        const stageLabel = result.stage === "audio" ? "audio" : "extraction";
        successCopy.textContent = `Report #${result.feedback_id} was recorded for the ${stageLabel} stage. No email is required; if you left a contact, we may follow up.`;
        if (workspace) workspace.hidden = true;
        success.hidden = false;
        success.focus();
      }
    } catch (error) {
      showStatus(describeFeedbackError(error));
    } finally {
      submit.disabled = false;
      submit.textContent = original ?? "Send report";
      form.removeAttribute("aria-busy");
    }
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFeedbackPage, {
      once: true,
    });
  } else {
    initFeedbackPage();
  }
}
