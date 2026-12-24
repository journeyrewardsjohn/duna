import { expect, test } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * A club's invitation from the page to HQ (docs/product/team.md, "Joining by
 * invitation"), on the sample invitations a server without a database has.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const staff = "/join/team/demo-staff-invitation-0000000000000000";
const accepted = "/join/team/demo-staff-invitation-claimed-00000000";
const player = "/join/organization/demo-player-invitation-000000000000000";
const club = "South Bay Volleyball Club";

for (const [name, path] of [
  ["team", staff],
  ["player", player],
] as const) {
  test(`the ${name} invitation is the club's own page`, async ({ page }) => {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: `Join ${club}` }),
    ).toBeVisible();
    await expect(page.getByText(/Riley Santos invited you/)).toBeVisible();
    // One clear action, on the first screen without scrolling.
    await expect(
      page.getByRole("button", { name: "Accept invitation" }),
    ).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expectAccessible(page);
  });
}

test("an accepted team invitation leads into that club's HQ", async ({
  page,
}) => {
  await page.goto(accepted);
  await expect(
    page.getByRole("link", { name: "Open Duna HQ" }),
  ).toHaveAttribute("href", /\/welcome\/open\?organization=10000000-/);
});

test("the HQ tour runs from the keyboard and ends", async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Sets its own widths.");
  await context.addCookies([
    { name: "duna-demo-persona", value: "club-owner", url: hqBaseUrl },
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(hqBaseUrl);
  await page.getByRole("button", { name: /Account/ }).click();
  await page.getByRole("button", { name: "Take the tour" }).click();
  await expect(
    page.getByRole("dialog", { name: `Welcome to ${club}` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show me around" }).press("Enter");
  const stop = page.getByRole("dialog", { name: "Start on Today" });
  await expect(stop).toBeInViewport({ ratio: 1 });
  await expect(stop.getByRole("heading")).toBeFocused();

  await page.setViewportSize({ width: 375, height: 812 });
  await stop.getByRole("button", { name: "Next" }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Events" })).toBeInViewport({
    ratio: 1,
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
