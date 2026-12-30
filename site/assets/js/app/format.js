/** Formatting helpers shared by the UI and its unit tests. */

const NUMBER_LOCALE = "en-US";

/**
 * @param {number | null | undefined} seconds
 * @returns {string}
 */
export function formatDuration(seconds) {
  if (seconds == null) return "—";
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "—";

  const total = Math.round(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
  }
  return `${rest}s`;
}

/**
 * Credits are small numbers. Three decimals for sub-0.1 values keeps a short
 * paper from looking free; two decimals is enough above that.
 *
 * @param {number | null | undefined} value
 * @returns {string}
 */
export function formatCredits(value) {
  if (value == null) return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";

  const maximumFractionDigits =
    number !== 0 && Math.abs(number) < 0.1 ? 3 : 2;
  return new Intl.NumberFormat(NUMBER_LOCALE, {
    maximumFractionDigits,
  }).format(number);
}

/**
 * @param {number | null | undefined} value
 * @returns {"credit" | "credits"}
 */
export function creditUnit(value) {
  const number = Math.abs(Number(value));
  return number === 1 ? "credit" : "credits";
}

/**
 * @param {number | null | undefined} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (bytes == null) return "—";
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1024) return `${Math.round(value)} B`;

  const units = ["KB", "MB", "GB", "TB"];
  let amount = value / 1024;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index += 1;
  }
  const digits = amount >= 10 ? 0 : 1;
  return `${amount.toFixed(digits)} ${units[index]}`;
}

/**
 * @param {number | null | undefined} seconds
 * @returns {string}
 */
export function formatMinutes(seconds) {
  if (seconds == null) return "—";
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "—";
  const minutes = value / 60;
  if (minutes < 1) return "< 1 min";
  if (minutes < 10) return `${minutes.toFixed(1)} min`;
  return `${Math.round(minutes)} min`;
}

/**
 * @param {string | null | undefined} iso
 * @param {{ locale?: string, timeZone?: string }} [options]
 * @returns {string}
 */
export function formatDateTime(iso, { locale = NUMBER_LOCALE, timeZone } = {}) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(date);
}

/**
 * @param {string | null | undefined} iso
 * @param {number} [now]
 * @returns {string}
 */
export function formatRelative(iso, now = Date.now()) {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";

  const diff = then - now;
  const absolute = Math.abs(diff);
  if (absolute < 60_000) return diff >= 0 ? "in less than a minute" : "just now";

  const formatter = new Intl.RelativeTimeFormat(NUMBER_LOCALE, {
    numeric: "auto",
  });
  if (absolute >= 86_400_000) {
    return formatter.format(Math.round(diff / 86_400_000), "day");
  }
  if (absolute >= 3_600_000) {
    return formatter.format(Math.round(diff / 3_600_000), "hour");
  }
  return formatter.format(Math.round(diff / 60_000), "minute");
}

/**
 * @param {number | null | undefined} fraction
 * @returns {string}
 */
export function formatPercent(fraction) {
  if (fraction == null) return "—";
  const value = Number(fraction);
  if (!Number.isFinite(value)) return "—";
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

/**
 * @param {string} text
 * @returns {string}
 */
export function slugify(text) {
  const slug = String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "audiobook";
}

/**
 * @param {string} voiceId
 * @returns {string}
 */
export function voiceLabel(voiceId) {
  const id = String(voiceId ?? "");
  const parts = id.split("_");
  const name = parts.length > 1 ? parts.slice(1).join(" ") : id;
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/**
 * @param {string} kind
 * @returns {string}
 */
export function kindLabel(kind) {
  switch (kind) {
    case "front_matter":
      return "Front matter";
    case "references":
      return "References";
    case "acknowledgments":
      return "Acknowledgments";
    case "appendix":
      return "Appendix";
    default:
      return "Section";
  }
}
