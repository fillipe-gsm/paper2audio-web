import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% test fixture\n%%EOF\n");

test("upload, estimate, convert, download, and history", async ({ page }) => {
  await installMockApi(page, fullScenario());
  await page.goto("/app/");

  await page.locator("#pdf-input").setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await expect(page.getByText("paper.pdf", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Analyze PDF" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();
  await expect(page.getByText("Deep learning for tiny datasets").first()).toBeVisible();
  await expect(page.getByText("Full paper: 9m", { exact: true })).toBeVisible();
  await expect(page.getByText("3 of 3", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Start conversion/ }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("Start the conversion?");
  await confirm.getByRole("button", { name: "Start conversion" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("audio")).toHaveAttribute(
    "src",
    /\/v1\/jobs\/job_test\/audio\?format=m4b/,
  );
  await expect(page.getByText("540s", { exact: false })).toHaveCount(0);
  await expect(page.getByText("9m", { exact: true }).first()).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /M4B/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("deep-learning.m4b");

  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /History/ })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Deep learning for tiny datasets",
  );
});
