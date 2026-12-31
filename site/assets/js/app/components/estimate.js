import { el } from "../dom.js";
import {
  formatDuration,
  formatMinutes,
  voiceLabel,
} from "../format.js";
import { icon } from "../icons.js";

/**
 * @param {any} state
 * @returns {{ label: string, voices: { id: string, label: string }[] }[]}
 */
function voiceGroups(state) {
  const capabilities = state.capabilities;

  if (state.voices.length > 0) {
    /** @type {Map<string, { id: string, label: string }[]>} */
    const groups = new Map();
    for (const voice of state.voices) {
      const language = voice.language?.label || "Other";
      const items = groups.get(language) ?? [];
      const gender = voice.gender ? ` · ${voice.gender}` : "";
      items.push({
        id: voice.id,
        label: `${voice.name || voiceLabel(voice.id)}${gender}`,
      });
      groups.set(language, items);
    }
    return [...groups.entries()].map(([label, voices]) => ({ label, voices }));
  }

  if (capabilities?.languages?.length) {
    return capabilities.languages
      .filter((language) => (language.voices ?? []).length > 0)
      .map((language) => ({
        label: language.label,
        voices: (language.voices ?? []).map((id) => ({
          id,
          label: voiceLabel(id),
        })),
      }));
  }

  return [
    {
      label: "Configured voice",
      voices: state.options.voice
        ? [{ id: state.options.voice, label: voiceLabel(state.options.voice) }]
        : [],
    },
  ];
}

/** @type {Record<string, string>} */
const FORMAT_LABELS = {
  m4b: "M4B · chaptered audiobook",
  mp3: "MP3 · widely compatible",
  ogg: "Ogg/Opus · small and open",
};

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
function renderVoiceSelect(state) {
  const groups = voiceGroups(state);
  const known = new Set(groups.flatMap((group) => group.voices.map((voice) => voice.id)));
  const fallback = state.options.voice && !known.has(state.options.voice)
    ? [{ id: state.options.voice, label: voiceLabel(state.options.voice) }]
    : [];

  return el(
    "label",
    { class: "field" },
    el("span", {}, "Voice (Language)"),
    el(
      "select",
      {
        "data-option": "voice",
        "data-focus-key": "voice",
        disabled: groups.every((group) => group.voices.length === 0),
      },
      fallback.length > 0
        ? el(
            "optgroup",
            { label: "Configured" },
            fallback.map((voice) =>
              el("option", { value: voice.id, selected: voice.id === state.options.voice }, voice.label),
            ),
          )
        : null,
      groups.map((group) =>
        el(
          "optgroup",
          { label: group.label },
          group.voices.map((voice) =>
            el(
              "option",
              { value: voice.id, selected: voice.id === state.options.voice },
              voice.label,
            ),
          ),
        ),
      ),
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
function renderFormats(state) {
  const formats = state.capabilities?.formats ?? ["m4b", "mp3", "ogg"];
  return el(
    "fieldset",
    { class: "field-group" },
    el("legend", {}, "Output formats"),
    el(
      "div",
      { class: "formats" },
      formats.map((format) =>
        el(
          "label",
          { class: "format-option" },
          el("input", {
            type: "checkbox",
            value: format,
            "data-format": format,
            "data-focus-key": `format-${format}`,
            checked: state.options.formats.includes(format),
          }),
          FORMAT_LABELS[format] ?? format.toUpperCase(),
        ),
      ),
    ),
    el(
      "p",
      { class: "field__hint" },
      "More formats produce more files, but do not change the estimate.",
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderEstimateSummary(state) {
  const document = state.document;
  const estimate = state.estimate;

  if (state.estimateBusy && !estimate) {
    return el(
      "div",
      { class: "estimate-summary is-loading", "data-estimate-summary": "true" },
      el(
        "div",
        { class: "upload-progress__row" },
        el("span", {}, "Estimating duration…"),
        el("span", { class: "spinner", "aria-hidden": "true" }),
      ),
    );
  }

  if (!estimate) {
    return el(
      "div",
      { class: "estimate-summary", "data-estimate-summary": "true" },
      el(
        "p",
        { class: "muted small" },
        state.options.voice
          ? "No estimate yet. Adjust the voice or budget to try again."
          : "Choose a voice to see how long the paper is.",
      ),
    );
  }

  const selection = estimate.selection;
  const selectedSections = Number(selection.selected_sections ?? 0);
  const totalSections = Number(document?.totals?.sections ?? selectedSections);
  const budgetMinutes = Number(state.options.maxMinutes);
  const hasBudget = Number.isFinite(budgetMinutes) && budgetMinutes > 0;

  return el(
    "div",
    { class: "estimate-summary", "data-estimate-summary": "true" },
    el(
      "div",
      { class: "estimate-grid" },
      el(
        "div",
        { class: "stat" },
        el("span", { class: "stat__label" }, "Sections"),
        el(
          "span",
          { class: "stat__value" },
          `${selectedSections} of ${totalSections}`,
        ),
      ),
      el(
        "div",
        { class: "stat" },
        el("span", { class: "stat__label" }, "Duration"),
        el("span", { class: "stat__value" }, formatDuration(selection.selected_seconds)),
      ),
    ),
    selection.truncated
      ? el(
          "div",
          { class: "alert alert--warning", role: "status" },
          icon("alert"),
          el(
            "div",
            { class: "alert__body" },
            el("p", { class: "alert__title" }, "This will be a partial conversion."),
            el(
              "p",
              { class: "small" },
              "Your budget covers only the leading sections. The remaining sections are not rendered.",
            ),
          ),
        )
      : null,
    el(
      "div",
      { class: "estimate-foot" },
      el(
        "span",
        {},
        `Full paper: ${formatDuration(document?.totals?.seconds)}`,
      ),
      el(
        "span",
        {},
        hasBudget
          ? `Budget: ${formatMinutes(Number(state.options.maxMinutes) * 60)}`
          : "Budget: the whole paper",
      ),
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderConvertButton(state) {
  const estimate = state.estimate;
  const disabled =
    !estimate ||
    state.estimateBusy ||
    state.jobStarting ||
    state.options.formats.length === 0 ||
    !state.options.voice;

  let label = "Start conversion";
  if (state.jobStarting) label = "Starting…";
  else if (state.estimateBusy) label = "Estimating…";
  else if (!estimate) label = "Waiting for estimate";
  else if (state.options.formats.length === 0) label = "Choose a format";

  return el(
    "button",
    {
      class: "button button--primary convert-button",
      type: "button",
      "data-action": "convert",
      disabled,
    },
    state.jobStarting || state.estimateBusy
      ? el("span", { class: "spinner", "aria-hidden": "true" })
      : icon("play"),
    label,
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderOptions(state) {
  const capabilities = state.capabilities;
  const noVoices =
    state.voices.length === 0 &&
    !(capabilities?.languages ?? []).some(
      (language) => (language.voices ?? []).length > 0,
    );

  return el(
    "section",
    { class: "card" },
    el(
      "div",
      { class: "card-head" },
      el(
        "div",
        {},
        el("p", { class: "eyebrow" }, "Step 3"),
        el("h2", { class: "card-title" }, "Narration and budget"),
        el(
          "p",
          { class: "card-lede" },
          "Choose how the paper sounds; the estimate shows the expected duration.",
        ),
      ),
    ),
    noVoices
      ? el(
          "div",
          { class: "alert alert--warning", role: "status" },
          icon("alert"),
          el(
            "div",
            { class: "alert__body" },
            el("p", { class: "alert__title" }, "The voice catalog is unavailable."),
            el(
              "p",
              { class: "small" },
              "You can still review the paper, but conversions may fail until the TTS service is reachable.",
            ),
            el(
              "div",
              { class: "alert__actions" },
              el(
                "button",
                {
                  class: "button button--secondary button--small",
                  type: "button",
                  "data-action": "refresh-voices",
                },
                icon("refresh"),
                "Refresh voices",
              ),
            ),
          ),
        )
      : null,
    el(
      "div",
      { class: "options-grid" },
      renderVoiceSelect(state),
      el(
        "label",
        { class: "field" },
        el("span", {}, "Budget in minutes"),
        el("input", {
          type: "number",
          inputmode: "decimal",
          min: "0.5",
          step: "0.5",
          value: state.options.maxMinutes,
          placeholder: "Whole paper",
          "data-option": "maxMinutes",
          "data-focus-key": "max-minutes",
        }),
        el(
          "span",
          { class: "field__hint" },
          "Optional. Leave empty to convert the whole paper.",
        ),
      ),
    ),
    renderFormats(state),
    renderEstimateSummary(state),
    el(
      "div",
      { class: "form-actions" },
      el(
        "p",
        { class: "form-note" },
        "The job runs in the background. You can leave this page and come back later.",
      ),
      el("div", { "data-convert-slot": "true" }, renderConvertButton(state)),
    ),
  );
}
