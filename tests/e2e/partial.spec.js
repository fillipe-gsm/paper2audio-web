import { expect, test } from "@playwright/test";

import { installMockApi, partialScenario } from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% partial fixture\n%%EOF\n");

test("a budget-clamped job is presented as a partial conversion", async ({
  page,
}) => {
  await installMockApi(page, partialScenario());
  await page.goto("/app/");

  await page.locator("#pdf-input").setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await page.getByRole("button", { name: "Analyze PDF" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();
  await expect(page.getByText("This will be a partial conversion.")).toBeVisible();
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Start conversion/ }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("This will be a partial conversion");
  await confirm.getByRole("button", { name: "Start conversion" }).click();

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Your partial audiobook is ready",
    }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("This is a partial audiobook")).toBeVisible();
  await expect(page.getByText(/2 of 3 sections were rendered/)).toBeVisible();
  await expect(
    page.locator("#app-main").getByText("Partial", { exact: true }),
  ).toBeVisible();
});
