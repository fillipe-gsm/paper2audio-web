import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

const PAGES = ["/", "/about/", "/feedback/", "/privacy/", "/terms/"];

test("no page carries the public-beta framing anymore", async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator(".beta-badge")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(/public beta/i);
  }

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(page.locator(".beta-badge")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/public beta/i);
});

test("the landing hero says free forever and links the expectations section", async ({
  page,
}) => {
  await page.goto("/");

  const note = page.locator(".landing-expect-note");
  await expect(note).toContainText("Free forever.");
  await expect(
    note.getByRole("link", { name: "What to expect." }),
  ).toHaveAttribute("href", "#expect");
});

test("the landing page lists what to know and the real limitations", async ({
  page,
}) => {
  await page.goto("/");

  const section = page.locator("#expect");
  await expect(
    section.getByRole("heading", { level: 2, name: "What to expect." }),
  ).toBeVisible();
  await expect(section).toContainText(
    "The converter is free and works without an account",
  );
  await expect(section).toContainText(
    "Your documents and audio are stored in this browser",
  );
  await expect(section).toContainText("PDFs are capped at 256 MB and 400 pages");
  await expect(section).toContainText(
    "Extraction runs on a small free-tier server; the conversion itself runs in your browser",
  );
  await expect(section).toContainText(
    "Scanned image-only PDFs are not supported yet",
  );
  await expect(section).not.toContainText(/queue|budget|credits/i);
  await expect(section).not.toContainText("7 days");
});

test("the footers carry the free line and feedback links", async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    await expect(footer).toContainText("Paper to Audio · free to use");
    await expect(
      footer.getByRole("link", { name: "Feedback" }),
    ).toHaveAttribute("href", "/feedback/");
  }

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  const appFooter = page.getByRole("contentinfo");
  await expect(appFooter).toContainText("Free to use");
  await expect(appFooter).toContainText("audio stays in your browser");
  await expect(
    appFooter.getByRole("link", { name: "Feedback" }),
  ).toHaveAttribute("href", "/feedback/");
});
