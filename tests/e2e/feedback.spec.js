import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("feedback explains when it is opened without a conversion", async ({
  page,
}) => {
  await page.goto("/feedback/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Tell us what went wrong.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "Open this form from a conversion.",
    }),
  ).toBeVisible();
  await expect(page.locator("#feedback-form")).toBeHidden();
});

test("an extraction report sends only the document id", async ({ page }) => {
  const mock = await installMockApi(page, fullScenario());
  await page.goto("/feedback/#stage=extraction&document_id=doc_test");

  await expect(
    page.getByRole("radio", { name: /^Extraction/ }),
  ).toBeChecked();
  await expect(page.getByRole("radio", { name: /^Audio/ })).toBeDisabled();

  await page.getByLabel("Category").selectOption("missing_text");
  await page
    .getByLabel(/What went wrong/)
    .fill("Section 3 is missing from the outline.");
  await page.getByLabel(/Contact/).fill("reader@example.com");
  await page.getByRole("button", { name: "Send report" }).click();

  await expect(
    page.getByRole("heading", { level: 2, name: "Thanks — we have it." }),
  ).toBeVisible();
  expect(mock.feedbacks).toEqual([
    {
      document_id: "doc_test",
      stage: "extraction",
      category: "missing_text",
      message: "Section 3 is missing from the outline.",
      contact: "reader@example.com",
    },
  ]);
});

test("an audio report includes the job id", async ({ page }) => {
  const mock = await installMockApi(page, fullScenario());
  await page.goto(
    "/feedback/#stage=audio&document_id=doc_test&job_id=job_test",
  );

  await expect(page.getByRole("radio", { name: /^Audio/ })).toBeChecked();
  await expect(page.getByLabel("Category")).toHaveValue("audio_glitch");
  await expect(page.locator("#feedback-context")).toContainText("doc_test");
  await expect(page.locator("#feedback-context")).toContainText("job_test");

  await page.getByRole("button", { name: "Send report" }).click();

  await expect(
    page.getByRole("heading", { level: 2, name: "Thanks — we have it." }),
  ).toBeVisible();
  expect(mock.feedbacks).toEqual([
    {
      document_id: "doc_test",
      job_id: "job_test",
      stage: "audio",
      category: "audio_glitch",
    },
  ]);
});

test("a rate-limited report keeps the form and shows the reset", async ({
  page,
}) => {
  await page.route("**/v1/feedback", async (route) => {
    await route.fulfill({
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": "3600",
      },
      body: JSON.stringify({
        error: {
          code: "feedback_limit_reached",
          message: "this caller has reached the daily feedback limit",
          retryable: true,
          details: {
            limit: 20,
            resets_at: "2026-12-06T00:00:00.000000Z",
          },
        },
      }),
    });
  });

  await page.goto("/feedback/#stage=extraction&document_id=doc_test");
  await page.getByRole("button", { name: "Send report" }).click();

  await expect(page.locator("#feedback-status")).toContainText(
    "today's feedback limit",
  );
  await expect(
    page.getByRole("heading", { level: 2, name: "Thanks — we have it." }),
  ).toBeHidden();
  await expect(page.getByRole("button", { name: "Send report" })).toBeEnabled();
});

test("the feedback page has no serious automated accessibility violations", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
  await page.goto(
    "/feedback/#stage=audio&document_id=doc_test&job_id=job_test",
  );

  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );

  expect(serious).toEqual([]);
});

test("the feedback form fits a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockApi(page, fullScenario());
  await page.goto(
    "/feedback/#stage=extraction&document_id=doc_test",
  );

  await expect(
    page.getByRole("button", { name: "Send report" }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
