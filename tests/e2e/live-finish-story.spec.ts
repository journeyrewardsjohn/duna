import { expect, test, type Page } from "@playwright/test";

/**
 * A tournament day on the web, start to finish (LIVE-FINISH,
 * docs/product/duna-live.md): the public event, a player finding their
 * court, a match followed point by point, keeping score with a timeout, a
 * stream that lost its camera, a forfeit, a delay, a corrected result, and
 * the finished event with its placings and prize money, on the page and in
 * its Markdown companion. The HQ half of the same day is
 * `live-finish-hq.spec.ts`; the server steps are the in-memory Postgres
 * tests under `packages/api/src/services/live/`.
 *
 * Runs against the demo events: `golden-hour-open` (in play) and
 * `golden-hour-classic` (finished and confirmed). The browser is the demo
 * player; a change answers with what it would have done and saves nothing.
 */

const OPEN = "/events/golden-hour-open";
const CLASSIC = "/events/golden-hour-classic";
/** Court 6: in play, nobody keeping score. */
const COURT_6 = "d0230000-0000-4000-8000-000000001712";
/** Court 7: in play; the club's camera there lost its signal. */
const COURT_7 = "d0230000-0000-4000-8000-000000001743";
/** Men's Open semi-final 1: corrected. */
const CORRECTED = "d0230000-0000-4000-8000-000000001821";

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("the day, in order", () => {
  test("the public event is in play: live panel, courts on a map, a forfeit and a delay said in words", async ({
    page,
  }) => {
    await page.goto(OPEN, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("region", { name: "Live now" })).toBeVisible();

    await page.goto(`${OPEN}/courts`, { waitUntil: "domcontentloaded" });
    // The court map leads whether or not the venue published a layout.
    const map = page.locator(".live-courts__map");
    await expect(map).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Courts" }).getByRole("listitem"),
    ).toHaveCount(16);

    await page.goto(`${OPEN}/schedule`, { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: "Women's Open" }).first().click();
    await expect(page.getByText("Forfeit").first()).toBeVisible();
    await expect(page.getByText("Delayed 10 min").first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("a player finds their court, and each result opens its match", async ({
    page,
  }) => {
    await page.goto(`/app${OPEN}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Court \d+/).first()).toBeVisible();

    await page.goto(`${OPEN}/players?q=Ma`, { waitUntil: "domcontentloaded" });
    const results = page.getByRole("list", { name: /Results|Players/ }).first();
    await expect(results.getByRole("link").first()).toBeVisible();
  });

  test("keeping score: a point, a timeout that counts, and Undo takes it back", async ({
    page,
  }) => {
    await page.goto(`/app${OPEN}/score/${COURT_6}`, {
      waitUntil: "domcontentloaded",
    });
    const sheet = page.locator(".live-sheet");
    await expect(sheet).toHaveAttribute("data-mode", "offer");
    await page.getByRole("button", { name: "Keep score" }).click();
    await expect(sheet).toHaveAttribute("data-mode", "scoring");

    const timeouts = page.getByRole("button", { name: /^Timeout for/ });
    await expect(timeouts).toHaveCount(2);
    await expect(timeouts.first()).toHaveAccessibleName(
      /0 of 1 taken this set/,
    );
    await page
      .getByRole("button", { name: /^Point for/ })
      .first()
      .click();
    await timeouts.first().click();
    await expect(timeouts.first()).toHaveAccessibleName(
      /1 of 1 taken this set/,
    );
    await expect(timeouts.first()).toBeDisabled();
    // The other team still has theirs.
    await expect(timeouts.nth(1)).toBeEnabled();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(timeouts.first()).toHaveAccessibleName(
      /0 of 1 taken this set/,
    );
    await expect(timeouts.first()).toBeEnabled();
    await expectNoHorizontalOverflow(page);
  });

  test("a match is followed point by point; a camera that lost signal says so", async ({
    page,
  }) => {
    await page.goto(`${OPEN}/matches/${COURT_7}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("region", { name: "Score" })).toBeVisible();
    await expect(page.getByText("Camera lost signal").first()).toBeVisible();
  });

  test("a corrected result carries its mark and never its reason", async ({
    page,
  }) => {
    await page.goto(`${OPEN}/matches/${CORRECTED}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(/Corrected \d/).first()).toBeVisible();
    await expect(page.getByText(/Reason/i)).toHaveCount(0);
  });

  test("finished and confirmed: placings with the prize, on the page and in Markdown", async ({
    page,
    request,
  }) => {
    await page.goto(`${CLASSIC}/results`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Rafa Moreno / Jonah Whitfield")).toBeVisible();
    await expect(page.getByText("$500").first()).toBeVisible();

    const markdown = await (await request.get(`${CLASSIC}.md`)).text();
    expect(markdown).toContain("## Prize money");
    expect(markdown).toContain("Total prize pool: $950");
    expect(markdown).toContain("## Final results");
    expect(markdown).toContain("1st: Rafa Moreno / Jonah Whitfield — $500");
    expect(markdown).toContain("3rd (shared)");
    expect(markdown).toContain("Duna records awards and moves no prize money");

    const open = await (await request.get(`${OPEN}.md`)).text();
    expect(open).toContain("## Entry access");
    expect(open).toMatch(/Men's Open\*\* — members only/);
    // A membership is named, never priced.
    expect(open).toContain("No membership price is published here");
    expect(open).toContain("pool $288");
    // Nothing is final while the day is in play.
    expect(open).not.toContain("## Final results");
  });
});
