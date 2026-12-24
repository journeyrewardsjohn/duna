import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * The one-time screen for the owner of a club that hasn't agreed to the
 * current HQ Terms. Demo clubs never have to agree, so a cookie asks for it
 * (`apps/hq/components/terms`).
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

const heading = (page: Page) =>
  page.getByRole("heading", { name: "Please agree to our new club terms" });

async function openAs(page: Page, persona: string, path: string) {
  await page.context().addCookies([
    { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    { name: "duna-demo-club-terms", value: "ask", url: hqBaseUrl },
  ]);
  await page.goto(hq(path));
}

test("an owner agrees once and their page opens", async ({ page }) => {
  await openAs(page, "club-owner", "/");
  await expect(heading(page)).toBeVisible();
  for (const [name, path] of [
    [/^Duna HQ Terms/, "/hq-terms"],
    [/^Duna Pay Terms/, "/duna-pay"],
  ] as const) {
    await expect(page.getByRole("link", { name })).toHaveAttribute(
      "href",
      new RegExp(`${path}$`),
    );
  }
  await expectAccessible(page);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  );
  expect(overflow).toBe(false);

  const agree = page.getByRole("button", { name: "Agree for the club" });
  expect((await agree.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await agree.click();
  await expect(heading(page)).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
});

test("events stay open without agreeing", async ({ page }) => {
  await openAs(page, "club-owner", "/events");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(heading(page)).toBeHidden();
});

test("a coach is never asked", async ({ page }) => {
  await openAs(page, "coach", "/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(heading(page)).toBeHidden();
});
