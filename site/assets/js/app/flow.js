import { track } from "../analytics.js";
import { ApiError, extractDocument } from "./api.js";
import { config } from "./config.js";
import {
  getTurnstileToken,
  resetTurnstile,
  turnstileEnabled,
} from "./turnstile.js";
import * as storage from "./storage.js";

const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;

/**
 * @typedef {Object} UiError
 * @property {string} code
 * @property {string} message
 * @property {boolean} retryable
 * @property {any} details
 * @property {number} status
 * @property {"upload"|"download"|"history"} scope
 *
 * @typedef {Object} UploadState
 * @property {File | null} file
 * @property {boolean} active
 * @property {number} progress
 * @property {boolean} analyzing
 *
 * @typedef {Object} UiState
 * @property {any | null} document
 * @property {string | null} documentId
 * @property {UploadState} upload
 * @property {UiError | null} error
 * @property {string | null} notice
 * @property {any[]} history
 * @property {boolean} historyAvailable
 * @property {boolean} historyOpen
 */

/** @returns {UiState} */
export function initialState() {
  return {
    document: null,
    documentId: null,
    upload: { file: null, active: false, progress: 0, analyzing: false },
    error: null,
    notice: null,
    history: [],
    historyAvailable: true,
    historyOpen: false,
  };
}

/**
 * @param {UiState} state
 * @returns {"upload"|"review"}
 */
export function viewOf(state) {
  if (state.document) return "review";
  return "upload";
}

/**
 * @param {unknown} error
 * @param {UiError["scope"]} scope
 * @param {string} fallback
 * @returns {UiError | null}
 */
function toUiError(error, scope, fallback) {
  if (error instanceof DOMException && error.name === "AbortError") return null;
  if (error instanceof ApiError) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      details: error.details,
      status: error.status,
      scope,
    };
  }
  return {
    code: "unexpected",
    message: error instanceof Error && error.message ? error.message : fallback,
    retryable: false,
    details: null,
    status: 0,
    scope,
  };
}

/**
 * @param {{
 *   get: () => UiState,
 *   set: (patch: Partial<UiState> | ((state: UiState) => UiState)) => UiState
 * }} store
 * @param {{ announce?: (message: string) => void }} [options]
 */
export function createActions(store, options = {}) {
  const { announce = () => {} } = options;

  /** @type {AbortController | null} */
  let extractController = null;

  const set = (patch) => store.set(patch);

  function abortAll() {
    extractController?.abort();
    extractController = null;
  }

  async function refreshHistory() {
    try {
      const { kept } = await storage.pruneExpired(
        Date.now(),
        config.history.maxRecords,
      );
      set({ history: kept, historyAvailable: true });
    } catch {
      set({ history: [], historyAvailable: false });
    }
  }

  /**
   * @param {File | null} file
   * @param {any} document
   * @returns {Promise<string | null>} the record id, or null on failure
   */
  async function saveExtractedDocument(file, document) {
    const documentId = `${document.slug || "paper"}-${storage.newRecordId()}`;
    try {
      const pdf = file ? await file.arrayBuffer() : null;
      await storage.putConversion({
        documentId,
        title: document.title || "Untitled paper",
        authors: document.authors || "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        pdf,
        pdfName: file?.name ?? null,
        pdfType: file?.type || "application/pdf",
        pdfSize: file?.size ?? null,
        document,
      });
      await refreshHistory();
      return documentId;
    } catch {
      set({
        notice:
          "The text was extracted, but this browser could not save it to local history.",
      });
      return null;
    }
  }

  /** @type {Record<string, any>} */
  const actions = {
    async boot() {
      // v2 has no capabilities/voices round trip; only local history loads.
      await refreshHistory();
    },

    /**
     * @param {File | null} file
     */
    async chooseFile(file) {
      if (!file) return;
      const state = store.get();
      if (state.upload.active) return;

      if (file.size > MAX_UPLOAD_BYTES) {
        set({
          error: {
            code: "payload_too_large",
            message: `This file is ${Math.ceil(file.size / 1024 / 1024)} MB; the limit is ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`,
            retryable: false,
            details: null,
            status: 0,
            scope: "upload",
          },
        });
        return;
      }

      const isPdfName = /\.pdf$/i.test(file.name);
      const isPdfType = file.type === "application/pdf";
      let magic = "";
      try {
        const head = await file.slice(0, 5).arrayBuffer();
        magic = new TextDecoder().decode(head);
      } catch {
        magic = "";
      }

      if (!(magic === "%PDF-") && !isPdfName && !isPdfType) {
        set({
          error: {
            code: "invalid_pdf",
            message: "That file does not look like a PDF.",
            retryable: false,
            details: null,
            status: 0,
            scope: "upload",
          },
        });
        return;
      }

      set({
        upload: {
          file,
          active: false,
          progress: 0,
          analyzing: false,
        },
        error: null,
        notice: null,
      });
      announce(`${file.name} selected.`);
    },

    removeFile() {
      const state = store.get();
      if (state.upload.active) return;
      set({
        upload: { file: null, active: false, progress: 0, analyzing: false },
        error: null,
      });
    },

    async extract() {
      const state = store.get();
      const file = state.upload.file;
      if (!file || state.upload.active) return;

      if (turnstileEnabled() && !getTurnstileToken()) {
        set({
          error: {
            code: "turnstile_missing",
            message: "Complete the verification check first.",
            retryable: false,
            details: null,
            status: 0,
            scope: "upload",
          },
        });
        return;
      }

      extractController?.abort();
      extractController = new AbortController();
      const controller = extractController;

      set({
        upload: { ...state.upload, active: true, progress: 0, analyzing: false },
        error: null,
        notice: null,
      });
      track("upload-started");

      try {
        const document = await extractDocument(file, {
          turnstileToken: getTurnstileToken(),
          signal: controller.signal,
          onProgress: (fraction) => {
            const current = store.get();
            set({
              upload: {
                ...current.upload,
                progress: fraction,
                analyzing: fraction >= 0.999,
              },
            });
          },
        });

        if (extractController !== controller) return;
        extractController = null;

        const documentId = await saveExtractedDocument(file, document);
        set({
          document,
          documentId,
          upload: { file: null, active: false, progress: 0, analyzing: false },
          error: null,
          notice: `Extracted ${document.sections.length} sections.`,
        });
        announce("Extraction complete. Review the sections below.");
        track("extract-complete", {
          sections: document.sections.length,
        });
      } catch (error) {
        if (extractController !== controller) return;
        extractController = null;
        if (error instanceof DOMException && error.name === "AbortError") {
          set({
            upload: { file: null, active: false, progress: 0, analyzing: false },
            notice: "Extraction cancelled.",
          });
          return;
        }
        resetTurnstile();
        set({
          upload: { ...store.get().upload, active: false, analyzing: false },
          error: toUiError(error, "upload", "Could not extract the PDF."),
        });
        if (
          error instanceof ApiError &&
          error.code === "rate_limited" &&
          error.retryAfterSeconds
        ) {
          announce(`Rate limited. Try again in ${error.retryAfterSeconds}s.`);
        }
      }
    },

    newConversion() {
      abortAll();
      set({
        document: null,
        documentId: null,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        error: null,
        notice: null,
      });
    },

    /**
     * @param {string} documentId
     */
    async downloadPdf(documentId) {
      try {
        const record = await storage.getConversion(documentId);
        if (!record?.pdf) {
          set({
            error: {
              code: "pdf_not_saved",
              message: "The original PDF is not saved for this conversion.",
              retryable: false,
              details: null,
              status: 0,
              scope: "history",
            },
          });
          return;
        }
        const blob = new Blob([record.pdf], {
          type: record.pdfType || "application/pdf",
        });
        triggerDownload(blob, record.pdfName || "paper.pdf");
        set({ notice: "Saved the original PDF from this browser." });
      } catch {
        set({
          error: {
            code: "history_unavailable",
            message: "Could not read the saved PDF from this browser.",
            retryable: false,
            details: null,
            status: 0,
            scope: "history",
          },
        });
      }
    },

    /**
     * @param {string} documentId
     */
    async restore(documentId) {
      let record;
      try {
        record = await storage.getConversion(documentId);
      } catch {
        set({
          error: {
            code: "history_unavailable",
            message: "Local history is unavailable in this browser.",
            retryable: false,
            details: null,
            status: 0,
            scope: "history",
          },
        });
        return;
      }

      if (!record || !record.document) {
        set({
          error: {
            code: "history_missing",
            message: "That conversion is no longer stored in this browser.",
            retryable: false,
            details: null,
            status: 0,
            scope: "history",
          },
        });
        await refreshHistory();
        return;
      }

      abortAll();
      set({
        document: record.document,
        documentId,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        historyOpen: false,
        error: null,
        notice: "Restored from this browser.",
      });
      announce("Conversion restored.");
    },

    openHistory() {
      set({ historyOpen: true });
      void refreshHistory();
    },

    closeHistory() {
      set({ historyOpen: false });
    },

    /**
     * @param {string} documentId
     */
    async deleteHistory(documentId) {
      try {
        await storage.deleteConversion(documentId);
        if (store.get().documentId === documentId) {
          abortAll();
          set({
            document: null,
            documentId: null,
            upload: { file: null, active: false, progress: 0, analyzing: false },
            error: null,
            notice: "Removed from this browser.",
          });
        }
        await refreshHistory();
      } catch {
        set({
          error: {
            code: "history_unavailable",
            message: "Could not update local history.",
            retryable: false,
            details: null,
            status: 0,
            scope: "history",
          },
        });
      }
    },

    async clearHistory() {
      try {
        await storage.clearConversions();
        abortAll();
        set({
          history: [],
          historyAvailable: true,
          historyOpen: false,
          document: null,
          documentId: null,
          upload: { file: null, active: false, progress: 0, analyzing: false },
          error: null,
          notice: "Local history cleared.",
        });
        announce("Local history cleared.");
      } catch {
        set({
          error: {
            code: "history_unavailable",
            message: "Could not clear local history.",
            retryable: false,
            details: null,
            status: 0,
            scope: "history",
          },
        });
      }
    },

    dismissError() {
      set({ error: null });
    },

    dismissNotice() {
      set({ notice: null });
    },
  };

  return actions;
}

/**
 * @param {Blob} blob
 * @param {string} filename
 */
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
