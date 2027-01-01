import { readFileSync } from "node:fs";
import path from "node:path";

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

test("downloads the assembled audiobook as a chaptered M4B", async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
  // This exercises the real encoding path in every browser: browsers with
  // WebCodecs AAC use it, the rest fall back to the vendored FDK wasm.
  const twoSections = document([
    "The micro-paper argues that small, citable research ideas deserve better tooling.",
  ]);
  twoSections.sections.push({
    id: "s2",
    kind: "section",
    label: "2. Method",
    title: "Method",
    level: 1,
    start_page: 1,
    end_page: 1,
    text: "We release our protocol, our baselines, and a checklist for reviewers.",
    chunk_texts: [
      "We release our protocol, our baselines, and a checklist for reviewers.",
    ],
    chars: 72,
    estimated_minutes: 0.5,
  });
  await installMockApi(page, { document: twoSections });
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
  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 60_000 });

  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: /Download audiobook \(M4B\)/ })
    .click();
  const file = download;
  const download1 = await file;
  expect(download1.suggestedFilename().replace(/_/g, " ")).toBe(
    "Tiny browser synthesis.m4b",
  );

  // Save and inspect: a real M4B with an ftyp M4B header, the chapter
  // reference track, and a Nero chpl carrying the section titles.
  const target = path.join(
    process.cwd(),
    "test-results",
    `audiobook-${Date.now()}.m4b`,
  );
  await download1.saveAs(target);
  const bytes = readFileSync(target);
  expect(bytes.subarray(4, 8).toString("latin1")).toBe("ftyp");
  expect(bytes.subarray(8, 12).toString("latin1")).toBe("M4B ");
  const text = bytes.toString("latin1");
  expect(text).toContain("moov");
  expect(text).toContain("chap");
  expect(text).toContain("chpl");
  expect(text).toContain("1. Intro");
  expect(text).toContain("2. Method");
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

  // The single ad slot lives on the wait screen; with no network id
  // configured it is a house placeholder loading no third-party script.
  await expect(page.getByTestId("ad-slot")).toBeVisible();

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

test("edits the extracted text and reconverts the changed paragraph", async ({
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

  // Expand the section editor and fix the first paragraph.
  await page.getByText("1. Intro").click();
  const paragraph = page.getByRole("textbox", {
    name: "Paragraph 1 of section 1",
  });
  await expect(paragraph).toBeVisible();
  await paragraph.fill(
    "The micro-paper argues that small, citable research ideas deserve better tooling, not hype.",
  );
  await paragraph.blur();

  await page.getByRole("button", { name: "Convert to audio" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 60_000 });

  // Back to review, edit again: the audio is now stale and the convert card
  // offers a re-run that reuses the untouched paragraph.
  await page.getByRole("button", { name: "Back to review" }).click();
  await expect(page.getByTestId("convert-card")).toBeVisible();

  const secondEdit = page.getByRole("textbox", {
    name: "Paragraph 1 of section 1",
  });
  // The section editor may still be expanded from before the conversion.
  if (!(await secondEdit.isVisible())) {
    await page.getByText("1. Intro").click();
  }
  await secondEdit.fill(
    "The micro-paper argues that small, citable ideas deserve better tooling.",
  );
  await secondEdit.blur();

  await expect(page.getByTestId("stale-audio-note")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open previous audio" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Re-convert edited sections" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 60_000 });
});
