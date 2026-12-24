import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * Scorekeepers and club takeover, correcting a past match, members-only
 * entry, finishing an event and confirming results, and prize money
 * (H-LIVE-2), in demo mode. The demo club's live event opens the Duna Live
 * demo day (Golden Hour Open) and its finished event the one whose results
 * are confirmed (Golden Hour Classic).
 *
 * Each area is also opened as a coach, and where money or the owner is
 * involved as the default demo person (a manager), to prove what they do
 * not see: the server leaves the fee totals and the awards out of their
 * answer, and refuses their writes.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

const live = "7e000000-0000-4000-8000-000000000001";
const finished = "7e000000-0000-4000-8000-000000000003";

/** `manager` is the demo club's default person: no persona cookie. */
async function as(page: Page, persona: "club-owner" | "coach" | "manager") {
  await page.context().clearCookies();
  if (persona !== "manager")
    await page
      .context()
      .addCookies([
        { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
      ]);
}

async function open(page: Page, path: string) {
  await page.goto(hq(path));
  await waitForHydration(page);
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

const dialogOf = (page: Page) =>
  page.getByRole("alertdialog").or(page.getByRole("dialog")).last();

async function court(page: Page, name: string) {
  await page
    .getByRole("region", { name: /^Courts/ })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  return page.getByRole("region", { name, exact: true });
}

async function setupDivisions(page: Page) {
  await open(page, "/events/create");
  const manual = page.getByRole("button", { name: "Fill it in yourself" });
  if (await manual.isVisible()) await manual.click();
  await page
    .getByRole("navigation", { name: "Steps" })
    .getByRole("button", { name: /Divisions/ })
    .click();
  await page.getByRole("button", { name: /^More settings for/ }).click();
}

test.describe("Setup: who can enter, who keeps score, prize money", () => {
  test("a division can be members only, and prize money shows its live sum", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await setupDivisions(page);
    const more = page.locator(".ev-setup__more");
    await more.getByText("Its own rule", { exact: true }).click();
    await more.getByRole("radio", { name: /^Members only/ }).click();
    await expect(
      more.getByRole("checkbox", { name: "Founders" }),
    ).toBeVisible();
    await more
      .getByRole("radio", { name: /^Only the captain must be a member/ })
      .click();
    // No price is ever part of who can enter.
    await expect(more.locator(".ev-entry")).not.toContainText(/\$\d/);

    await more.getByText("Prize money", { exact: true }).click();
    await more
      .getByRole("radio", { name: /^A percentage of this division/ })
      .click();
    const sum = more.locator(".ev-prize__sum");
    await expect(sum).toContainText("100% of 100%");
    await more
      .getByRole("list", { name: /^Places/ })
      .getByRole("listitem")
      .first()
      .getByLabel("Share of the pool, %")
      .fill("40");
    await expect(sum).toContainText("90% of 100%: 10% still to share out");
    await expect(more.getByRole("alert")).toContainText(
      "They must add up to 100%",
    );
    // The club pays winners itself, and no pool is worked out in the browser.
    await expect(more.locator(".ev-prize")).toContainText(
      "Duna does not pay prize money",
    );
    await expect(more.locator(".ev-prize")).not.toContainText(/\$\d/);
    await noOverflow(page);
  });

  test("the review lists both, with a fix row when a prize division gets an age cap", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await setupDivisions(page);
    const more = page.locator(".ev-setup__more");
    await more.getByText("Prize money", { exact: true }).click();
    await more
      .getByRole("radio", { name: /^A percentage of this division/ })
      .click();
    await more
      .getByRole("switch", { name: "Only players in an age range" })
      .click();
    await expect(more.getByRole("alert")).toContainText(
      "Prize money is for adult divisions only",
    );
    await page
      .getByRole("navigation", { name: "Steps" })
      .getByRole("button", { name: /Review/ })
      .click();
    const card = page.getByRole("region", {
      name: "Entry, scoring and prize money",
    });
    await expect(card).toContainText("Who can enter: Everyone.");
    await expect(card).toContainText("Who may keep score: Anyone signed in.");
    await expect(card).toContainText("has prize money and now has an age cap");
    await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
    await card.getByRole("button", { name: "Remove the prize money" }).click();
    await expect(card).not.toContainText(
      "has prize money and now has an age cap",
    );
  });

  test("registration sets who can enter the event and who may keep score", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, "/events/create");
    const manual = page.getByRole("button", { name: "Fill it in yourself" });
    if (await manual.isVisible()) await manual.click();
    await page
      .getByRole("navigation", { name: "Steps" })
      .getByRole("button", { name: /Registration/ })
      .click();
    const score = page.getByRole("region", { name: "Who may keep score" });
    await expect(score.getByRole("radio")).toHaveCount(3);
    await expect(
      score.getByRole("radio", { name: /^Anyone signed in/ }),
    ).toBeChecked();
    await score.getByRole("radio", { name: /^Staff only/ }).click();
    await expect(score).toContainText("Only club staff who may score");
    const enter = page.getByRole("region", { name: "Who can enter" });
    await enter.getByRole("radio", { name: /^Members only/ }).click();
    await expect(enter).toContainText("Members only: any membership");
    await expect(page.locator(".ev-studio")).not.toContainText(
      "can't be limited",
    );
    await noOverflow(page);
  });

  test("a manager sees no prize controls in setup", async ({ page }) => {
    await as(page, "manager");
    await setupDivisions(page);
    const more = page.locator(".ev-setup__more");
    await more.getByText("Prize money", { exact: true }).click();
    await expect(more.locator(".ev-prize")).toContainText(
      "Your role sees the published table",
    );
    await expect(
      more.getByRole("radio", { name: /^Fixed amounts per place/ }),
    ).toHaveCount(0);
  });
});

test.describe("Desk: scorekeepers", () => {
  test("a court says who keeps score, and taking over says what they will see", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const courts = page.getByRole("region", { name: /^Courts/ });
    // A court card says it only when nobody keeps score; the court says who.
    await expect(courts.getByRole("button", { name: /Court 6/ })).toContainText(
      "Nobody keeping score",
    );
    await expect(
      courts.getByRole("button", { name: /Court 7/ }),
    ).not.toContainText("Nobody keeping score");

    const panel = await court(page, "Court 7");
    const scoring = panel.getByRole("region", { name: "Scoring" });
    await expect(scoring).toContainText("is keeping score");
    await expect(scoring).toContainText("from the Duna app");
    await scoring.getByText("Point by point").click();
    await expect(scoring).toContainText("serving. Sets won");

    await scoring.getByRole("button", { name: "Take over scoring" }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText(
      "The club took over scoring of this match. Entries not sent from this device can only be put aside.",
    );
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(dialogOf(page)).toContainText("You become the scorekeeper");
    await dialogOf(page)
      .getByRole("button", { name: "Take over scoring" })
      .click();
    await expect(
      page.getByText(/You are keeping score of .* from this browser\./),
    ).toBeVisible();
    await noOverflow(page);
  });

  test("remove, lock and override each need a reason", async ({ page }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const panel = await court(page, "Court 7");
    for (const [button, words] of [
      ["Remove scorekeeper", "The club removed you as scorekeeper"],
      ["Lock to staff", "The club locked this match to its own staff"],
      ["Override score", "keeps their turn"],
    ] as const) {
      await panel
        .getByRole("button", { name: "More for Court 7", exact: true })
        .click();
      await page.getByRole("menuitem", { name: button }).click();
      const dialog = dialogOf(page);
      await expect(dialog).toContainText(words);
      await expect(
        dialog.getByRole("button", { name: "Review" }),
      ).toBeDisabled();
      await dialog.getByLabel("Why").fill("The score sheet is behind.");
      await expect(
        dialog.getByRole("button", { name: "Review" }),
      ).toBeEnabled();
      // It holds a typed reason now: Escape asks before it closes.
      await page.keyboard.press("Escape");
      await expect(dialog).toContainText("Close this?");
      await dialog.getByRole("button", { name: "Keep editing" }).click();
      await expect(dialog.getByLabel("Why")).toHaveValue(
        "The score sheet is behind.",
      );
      await page.keyboard.press("Escape");
      await dialog
        .getByRole("button", { name: "Close without saving" })
        .click();
      await expect(dialog).toBeHidden();
    }
  });

  test("the officiating-team picker keeps a typed search until it is closed on purpose", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const panel = await court(page, "Court 7");
    await panel
      .getByRole("button", { name: "More for Court 7", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: /^(Change|Assign) officiating team$/ })
      .click();
    const dialog = dialogOf(page);
    const search = dialog.getByRole("searchbox", { name: "Find a team" });
    await search.fill("ma");
    // Escape and a press outside ask first; the search is still there.
    await page.keyboard.press("Escape");
    await expect(dialog).toContainText("Close this?");
    await expect(search).toHaveValue("ma");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await page.mouse.click(4, 4);
    await expect(dialog).toContainText("Close this?");
    await expect(search).toHaveValue("ma");
    await dialog
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await expect(dialog).toBeHidden();
  });

  test("a coach reads who keeps score and has none of the actions", async ({
    page,
  }) => {
    await as(page, "coach");
    await open(page, `/events/${live}/desk`);
    const panel = await court(page, "Court 4");
    const scoring = panel.getByRole("region", { name: "Scoring" });
    await expect(scoring).toContainText("Dana Okafor is keeping score");
    for (const name of [
      "Take over scoring",
      "Keep score here",
      "Enter final score",
    ])
      await expect(scoring.getByRole("button", { name })).toHaveCount(0);
    for (const name of ["More for Court 4", "More for the desk"])
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
        0,
      );
    await expect(
      page.getByRole("button", { name: /^Correct result/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Finish event" }),
    ).toHaveCount(0);
    await expect(page.locator(".ev")).not.toContainText(/\$\d/);
  });

  test("a non-member is let in by hand, with a reason", async ({ page }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    await page.getByRole("button", { name: "More for the desk" }).click();
    await page
      .getByRole("menuitem", { name: "Let a non-member enter" })
      .click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("Members only: Men's Open");
    await expect(dialog).not.toContainText(/\$\d/);
    await dialog.getByRole("searchbox", { name: "Find a person" }).fill("ma");
    await dialog
      .getByRole("list", { name: "People" })
      .getByRole("button", { name: /^Choose / })
      .first()
      .click();
    await dialog.getByLabel("Why").fill("Guest of the club for the day.");
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(dialogOf(page)).toContainText(
      "Nobody is sent a message: tell them they can enter now.",
    );
    await dialogOf(page)
      .getByRole("button", { name: "Let them enter" })
      .click();
    await expect(
      page.getByText(/can enter this event as a non-member\.$/),
    ).toBeVisible();
  });
});

test.describe("Correcting a result", () => {
  test("the preview asks replay or let it stand, says who is told, and applies", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const results = page.getByRole("region", { name: "Decided matches" });
    await results.getByRole("button", { name: /^Show all/ }).click();
    // The corrected match carries its mark in the list.
    await expect(results.locator(".ev-corrected").first()).toContainText(
      "Corrected",
    );
    await results
      .getByRole("button", { name: /^Correct result of Semi-final 1, Men/ })
      .click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("Stands at 21–18, 21–19");
    const first = dialog.getByLabel("Rafa Moreno / Jonah Whitfield");
    await first.nth(0).fill("15");
    await first.nth(1).fill("12");
    await dialog.getByRole("button", { name: "See what changes" }).click();
    await expect(dialog).toContainText("now win Semi-final 1");
    await expect(dialog).toContainText(
      "Already played with a team that no longer belongs there",
    );
    await expect(
      dialog.getByRole("button", { name: "Choose for each match first" }),
    ).toBeDisabled();
    await dialog
      .getByRole("radio", { name: /^Replay with the right teams/ })
      .click();
    await expect(dialog).toContainText("your choice: replay");
    await expect(dialog).toContainText("Who is told, and what");
    await expect(dialog).toContainText("never the reason");
    const apply = dialog.getByRole("button", { name: "Review and correct" });
    await expect(apply).toBeDisabled();
    await dialog
      .getByLabel("Reason")
      .fill("The teams were the wrong way round.");
    await apply.click();
    await expect(dialogOf(page)).toContainText("Correct Semi-final 1 to");
    await dialogOf(page)
      .getByRole("button", { name: "Correct result" })
      .click();
    await expect(
      page.getByText(/Semi-final 1 is corrected to 15–18, 12–19\./),
    ).toBeVisible();
    await noOverflow(page);
  });

  test("a score with no winner is refused in the server's words, with a reference", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const results = page.getByRole("region", { name: "Decided matches" });
    await results
      .getByRole("button", { name: /^Correct result/ })
      .first()
      .click();
    const dialog = dialogOf(page);
    await dialog.locator(".ev-sets input:not([type=hidden])").nth(0).fill("10");
    await dialog.locator(".ev-sets input:not([type=hidden])").nth(1).fill("21");
    await dialog.locator(".ev-sets input:not([type=hidden])").nth(2).fill("21");
    await dialog.locator(".ev-sets input:not([type=hidden])").nth(3).fill("10");
    await dialog.getByRole("button", { name: "See what changes" }).click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toContainText("Nothing was changed.");
    await expect(alert).toContainText("Reference:");
  });

  test("the corrections log is on the event, with the reason, for staff", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/brackets`);
    const log = page.getByRole("list", { name: "Corrections, newest first" });
    await expect(log).toContainText("Men's Open · Semi-final 1");
    await expect(log).toContainText(
      "Reason: The score sheet had the teams the wrong way round",
    );
    await expect(log).toContainText("2 teams told");
  });
});

test.describe("Finishing an event and confirming results", () => {
  test("Finish event says what blocks it", async ({ page }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}`);
    const stage = page.getByRole("region", { name: "Event stage" });
    await stage.getByRole("button", { name: "Finish event" }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("4 matches are still in play", {
      timeout: 15_000,
    });
    await expect(dialog).toContainText("End or stop each one on the desk");
    await expect(dialog).toContainText("were never played");
    await expect(
      dialog.getByRole("button", { name: "Review and finish" }),
    ).toBeDisabled();
    await noOverflow(page);
  });

  test("confirmed results: placings, the owner can reopen with a reason", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${finished}`);
    const stage = page.getByRole("region", { name: "Event stage" });
    await expect(stage).toContainText(
      "Results are confirmed and final placings are stored.",
    );
    const placings = page.getByRole("region", {
      name: "Men's Open: final placings",
    });
    await expect(placings).toContainText("3rd (shared)");
    await stage.getByRole("button", { name: "Reopen results" }).click();
    const dialog = dialogOf(page);
    const review = dialog.getByRole("button", { name: "Review and reopen" });
    await expect(review).toBeDisabled();
    await dialog.getByLabel("Why").fill("A score sheet turned up.");
    await review.click();
    await expect(dialogOf(page)).toContainText(
      "prize awards are worked out again",
    );
    await dialogOf(page)
      .getByRole("button", { name: "Reopen results" })
      .click();
    await expect(dialogOf(page)).toBeHidden();
  });

  test("prize awards: who is owed what, mark paid in your own words, no money moves", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${finished}`);
    const prizes = page.getByRole("region", { name: "Prize money" });
    await expect(prizes).toContainText("The club pays winners itself");
    await expect(prizes.locator("[data-prize-total]")).toContainText("$950.00");
    const awards = prizes.getByRole("region", { name: "Prize awards" });
    await expect(
      awards.getByRole("listitem").filter({ hasText: /Owed/ }),
    ).toHaveCount(3);
    await expect(awards).toContainText('Paid: "Cash at the event"');
    await awards
      .getByRole("button", { name: "Mark Caleb Ito / Marcus Dane paid" })
      .click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("Duna moves no money");
    await dialog.getByLabel("How it was paid").fill("Bank transfer on Monday");
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(dialogOf(page)).toContainText("No money moves");
    await dialogOf(page).getByRole("button", { name: "Mark paid" }).click();
    await expect(prizes.getByRole("status")).toContainText("No money moved.");

    await awards
      .getByRole("button", {
        name: "Edit the split, Owen Farrell / Luca Brandt",
      })
      .click();
    const split = dialogOf(page);
    await split.getByLabel("Owen Farrell").fill("80");
    await expect(split.getByRole("alert")).toContainText(
      "must add up to the award",
    );
    await expect(split.getByRole("button", { name: "Review" })).toBeDisabled();
    await noOverflow(page);
  });

  test("a coach sees the prize table and placings, not the awards, and cannot reopen", async ({
    page,
  }) => {
    await as(page, "coach");
    await open(page, `/events/${finished}`);
    const prizes = page.getByRole("region", { name: "Prize money" });
    await expect(prizes.locator("[data-prize-total]")).toContainText("$950.00");
    await expect(prizes).toContainText(
      "What each team is owed is shown to the people who see the club's money.",
    );
    await expect(
      prizes.getByRole("region", { name: "Prize awards" }),
    ).toHaveCount(0);
    await expect(prizes).not.toContainText("Owed");
    await expect(prizes.locator("[data-prize-fees]")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Reopen results" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Event stage" }),
    ).toContainText("Only the club's owner can reopen them");
  });

  test("a coach sees no fee totals behind a percentage pool on the live event", async ({
    page,
  }) => {
    await as(page, "coach");
    await open(page, `/events/${live}`);
    const prizes = page.getByRole("region", { name: "Prize money" });
    await expect(prizes).toContainText("of entry fees");
    await expect(prizes.locator("[data-prize-basis]")).toContainText(
      /^(Projected|Fixed) at \d+ entr/,
    );
    await expect(prizes.locator("[data-prize-fees]")).toHaveCount(0);
    await as(page, "club-owner");
    await open(page, `/events/${live}`);
    await expect(
      page
        .getByRole("region", { name: "Prize money" })
        .locator("[data-prize-fees]"),
    ).toContainText("collected");
  });

  test("a manager reads the awards but cannot mark one paid or reopen", async ({
    page,
  }) => {
    await as(page, "manager");
    await open(page, `/events/${finished}`);
    const prizes = page.getByRole("region", { name: "Prize money" });
    await expect(
      prizes.getByRole("region", { name: "Prize awards" }),
    ).toContainText("Your role reads the awards");
    await expect(
      prizes.getByRole("button", { name: /^Mark .* paid$/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Reopen results" }),
    ).toHaveCount(0);
  });
});
