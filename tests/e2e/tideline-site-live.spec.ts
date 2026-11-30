import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * The Tideline 5 gallery sections (docs/design/tideline-5.md): the four
 * surfaces, glass, the floating layer and the live parts, in light, dark and
 * live, on desktop and on a phone. Like the other gallery specs it needs HQ
 * running with TIDELINE_GALLERY=1:
 *
 *   TIDELINE_GALLERY=1 pnpm exec playwright test tests/e2e/tideline-site-live.spec.ts
 *
 * Set TIDELINE_SHOTS_DIR to also write full-section screenshots there.
 */
const base =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

test.skip(
  process.env.TIDELINE_GALLERY !== "1",
  "Needs HQ running with TIDELINE_GALLERY=1",
);

const themes = ["light", "dark", "live"] as const;
const sections = ["site", "event-day"] as const;

async function open(page: Page, theme: (typeof themes)[number] = "light") {
  await page.goto(`${base}/tideline?theme=${theme}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Tideline gallery" }),
  ).toBeVisible();
  await waitForHydration(page);
}

for (const theme of themes) {
  for (const id of sections) {
    test(`${id} section, ${theme}: nothing overflows`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name === "personas",
        "Gallery checks run on the device projects",
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page, theme);
      const section = page.locator(`#${id}`);
      await section.scrollIntoViewIfNeeded();
      await expect(section).toBeVisible();

      // Nothing reaches past the viewport, except inside a region that scrolls
      // on purpose (the bracket tree, the demo frame).
      const past = await section.evaluate((root) => {
        const width = document.documentElement.clientWidth;
        return [...root.querySelectorAll<HTMLElement>("*")]
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            return rect.width > 0 && rect.right > width + 1;
          })
          .filter((node) => !node.closest(".td-bracket--tree"))
          .map((node) => node.className.toString());
      });
      expect(past).toEqual([]);

      // Every chip keeps its words inside its own box.
      const clipped = await section.evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>(".td-statuschip")]
          .filter((chip) => chip.scrollWidth > chip.clientWidth + 1)
          .map((chip) => chip.textContent),
      );
      expect(clipped).toEqual([]);

      const shots = process.env.TIDELINE_SHOTS_DIR;
      if (shots) {
        await section.screenshot({
          path: `${shots}/${id}-${theme}-${testInfo.project.name}.png`,
        });
      }
    });
  }
}

test.describe("Tideline 5, behaviour", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Runs once, on desktop");
    await open(page);
  });

  test("the four surfaces paint a mesh, and only the dark ones carry grain", async ({
    page,
  }) => {
    for (const variant of ["golden-hour", "night-court", "tide"]) {
      const surface = page.locator(`[data-swatch-surface="${variant}"]`);
      const paint = await surface.evaluate((node) => ({
        image: getComputedStyle(node).backgroundImage,
        grain: getComputedStyle(node, "::after").backgroundImage,
        color: getComputedStyle(node).color,
        radius: getComputedStyle(node).borderTopLeftRadius,
      }));
      expect(paint.image).toContain("radial-gradient");
      expect(paint.grain).toContain("feTurbulence");
      expect(paint.color).toBe("rgb(255, 255, 255)");
      expect(paint.radius).toBe("24px");
    }
    const first = page.locator('[data-swatch-surface="first-light"]');
    expect(
      await first.evaluate(
        (node) => getComputedStyle(node, "::after").backgroundImage,
      ),
    ).toBe("none");
  });

  test("glass blurs only on a surface; off one it is a solid fill", async ({
    page,
  }) => {
    const style = (name: string) =>
      page.locator(`[data-glass-example="${name}"]`).evaluate((node) => {
        const computed = getComputedStyle(node);
        return {
          blur: computed.backdropFilter,
          background: computed.backgroundColor,
        };
      });
    const pane = await style("pane");
    expect(pane.blur).toContain("blur(24px)");
    expect(pane.background).toBe("rgba(255, 255, 255, 0.16)");
    const fallback = await style("fallback");
    expect(fallback.blur).toBe("none");
    expect(fallback.background).toBe("rgb(46, 62, 74)");
    // First light is a surface, but not one glass may sit on.
    const onFirstLight = await page
      .locator('[data-sf="first-light"] .td-glass')
      .first()
      .evaluate((node) => getComputedStyle(node).backdropFilter);
    expect(onFirstLight).toBe("none");
  });

  test("the floating action collapses on scroll, returns at the top and is at least 44 px", async ({
    page,
  }) => {
    const demo = page.locator('[data-demo="floating"]');
    await demo.scrollIntoViewIfNeeded();
    const action = demo.getByRole("button", { name: "Book a court" });
    await expect(action).toBeVisible();
    await expect(action).not.toHaveAttribute("data-collapsed", "");
    const label = action.locator(".td-fab__label");
    await expect(label).toBeVisible();

    const scroller = demo.getByRole("region", { name: "A page to scroll" });
    await scroller.evaluate((node) => node.scrollTo({ top: 200 }));
    await expect(action).toHaveAttribute("data-collapsed", "");
    await expect
      .poll(() => label.evaluate((node) => node.getBoundingClientRect().width))
      .toBeLessThan(1);
    // Collapsed, it is still a 44 px target with its name.
    const box = await action.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await scroller.evaluate((node) => node.scrollTo({ top: 0 }));
    await expect(action).not.toHaveAttribute("data-collapsed", "");
  });

  test("choosing a time brings the bar; under a sheet everything floating steps aside", async ({
    page,
  }) => {
    const demo = page.locator('[data-demo="floating"]');
    await demo.scrollIntoViewIfNeeded();
    const bar = demo.getByRole("region", { name: "Your selection" });
    await expect(bar).toBeHidden();

    // Keyboard: the floating action is a button like any other.
    await demo.getByRole("button", { name: "Book a court" }).focus();
    await page.keyboard.press("Enter");
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("Sat, Nov 30 · 7:00 PM");
    await expect(demo.getByRole("button", { name: "Ask Duna" })).toBeVisible();
    await expect(demo.getByRole("status")).toContainText(
      "2 courts left at 7:00 PM",
    );

    await demo.getByRole("button", { name: "Open a sheet" }).click();
    await expect(bar).toBeHidden();
    await expect(demo.getByRole("button", { name: "Ask Duna" })).toBeHidden();
  });

  test("the six states: skeleton, updating line, saved, offline and failed in words", async ({
    page,
  }) => {
    const demo = page.locator('[data-demo="six-states"]');
    await demo.scrollIntoViewIfNeeded();
    const press = (name: string) =>
      demo.getByRole("button", { name, exact: true }).click();

    await press("Loading");
    await expect(demo.locator(".td-skeleton").first()).toBeVisible();
    await expect(
      demo.getByText("10:40 AM, against Haas / Brandt"),
    ).toBeHidden();

    await press("Updating");
    await expect(demo.locator(".td-updating__line")).toBeVisible();
    await expect(
      demo.getByText("10:40 AM, against Haas / Brandt"),
    ).toBeVisible();

    await press("Changed");
    await expect(demo.locator("[aria-live='polite']").first()).toHaveText(
      "Court 9",
    );

    await press("Saved");
    await expect(demo.getByRole("status").last()).toContainText(
      "Score saved. Bracket updated.",
    );
    await expect(demo.getByRole("button", { name: "Undo" })).toBeVisible();

    await press("Offline");
    await expect(demo.getByText("Offline. Showing 10:32 AM")).toBeVisible();

    await press("Failed");
    await expect(demo.getByRole("alert")).toContainText(
      "We couldn't reach the schedule. Reference ref_8Q2",
    );
    await demo.getByRole("button", { name: "Try again" }).click();
    await expect(demo.getByRole("alert")).toHaveCount(0);
  });

  test("the court map reads as a sentence and moves the viewer's court", async ({
    page,
  }) => {
    const demo = page.locator('[data-demo="court-map"]');
    await demo.scrollIntoViewIfNeeded();
    const map = demo.locator(".td-courtmap").first();
    await expect(map.locator("p.td-sr")).toHaveText(
      "16 courts. Your court is 7. Courts 4, 9, 12 and 14 are in play. The row runs from Pier end to Check-in tent.",
    );
    await expect(map.locator(".td-courtmap__court--mine")).toHaveText("7");
    await demo
      .getByRole("button", { name: "Move my match to court 9" })
      .click();
    await expect(map.locator(".td-courtmap__court--mine")).toHaveText("9");
    await expect(map.locator("p.td-sr")).toContainText(
      "Your court is 9, in play now.",
    );
  });

  test("the bracket tree draws a connector for every pair that feeds a match", async ({
    page,
  }) => {
    const tree = page.locator('[data-bracket-example="tree"]');
    await tree.scrollIntoViewIfNeeded();
    const connectors = await tree
      .locator(".td-bracket__pair--joined")
      .evaluateAll((pairs) =>
        pairs.map((pair) => {
          const after = getComputedStyle(pair, "::after");
          return {
            feeds: pair.getAttribute("data-feeds"),
            drawn: after.content !== "none" && after.borderTopWidth !== "0px",
            won: pair.classList.contains("td-bracket__pair--won"),
          };
        }),
      );
    expect(connectors).toEqual([
      { feeds: "sf1", drawn: true, won: true },
      { feeds: "sf2", drawn: true, won: false },
      { feeds: "f1", drawn: true, won: false },
    ]);
    // The connector ends where the next round's match begins.
    const meets = await tree.evaluate((root) => {
      const pair = root.querySelector<HTMLElement>('[data-feeds="sf1"]')!;
      const target = root.querySelector<HTMLElement>('[data-match="sf1"]')!;
      const a = pair.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      return Math.round(b.left - a.right);
    });
    expect(meets).toBe(40);
    await expect(
      tree.locator(".td-bracket__tree .td-match--followed"),
    ).toHaveCount(2);
    await expect(tree.locator(".td-bracket__tree .td-match--live")).toHaveCount(
      1,
    );
  });

  test("the round list moves between rounds with the arrow keys", async ({
    page,
  }) => {
    const list = page.locator('[data-bracket-example="list"]');
    await list.scrollIntoViewIfNeeded();
    const semis = list.getByRole("tab", { name: "Semifinals" });
    await expect(semis).toHaveAttribute("aria-selected", "true");
    await expect(
      list.getByRole("tabpanel", { name: "Semifinals" }),
    ).toContainText("Haas / Brandt");
    await semis.focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      list.getByRole("tab", { name: "Final", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      list.getByRole("tabpanel", { name: "Final", exact: true }),
    ).toContainText("Winner of Court 1");
    await page.keyboard.press("Home");
    await expect(
      list.getByRole("tab", { name: "Quarterfinals" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  test("the pool table re-sorts in place and says who moved", async ({
    page,
  }) => {
    const demo = page.locator('[data-demo="pool"]');
    await demo.scrollIntoViewIfNeeded();
    const teams = () => demo.locator("tbody th").allInnerTexts();
    expect((await teams()).map((name) => name.split("\n")[0])).toEqual([
      "Haas / Brandt",
      "Ortega / Lim",
      "Park / Stone",
      "Rivera / Cruz",
    ]);
    await expect(demo.locator(".td-pool__rank").nth(1)).toContainText("T2");
    await demo
      .getByRole("button", { name: "Ortega / Lim beat Haas / Brandt" })
      .click();
    await expect(demo.locator("tbody tr").first()).toContainText(
      "Ortega / Lim",
    );
    await expect(demo.locator(".td-pool__row--changed")).toHaveCount(3);
    await expect(demo.locator("[data-pool-announcement]")).toContainText(
      "Standings updated. Place 1: Ortega / Lim (following), 2 wins, 1 loss",
    );
  });

  test("the score stepper works from the keyboard and announces the score", async ({
    page,
  }) => {
    const demo = page.locator('[data-demo="score-stepper"]');
    await demo.scrollIntoViewIfNeeded();
    const group = demo.getByRole("group", { name: "Ortega / Lim score" });
    const add = group.getByRole("button", {
      name: "Add a point for Ortega / Lim",
    });
    const box = await add.boundingBox();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(group.locator("[aria-live='polite']")).toHaveText(
      "Ortega / Lim 19",
    );
    await page.keyboard.press("ArrowDown");
    await expect(group.locator("[aria-live='polite']")).toHaveText(
      "Ortega / Lim 18",
    );
    await expect(group.getByRole("status")).toContainText("Score saved.");
  });

  test("the court desk: one card is selected, and a card is one button", async ({
    page,
  }) => {
    const desk = page.locator('[data-demo="court-desk"]');
    await desk.scrollIntoViewIfNeeded();
    const cards = desk.getByRole("button");
    await expect(cards).toHaveCount(6);
    await expect(desk.locator("[aria-pressed='true']")).toContainText(
      "Court 1",
    );
    await cards.nth(2).focus();
    await page.keyboard.press("Space");
    await expect(desk.locator("[aria-pressed='true']")).toContainText(
      "Court 3",
    );
  });

  test("under reduced motion the loops rest", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    const names = await page.evaluate(() =>
      [".td-updating__line", ".td-match__live-dot", ".td-npill__live-dot"].map(
        (selector) => {
          const node = document.querySelector(selector);
          return node ? getComputedStyle(node).animationName : "missing";
        },
      ),
    );
    expect(names).toEqual(["none", "none", "none"]);
  });

  test("Solar is only on live parts in the Tideline 5 sections", async ({
    page,
  }) => {
    const offenders = await page.evaluate(() => {
      const solar = ["rgb(242, 84, 45)", "rgb(184, 58, 23)"];
      const found: string[] = [];
      for (const root of document.querySelectorAll("#site, #event-day")) {
        for (const node of root.querySelectorAll<HTMLElement>("*")) {
          const style = getComputedStyle(node);
          const paints = [
            style.color,
            style.backgroundColor,
            getComputedStyle(node, "::before").backgroundColor,
          ];
          if (
            paints.some((paint) => solar.includes(paint)) &&
            !node.closest('[class*="live"]')
          ) {
            found.push(node.className.toString());
          }
        }
      }
      return found;
    });
    expect(offenders).toEqual([]);
  });
});
