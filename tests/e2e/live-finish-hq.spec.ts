import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * The HQ part of the tournament story after LIVE-FINISH, in demo mode: on
 * the demo club's live event the desk's spectator-courts switch asks once
 * and applies; the schedule says it is already public (the review itself is
 * shown from the component gallery, where its states are fixtures); missing
 * teams are messaged as a subset; a match nobody scores is kept point by
 * point from the desk (a point, a timeout, undo, the end of the match); the
 * final-score path shows who advances; and Finish event lists what blocks.
 *
 * The demo club saves nothing and never sends: each step proves what HQ asks
 * and says, and what the server answers in demo mode. None of these screens
 * shows money to anyone; a coach is opened too, to prove what they do not get.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

const live = "7e000000-0000-4000-8000-000000000001";
const shots = process.env.LIVE_FINISH_SHOTS;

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

/** Screenshots for the review, only when a folder is given. */
async function shot(page: Page, name: string) {
  if (!shots) return;
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

const dialogOf = (page: Page) =>
  page.getByRole("alertdialog").or(page.getByRole("dialog")).last();

async function court(page: Page, name: string) {
  await page
    .getByRole("region", { name: /^Courts/ })
    .getByRole("button", { name: new RegExp(`${name}\\b`) })
    .click();
  return page.getByRole("region", { name, exact: true });
}

test.describe("LIVE-FINISH in HQ: the tournament day", () => {
  test("spectators see court numbers: the desk's switch asks once and applies", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    await page.getByRole("button", { name: "More for the desk" }).click();
    await page.getByRole("menuitem", { name: "Desk settings" }).click();
    const toggle = page.getByRole("switch", {
      name: "Spectators see court numbers",
    });
    await expect(toggle).toBeChecked();
    await toggle.click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("Hide court numbers from spectators?");
    await expect(dialog).toContainText(
      "Signed-out visitors won't see court numbers. Players and staff always do.",
    );
    await expect(dialog).toContainText("Nobody is sent a message.");
    await shot(page, "2-spectator-courts-ask");
    await dialog.getByRole("button", { name: "Hide court numbers" }).click();
    await expect(toggle).not.toBeChecked();
    await expect(
      page.getByText(
        "Off: only players, guardians and staff see which court a match is on.",
      ),
    ).toBeVisible();
    await shot(page, "2-spectator-courts-off");
    // The confirmation closes, and the desk behind says what changed.
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.locator(".ev-desk__said")).toContainText(
      "Signed-out visitors won't see court numbers. Players and staff always do.",
    );
    // And back, with the other sentence.
    await toggle.click();
    await expect(dialogOf(page)).toContainText(
      "Signed-out visitors will see court numbers. Players and staff always do.",
    );
    await dialogOf(page)
      .getByRole("button", { name: "Show court numbers" })
      .click();
    await expect(toggle).toBeChecked();
    await noOverflow(page);
  });

  test("the schedule: already public on the live day, and Finish event is in the header and the menus", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}`);
    const stage = page.getByRole("region", { name: "Event stage" });
    // The live demo day went public before play: the header says when.
    await expect(stage).toContainText(/Schedule published \w{3}, \w{3} \d+/);
    // Going live is done, so Publish schedule is no longer offered.
    await expect(
      stage.getByRole("button", { name: "Publish schedule" }),
    ).toHaveCount(0);
    await expect(
      stage.getByRole("button", { name: "Finish event" }),
    ).toBeVisible();
    await shot(page, "1-schedule-published-header");

    // The same step from the event's More menu.
    await page.getByRole("button", { name: /^More for / }).click();
    await page.getByRole("menuitem", { name: "Finish event" }).click();
    await expect(dialogOf(page)).toContainText("Marks the day as over");
    await shot(page, "5-finish-from-more-menu");
    await dialogOf(page).getByRole("button", { name: "Not yet" }).click();

    // And from the Events list's row menu, which asks what the event allows.
    await open(page, "/events?view=live");
    await page
      .getByRole("button", { name: /^More for / })
      .first()
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Finish event" }),
    ).toBeVisible();
    await shot(page, "5-finish-from-row-menu");
    await page.getByRole("menuitem", { name: "Finish event" }).click();
    await expect(dialogOf(page)).toContainText("Finish event");
    await noOverflow(page);
  });

  test("message the missing teams: the Send review is for that subset", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const arrivals = page.getByTestId("desk-arrivals");
    // One line until someone opens it.
    await expect(arrivals).toContainText(/\d+ of \d+ teams here/);
    await arrivals.getByText("Team arrivals").click();
    const button = arrivals
      .getByRole("button", { name: /^Message the \d+ teams? not here$/ })
      .first();
    await expect(button).toBeVisible();
    const label = (await button.textContent()) ?? "";
    const count = Number(/\d+/.exec(label)?.[0]);
    await button.click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText(
      new RegExp(`Draft a check-in message for ${count} teams? of `),
    );
    await expect(dialog).toContainText(
      `Only the players of the ${count} ${count === 1 ? "team" : "teams"} not checked in`,
    );
    await expect(dialog).toContainText("get nothing");
    await expect(dialog).toContainText("Nothing is sent yet");
    await shot(page, "4-message-missing-teams");
    await dialog
      .getByRole("button", { name: "Create the Send review" })
      .click();
    // The demo club never sends: it says so instead of opening the Inbox.
    await expect(dialogOf(page)).toContainText(
      "The demo club doesn't send messages. Nothing was sent.",
    );
    await noOverflow(page);
  });

  test("keep score here: a point, a timeout, undo, and the end of the match", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    // Court 6 is in play and nobody keeps its score.
    const panel = await court(page, "Court 6");
    const scoring = panel.getByRole("region", { name: "Scoring" });
    await expect(scoring).toContainText("Nobody is keeping score right now.");
    await expect(
      scoring.getByRole("button", { name: "Take over scoring" }),
    ).toHaveCount(0);
    await expect(
      panel.getByRole("button", { name: "Enter final score" }),
    ).toBeVisible();
    await shot(page, "3-keep-score-offer");
    await scoring.getByRole("button", { name: "Keep score here" }).click();

    const sheet = scoring.getByTestId("hq-score-sheet");
    await expect(sheet).toContainText(
      "You are keeping score from this browser.",
    );
    // The final-score entry steps aside while this browser keeps score.
    await expect(
      panel.getByRole("button", { name: "Enter final score" }),
    ).toHaveCount(0);

    const points = sheet.getByRole("button", { name: /^Point for / });
    await expect(points).toHaveCount(2);
    await points.first().click();
    await expect(sheet.getByRole("status")).toContainText(
      /^Point for .+\. Set \d+: \d+–\d+\.$/,
    );
    await shot(page, "3-keep-score-point");

    await sheet
      .getByRole("button", { name: /^Timeout for / })
      .first()
      .click();
    await expect(sheet.getByRole("status")).toContainText(/^Timeout, .+\./);

    await sheet.getByRole("button", { name: "Undo the last entry" }).click();
    await expect(sheet.getByRole("status")).toContainText(
      "The last entry was taken back.",
    );

    // End match goes through the server's preview before anything is recorded.
    await sheet.getByRole("button", { name: "End match" }).click();
    const end = dialogOf(page);
    await expect(
      end.getByRole("radiogroup", { name: "How the match ends" }),
    ).toBeVisible();
    await expect(
      end.getByRole("radio", { name: "Close the set in play at its score" }),
    ).toBeChecked();
    await end.getByRole("button", { name: "See what advances" }).click();
    await expect(dialogOf(page)).toContainText("End this match");
    await expect(dialogOf(page)).toContainText(/\d+–\d+/);
    await shot(page, "3-keep-score-end-preview");
    await page.keyboard.press("Escape");

    // Stopping gives the match back and brings the final-score entry back.
    await sheet.getByRole("button", { name: "Stop keeping score" }).click();
    await dialogOf(page)
      .getByRole("button", { name: "Stop keeping score" })
      .click();
    await expect(
      scoring.getByRole("button", { name: "Keep score here" }),
    ).toBeVisible();
    await noOverflow(page);
  });

  test("enter final score: End match shows who advances before it is recorded", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const panel = await court(page, "Court 4");
    await panel.getByRole("button", { name: "Enter final score" }).click();
    const final = panel.getByRole("region", { name: "Enter final score" });
    await expect(final).toContainText("before anything is saved");
    // Court 4 is at 21–19, 12–14: finish the second set, then end the match.
    const group = final.getByRole("group", { name: /Tess Fox.* score/ });
    const add = group.getByRole("button", { name: /^Add a point/ });
    for (let point = 12; point < 21; point += 1) await add.click();
    await final.getByRole("button", { name: "End match" }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("End this match");
    await expect(dialog).toContainText("21–19, 21–14");
    await expect(dialog).toContainText("What advances");
    await expect(dialog).toContainText(/Semi-final \d.*becomes/);
    await shot(page, "3-final-score-what-advances");
  });

  test("finish event: the review lists what blocks it", async ({ page }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    await page
      .getByRole("region", { name: "Event stage" })
      .getByRole("button", { name: "Finish event" })
      .click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("Marks the day as over");
    await expect(dialog).toContainText(/still in play/);
    await expect(
      dialog.getByRole("button", { name: "Review and finish" }),
    ).toBeDisabled();
    await shot(page, "5-finish-event-blockers");
    await noOverflow(page);
  });

  test("the desk shows a delayed court, a forfeit, a corrected result and a camera that lost signal; offline it keeps the time", async ({
    page,
    context,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const courts = page.getByRole("region", { name: /^Courts/ });
    await expect(courts).toContainText(/Delayed \d+ min/);
    await expect(courts).toContainText(/1 delayed/);
    await shot(page, "7-delayed-court");

    // The camera is on its match: Court 7's panel (on a phone, the court's page).
    const panel = await court(page, "Court 7");
    await expect(panel.getByText("Camera lost signal")).toBeVisible();
    const back = panel.getByRole("button", { name: "All courts" });
    if (await back.isVisible()) await back.click();

    const results = page.getByRole("region", { name: /Decided matches/ });
    await expect(results).toContainText("Forfeit");
    await shot(page, "7-forfeit-and-camera");
    await expect(
      page.getByRole("list", { name: "Corrections, newest first" }),
    ).toContainText("corrected to");
    // A corrected match carries its mark in the list of decided matches.
    await results.getByRole("button", { name: /^Show all \d+/ }).click();
    await expect(results.locator(".ev-corrected").first()).toBeVisible();

    await context.setOffline(true);
    await expect(
      page.getByText(/Offline\. Showing .*\d{1,2}:\d{2}/),
    ).toBeVisible({
      timeout: 15_000,
    });
    await shot(page, "7-offline-last-updated");
    await context.setOffline(false);
  });

  test("a coach reads the desk: no switch, no scoring from here, no Finish, no More menu", async ({
    page,
  }) => {
    await as(page, "coach");
    await open(page, `/events/${live}/desk`);
    await expect(
      page.getByRole("switch", { name: "Spectators see court numbers" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Keep score here" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Message the \d+ teams? not here$/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Finish event" }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(
      0,
    );
    // Nothing on this screen is money, for any role.
    await expect(page.locator("main")).not.toContainText("$");
    await noOverflow(page);
  });
});
