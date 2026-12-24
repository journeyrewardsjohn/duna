import { expect, test } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * A player's recruiting page (docs/product/recruiting.md) in demo mode: Mara
 * Lewis has a page up, four colleges on the list and five interested, of
 * which only two may be named yet.
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;

test("a player adds a college, orders the list and sees who may be named", async ({
  page,
}) => {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: "player", url: webBaseUrl },
    ]);
  await page.goto("/app/recruiting");
  await expect(
    page.getByRole("heading", { level: 1, name: "Recruiting" }),
  ).toBeVisible();
  await expect(page.getByText("3 more colleges are interested")).toBeVisible();
  await expectAccessible(page);

  const list = page
    .getByRole("region", { name: "Colleges you want" })
    .getByRole("listitem");
  await expect(list).toHaveCount(4);

  await page
    .getByRole("searchbox", { name: "Add a college" })
    .or(page.getByRole("textbox", { name: "Add a college" }))
    .or(page.getByRole("combobox", { name: "Add a college" }))
    .first()
    .fill("Pepperdine");
  await page
    .getByRole("button", { name: /Pepperdine University/ })
    .first()
    .click();
  await expect(page.getByText("Pepperdine University added")).toBeAttached();
  await page
    .getByRole("button", { name: "Move Pepperdine University up" })
    .click();
  await expect(
    page.getByText("Pepperdine University is number 4"),
  ).toBeAttached();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
});

test("a player pauses the page after confirming", async ({ page }) => {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: "player", url: webBaseUrl },
    ]);
  await page.goto("/app/recruiting");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Pause it" }).click();
  await expect(
    page.getByRole("button", { name: "Show it to colleges" }),
  ).toBeVisible();
});
