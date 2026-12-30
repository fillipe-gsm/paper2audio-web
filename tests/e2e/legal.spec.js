import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("the privacy page explains data, retention, and sign-in", async ({
  page,
}) => {
  await page.goto("/privacy/");

  await expect(
    page.getByRole("heading", { level: 1, name: "Privacy policy" }),
  ).toBeVisible();
  await expect(page.locator(".legal-updated")).toHaveText(
    "Last updated: December 22, 2026",
  );

  const content = page.locator(".legal-content");
  await expect(content).toContainText("We store your IP address");
  await expect(content).toContainText("email address and display name");
  await expect(content).toContainText("7 days after upload");
  await expect(content).toContainText("Feedback reports");
  await expect(content).toContainText("signed session cookie");
  await expect(content).toContainText("self-hosted, cookie-less Umami");
  await expect(content).toContainText("Do Not Track");
  await expect(content).toContainText("Forget this device");
  await expect(content).toContainText("Google API Services User Data Policy");
  await expect(
    content.getByRole("link", { name: "feedback page" }),
  ).toHaveAttribute("href", "/feedback/");
  await expect(
    content.getByRole("link", { name: /paper2audio@atomicmail\.io/ }).first(),
  ).toHaveAttribute("href", "mailto:paper2audio@atomicmail.io");
});

test("the terms page covers beta rules and acceptable use", async ({ page }) => {
  await page.goto("/terms/");

  await expect(
    page.getByRole("heading", { level: 1, name: "Terms of use" }),
  ).toBeVisible();
  await expect(page.locator(".legal-updated")).toHaveText(
    "Last updated: December 22, 2026",
  );

  const content = page.locator(".legal-content");
  await expect(content).toContainText("free public beta");
  await expect(content).toContainText("Paid credit packs are not available");
  await expect(content).toContainText("Acceptable use");
  await expect(content).toContainText("Do not use Paper to Audio");
  await expect(content).toContainText("7 days after upload");
  await expect(content).toContainText("as is");
  await expect(
    content.getByRole("link", { name: "paper2audio@atomicmail.io" }),
  ).toHaveAttribute("href", "mailto:paper2audio@atomicmail.io");
  await expect(
    content.getByRole("link", { name: "feedback page" }),
  ).toHaveAttribute("href", "/feedback/");
});

test("every footer links to about, contact, privacy, and terms", async ({ page }) => {
  for (const path of [
    "/",
    "/about/",
    "/pricing/",
    "/feedback/",
    "/privacy/",
    "/terms/",
  ]) {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    await expect(
      footer.getByRole("link", { name: "About" }),
    ).toHaveAttribute("href", "/about/");
    await expect(
      footer.getByRole("link", { name: "Contact" }),
    ).toHaveAttribute("href", "mailto:paper2audio@atomicmail.io");
    await expect(
      footer.getByRole("link", { name: "Privacy" }),
    ).toHaveAttribute("href", "/privacy/");
    await expect(
      footer.getByRole("link", { name: "Terms" }),
    ).toHaveAttribute("href", "/terms/");
  }

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  const appFooter = page.getByRole("contentinfo");
  await expect(
    appFooter.getByRole("link", { name: "About" }),
  ).toHaveAttribute("href", "/about/");
  await expect(
    appFooter.getByRole("link", { name: "Contact" }),
  ).toHaveAttribute("href", "mailto:paper2audio@atomicmail.io");
  await expect(
    appFooter.getByRole("link", { name: "Privacy" }),
  ).toHaveAttribute("href", "/privacy/");
  await expect(
    appFooter.getByRole("link", { name: "Terms" }),
  ).toHaveAttribute("href", "/terms/");
});

test("the legal pages have no serious automated accessibility violations", async ({
  page,
}) => {
  for (const path of ["/privacy/", "/terms/"]) {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    );
    expect(serious).toEqual([]);
  }
});

test("the legal pages fit a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const path of ["/privacy/", "/terms/"]) {
    await page.goto(path);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
});
