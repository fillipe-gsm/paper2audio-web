import { describe, expect, it } from "vitest";

import {
  creditUnit,
  formatBytes,
  formatCredits,
  formatDateTime,
  formatDuration,
  formatMinutes,
  formatPercent,
  formatRelative,
  kindLabel,
  slugify,
  voiceLabel,
} from "../../site/assets/js/app/format.js";

describe("formatDuration", () => {
  it.each([
    [0, "0s"],
    [1, "1s"],
    [59, "59s"],
    [60, "1m"],
    [90, "1m 30s"],
    [3600, "1h"],
    [3661, "1h 1m"],
    [5400, "1h 30m"],
  ])("formats %s seconds as %s", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });

  it("handles invalid values", () => {
    expect(formatDuration(-1)).toBe("—");
    expect(formatDuration(Number.NaN)).toBe("—");
    expect(formatDuration(null)).toBe("—");
  });
});

describe("formatCredits", () => {
  it("keeps small values visible", () => {
    expect(formatCredits(0.0165)).toBe("0.017");
    expect(formatCredits(0.42)).toBe("0.42");
    expect(formatCredits(0.5)).toBe("0.5");
  });

  it("rounds larger values to two decimals", () => {
    expect(formatCredits(1.256)).toBe("1.26");
    expect(formatCredits(10)).toBe("10");
  });

  it("handles invalid values", () => {
    expect(formatCredits(null)).toBe("—");
    expect(formatCredits(undefined)).toBe("—");
  });
});

describe("creditUnit", () => {
  it("uses the singular for exactly one credit", () => {
    expect(creditUnit(1)).toBe("credit");
    expect(creditUnit(1.0)).toBe("credit");
    expect(creditUnit(1.5)).toBe("credits");
    expect(creditUnit(0)).toBe("credits");
  });
});

describe("formatBytes", () => {
  it("uses binary units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(formatBytes(10 * 1024)).toBe("10 KB");
  });
});

describe("formatMinutes", () => {
  it("shows a useful scale", () => {
    expect(formatMinutes(0)).toBe("< 1 min");
    expect(formatMinutes(300)).toBe("5.0 min");
    expect(formatMinutes(600)).toBe("10 min");
  });
});

describe("formatDateTime and formatRelative", () => {
  it("formats a timestamp", () => {
    expect(
      formatDateTime("2026-01-01T00:00:00.000Z", { timeZone: "UTC" }),
    ).toContain("Jan 1, 2026");
  });

  it("describes future and past times", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(formatRelative("2026-01-01T02:00:00.000Z", now)).toBe("in 2 hours");
    expect(formatRelative("2025-12-31T22:00:00.000Z", now)).toBe(
      "2 hours ago",
    );
    expect(formatRelative("2026-01-01T00:00:30.000Z", now)).toBe(
      "in less than a minute",
    );
    expect(formatRelative("2025-12-31T23:59:30.000Z", now)).toBe("just now");
  });
});

describe("formatPercent", () => {
  it("clamps to a percentage", () => {
    expect(formatPercent(0.426)).toBe("43%");
    expect(formatPercent(-1)).toBe("0%");
    expect(formatPercent(2)).toBe("100%");
  });
});

describe("labels", () => {
  it("creates safe filenames", () => {
    expect(slugify("Deep Learning: A Survey")).toBe("deep-learning-a-survey");
    expect(slugify("***")).toBe("audiobook");
  });

  it("turns voice ids into labels", () => {
    expect(voiceLabel("af_heart")).toBe("Heart");
    expect(voiceLabel("bm_george")).toBe("George");
  });

  it("labels section kinds", () => {
    expect(kindLabel("front_matter")).toBe("Front matter");
    expect(kindLabel("section")).toBe("Section");
  });
});
