import { expect, test } from "@playwright/test";

import { installMockApi } from "../support/mock-api.js";

// These tests run the real synthesis engine; serializing keeps their CPU
// load from compounding within the file.
test.describe.configure({ mode: "serial" });

const PDF = Buffer.from("%PDF-1.4\n% test fixture\n%%EOF\n");

/**
 * A minimal extraction document with the requested chunks. Short texts keep
 * the real synthesis fast; the pause test uses one long chunk so there is a
 * window to interrupt.
 *
 * @param {string[]} chunks
 */
function document(chunks) {
  return {
    analysis_version: "e2e",
    title: "Tiny browser synthesis",
    authors: "Ada Lovelace",
    abstract: "A tiny paper for end-to-end synthesis tests.",
    keywords: ["testing"],
    slug: "tiny-browser-synthesis",
    metadata: { Pages: 2 },
    report: { ocr_used: false, fallback_title: null, warnings: [] },
    estimated_minutes: 1,
    sections: [
      {
        id: "s1",
        kind: "section",
        label: "1. Intro",
        title: "Intro",
        level: 1,
        start_page: 1,
        end_page: 2,
        text: chunks.join(" "),
        chunk_texts: chunks,
        chars: chunks.join("").length,
        estimated_minutes: 1,
      },
    ],
  };
}

test("converts a paper to audio in the browser and plays it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await installMockApi(page, {
    document: document([
      "The micro-paper argues that small, citable research ideas deserve better tooling.",
      "We release our protocol, our baselines, and a checklist for reviewers.",
    ]),
  });
  await page.goto("/app/");

  await page.locator("#pdf-input").setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await page.getByRole("button", { name: "Extract text" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();

  await expect(page.getByTestId("convert-card")).toBeVisible();
  await page
    .getByRole("button", { name: "Convert to audio" })
    .click({ timeout: 60_000 });

  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 60_000 });

  const player = page.getByTestId("audio-player");
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".audio-meta")).toContainText("2 chunks");
  await expect(page.locator(".audio-meta")).toContainText("KittenTTS 2 nano");

  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download audio (WAV)" })
    .click();
  // WebKit's download sanitizer replaces spaces with underscores.
  expect((await download).suggestedFilename().replace(/_/g, " ")).toBe(
    "Tiny browser synthesis.wav",
  );

  // The audio is discoverable from history.
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /History/ })
    .click();
  await expect(page.getByRole("dialog")).toContainText(/Audio · /);
});

test("pauses mid-conversion and resumes from the checkpoint", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installMockApi(page, {
    document: document([
      "Deep learning models compress patterns from large datasets into reusable representations, yet most papers report experiments on datasets so small that a careful baseline could match them.",
    ]),
  });
  await page.goto("/app/");

  await page.locator("#pdf-input").setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await page.getByRole("button", { name: "Extract text" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Convert to audio" }).click();

  // Either phase is pausable; the run completes in a couple of seconds on a
  // long single chunk, so pause as soon as the convert view appears.
  await expect(
    page.getByRole("heading", { level: 1, name: "Converting to audio" }),
  ).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Pause and save progress" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Conversion paused" }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /Resume conversion/ })).toBeVisible();

  await page.getByRole("button", { name: /Resume conversion/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 150_000 });
  await expect(page.getByTestId("audio-player")).toBeVisible();
});
