import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * The one-time screen for a player whose account hasn't agreed to the current
 * terms. Demo people never have to agree, so a demo cookie asks for it
 * (`components/player/terms`).
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;

const heading = (page: Page) =>
  page.getByRole("heading", { name: "Please agree to our new terms" });

test.beforeEach(async ({ page }) => {
  await page
    .context()
    .addCookies([{ name: "duna-demo-terms", value: "ask", url: webBaseUrl }]);
});

test("a player agrees once and their page opens", async ({ page }) => {
  await page.goto("/app/play");
  await expect(heading(page)).toBeVisible();
  await expect(
    page.getByRole("link", { name: /^Terms of Service/ }),
  ).toHaveAttribute("href", "/terms");
  await expect(
    page.getByRole("link", { name: /^Privacy Policy/ }),
  ).toHaveAttribute("href", "/privacy");
  await expectAccessible(page);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  );
  expect(overflow).toBe(false);

  const agree = page.getByRole("button", { name: "Agree and continue" });
  expect((await agree.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await agree.click();
  await expect(heading(page)).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(heading(page)).toBeHidden();
});

test("Settings stays open without agreeing", async ({ page }) => {
  await page.goto("/app");
  await expect(heading(page)).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Settings", exact: true })
    .click();
  await expect(page).toHaveURL(/\/app\/settings/, { timeout: 30_000 });
  await expect(heading(page)).toBeHidden();
});
