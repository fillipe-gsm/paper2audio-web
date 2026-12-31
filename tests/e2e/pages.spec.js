import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("the landing page presents the pitch, features, and FAQ", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: /Turn scientific papers into chaptered audiobooks/i,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Convert a paper" }),
  ).toHaveAttribute("href", "/app/");
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "Built for papers, not blog posts.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 3, name: "Two-column layouts" }),
  ).toBeVisible();

  const equationFaq = page.locator(".faq-item").first();
  await equationFaq.locator("summary").click();
  await expect(equationFaq).toContainText(
    "f of x equals two x one plus three x two",
  );
});

test("the landing page has no serious automated accessibility violations", async ({
  page,
}) => {
  await page.goto("/");

  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );

  expect(serious).toEqual([]);
});

test("the landing page metadata targets PDF-to-audiobook search intent", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page).toHaveTitle(
    "Paper to Audio — Turn scientific PDFs into chaptered audiobooks",
  );
  const description = await page
    .locator('meta[name="description"]')
    .getAttribute("content");
  expect(description).toMatch(/listen to research papers/i);
  expect(description).toMatch(/text-based PDF/i);
  expect(description).toMatch(/M4B audiobook/i);
  expect(description).not.toMatch(/arxiv/i);
});

test("every public page has a unique title, description, and one H1", async ({
  page,
}) => {
  const titles = new Set();
  const descriptions = new Set();

  for (const path of [
    "/",
    "/about/",
    "/privacy/",
    "/terms/",
    "/feedback/",
  ]) {
    await page.goto(path);

    const title = await page.title();
    expect(title).toContain("Paper to Audio");
    expect(titles.has(title)).toBe(false);
    titles.add(title);

    const description = await page
      .locator('meta[name="description"]')
      .getAttribute("content");
    expect(description?.trim()).toBeTruthy();
    expect(descriptions.has(description)).toBe(false);
    descriptions.add(description);

    await expect(page.locator("h1")).toHaveCount(1);
  }

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Turn a paper into an audiobook",
    }),
  ).toBeVisible();

  const title = await page.title();
  expect(title).toContain("Paper to Audio");
  expect(titles.has(title)).toBe(false);
  titles.add(title);

  const description = await page
    .locator('meta[name="description"]')
    .getAttribute("content");
  expect(description?.trim()).toBeTruthy();
  expect(descriptions.has(description)).toBe(false);
  descriptions.add(description);

  await expect(page.locator("h1")).toHaveCount(1);
});

test("the landing page fits a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: /Turn scientific papers into chaptered audiobooks/i,
    }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the converter boots straight into the upload step", async ({ page }) => {
  // v2 boots without any server round trip: no capabilities, no voices.
  await page.goto("/app/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Turn a paper into an audiobook",
    }),
  ).toBeVisible();
  await expect(page.getByText(/up to 256 MB, 400 pages/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Extract text" })).toBeDisabled();
  await expect(
    page.getByText("Human verification is not configured in this environment."),
  ).toBeVisible();
});

test("the app has no serious automated accessibility violations", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Turn a paper into an audiobook",
    }),
  ).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );

  expect(serious).toEqual([]);
});

test("rejects a non-PDF before uploading", async ({ page }) => {
  await installMockApi(page, fullScenario());
  await page.goto("/app/");

  await page.locator("#pdf-input").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a pdf"),
  });

  await expect(page.getByRole("alert")).toContainText(
    "That file does not look like a PDF",
  );
  await expect(page.getByRole("button", { name: "Extract text" })).toBeDisabled();
});

test("the layout fits a phone viewport", async ({ page }) => {
  await installMockApi(page, fullScenario());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Turn a paper into an audiobook",
    }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});


test("the 404 page renders and links back home", async ({ page }) => {
  await page.goto("/404.html");
  await expect(
    page.getByRole("heading", { level: 1, name: "This page does not exist." }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the converter" })).toHaveAttribute(
    "href",
    "/app/",
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
});
