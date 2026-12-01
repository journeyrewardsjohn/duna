import { expect, test } from "@playwright/test";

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
