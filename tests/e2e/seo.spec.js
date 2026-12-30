import { expect, test } from "@playwright/test";

const SITE = "https://paper2audio.dev";
const OG_IMAGE_URL = `${SITE}/assets/img/og-image.png`;
const OG_IMAGE_ALT =
  "Paper to Audio — turn scientific papers into chaptered audiobooks";
const PUBLIC_PAGES = [
  ["/", `${SITE}/`],
  ["/pricing/", `${SITE}/pricing/`],
  ["/about/", `${SITE}/about/`],
  ["/privacy/", `${SITE}/privacy/`],
  ["/terms/", `${SITE}/terms/`],
];

test("the sitemap lists the indexable public pages", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/xml");

  const xml = await response.text();
  expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  expect(xml.match(/<loc>/g) ?? []).toHaveLength(5);

  for (const path of ["/", "/pricing/", "/about/", "/privacy/", "/terms/"]) {
    expect(xml).toContain(`<loc>${SITE}${path}</loc>`);
  }

  expect(xml).not.toContain("/app/");
  expect(xml).not.toContain("/feedback/");
});

test("robots.txt points search engines to the sitemap", async ({
  request,
}) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);

  const text = await response.text();
  expect(text).toContain("Disallow: /app/");
  expect(text).toContain("Disallow: /feedback");
  expect(text).toContain("Sitemap: https://paper2audio.dev/sitemap.xml");
});

test("every public page declares its canonical URL", async ({ page }) => {
  for (const [path, canonical] of PUBLIC_PAGES) {
    await page.goto(path);
    const links = page.locator('link[rel="canonical"]');
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAttribute("href", canonical);
  }
});

test("every public page has complete Open Graph and Twitter metadata", async ({
  page,
}) => {
  for (const [path, canonical] of PUBLIC_PAGES) {
    await page.goto(path);
    const title = await page.title();
    const description = await page
      .locator('meta[name="description"]')
      .getAttribute("content");

    const og = [
      ["og:type", "website"],
      ["og:site_name", "Paper to Audio"],
      ["og:title", title],
      ["og:description", description],
      ["og:url", canonical],
      ["og:image", OG_IMAGE_URL],
      ["og:image:type", "image/png"],
      ["og:image:width", "1200"],
      ["og:image:height", "630"],
      ["og:image:alt", OG_IMAGE_ALT],
    ];

    for (const [property, content] of og) {
      await expect(page.locator(`meta[property="${property}"]`)).toHaveAttribute(
        "content",
        /** @type {string} */ (content),
      );
    }

    const twitter = [
      ["twitter:card", "summary_large_image"],
      ["twitter:title", title],
      ["twitter:description", description],
      ["twitter:image", OG_IMAGE_URL],
      ["twitter:image:alt", OG_IMAGE_ALT],
    ];

    for (const [name, content] of twitter) {
      await expect(page.locator(`meta[name="${name}"]`)).toHaveAttribute(
        "content",
        /** @type {string} */ (content),
      );
    }
  }
});

test("the Open Graph image is a 1200x630 PNG", async ({ request }) => {
  const response = await request.get("/assets/img/og-image.png");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");

  const body = await response.body();
  expect(body.subarray(1, 4).toString("ascii")).toBe("PNG");
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});

test("the landing page exposes WebApplication and visible FAQ structured data", async ({
  page,
}) => {
  await page.goto("/");

  const raw = await page
    .locator('script[type="application/ld+json"]')
    .textContent();
  expect(raw).toBeTruthy();
  const data = JSON.parse(/** @type {string} */ (raw));
  expect(data["@context"]).toBe("https://schema.org");

  const graph = data["@graph"];
  expect(Array.isArray(graph)).toBe(true);

  const app = graph.find((entry) => entry["@type"] === "WebApplication");
  expect(app).toMatchObject({
    name: "Paper to Audio",
    url: "https://paper2audio.dev/",
    applicationCategory: "EducationalApplication",
    operatingSystem: "Web",
  });
  expect(app.description).toBeTruthy();

  const faq = graph.find((entry) => entry["@type"] === "FAQPage");
  expect(faq).toBeTruthy();
  expect(Array.isArray(faq.mainEntity)).toBe(true);

  const faqItems = page.locator(".faq-item");
  await expect(faqItems).toHaveCount(faq.mainEntity.length);

  for (let index = 0; index < faq.mainEntity.length; index += 1) {
    const question = faq.mainEntity[index];
    expect(question["@type"]).toBe("Question");
    expect(question.acceptedAnswer["@type"]).toBe("Answer");

    const item = faqItems.nth(index);
    const visibleQuestion = (
      await item.locator("summary").textContent()
    )?.trim();
    const visibleAnswer = (await item.locator(".faq-answer").textContent())
      ?.replace(/\s+/g, " ")
      .trim();

    expect(question.name).toBe(visibleQuestion);
    expect(question.acceptedAnswer.text).toBe(visibleAnswer);
  }
});
