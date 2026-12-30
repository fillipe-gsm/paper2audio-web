import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% idempotency fixture\n%%EOF\n");

test("reuses the Idempotency-Key after a lost job-creation response", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());

  const keys = [];
  let dropFirstResponse = true;
  await page.route("**/v1/jobs", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }

    keys.push(route.request().headers()["idempotency-key"] ?? "");
    if (dropFirstResponse) {
      dropFirstResponse = false;
      await route.abort("failed");
      return;
    }
    await route.fallback();
  });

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

  await page.getByRole("button", { name: /Start conversion/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Start conversion" })
    .click();

  await expect(page.getByRole("alert")).toContainText(
    "Could not reach the conversion service.",
  );
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 10_000 });

  expect(keys.length).toBeGreaterThanOrEqual(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});
