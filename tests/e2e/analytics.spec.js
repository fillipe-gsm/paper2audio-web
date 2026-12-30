import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("every page includes the analytics loader and stays disabled without a website id", async ({
  page,
}) => {
  const analyticsRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/analytics/")) {
      analyticsRequests.push(request.url());
    }
  });

  for (const path of [
    "/",
    "/about/",
    "/pricing/",
    "/feedback/",
    "/privacy/",
    "/terms/",
  ]) {
    await page.goto(path);
    const loader = page.locator("script[data-analytics-loader]");
    await expect(loader).toHaveCount(1);
    await expect(loader).toHaveAttribute(
      "data-website-id",
      "__UMAMI_WEBSITE_ID__",
    );
  }

  await page.goto("/");
  await expect(page.locator('audio[data-analytics-demo="true"]')).toHaveCount(1);

  await installMockApi(page, fullScenario());
  await page.goto("/app/");
  await expect(page.locator("script[data-analytics-loader]")).toHaveCount(1);

  expect(analyticsRequests).toEqual([]);
});
