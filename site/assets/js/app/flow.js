import { track } from "../analytics.js";
import { ApiError, extractDocument } from "./api.js";
import {
  SynthesisAbort,
  SynthesisFailure,
  runSynthesis,
} from "./synthesis/controller.js";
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
 * @property {"upload"|"download"|"history"|"synthesis"} scope
 *
 * @typedef {Object} UploadState
 * @property {File | null} file
 * @property {boolean} active
 * @property {number} progress
 * @property {boolean} analyzing
 *
 * @typedef {Object} SynthesisUiState
 * @property {"idle"|"loading"|"running"|"paused"|"done"|"error"} status
 * @property {number} completed
 * @property {number} total
 * @property {number} seconds
 * @property {string} sectionTitle
 * @property {"nano"|"pico"} variant
 *
 * @typedef {Object} UiState
 * @property {any | null} document
 * @property {string | null} documentId
 * @property {UploadState} upload
 * @property {SynthesisUiState} synthesis
 * @property {boolean} audioOpen
 * @property {string | null} audioUrl
 * @property {UiError | null} error
 * @property {string | null} notice
 * @property {any[]} history
 * @property {boolean} historyAvailable
 * @property {boolean} historyOpen
 */

/**
 * @param {Partial<SynthesisUiState> | null} state
 * @returns {SynthesisUiState}
 */
function synthesisState(state) {
  return {
    status: state?.status ?? "idle",
    completed: state?.completed ?? 0,
    total: state?.total ?? 0,
    seconds: state?.seconds ?? 0,
    sectionTitle: state?.sectionTitle ?? "",
    variant: state?.variant ?? "nano",
  };
}

/** @returns {UiState} */
export function initialState() {
  return {
    document: null,
    documentId: null,
    upload: { file: null, active: false, progress: 0, analyzing: false },
    synthesis: synthesisState(null),
    audioOpen: false,
    audioUrl: null,
    error: null,
    notice: null,
    history: [],
    historyAvailable: true,
    historyOpen: false,
  };
}

/**
 * @param {UiState} state
 * @returns {"upload"|"review"|"convert"|"audio"}
 */
export function viewOf(state) {
  if (!state.document) return "upload";

  if (state.synthesis.status === "done" && state.audioOpen) return "audio";

  if ("loading" === state.synthesis.status || "running" === state.synthesis.status || "paused" === state.synthesis.status) {
    return "convert";
  }

  return "review";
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
  /** @type {AbortController | null} */
  let synthesisController = null;
  /** @type {Blob | null} */
  let audioBlob = null;
  /** @type {string | null} */
  let audioUrl = null;

  const set = (patch) => store.set(patch);

  function releaseAudio() {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioBlob = null;
    audioUrl = null;
  }

  /**
   * Start (or resume) the browser-side conversion.
   *
   * @param {{ variant?: "nano" | "pico" }} [options]
   */
  async function convert(options = {}) {
    const state = store.get();
    const documentId = state.documentId;
    const document = state.document;
    if (!documentId || !document || synthesisController) return;

    const variant = options.variant ?? state.synthesis.variant;
    synthesisController = new AbortController();
    const controller = synthesisController;

    set({
      synthesis: {
        status: "loading",
        completed: 0,
        total: 0,
        seconds: 0,
        sectionTitle: "",
        variant,
      },
      error: null,
      notice: null,
    });
    track("convert-started", { variant });

    try {
      const result = await runSynthesis(
        { document, documentId, variant },
        {
          signal: controller.signal,
          onProgress: (progress) => {
            if (synthesisController !== controller) return;
            set({
              synthesis: {
                ...store.get().synthesis,
                status: progress.phase === "loading" ? "loading" : "running",
                completed: progress.completed,
                total: progress.total,
                sectionTitle: progress.sectionTitle,
              },
            });
          },
        },
      );

      if (synthesisController !== controller) return;
      synthesisController = null;
      releaseAudio();
      audioBlob = result.wav;
      audioUrl = URL.createObjectURL(result.wav);
      set({
        synthesis: {
          status: "done",
          completed: result.totalChunks,
          total: result.totalChunks,
          seconds: result.seconds,
          sectionTitle: "",
          variant: result.variant ?? variant,
        },
        audioOpen: true,
        audioUrl,
        notice: null,
      });
      track("convert-complete", { seconds: Math.round(result.seconds) });
      await refreshHistory();
      announce("Audio ready. It is saved in this browser.");
    } catch (error) {
      if (synthesisController !== controller) return;
      synthesisController = null;

      if (error instanceof SynthesisAbort) {
        const checkpoint = await storage
          .getSynthesisState(documentId)
          .catch(() => null);
        set({
          synthesis: {
            ...store.get().synthesis,
            status: "paused",
            completed: checkpoint?.completedChunks ?? 0,
            total: checkpoint?.totalChunks ?? 0,
            seconds: checkpoint?.seconds ?? 0,
          },
          notice: "Conversion paused. Progress is saved in this browser.",
        });
        track("convert-paused");
        announce("Conversion paused.");
        return;
      }

      const failure =
        error instanceof SynthesisFailure
          ? error
          : new SynthesisFailure("synthesis_failed", "Audio conversion failed.", true);
      set({
        error: {
          code: failure.code,
          message: failure.message,
          retryable: failure.retryable,
          details: null,
          status: 0,
          scope: "synthesis",
        },
        synthesis: { ...store.get().synthesis, status: "error" },
      });
      track("convert-failed", { code: failure.code });
    }
  }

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
      // Attach synthesis status for history badges (best effort per record).
      const history = await Promise.all(
        kept.map(async (record) => {
          try {
            const synthesis = await storage.getSynthesisState(record.documentId);
            return synthesis
              ? { ...record, audioStatus: synthesis.status, audioSeconds: synthesis.seconds }
              : record;
          } catch {
            return record;
          }
        }),
      );
      set({ history, historyAvailable: true });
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

    convert,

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
      synthesisController?.abort();
      synthesisController = null;
      releaseAudio();
      set({
        document: null,
        documentId: null,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        synthesis: synthesisState(null),
        audioOpen: false,
        audioUrl: null,
        error: null,
        notice: null,
      });
    },

    pauseConversion() {
      // The abort surfaces as SynthesisAbort inside convert(), which records
      // the paused state from the stored checkpoint.
      synthesisController?.abort();
    },

    resumeConversion() {
      void convert();
    },

    /**
     * @param {"nano" | "pico"} variant
     */
    setVariant(variant) {
      if (variant !== "nano" && variant !== "pico") return;

      set({ synthesis: { ...store.get().synthesis, variant } });
    },

    openAudio() {
      if (!store.get().audioUrl) return;

      set({ audioOpen: true, notice: null, error: null });
    },

    closeAudio() {
      set({ audioOpen: false });
    },

    async downloadAudio() {
      if (!audioBlob) return;

      const state = store.get();
      const title = state.document?.title || "paper";
      triggerDownload(audioBlob, `${title.slice(0, 80)}.wav`);
      set({ notice: "Audio downloaded." });
    },

    /**
     * @param {string} documentId
     */
    async deleteAudio(documentId) {
      try {
        await storage.deleteAudioChunks(documentId);
        await storage.deleteSynthesisState(documentId);
      } catch {
        set({
          error: {
            code: "history_unavailable",
            message: "Could not remove the audio from this browser.",
            retryable: false,
            details: null,
            status: 0,
            scope: "synthesis",
          },
        });
        return;
      }

      releaseAudio();
      set({
        synthesis: synthesisState(null),
        audioOpen: false,
        audioUrl: null,
        notice: "Audio removed from this browser.",
      });
      await refreshHistory();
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
      releaseAudio();
      let synth = null;
      try {
        synth = await storage.getSynthesisState(documentId);
      } catch {
        synth = null;
      }
      set({
        document: record.document,
        documentId,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        synthesis: synthesisState(
          synth?.status === "done"
            ? { status: "done", total: synth.totalChunks, completed: synth.completedChunks, seconds: synth.seconds, variant: synth.variant }
            : synth?.status === "in_progress"
              ? { status: "paused", total: synth.totalChunks, completed: synth.completedChunks, seconds: synth.seconds, variant: synth.variant }
              : null,
        ),
        audioOpen: false,
        audioUrl: null,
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
