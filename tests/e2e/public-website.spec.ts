import { expect, test } from "@playwright/test";

test("quiet public navigation preserves menus, keyboard access and dark mode", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("duna-theme", "light"));
  await page.setViewportSize({ width: 1440, height: 900 });
  // A page still on the legacy header (home, rankings and /avp are in app/(next)).
  await page.goto("/checkout/sunset-open-qualifier");
  const play = page.locator('.site-experience-menu[data-experience="play"]');
  await play.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(play).toHaveAttribute("open", "");
  await expect(play.getByRole("link", { name: /Overview/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(play).not.toHaveAttribute("open", "");
  await expect(play.locator("summary")).toBeFocused();
  await expect(page.getByRole("link", { name: "Open Duna HQ" })).toBeVisible();
  await expect(
    page
      .locator(".site-header")
      .getByRole("link", { name: "Open Duna Player" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Color theme: Light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".site-header")).toHaveCSS(
    "background-color",
    "rgb(14, 26, 34)",
  );
  await expect(page.locator(".site-header")).toHaveCSS(
    "color",
    "rgb(244, 242, 236)",
  );
});

test("club feature pages lead with the feature's name and fit every width", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [feature, name] of [
    ["venues", "Venues"],
    ["events", "Events"],
    ["products/plans", "Plans + memberships"],
    ["people", "People"],
    ["messaging", "Messaging"],
    ["coach-video", "Coach video"],
  ] as const) {
    await page.goto(`/run-your-club/features/${feature}`);
    await expect(
      page.getByRole("heading", { level: 1, name, exact: true }),
    ).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    for (const width of [390, 820, 973, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(async () => {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${feature} at ${width}px`).toBeLessThanOrEqual(2);
      }).toPass({ timeout: 5000 });
    }
  }
});
