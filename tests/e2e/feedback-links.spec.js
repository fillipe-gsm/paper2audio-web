import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

const PDF = Buffer.from("%PDF-1.4\n% feedback link fixture\n%%EOF\n");

/**
 * @param {import("@playwright/test").Page} page
 */
async function extract(page) {
  await page.goto("/app/");
  await page.locator("#pdf-input").setInputFiles({
    name: "paper.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await page.getByRole("button", { name: "Extract text" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Review your paper" }),
  ).toBeVisible();
}

test("the extraction link opens a prefilled extraction report", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
  await extract(page);

  const link = page.getByRole("link", {
    name: "Something wrong with the extraction?",
  });
  await expect(link).toHaveAttribute(
    "href",
    "/feedback/#stage=extraction&document_id=deep-learning-for-tiny-datasets",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noreferrer");

  const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(popup).toHaveURL(
    /\/feedback\/#stage=extraction&document_id=deep-learning-for-tiny-datasets$/,
  );
  await expect(popup.getByRole("radio", { name: /^Extraction/ })).toBeChecked();
  await expect(popup.locator("#feedback-context")).toContainText(
    "deep-learning-for-tiny-datasets",
  );
  await popup.close();
});
