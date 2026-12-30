import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("the Public beta marker is visible on every page", async ({ page }) => {
  for (const path of ["/", "/about/", "/feedback/"]) {
    await page.goto(path);
    await expect(page.locator(".beta-badge")).toBeVisible();
    await expect(page.locator(".beta-badge")).toHaveText("Public beta");
  }

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(page.locator(".beta-badge")).toBeVisible();
  await expect(page.locator(".beta-badge")).toHaveText("Public beta");
});

test("the landing hero explains the beta and links the beta section", async ({
  page,
}) => {
  await page.goto("/");

  const note = page.locator(".landing-beta-note");
  await expect(note).toContainText("Public beta:");
  await expect(note).toContainText("free while we tune quality");
  await expect(
    note.getByRole("link", { name: "What to expect during the beta." }),
  ).toHaveAttribute("href", "#beta");
});

test("the landing page lists beta allowances and limitations", async ({
  page,
}) => {
  await page.goto("/");

  const section = page.locator("#beta");
  await expect(
    section.getByRole("heading", {
      level: 2,
      name: "What to expect during the beta.",
    }),
  ).toBeVisible();
  await expect(section).toContainText(
    "The converter is free and works without an account",
  );
  await expect(section).toContainText(
    "Your documents and audio are stored in this browser",
  );
  await expect(section).toContainText("PDFs are capped at 50 MB and 60 pages");
  await expect(section).toContainText(
    "Conversions run on a small free-tier server",
  );
  await expect(section).toContainText(
    "Scanned image-only PDFs are not supported yet",
  );
  await expect(section).toContainText(
    "you cannot skip ahead to the conclusion",
  );
  await expect(section).toContainText(
    "Uploads and finished audio are kept for 7 days",
  );
  await expect(page.getByText(/20 credits|200 minutes/i)).toHaveCount(0);
});

test("the footers carry the beta line and feedback links", async ({
  page,
}) => {
  for (const path of ["/", "/about/", "/feedback/"]) {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    await expect(footer).toContainText("Public beta");
    await expect(footer).toContainText("free to use");
    await expect(footer).not.toContainText("packs");
    await expect(
      footer.getByRole("link", { name: "Feedback" }),
    ).toHaveAttribute("href", "/feedback/");
  }

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  const appFooter = page.getByRole("contentinfo");
  await expect(appFooter).toContainText("Public beta");
  await expect(appFooter).toContainText("free to use");
  await expect(appFooter).not.toContainText("packs");
  await expect(
    appFooter.getByRole("link", { name: "Feedback" }),
  ).toHaveAttribute("href", "/feedback/");
});

test("the beta marker fits a phone viewport on the landing and app pages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".beta-badge")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(page.locator(".beta-badge")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
});

test("the site does not promise free forever", async ({ page }) => {
  for (const path of ["/", "/about/", "/feedback/"]) {
    await page.goto(path);
    await expect(page.getByText(/free forever/i)).toHaveCount(0);
  }
});
