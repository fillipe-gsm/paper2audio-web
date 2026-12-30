import { expect, test } from "@playwright/test";

import {
  fixture,
  fullScenario,
  installMockApi,
} from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% feedback link fixture\n%%EOF\n");

/**
 * @param {import("@playwright/test").Page} page
 */
async function analyze(page) {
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
}

/**
 * @param {import("@playwright/test").Page} page
 */
async function startConversion(page) {
  await page.getByRole("button", { name: /Start conversion/ }).click();
  const confirm = page.getByRole("dialog");
  await confirm.getByRole("button", { name: "Start conversion" }).click();
}

test("the extraction link opens a prefilled extraction report", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
  await analyze(page);

  const link = page.getByRole("link", {
    name: "Something wrong with the extraction?",
  });
  await expect(link).toHaveAttribute(
    "href",
    "/feedback/#stage=extraction&document_id=doc_test",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noreferrer");

  const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(popup).toHaveURL(
    /\/feedback\/#stage=extraction&document_id=doc_test$/,
  );
  await expect(
    popup.getByRole("radio", { name: /^Extraction/ }),
  ).toBeChecked();
  await expect(popup.locator("#feedback-context")).toContainText("doc_test");
  await popup.close();
});

test("the audio link opens a prefilled audio report", async ({ page }) => {
  await installMockApi(page, fullScenario());
  await analyze(page);
  await startConversion(page);

  await expect(
    page.getByRole("heading", { level: 1, name: "Your audiobook is ready" }),
  ).toBeVisible({ timeout: 10_000 });

  const link = page.getByRole("link", {
    name: "Something wrong with the audio?",
  });
  await expect(link).toHaveAttribute(
    "href",
    "/feedback/#stage=audio&document_id=doc_test&job_id=job_test",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noreferrer");

  const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(popup).toHaveURL(
    /\/feedback\/#stage=audio&document_id=doc_test&job_id=job_test$/,
  );
  await expect(popup.getByRole("radio", { name: /^Audio/ })).toBeChecked();
  await expect(popup.locator("#feedback-context")).toContainText("job_test");
  await popup.close();
});

test("a failed job with no audio has no feedback link", async ({ page }) => {
  const scenario = fullScenario();
  scenario.jobs = [fixture("job-queued.json"), fixture("job-failed.json")];
  await installMockApi(page, scenario);
  await analyze(page);
  await startConversion(page);

  await expect(
    page.getByRole("heading", { level: 1, name: "The conversion failed" }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByRole("link", { name: "Something wrong with the audio?" }),
  ).toHaveCount(0);
});
