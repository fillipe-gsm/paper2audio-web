import { track, trackSignInIfPending } from "../analytics.js";
import { api, ApiError } from "./api.js";
import { config } from "./config.js";
import { formatCredits } from "./format.js";
import { isTerminal, pollJob } from "./poll.js";
import * as storage from "./storage.js";

/**
 * @typedef {Object} UiError
 * @property {string} code
 * @property {string} message
 * @property {boolean} retryable
 * @property {any} details
 * @property {number} status
 * @property {"boot"|"upload"|"estimate"|"job"|"download"|"delete"|"history"|"voices"} scope
 *
 * @typedef {Object} UploadState
 * @property {File | null} file
 * @property {boolean} active
 * @property {number} progress
 * @property {boolean} analyzing
 *
 * @typedef {Object} OptionsState
 * @property {string} voice
 * @property {string | number} maxMinutes
 * @property {string[]} formats
 * @property {Record<string, any>} analysis
 *
 * @typedef {Object} UiState
 * @property {"loading"|"ready"|"error"} boot
 * @property {UiError | null} bootError
 * @property {any | null} capabilities
 * @property {any | null} account
 * @property {any[]} voices
 * @property {any | null} document
 * @property {any | null} estimate
 * @property {string | null} estimateFor
 * @property {any | null} job
 * @property {UploadState} upload
 * @property {boolean} estimateBusy
 * @property {boolean} jobStarting
 * @property {boolean} cancelRequested
 * @property {UiError | null} error
 * @property {string | null} notice
 * @property {OptionsState} options
 * @property {any[]} history
 * @property {boolean} historyAvailable
 * @property {boolean} historyOpen
 * @property {Record<string, boolean>} savedAudio
 */

export const DEFAULT_ANALYSIS = Object.freeze({
  section_level: 1,
  include_front_matter: true,
  include_references: false,
  include_acknowledgments: true,
  read_headings: true,
  citations: "drop",
  urls: "drop",
  captions: "keep",
  skip_symbol_lines: true,
  annotate_scripts: true,
  pdftotext_mode: "bbox",
});

/** @returns {UiState} */
export function initialState() {
  return {
    boot: "loading",
    bootError: null,
    capabilities: null,
    account: null,
    voices: [],
    document: null,
    estimate: null,
    estimateFor: null,
    job: null,
    upload: { file: null, active: false, progress: 0, analyzing: false },
    estimateBusy: false,
    jobStarting: false,
    cancelRequested: false,
    error: null,
    notice: null,
    options: {
      voice: "",
      maxMinutes: "",
      formats: ["m4b"],
      analysis: { ...DEFAULT_ANALYSIS },
    },
    history: [],
    historyAvailable: true,
    historyOpen: false,
    savedAudio: {},
  };
}

/**
 * @param {UiState} state
 * @returns {"boot"|"boot-error"|"upload"|"paper"|"job"|"result"}
 */
export function viewOf(state) {
  if (state.boot === "loading") return "boot";
  if (state.boot === "error") return "boot-error";
  if (state.job) return isTerminal(state.job.status) ? "result" : "job";
  if (state.document) return "paper";
  return "upload";
}

/**
 * @param {any} capabilities
 * @param {any[]} voices
 * @returns {OptionsState}
 */
export function defaultOptions(capabilities, voices = []) {
  const availableVoices = voices.map((voice) => voice.id).filter(Boolean);
  const languageVoices = (capabilities?.languages ?? []).flatMap(
    (language) => language.voices ?? [],
  );
  const preferred = capabilities?.defaults?.voice ?? "";
  const voice =
    (preferred &&
      (availableVoices.length === 0 || availableVoices.includes(preferred)) &&
      preferred) ||
    availableVoices[0] ||
    (capabilities?.languages ?? []).find((language) => language.default_voice)
      ?.default_voice ||
    languageVoices[0] ||
    preferred ||
    "";

  return {
    voice,
    maxMinutes: "",
    formats:
      Array.isArray(capabilities?.defaults?.formats) &&
      capabilities.defaults.formats.length > 0
        ? [...capabilities.defaults.formats]
        : ["m4b"],
    analysis: { ...DEFAULT_ANALYSIS },
  };
}

/**
 * @param {string | number} maxMinutes
 * @returns {{ seconds: number | null, valid: boolean, message?: string }}
 */
function parseBudget(maxMinutes) {
  if (maxMinutes === "" || maxMinutes == null) {
    return { seconds: null, valid: true };
  }
  const minutes = Number(maxMinutes);
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return {
      seconds: null,
      valid: false,
      message:
        "Enter a positive number of minutes, or leave the budget empty to use all available credits.",
    };
  }
  return { seconds: minutes * 60, valid: true };
}

/**
 * @param {UiState} state
 * @returns {string}
 */
function estimateKey(state) {
  const budget = parseBudget(state.options.maxMinutes);
  return `${state.options.voice}|${budget.seconds ?? "all"}`;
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

/**
 * @param {string} format
 * @returns {string}
 */
function extensionFor(format) {
  return String(format || "m4b").toLowerCase();
}

/**
 * @param {string} format
 * @returns {string}
 */
function contentTypeFor(format) {
  switch (String(format).toLowerCase()) {
    case "mp3":
      return "audio/mpeg";
    case "ogg":
      return "audio/ogg";
    default:
      return "audio/mp4";
  }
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
  let uploadController = null;
  /** @type {AbortController | null} */
  let estimateController = null;
  /** @type {AbortController | null} */
  let pollController = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let estimateTimer = null;
  /** @type {string | null} */
  let idempotencyKey = null;

  const set = (patch) => store.set(patch);

  function abortAll() {
    uploadController?.abort();
    uploadController = null;
    estimateController?.abort();
    estimateController = null;
    pollController?.abort();
    pollController = null;
    if (estimateTimer) {
      clearTimeout(estimateTimer);
      estimateTimer = null;
    }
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

  async function refreshAccount() {
    try {
      const account = await api.account();
      set({ account });
    } catch {
      // Keep the last known balance; the next action will surface a real error.
    }
  }

  /**
   * @param {File | null} file
   * @returns {Promise<boolean>}
   */
  async function saveUploadedDocument(file) {
    const state = store.get();
    const document = state.document;
    if (!document) return false;

    try {
      const pdf = file ? await file.arrayBuffer() : null;
      await storage.putConversion({
        documentId: document.document_id,
        title: document.title || "Untitled paper",
        authors: document.authors || "",
        createdAt: document.created_at,
        expiresAt: document.expires_at,
        updatedAt: new Date().toISOString(),
        pdf,
        pdfName: file?.name ?? null,
        pdfType: file?.type || "application/pdf",
        pdfSize: file?.size ?? null,
        document,
        estimate: null,
        analysis: { ...state.options.analysis },
        voice: state.options.voice,
        maxMinutes: state.options.maxMinutes,
        formats: [...state.options.formats],
        jobId: null,
        job: null,
        audio: {},
        audioMeta: {},
      });
      await refreshHistory();
      return true;
    } catch {
      set({
        notice:
          "The PDF was converted, but this browser could not save it to local history.",
      });
      return false;
    }
  }

  /**
   * @param {Partial<storage.ConversionRecord>} patch
   * @returns {Promise<boolean>}
   */
  async function patchRecord(patch) {
    const document = store.get().document;
    if (!document) return false;
    try {
      await storage.patchConversion(document.document_id, patch);
      await refreshHistory();
      return true;
    } catch {
      // History is a convenience; do not block the conversion on it.
      return false;
    }
  }

  /**
   * @param {string} jobId
   */
  function startPolling(jobId) {
    pollController?.abort();
    pollController = new AbortController();
    const controller = pollController;
    let lastStatus = "";

    pollJob(jobId, {
      getJob: api.job,
      signal: controller.signal,
      onUpdate: (job) => {
        const current = store.get();
        const previous = current.job;
        set({
          job,
          cancelRequested: Boolean(job.cancel_requested),
          notice: previous?.status !== job.status ? null : current.notice,
          error:
            current.error?.scope === "job" && current.error.code !== "network_error"
              ? null
              : current.error,
        });

        if (
          !previous ||
          previous.status !== job.status ||
          previous.sections_done !== job.sections_done
        ) {
          void patchRecord({ job, jobId: job.job_id });
        }

        if (isTerminal(job.status) && previous?.status !== job.status) {
          void refreshAccount();
          if (job.status === "succeeded") {
            track("conversion-complete", {
              partial: Boolean(job.partial),
            });
            announce(
              job.partial
                ? "Partial audiobook ready."
                : "Audiobook ready.",
            );
          } else if (job.status === "cancelled") {
            announce("Conversion cancelled.");
          } else {
            announce("The conversion failed.");
          }
        }
      },
    })
      .then((job) => {
        set({ job, cancelRequested: Boolean(job.cancel_requested) });
        void patchRecord({ job, jobId: job.job_id });
        void refreshAccount();
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const uiError = toUiError(error, "job", "Could not follow the job.");
        if (!uiError) return;

        if (uiError.status === 410 || uiError.status === 404) {
          const documentId = store.get().document?.document_id;
          if (uiError.status === 410) {
            set({
              job: null,
              document: null,
              estimate: null,
              error: uiError,
            });
          } else {
            set({ job: null, error: uiError });
          }
          if (documentId) {
            void storage.deleteConversion(documentId).catch(() => {});
            void refreshHistory();
          }
        } else {
          set({ error: uiError });
        }
      });
  }

  /** @type {Record<string, any>} */
  const actions = {
    async boot() {
      abortAll();
      set({ boot: "loading", bootError: null, error: null, notice: null });

      try {
        const capabilities = await api.capabilities();
        const [accountResult, voiceResult] = await Promise.allSettled([
          api.account(),
          api.voices(),
        ]);

        const account =
          accountResult.status === "fulfilled" ? accountResult.value : null;
        const voices =
          voiceResult.status === "fulfilled"
            ? (voiceResult.value.voices ?? [])
            : [];
        const accountFailed = accountResult.status !== "fulfilled";
        const voicesFailed = voiceResult.status !== "fulfilled";

        set({
          boot: "ready",
          bootError: null,
          capabilities,
          account,
          voices,
          options: defaultOptions(capabilities, voices),
          notice: accountFailed
            ? "Could not load your credit balance. Conversions may still work."
            : voicesFailed
              ? "The voice catalog is unavailable right now."
              : null,
        });
        trackSignInIfPending(account);
        await refreshHistory();
      } catch (error) {
        const uiError = toUiError(
          error,
          "boot",
          "Could not load the conversion service.",
        );
        set({ boot: "error", bootError: uiError, error: uiError });
      }
    },

    /**
     * @param {File | null} file
     */
    async chooseFile(file) {
      if (!file) return;
      const state = store.get();
      if (state.upload.active) return;

      const maxBytes = Number(state.capabilities?.max_upload_mb ?? 50) * 1024 * 1024;
      if (file.size > maxBytes) {
        set({
          error: {
            code: "payload_too_large",
            message: `This file is ${Math.ceil(file.size / 1024 / 1024)} MB; the limit is ${state.capabilities?.max_upload_mb ?? 50} MB.`,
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

      idempotencyKey = null;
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

    /**
     * @param {"voice" | "maxMinutes" | "formats"} key
     * @param {any} value
     */
    setOption(key, value) {
      const state = store.get();
      const nextOptions = { ...state.options, [key]: value };
      idempotencyKey = null;
      set({ options: nextOptions, estimateFor: null });

      if (key === "voice" || key === "maxMinutes") {
        actions.scheduleEstimate();
      }
    },

    /**
     * @param {string} format
     * @param {boolean} checked
     */
    toggleFormat(format, checked) {
      const state = store.get();
      const formats = checked
        ? [...new Set([...state.options.formats, format])]
        : state.options.formats.filter((item) => item !== format);
      idempotencyKey = null;
      set({
        options: { ...state.options, formats },
        error: formats.length === 0
          ? {
              code: "no_formats",
              message: "Choose at least one output format.",
              retryable: false,
              details: null,
              status: 0,
              scope: "estimate",
            }
          : state.error?.code === "no_formats"
            ? null
            : state.error,
      });
    },

    /**
     * @param {string} key
     * @param {any} value
     */
    setAnalysis(key, value) {
      const state = store.get();
      set({
        options: {
          ...state.options,
          analysis: { ...state.options.analysis, [key]: value },
        },
      });
    },

    scheduleEstimate() {
      if (estimateTimer) clearTimeout(estimateTimer);
      estimateTimer = setTimeout(() => {
        estimateTimer = null;
        void actions.estimate();
      }, 300);
    },

    async estimate() {
      const state = store.get();
      if (!state.document || state.job) return;

      const budget = parseBudget(state.options.maxMinutes);
      if (!budget.valid) {
        set({
          error: {
            code: "invalid_budget",
            message: budget.message ?? "Enter a valid budget.",
            retryable: false,
            details: null,
            status: 0,
            scope: "estimate",
          },
          estimate: null,
          estimateFor: null,
        });
        return;
      }

      if (!state.options.voice) {
        set({
          estimate: null,
          estimateFor: null,
          notice: "Choose a voice to see an estimate.",
        });
        return;
      }

      estimateController?.abort();
      const controller = new AbortController();
      estimateController = controller;
      const key = estimateKey(state);

      set({ estimateBusy: true, error: null });

      try {
        const estimate = await api.estimate(state.document.document_id, {
          voice: state.options.voice,
          maxSeconds: budget.seconds,
          signal: controller.signal,
        });
        if (estimateController !== controller) return;

        set({
          estimate,
          estimateFor: key,
          estimateBusy: false,
          error: null,
        });
        void patchRecord({
          estimate,
          voice: state.options.voice,
          maxMinutes: state.options.maxMinutes,
          formats: [...state.options.formats],
          analysis: { ...state.options.analysis },
        });
      } catch (error) {
        if (estimateController !== controller) return;
        if (error instanceof DOMException && error.name === "AbortError") return;

        const uiError = toUiError(error, "estimate", "Could not estimate this paper.");
        set({
          estimate: null,
          estimateFor: null,
          estimateBusy: false,
          error: uiError,
        });
        if (uiError?.status === 402) void refreshAccount();
      }
    },

    async convert() {
      let state = store.get();
      if (
        !state.document ||
        !state.options.voice ||
        state.jobStarting ||
        state.options.formats.length === 0
      ) {
        return;
      }

      let budget = parseBudget(state.options.maxMinutes);
      if (!budget.valid) {
        set({
          error: {
            code: "invalid_budget",
            message: budget.message ?? "Enter a valid budget.",
            retryable: false,
            details: null,
            status: 0,
            scope: "estimate",
          },
        });
        return;
      }

      const key = estimateKey(state);
      if (!state.estimate || state.estimateFor !== key) {
        await actions.estimate();
        state = store.get();
        budget = parseBudget(state.options.maxMinutes);
        if (!state.document || !state.estimate || !budget.valid) return;
      }

      set({ jobStarting: true, error: null });

      if (!idempotencyKey) {
        idempotencyKey =
          globalThis.crypto?.randomUUID?.() ??
          `job-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      }

      try {
        const job = await api.createJob({
          documentId: state.document.document_id,
          voice: state.options.voice,
          maxSeconds: budget.seconds,
          formats: [...state.options.formats],
          idempotencyKey,
        });

        idempotencyKey = null;
        set({
          job,
          jobStarting: false,
          cancelRequested: Boolean(job.cancel_requested),
          error: null,
          notice: job.partial
            ? "The job is starting with the sections your credits cover."
            : "The job is queued.",
        });
        announce("Conversion queued.");
        const persisted = await patchRecord({ job, jobId: job.job_id });
        if (!persisted) {
          set({
            notice:
              "The job is queued, but this browser could not save it to local history. Keep this tab open to follow it.",
          });
        }
        void refreshAccount();
        startPolling(job.job_id);
      } catch (error) {
        const uiError = toUiError(error, "job", "Could not start the conversion.");
        if (uiError && uiError.status >= 400 && uiError.status < 500) {
          idempotencyKey = null;
        }
        set({ jobStarting: false, error: uiError });
        if (uiError?.status === 402) void refreshAccount();
      }
    },

    async retryJob() {
      const prior = store.get().error;
      // A retry after a lost response must send the same Idempotency-Key, or
      // the server may create a second job and reserve credits twice. A retry
      // after a finished/failed job is a new job, so it gets a new key.
      const reuseKey =
        prior?.scope === "job" &&
        (prior.status === 0 ||
          prior.status === 408 ||
          prior.status === 429 ||
          prior.status >= 500);
      if (!reuseKey) idempotencyKey = null;
      set({ job: null, cancelRequested: false, error: null, notice: null });
      if (!store.get().estimate) await actions.estimate();
      if (store.get().estimate) await actions.convert();
    },

    async cancel() {
      const state = store.get();
      if (!state.job || isTerminal(state.job.status) || state.cancelRequested) {
        return;
      }

      set({ cancelRequested: true, error: null });
      announce("Cancelling after the current section.");

      try {
        const job = await api.cancelJob(state.job.job_id);
        set({ job, cancelRequested: Boolean(job.cancel_requested) });
        void patchRecord({ job, jobId: job.job_id });
      } catch (error) {
        const uiError = toUiError(error, "job", "Could not cancel the job.");
        if (uiError?.code === "job_finished") {
          try {
            const job = await api.job(state.job.job_id);
            set({ job, cancelRequested: Boolean(job.cancel_requested) });
          } catch {
            set({ error: uiError });
          }
        } else {
          set({ cancelRequested: false, error: uiError });
        }
      }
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
     * @param {string} format
     */
    async download(format) {
      const state = store.get();
      if (!state.job) return;

      set({ error: null });
      const documentId = state.document?.document_id;

      try {
        let record = null;
        if (documentId) {
          record = await storage.getConversion(documentId).catch(() => null);
        }

        const saved = record?.audio?.[format];
        if (saved) {
          const meta = record?.audioMeta?.[format];
          const blob = new Blob([saved], {
            type: meta?.contentType || contentTypeFor(format),
          });
          triggerDownload(
            blob,
            meta?.filename ?? `audiobook.${extensionFor(format)}`,
          );
          set({
            savedAudio: { ...store.get().savedAudio, [format]: true },
            notice: `Saved the ${format.toUpperCase()} file from this browser.`,
          });
          announce(`${format.toUpperCase()} downloaded.`);
          return;
        }

        const file = await api.fetchAudio(state.job.job_id, format);
        triggerDownload(file.blob, file.filename);

        if (documentId) {
          const bytes = await file.blob.arrayBuffer();
          const audio = { ...(record?.audio ?? {}), [format]: bytes };
          const audioMeta = {
            ...(record?.audioMeta ?? {}),
            [format]: {
              filename: file.filename,
              contentType: file.contentType || contentTypeFor(format),
              bytes: file.blob.size,
              savedAt: new Date().toISOString(),
            },
          };
          const persisted = await patchRecord({ audio, audioMeta });
          set({
            savedAudio: persisted
              ? { ...store.get().savedAudio, [format]: true }
              : store.get().savedAudio,
            notice: persisted
              ? `Saved the ${format.toUpperCase()} file to this browser.`
              : `Downloaded the ${format.toUpperCase()} file, but this browser could not save it to local history.`,
          });
        } else {
          set({ notice: `Downloaded the ${format.toUpperCase()} file.` });
        }
        announce(`${format.toUpperCase()} downloaded.`);
      } catch (error) {
        set({
          error: toUiError(error, "download", "Could not download the audio."),
        });
      }
    },

    /**
     * @param {string} documentId
     */
    async restore(documentId) {
      const state = store.get();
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

      if (Date.parse(record.expiresAt) <= Date.now()) {
        await storage.deleteConversion(documentId).catch(() => {});
        await refreshHistory();
        set({
          error: {
            code: "document_expired",
            message: "That conversion has passed its retention window.",
            retryable: false,
            details: { expires_at: record.expiresAt },
            status: 410,
            scope: "history",
          },
        });
        return;
      }

      abortAll();
      const defaults = defaultOptions(state.capabilities, state.voices);
      const nextOptions = {
        voice: record.voice || defaults.voice,
        maxMinutes: record.maxMinutes ?? "",
        formats:
          Array.isArray(record.formats) && record.formats.length > 0
            ? record.formats
            : defaults.formats,
        analysis: { ...DEFAULT_ANALYSIS, ...(record.analysis ?? {}) },
      };

      set({
        document: record.document,
        estimate: record.estimate,
        estimateFor: record.estimate ? estimateKey({ ...state, options: nextOptions }) : null,
        job: record.job,
        options: nextOptions,
        historyOpen: false,
        error: null,
        notice: "Restored from this browser.",
        savedAudio: Object.fromEntries(
          Object.keys(record.audio ?? {}).map((format) => [format, true]),
        ),
        cancelRequested: Boolean(record.job?.cancel_requested),
      });

      if (record.job && !isTerminal(record.job.status)) {
        startPolling(record.job.job_id);
      } else if (!record.job) {
        actions.scheduleEstimate();
      }

      void refreshAccount();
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
        if (store.get().document?.document_id === documentId) {
          abortAll();
          set({
            document: null,
            estimate: null,
            estimateFor: null,
            job: null,
            upload: { file: null, active: false, progress: 0, analyzing: false },
            savedAudio: {},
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
          estimate: null,
          estimateFor: null,
          job: null,
          upload: { file: null, active: false, progress: 0, analyzing: false },
          estimateBusy: false,
          jobStarting: false,
          cancelRequested: false,
          savedAudio: {},
          error: null,
          notice: "Local history cleared. The server copy is unchanged.",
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

    async deleteCurrent() {
      const state = store.get();
      const document = state.document;
      if (!document) return;

      try {
        await api.deleteDocument(document.document_id);
      } catch (error) {
        const uiError = toUiError(error, "delete", "Could not delete the document.");
        if (uiError?.status !== 404) {
          set({ error: uiError });
          return;
        }
      }

      await storage.deleteConversion(document.document_id).catch(() => {});
      abortAll();
      set({
        document: null,
        estimate: null,
        estimateFor: null,
        job: null,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        savedAudio: {},
        error: null,
        notice: "Document deleted from the server and this browser.",
      });
      await refreshHistory();
      announce("Document deleted.");
    },

    newConversion() {
      abortAll();
      idempotencyKey = null;
      const state = store.get();
      set({
        document: null,
        estimate: null,
        estimateFor: null,
        job: null,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        estimateBusy: false,
        jobStarting: false,
        cancelRequested: false,
        error: null,
        notice: null,
        savedAudio: {},
        options: { ...state.options, maxMinutes: "" },
      });
    },

    async refreshVoices() {
      try {
        const catalog = await api.voices();
        const state = store.get();
        set({
          voices: catalog.voices ?? [],
          options: state.options.voice
            ? state.options
            : defaultOptions(state.capabilities, catalog.voices ?? []),
          error: null,
        });
        announce("Voice catalog refreshed.");
      } catch (error) {
        set({
          error: toUiError(error, "voices", "Could not refresh the voice catalog."),
        });
      }
    },

    refreshAccount,

    resumeCurrentJob() {
      const state = store.get();
      if (!state.job || isTerminal(state.job.status)) return;
      startPolling(state.job.job_id);
      set({ error: null, notice: "Resumed polling for the current job." });
      announce("Resumed polling.");
    },

    dismissError() {
      set({ error: null });
    },

    dismissNotice() {
      set({ notice: null });
    },
  };

  // Upload is defined after the object because it calls estimate() and
  // scheduleEstimate() through the same action surface.
  actions.upload = async function upload() {
    const state = store.get();
    const file = state.upload.file;
    if (!file || state.upload.active) return;

    uploadController?.abort();
    uploadController = new AbortController();
    const controller = uploadController;
    idempotencyKey = null;

    set({
      upload: { ...state.upload, active: true, progress: 0, analyzing: false },
      error: null,
      notice: null,
    });
    track("upload-started");

    try {
      const document = await api.uploadDocument(file, state.options.analysis, {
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

      if (uploadController !== controller) return;
      uploadController = null;

      set({
        document,
        estimate: null,
        estimateFor: null,
        job: null,
        upload: { file: null, active: false, progress: 0, analyzing: false },
        error: null,
        notice: `Analyzed ${document.sections.length} sections.`,
      });
      announce("PDF analyzed. Review the sections and estimate.");
      await saveUploadedDocument(file);
      await actions.estimate();
    } catch (error) {
      if (uploadController !== controller) return;
      uploadController = null;
      if (error instanceof DOMException && error.name === "AbortError") {
        set({
          upload: { file: null, active: false, progress: 0, analyzing: false },
          notice: "Upload cancelled.",
        });
        return;
      }
      set({
        upload: { ...store.get().upload, active: false, analyzing: false },
        error: toUiError(error, "upload", "Could not analyze the PDF."),
      });
    }
  };

  return actions;
}
