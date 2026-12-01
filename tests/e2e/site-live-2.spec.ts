import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * Duna Live on the web after LIVE-API-2 (SITE-LIVE-2,
 * docs/product/duna-live.md): points as they are called and who keeps the
 * score, keeping score from a browser, corrected results, members-only
 * entry, finished and confirmed events with final results, and prize money.
 * Runs against the demo events: `golden-hour-open` (a day in play: a
 * scorekeeper on Courts 4 and 7, a corrected semi-final, a members-only
 * prize division) and `golden-hour-classic` (finished and confirmed). In
 * demo mode the browser is the demo player (Mara Lewis); a change answers
 * with what it would have done and saves nothing.
 */

const OPEN = "/events/golden-hour-open";
const CLASSIC = "/events/golden-hour-classic";
const MEN = "d0230000-0000-4000-8000-000000001005";
/** Court 4: scored by club staff (Dana Okafor). */
const COURT_4 = "d0230000-0000-4000-8000-000000001742";
/** Court 6: in play, nobody keeping score. */
const COURT_6 = "d0230000-0000-4000-8000-000000001712";
/** Men's Open semi-final 1: corrected. */
const CORRECTED = "d0230000-0000-4000-8000-000000001821";
const SHEET = `/app${OPEN}/score/${COURT_6}`;

async function signOut(context: BrowserContext, baseURL: string | undefined) {
  await context.addCookies([
    { name: "duna-demo-persona", value: "visitor", url: baseURL! },
  ]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

/** A team's target on the score sheet; its name says the score ("Now 12."). */
const target = (page: Page, index: 0 | 1) =>
  page.getByRole("button", { name: /^Point for/ }).nth(index);
async function pointsOf(page: Page, index: 0 | 1) {
  const label = (await target(page, index).getAttribute("aria-label")) ?? "";
  return Number(/Now (\d+)\./.exec(label)?.[1]);
}
const now = (value: number) => new RegExp(`Now ${value}\\.$`);

test.describe("point by point", () => {
  test("the live panel shows the set in play, who serves and who keeps score", async ({
    page,
  }) => {
    await page.goto(OPEN, { waitUntil: "domcontentloaded" });
    const panel = page.getByRole("region", { name: "Live now" });
    await expect(panel.locator("[data-scorekeeper]")).toHaveText(
      "Scored by Dana Okafor (staff)",
    );
    await expect(panel.getByText("(serving)")).toHaveCount(1);
    // The run of play of the set, read as one sentence.
    await expect(panel.locator(".live-trail")).toHaveAttribute(
      "data-points",
      /\d+/,
    );
    await expect(panel.locator(".live-trail .td-sr")).toContainText(
      "points this set. Last point:",
    );
    await panel.getByRole("link", { name: "Point by point" }).click();
    await expect(page).toHaveURL(new RegExp(`/matches/${COURT_4}$`));
  });

  test("courts and schedule rows name the scorekeeper as the server does", async ({
    page,
  }) => {
    await page.goto(`${OPEN}/courts`, { waitUntil: "domcontentloaded" });
    const courts = page.getByRole("list", { name: "Courts" });
    await expect(
      courts.getByText("Scored by Dana Okafor (staff)"),
    ).toBeVisible();
    // A player keeping score is named as the event names players.
    await expect(courts.getByText("Scored by Greta Lang")).toBeVisible();
    // A court nobody is scoring says nothing about a scorekeeper.
    const six = courts.getByRole("listitem").nth(5);
    await expect(six).toContainText("serving");
    await expect(six).not.toContainText("Scored by");
    await expectNoHorizontalOverflow(page);
  });

  test("a match page follows one match and applies a point in place", async ({
    page,
    context,
    baseURL,
  }) => {
    await signOut(context, baseURL);
    let answer: { version: string; data: unknown } | undefined;
    await page.route(`**/api/live/match/${COURT_4}?**`, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        changed: boolean;
        version: string;
        data?: {
          match: { score: { sets: [number, number][] } };
          score: { sets: { a: number; b: number }[] };
          points: { winner: string; at: string }[];
        };
      };
      // Ask the server for the whole match once, then add one point.
      if (!answer) {
        const whole = await page.request.get(`/api/live/match/${COURT_4}`);
        const full = (await whole.json()) as Required<typeof body>;
        const sets = full.data.match.score.sets;
        sets[sets.length - 1]![0] += 1;
        full.data.score.sets.at(-1)!.a += 1;
        full.data.points.push({ winner: "A", at: new Date().toISOString() });
        answer = { version: "e2e-next", data: full.data };
      }
      await route.fulfill({
        json: { changed: true, ...answer },
        headers: { "cache-control": "private, no-store" },
      });
    });
    await page.goto(`${OPEN}/matches/${COURT_4}`, {
      waitUntil: "domcontentloaded",
    });
    const board = page.getByRole("region", { name: "Score" });
    await expect(board.getByText("Live on Court 4")).toBeVisible();
    await expect(board.locator("[data-scorekeeper]")).toHaveText(
      "Scored by Dana Okafor (staff)",
    );
    await expect(board.locator("[data-serving]")).toContainText("serving");
    const before = Number(
      await board.locator(".live-trail").getAttribute("data-points"),
    );
    // The poll (5 s) brings the point: the digit and the trail move in place.
    await expect(board.locator(".live-trail")).toHaveAttribute(
      "data-points",
      String(before + 1),
      { timeout: 15_000 },
    );
    await expect(board.locator(".live-board__point").first()).toContainText(
      "13",
    );
    // Signed out: nothing about keeping score is offered.
    await expect(page.locator("[data-keep-score]")).toHaveCount(0);
    expect(
      await page.locator('meta[name="robots"]').getAttribute("content"),
    ).toContain("noindex");
  });

  test("the match page is whole without script", async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    await page.goto(`${OPEN}/matches/${COURT_4}`);
    const board = page.getByRole("region", { name: "Score" });
    await expect(board.locator(".live-board__sets").first()).toContainText(
      /\d/,
    );
    await expect(board.locator(".live-trail__mark").first()).toBeAttached();
    await expect(
      board.getByText("Scored by Dana Okafor (staff)"),
    ).toBeVisible();
    await context.close();
  });
});

test.describe("keeping score from the web", () => {
  test("refused: someone else is scoring, named as the server allows", async ({
    page,
  }) => {
    await page.goto(`${OPEN}/matches/${COURT_4}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.locator('[data-keep-score="refused"]')).toHaveText(
      "Dana Okafor is keeping score of this match.",
    );
    await page.goto(`/app${OPEN}/score/${COURT_4}`, {
      waitUntil: "domcontentloaded",
    });
    const sheet = page.locator(".live-sheet");
    await expect(sheet).toHaveAttribute("data-mode", "refused");
    await expect(sheet.locator("[data-refused]")).toHaveText(
      "Dana Okafor is keeping score of this match.",
    );
    await expect(page.getByRole("button", { name: "Keep score" })).toHaveCount(
      0,
    );
    for (const target of await page
      .getByRole("button", { name: /^Point for/ })
      .all()) {
      await expect(target).toBeDisabled();
    }
  });

  test("claim, point, undo, end set and stop", async ({ page }) => {
    // A signed-in person the server allows is offered "Keep score".
    await page.goto(`${OPEN}/matches/${COURT_6}`, {
      waitUntil: "domcontentloaded",
    });
    await page.getByRole("link", { name: "Keep score" }).click();
    await expect(page).toHaveURL(new RegExp(`${SHEET}$`));
    const sheet = page.locator(".live-sheet");
    await expect(sheet).toHaveAttribute("data-mode", "offer");
    await page.getByRole("button", { name: "Keep score" }).click();
    await expect(sheet).toHaveAttribute("data-mode", "scoring");

    const a = await pointsOf(page, 0);
    const add = page.getByRole("button", { name: /^Point for/ });
    await add.first().click();
    await add.first().click();
    await expect(target(page, 0)).toHaveAttribute("aria-label", now(a + 2));
    await expect(sheet.locator(".live-sheet__waiting")).toContainText(
      "Every point is sent.",
    );
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(target(page, 0)).toHaveAttribute("aria-label", now(a + 1));

    // End set asks first, in the kit's confirmation.
    await page.getByRole("button", { name: "End set" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(/End set \d at \d+–\d+\?/);
    await dialog.getByRole("button", { name: /^End the set for/ }).click();
    await expect(dialog).toBeHidden();

    await page.getByText("End match or stop").click();
    await page.getByRole("button", { name: "Stop keeping score" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Stop keeping score" })
      .click();
    await expect(sheet).toHaveAttribute("data-mode", "offer");
  });

  test("offline says so, keeps every point through a reload and sends them after", async ({
    page,
    context,
  }) => {
    await page.goto(SHEET, { waitUntil: "domcontentloaded" });
    const sheet = page.locator(".live-sheet");
    await page.getByRole("button", { name: "Keep score" }).click();
    await expect(sheet).toHaveAttribute("data-mode", "scoring");
    const start = await pointsOf(page, 1);

    await context.setOffline(true);
    const add = page.getByRole("button", { name: /^Point for/ }).nth(1);
    await add.click();
    await add.click();
    await expect(target(page, 1)).toHaveAttribute("aria-label", now(start + 2));
    await expect(sheet.locator(".live-sheet__waiting")).toHaveText(
      /Offline\. 2 entries saved on this device and sent when you are back online\./,
    );
    await expect(sheet).toHaveAttribute("data-waiting", "2");
    // The entries are on the device, not only in the page.
    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "{}").queue?.length,
      `duna.score.${COURT_6}`,
    );
    expect(stored).toBe(2);

    // Back in signal, but the entries still cannot be sent: they wait.
    const blockSends = (route: import("@playwright/test").Route) =>
      route.request().method() === "POST" ? route.abort() : route.continue();
    await page.route(`**${SHEET}`, blockSends);
    await context.setOffline(false);
    await expect(sheet.locator(".live-sheet__waiting")).toContainText(
      "2 entries waiting to send.",
    );
    // The dialog a browser shows for unsent work is accepted for the reload.
    page.on("dialog", (dialog) => void dialog.accept());
    await page.reload({ waitUntil: "domcontentloaded" });
    // The demo saves nothing, so the server no longer names this person:
    // the sheet offers the turn again and says what is waiting here.
    await expect(sheet).toContainText(
      "2 entries from before are saved on this device.",
    );
    await expect(target(page, 1)).toHaveAttribute("aria-label", now(start + 2));
    await page.unroute(`**${SHEET}`, blockSends);
    await page.getByRole("button", { name: "Keep score" }).click();
    await expect(sheet.locator(".live-sheet__waiting")).toContainText(
      "Every point is sent.",
    );
    await expect(sheet).toHaveAttribute("data-waiting", "0");
    await page.evaluate(() => localStorage.clear());
  });

  test("the casual scorer hands an event match to the event sheet", async ({
    page,
  }) => {
    await page.goto(`/app/score/live?match=${COURT_6}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page).toHaveURL(new RegExp(`${SHEET}$`));
  });

  test("390 wide: large targets, nothing sideways", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "the phone layout");
    await page.goto(SHEET, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Keep score" }).click();
    for (const target of await page
      .getByRole("button", { name: /^Point for/ })
      .all()) {
      const box = (await target.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(120);
      expect(box.width).toBeGreaterThanOrEqual(120);
    }
    for (const name of ["Undo", "End set"]) {
      const box = (await page.getByRole("button", { name }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(56);
    }
    await expectNoHorizontalOverflow(page);
    await page.evaluate(() => localStorage.clear());
  });
});

test.describe("a corrected result", () => {
  test("carries a small mark with the time on the schedule, the bracket and its own page, and never the reason", async ({
    page,
  }) => {
    await page.goto(`${OPEN}/schedule?division=${MEN}`, {
      waitUntil: "domcontentloaded",
    });
    const row = page.locator(`[data-match="${CORRECTED}"]`);
    await expect(row.locator("[data-corrected]")).toHaveText(
      /^Corrected \d{1,2}:\d{2} [AP]M$/,
    );
    await expect(page.locator("[data-corrected]")).toHaveCount(1);
    await expect(page.locator("main")).not.toContainText(/wrong way round/i);

    await page.goto(`${OPEN}/bracket?division=${MEN}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.locator(".live-bracket")).toContainText(
      /Corrected \d{1,2}:\d{2} [AP]M/,
    );

    await page.goto(`${OPEN}/matches/${CORRECTED}`, {
      waitUntil: "domcontentloaded",
    });
    const board = page.getByRole("region", { name: "Score" });
    await expect(board.locator("[data-corrected]")).toHaveText(
      /^Corrected \d{1,2}:\d{2} [AP]M$/,
    );
    await expect(board.getByText("Final", { exact: true })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/wrong way round/i);
    await expect(page.locator("main")).not.toContainText(/reason/i);
  });
});

test.describe("members only", () => {
  test("the division says so, names the memberships and links to where to join, with no price of its own", async ({
    page,
    context,
    baseURL,
  }) => {
    await signOut(context, baseURL);
    await page.goto(OPEN, { waitUntil: "domcontentloaded" });
    const men = page
      .locator(".event-division")
      .filter({ hasText: "Men's Open" });
    await expect(men.getByText("Members only", { exact: true })).toBeVisible();
    const note = men.locator("[data-members-only]");
    await expect(note).toContainText(/For members of .+\./);
    await expect(note).toContainText("Club membership, Founders");
    await expect(note).toContainText("Every player on the team needs one.");
    // A membership is named, never priced.
    await expect(note).not.toContainText("$");
    const join = note.getByRole("link", { name: /^Join / });
    await expect(join).toHaveAttribute("href", /^\/clubs\/.+/);
    // Open divisions say nothing about membership.
    await expect(page.locator("[data-members-only]")).toHaveCount(1);
    await expect(page.getByText("Members only", { exact: true })).toHaveCount(
      1,
    );
  });
});

test.describe("finished and confirmed", () => {
  test("the hero and the section index change, and each division has its final results", async ({
    page,
    context,
    baseURL,
  }) => {
    await signOut(context, baseURL);
    await page.goto(CLASSIC, { waitUntil: "domcontentloaded" });
    const hero = page.locator(".live-hero");
    await expect(hero.getByText("Results confirmed")).toBeVisible();
    await expect(hero.locator("[data-event-over]")).toHaveText(
      "The results are confirmed and final.",
    );
    // Nothing is in play: no live panel and no Solar chip.
    await expect(page.getByRole("region", { name: "Live now" })).toHaveCount(0);
    const index = page.getByRole("navigation", { name: "Event sections" });
    const links = await index.getByRole("link").allInnerTexts();
    expect(links.slice(0, 2)).toEqual(["Overview", "Final results"]);
    await index.getByRole("link", { name: "Final results" }).click();
    await expect(page).toHaveURL(new RegExp(`${CLASSIC}/results$`));

    const table = page.getByRole("table", {
      name: "Men's Open final results",
    });
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText("1st");
    await expect(rows.nth(0)).toContainText("(champions)");
    await expect(rows.nth(1)).toContainText("2nd");
    // Both losing semi-finalists share third.
    await expect(rows.nth(2)).toContainText("3rd shared");
    await expect(rows.nth(3)).toContainText("3rd shared");
    await expect(
      page.getByText(/^Confirmed by the club on [A-Z][a-z]+ \d+\./),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("an event in play has no results page content and no results link", async ({
    page,
  }) => {
    await page.goto(OPEN, { waitUntil: "domcontentloaded" });
    await expect(
      page
        .getByRole("navigation", { name: "Event sections" })
        .getByRole("link", { name: /results/i }),
    ).toHaveCount(0);
    await page.goto(`${OPEN}/results`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByText("No final results yet", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});

test.describe("prize money", () => {
  test("the event shows the total pool and the division's table; a junior division shows none", async ({
    page,
    context,
    baseURL,
  }) => {
    await signOut(context, baseURL);
    await page.goto(OPEN, { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-total-prize-pool]")).toContainText(
      "Total prize pool",
    );
    await expect(page.locator("[data-total-prize-pool]")).toContainText("$288");
    const men = page
      .locator(".event-division")
      .filter({ hasText: "Men's Open" });
    await expect(men.locator("[data-division-prize]")).toContainText(
      "Prize pool $288",
    );
    // Fixed, so nothing says "projected".
    await expect(page.locator("main")).not.toContainText(/projected/i);
    // Prize money appears on the prize division only: never on Juniors.
    await expect(page.locator("[data-division-prize]")).toHaveCount(1);
    await expect(
      page.locator(".event-division").filter({ hasText: "Juniors" }),
    ).not.toContainText(/prize/i);

    const table = page.getByRole("table", {
      name: "Men's Open prize money by place",
    });
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await expect(table.locator("tbody tr").nth(0)).toContainText("1st");
    await expect(table.locator("tbody tr").nth(0)).toContainText("$144");
    await expect(table.locator("tbody tr").nth(1)).toContainText("$86.40");
    await expect(table.locator("tbody tr").nth(2)).toContainText("3rd–4th");
    await expect(table.locator("tbody tr").nth(2)).toContainText("$28.80");
    expect(
      await page
        .locator('meta[property="og:description"]')
        .getAttribute("content"),
    ).toContain("Prize pool $288.");
  });

  test("after confirmation each placing shows its prize", async ({
    page,
    context,
    baseURL,
  }) => {
    await signOut(context, baseURL);
    await page.goto(`${CLASSIC}/results`, { waitUntil: "domcontentloaded" });
    const rows = page
      .getByRole("table", { name: "Men's Open final results" })
      .locator("tbody tr");
    await expect(rows.nth(0)).toContainText("$500");
    await expect(rows.nth(1)).toContainText("$250");
    await expect(rows.nth(2)).toContainText("$100");
    await expect(rows.nth(3)).toContainText("$100");
  });
});
