import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * Club player profiles (docs/product/club-profiles.md) in demo mode
 * (`@duna/core/demo/club-profiles`): the demo player has a page at the demo
 * club, waiting for a yes, and one from a club they left. Demo answers are
 * shown and not saved.
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();
const member = "10000000-0000-4000-8000-000000000201";

async function signIn(page: Page, persona: string, url: string) {
  await page
    .context()
    .addCookies([{ name: "duna-demo-persona", value: persona, url }]);
}

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
}

test("a player finds the club's page, fills it in and decides about the website", async ({
  page,
}) => {
  await signIn(page, "player", webBaseUrl);
  await page.goto("/app/profile");
  const list = page.getByRole("list", { name: "Club profiles" });
  await expect(list.getByRole("link")).toHaveCount(2);
  await expect(
    list.getByRole("link", { name: /Harbor Volleyball.*Past club/ }),
  ).toBeVisible();
  await list.getByRole("link", { name: /Waiting for a yes/ }).click();

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "What they want to show" }),
  ).toBeVisible();
  // What the club keeps for its staff is never here.
  await expect(page.getByText("Coach’s focus this season")).toHaveCount(0);

  await page.getByLabel(/Walk-out song/).fill("Island in the Sun");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Saved. The club can see it").first(),
  ).toBeVisible();

  await page.getByRole("button", { name: "Yes, show it" }).click();
  await page
    .getByRole("alertdialog")
    .or(page.getByRole("dialog"))
    .getByRole("button", { name: "Yes, show it" })
    .click();
  await expect(
    page.getByRole("heading", { name: "On the website now" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Take it down" }),
  ).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible(page);
});

test("a past club's page can be read and not changed", async ({ page }) => {
  await signIn(page, "player", webBaseUrl);
  await page.goto("/app/profile");
  await page.getByRole("link", { name: /Harbor Volleyball/ }).click();
  await expect(page.getByText("You left this club")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
});

test("a manager fills in the page, asks the family and shapes the fields", async ({
  page,
}) => {
  await signIn(page, "club-owner", hqBaseUrl);
  await page.goto(hq(`/people/${member}/club-profile`));
  const ask = page.getByRole("button", { name: /^Ask (again|the|to)/ });
  await page
    .getByLabel(/Introduction(?! film)/)
    .fill("Calm in the big points.");
  // The family is asked about what is saved, never about a draft.
  await expect(ask).toBeDisabled();
  await page.getByRole("button", { name: "Save the page" }).click();
  await expect(page.getByText("Club profile saved").first()).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible(page);

  await page.goto(hq("/people/fields"));
  await expect(page.getByText("Standing reach").first()).toBeVisible();
  await page.getByRole("button", { name: "Add a field" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expectNoSideScroll(page);
  await expectAccessible(page);
});

test("a coach without that player's team doesn't get the club's field settings", async ({
  page,
}) => {
  await signIn(page, "coach", hqBaseUrl);
  await page.goto(hq("/people/fields"));
  await expect(page.getByRole("button", { name: "Add a field" })).toHaveCount(
    0,
  );
});
