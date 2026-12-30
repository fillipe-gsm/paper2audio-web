import { expect, test } from "@playwright/test";

import { fullScenario, installMockApi } from "../support/mock-api.js";

test("the presentation pages link to the backend sign-in page", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/");
  const accountFaq = page.locator(".faq-item", {
    hasText: "Do I need an account?",
  });
  await accountFaq.locator("summary").click();
  await expect(
    accountFaq.getByRole("link", { name: /sign in/i }),
  ).toHaveAttribute("href", "/login?next=/");

  await page.goto("/pricing/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/pricing/");
  await expect(
    page.getByRole("link", { name: "Signing in" }),
  ).toHaveAttribute("href", "/login?next=/pricing/");

  await page.goto("/feedback/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/feedback/");

  await page.goto("/privacy/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/privacy/");

  await page.goto("/terms/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/terms/");

  await page.goto("/about/");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/about/");
});

test("a signed-in static page shows account and sign-out links", async ({
  page,
}) => {
  await page.route("**/v1/account", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        anonymous: false,
        email: "reader@example.com",
      }),
    });
  });
  let loggedOut = false;
  await page.route("**/auth/logout", async (route) => {
    loggedOut = route.request().method() === "POST";
    await route.fulfill({ status: 204, body: "" });
  });

  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link", { name: "Account" })).toHaveAttribute(
    "href",
    "/login?next=/",
  );
  await expect(nav.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  const signOut = nav.getByRole("button", { name: "Sign out" });
  await expect(signOut).toBeVisible();

  await signOut.click();
  await expect.poll(() => loggedOut).toBe(true);
});

test("an anonymous app user sees sign-in links and anonymous state", async ({
  page,
}) => {
  await installMockApi(page, fullScenario());
  await page.goto("/app/");

  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", {
      name: "Sign in",
    }),
  ).toHaveAttribute("href", "/login?next=/app/");
  await expect(
    page.locator(".account-card__auth").getByRole("link", { name: "Sign in" }),
  ).toHaveAttribute("href", "/login?next=/app/");
  await expect(page.locator(".account-card .card-head .chip")).toHaveText(
    "Anonymous",
  );
  await expect(
    page.getByRole("button", { name: "Sign out" }),
  ).toHaveCount(0);
});

test("a signed-in app user sees account and sign-out controls", async ({
  page,
}) => {
  const scenario = fullScenario();
  scenario.account = {
    ...scenario.account,
    anonymous: false,
    email: "reader@example.com",
    free_credits_remaining: 2,
    available_credits: 2,
    credits_per_day: 2,
  };
  await installMockApi(page, scenario);
  await page.goto("/app/");

  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link", { name: "Account" })).toHaveAttribute(
    "href",
    "/login?next=/app/",
  );
  await expect(
    nav.getByRole("button", { name: "Sign out" }),
  ).toBeVisible();
  await expect(
    page
      .locator(".account-card__auth")
      .getByRole("link", { name: "Manage account" }),
  ).toHaveAttribute("href", "/login?next=/app/");
  await expect(
    page
      .locator(".account-card__auth")
      .getByRole("button", { name: "Sign out" }),
  ).toBeVisible();
  await expect(page.locator(".account-card .card-head .chip")).toHaveText(
    "Signed in",
  );
  await expect(page.locator(".account-card__auth")).toContainText(
    "Signed in as reader@example.com.",
  );
});
