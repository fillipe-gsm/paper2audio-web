import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the about page explains who runs the service and how to get in touch", async ({
  page,
}) => {
  await page.goto("/about/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "A small tool for keeping up with papers.",
    }),
  ).toBeVisible();

  const main = page.locator("main");
  await expect(main).toContainText("Fillipe Goulart");
  await expect(main).toContainText("built and run by Fillipe Goulart");
  await expect(main).toContainText("Since this is a public beta");
  await expect(main).not.toContainText("CPU queue");
  await expect(main).toContainText("Complex equations");
  await expect(main).toContainText("Extraction can miss things");
  await expect(main).toContainText("Scanned PDFs are not supported yet");
  await expect(main).toContainText("10 disposable credits a day");
  await expect(main).toContainText("7 days after upload");
  await expect(main).toContainText("Forget this device");

  await expect(
    main.getByRole("link", { name: "See the planned packs." }),
  ).toHaveAttribute("href", "/pricing/");
  await expect(
    main.getByRole("link", { name: "privacy policy" }),
  ).toHaveAttribute("href", "/privacy/");
  await expect(
    main.getByRole("link", { name: "feedback page" }),
  ).toHaveAttribute("href", "/feedback/");
  await expect(
    main.getByRole("link", { name: "paper2audio@atomicmail.io" }),
  ).toHaveAttribute("href", "mailto:paper2audio@atomicmail.io");
  await expect(
    main.getByRole("link", { name: "Email support" }),
  ).toHaveAttribute("href", "mailto:paper2audio@atomicmail.io");
  await expect(page.locator("#contact")).toBeVisible();
});

test("the about page has no serious automated accessibility violations", async ({
  page,
}) => {
  await page.goto("/about/");

  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );

  expect(serious).toEqual([]);
});

test("the about page fits a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/about/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "A small tool for keeping up with papers.",
    }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
