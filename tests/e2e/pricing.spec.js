import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("the pricing page shows the four beta packs and their values", async ({
  page,
}) => {
  await page.goto("/pricing/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Simple packs. No subscription.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Free while we tune quality." }),
  ).toBeVisible();

  const packs = [
    ["Starter", "$5", "12 credits", "2 hours of audio", "≈ 5 six-page papers", "$0.417 per credit"],
    ["Standard", "$12", "32 credits", "5.3 hours of audio", "≈ 14 six-page papers", "$0.375 per credit"],
    ["Pro", "$30", "85 credits", "14.2 hours of audio", "≈ 37 six-page papers", "$0.353 per credit"],
    ["Lab", "$80", "240 credits", "40 hours of audio", "≈ 104 six-page papers", "$0.333 per credit"],
  ];

  for (const [name, ...values] of packs) {
    const card = page
      .locator(".pack-card")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
    await expect(card.getByRole("heading", { name, exact: true })).toBeVisible();
    for (const value of values) {
      await expect(card).toContainText(value);
    }
  }

  const buttons = page.getByRole("button", { name: "Available after beta" });
  await expect(buttons).toHaveCount(4);
  expect(
    await buttons.evaluateAll((elements) =>
      elements.every((element) => /** @type {HTMLButtonElement} */ (element).disabled),
    ),
  ).toBe(true);
});

test("the beta allowance and credit rules are stated", async ({ page }) => {
  await page.goto("/pricing/");

  await expect(page.getByText("10 credits a day").first()).toBeVisible();
  await expect(page.getByText("up to 100 minutes").first()).toBeVisible();
  await expect(page.getByText("No account required.").first()).toBeVisible();
  await expect(page.getByText("10 PDFs a day", { exact: false })).toBeVisible();
  await expect(page.getByText("raises the limit to 20", { exact: false })).toBeVisible();
  await expect(page.getByText("60-page document", { exact: false })).toBeVisible();
  await expect(page.getByText("at least two weeks' notice", { exact: false }).first()).toBeVisible();
  await expect(
    page.getByText("Purchased credits never expire").first(),
  ).toBeVisible();
  await expect(
    page.getByText("reset at midnight UTC", { exact: false }).first(),
  ).toBeVisible();
  await expect(page.getByText("No subscription").first()).toBeVisible();
  await expect(
    page.getByText("A successful job charges the quoted credits", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("converted audio up to the cancellation point", {
      exact: false,
    }).first(),
  ).toBeVisible();
  await expect(page.getByText("For reference", { exact: false })).toBeVisible();
  await expect(page.getByText(/quality gate/i)).toHaveCount(0);
});

test("pricing is linked from the landing page, the pricing page, and the app", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Pricing",
    }),
  ).toHaveAttribute("href", "/pricing/");
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "Packs after beta" }),
  ).toHaveAttribute("href", "/pricing/");

  await page.goto("/pricing/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Pricing",
    }),
  ).toHaveAttribute("aria-current", "page");

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(
    page.getByRole("link", { name: "See credit packs" }),
  ).toHaveAttribute("href", "/pricing/");
});

test("the pricing page has no serious automated accessibility violations", async ({
  page,
}) => {
  await page.goto("/pricing/");

  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );

  expect(serious).toEqual([]);
});

test("the pricing page fits a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pricing/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Simple packs. No subscription.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Pricing",
    }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lab" })).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
