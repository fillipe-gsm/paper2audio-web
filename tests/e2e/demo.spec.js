import { expect, test } from "@playwright/test";

test("the landing page offers a no-signup audio sample", async ({
  page,
  browserName,
}) => {
  /** @type {string[]} */
  const audioRequests = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/assets/audio/")) {
      audioRequests.push(request.url());
    }
  });

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await expect(
    page.getByRole("heading", { level: 2, name: "Hear it for yourself." }),
  ).toBeVisible();

  const audio = page.locator("audio.demo-audio");
  await expect(audio).toHaveCount(1);
  await expect(audio).toHaveAttribute(
    "src",
    "/assets/audio/micro-paper-demo.m4a",
  );
  await expect(audio).toHaveAttribute("preload", "none");
  expect(await audio.evaluate((element) => element.controls)).toBe(true);
  await expect(audio).toHaveAccessibleName(
    "Play a one-minute sample of The Micro-Paper starting at section 1, read aloud",
  );

  // preload="none" means the audio waits for play in Chromium and Firefox.
  // WebKit may still probe media metadata despite preload="none".
  if (browserName !== "webkit") {
    expect(audioRequests).toEqual([]);
  }

  const demo = page.locator("#demo");
  await expect(demo).toContainText(
    "conversion time varies with paper length, layout, and queue",
  );
  await expect(demo).toContainText("one-minute excerpt");
  await expect(demo).toContainText("CC BY 4.0");
  await expect(demo).toContainText("Frank Elavsky");

  const fullM4b = demo.locator('a[href="/assets/audio/micro-paper.m4b"]');
  await expect(fullM4b).toHaveAttribute("download", "");
  await expect(fullM4b).toContainText("4.5 MB");

  const pdf = demo.locator('a[href="/assets/docs/micro-paper.pdf"]');
  await expect(pdf).toHaveAttribute("download", "");
  await expect(pdf).toContainText("3 pages");

  const arxiv = demo
    .locator('a[href="https://arxiv.org/abs/2302.12854"]')
    .first();
  await expect(arxiv).toHaveAttribute("target", "_blank");
  await expect(arxiv).toHaveAttribute("rel", "noreferrer");
});

test("the sample is linked from the header, hero, and FAQ", async ({ page }) => {
  await page.goto("/");

  await expect(
    page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Sample" }),
  ).toHaveAttribute("href", "#demo");
  await expect(
    page.getByRole("link", { name: "Hear a sample" }),
  ).toHaveAttribute("href", "#demo");

  const faq = page.locator(".faq-item", {
    hasText: "Can I hear a sample before uploading?",
  });
  await faq.locator("summary").click();
  await expect(
    faq.getByRole("link", { name: "Play the micro-paper sample" }),
  ).toHaveAttribute("href", "#demo");
});

test("the demo assets are served with the right types and sizes", async ({
  request,
}) => {
  const clip = await request.get("/assets/audio/micro-paper-demo.m4a");
  expect(clip.status()).toBe(200);
  expect(clip.headers()["content-type"]).toBe("audio/mp4");
  const clipBody = await clip.body();
  expect(clipBody.subarray(4, 8).toString("ascii")).toBe("ftyp");
  expect(clipBody.length).toBeLessThan(700_000);

  const full = await request.get("/assets/audio/micro-paper.m4b");
  expect(full.status()).toBe(200);
  expect(full.headers()["content-type"]).toBe("audio/mp4");
  const fullBody = await full.body();
  expect(fullBody.subarray(4, 8).toString("ascii")).toBe("ftyp");
  expect(fullBody.length).toBeLessThan(6_000_000);

  const pdf = await request.get("/assets/docs/micro-paper.pdf");
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  const pdfBody = await pdf.body();
  expect(pdfBody.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  expect(pdfBody.length).toBeLessThan(500_000);
});
