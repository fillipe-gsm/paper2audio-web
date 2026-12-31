import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% test fixture\n%%EOF\n");

test("upload, extract, review, and reopen from history", async ({ page }) => {
  await installMockApi(page, fullScenario());
  await page.goto("/app/");

  await page.locator("#pdf-input").setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await expect(page.getByText("paper.pdf", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Extract text" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();
  await expect(page.getByText("Deep learning for tiny datasets").first()).toBeVisible();
  await expect(page.locator(".meta-list")).toContainText("sections");
  await expect(page.getByText("1. Introduction")).toBeVisible();
  await expect(page.getByText("2. Method")).toBeVisible();
  await expect(page.getByText("References")).toBeVisible();

  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /History/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Deep learning for tiny datasets");
  await expect(dialog.getByText("PDF saved")).toBeVisible();

  const pdfDownload = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "PDF" }).click();
  expect((await pdfDownload).suggestedFilename()).toBe("paper.pdf");

  await dialog.getByRole("button", { name: "Open" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();
  await expect(page.getByText("2. Method")).toBeVisible();
});
