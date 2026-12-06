import { expect, test, type Page } from "@playwright/test";

/**
 * A big moment takes the screen on the Player web app's Home
 * (docs/product/moments.md), in demo mode. The demo's newest moment is a
 * check-in (a puff, a small note); the next is a division won (a bloom), so
 * a device that has already shown the check-in gets the full-screen moment.
 * It shows once, Escape or a press outside the actions puts it away, focus
 * stays inside while it is open, and reduced motion gets everything at once
 * with nothing moving.
 */
const CHECKED_IN = "checked-in:d0260000-0000-4000-8000-000000000040";
const SHOWN = "duna.moments.shown";

/** This device has already shown the check-in note. */
async function afterTheNote(page: Page) {
  await page.addInitScript(
    ([key, shown]) => {
      if (!window.localStorage.getItem(key!)) {
        window.localStorage.setItem(key!, JSON.stringify([shown]));
      }
    },
    [SHOWN, CHECKED_IN],
  );
}

const moment = (page: Page) =>
  page.getByRole("dialog", { name: /Mixed Open, 1st place/ });

test("a win takes the screen once, and Escape skips it", async ({ page }) => {
  await afterTheNote(page);
  await page.goto("/app");
  const screen = moment(page);
  await expect(screen).toBeVisible();
  await expect(screen).toHaveAttribute("aria-modal", "true");
  await expect(screen).toHaveAttribute("data-moment-size", "bloom");
  await expect(screen).toHaveAttribute("data-ground", "golden");
  // It covers the viewport.
  const box = await screen.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box?.width).toBe(viewport.width);
  expect(box?.height).toBe(viewport.height);
  // The medal, the headline, and Share leading.
  await expect(
    screen.getByRole("heading", { name: "You won Mixed Open" }),
  ).toBeVisible();
  await expect(screen.locator('.td-medal[data-medal="gold"]')).toBeVisible();
  const share = screen.getByRole("button", { name: "Share" });
  await expect(share).toBeFocused();

  // Focus stays inside while it is open.
  for (let press = 0; press < 6; press += 1) {
    await page.keyboard.press("Tab");
    expect(
      await screen.evaluate((node) => node.contains(document.activeElement)),
    ).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(
    await screen.evaluate((node) => node.contains(document.activeElement)),
  ).toBe(true);

  await page.keyboard.press("Escape");
  await expect(screen).toHaveCount(0);
  // The page underneath is the person's again.
  await expect(
    page.getByRole("heading", { level: 1, name: /Mara/ }),
  ).toBeVisible();

  // Once only: it is not there on the next load.
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: /Mara/ }),
  ).toBeVisible();
  await expect(moment(page)).toHaveCount(0);
});

test("a press outside the actions skips it; a press on Share does not", async ({
  page,
}) => {
  await afterTheNote(page);
  await page.goto("/app");
  const screen = moment(page);
  await expect(screen).toBeVisible();
  await screen.getByRole("button", { name: "Share" }).click();
  const sheet = page.getByRole("dialog", { name: "Share" });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole("img", { name: /Mara Lewis \/ Theo Park won/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  // Closing the sheet leaves the moment where it was.
  await expect(screen).toBeVisible();
  await screen.getByRole("heading", { name: "You won Mixed Open" }).click();
  await expect(screen).toHaveCount(0);
});

test("reduced motion shows everything at once, with nothing moving", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await afterTheNote(page);
  await page.goto("/app");
  const screen = moment(page);
  await expect(screen).toBeVisible();
  await expect(screen.getByRole("button", { name: "Share" })).toBeVisible();
  await expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
  const moving = await screen.evaluate((node) =>
    [node, ...node.querySelectorAll("*")]
      .map((element) => getComputedStyle(element).animationName)
      .filter((name) => name && name !== "none"),
  );
  expect(moving).toEqual([]);
  // The cloud is one still frame.
  await expect(screen.locator("canvas.td-powder--still")).toHaveCount(1);
});

test("a puff stays a small note, and a page in the middle of a task is left alone", async ({
  page,
}) => {
  await page.goto("/app");
  // The check-in: a note in the corner, not a dialog.
  await expect(page.getByRole("status", { name: /checked in/i })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/app/plans");
  await expect(page.locator(".td-moment, .td-moment-screen")).toHaveCount(0);
});
