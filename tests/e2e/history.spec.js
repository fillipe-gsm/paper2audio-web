import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% history fixture\n%%EOF\n");

test("an extracted paper survives a reload through local history", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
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

  await page.reload();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Turn a paper into an audiobook",
    }),
  ).toBeVisible();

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
  await expect(page.getByText("1. Introduction")).toBeVisible();
});

test("history entries can be deleted and the device forgotten", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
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

  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /History/ })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Remove", exact: true })
    .click();

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Turn a paper into an audiobook",
    }),
  ).toBeVisible();
  await expect(dialog).toContainText("No conversions are stored");
});
