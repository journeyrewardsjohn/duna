import { expect, test, type Page } from "@playwright/test";

/**
 * Events on the new shell (H-EVENTS), in demo mode: the list opens on what
 * is live, the event workspace's tabs, moving a team to the waitlist with a
 * note and a confirmation, a refund that restates who gets what (owner), a
 * coach who sees no money, the old type pages landing on the filter, and no
 * horizontal overflow. Demo changes live in a cookie, cleared per test.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/** The demo club's live tournament (apps/hq/components/events/events-demo.ts). */
const live = "7e000000-0000-4000-8000-000000000001";
const draftDoubles = "7e000000-0000-4000-8000-000000000002";
const openDoubles = "7e000000-0000-4000-8000-000000000101";
const coedDoubles = "7e000000-0000-4000-8000-000000000111";
const playerMatch = "7e000000-0000-4000-8000-000000000004";

async function as(page: Page, persona: string) {
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

test.describe("Events", () => {
  test("the list opens on what is live and filters by type", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq("/events"));
    await expect(
      page.getByRole("heading", { name: "Events", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Harbor Doubles Classic/ }),
    ).toBeVisible();
    await expect(page.getByText("Live now").first()).toBeVisible();
    await noOverflow(page);

    await page.goto(hq("/events/types/tournaments"));
    await expect(page).toHaveURL(/\/events\?type=tournaments$/);
    // League seasons have their own list; the old filter goes there.
    await page.goto(hq("/events?type=league&view=drafts"));
    await expect(page).toHaveURL(/\/events\/leagues$/);
    await expect(
      page.getByRole("heading", { name: "Leagues", level: 1 }),
    ).toBeVisible();
  });

  test("a live tournament's workspace: overview, schedule and brackets", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${live}`));
    await expect(
      page.getByRole("heading", { name: "Harbor Doubles Classic", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Live now" })).toBeVisible();
    // Where it is from draft to finished, on every tab.
    await expect(
      page.getByRole("region", { name: "Event stage" }),
    ).toContainText("Stage 6 of 7: Live.");
    await noOverflow(page);

    await page.getByRole("link", { name: /Schedule and courts/ }).click();
    await expect(page).toHaveURL(new RegExp(`/events/${live}/schedule$`));
    await expect(
      page.getByRole("heading", { name: "On court now" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Not scheduled yet" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Brackets and results" }).click();
    await expect(page.getByText(/Pool A · \d of 6 played/)).toBeVisible();
    await noOverflow(page);
  });

  test("moving a team to the waitlist asks for a note and a confirmation", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${live}/entries`));
    await page.getByRole("button", { name: "Change Nguyen / Silva" }).click();
    await page.getByRole("menuitem", { name: "Move to the waitlist" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Why").fill("Payment incomplete at the deadline");
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(
      dialog.getByText("Move Nguyen / Silva to the waitlist?"),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Move to the waitlist" }).click();
    await expect(dialog).toBeHidden();
    // Read the entries again from the server (the demo keeps the change in a
    // cookie), so the check does not race the refresh after the action.
    await page.reload();
    await expect(
      page.getByRole("list", { name: "Open doubles: the waitlist" }),
    ).toContainText("Nguyen / Silva");
  });

  test("a refund says who gets what before it happens", async ({ page }) => {
    // The club owner holds payments:write in demo mode.
    await as(page, "club-owner");
    await page.goto(hq(`/events/${live}/money`));
    const orders = page.getByRole("region", { name: /^Orders/ });
    // One named order, not "the first row": the list re-renders after the refund.
    const first = orders.getByRole("listitem").filter({ hasText: "Maya Chen" });
    await expect(first).toHaveCount(1);
    await expect(first).toContainText("to the card they paid with");
    await first.getByRole("button", { name: "Refund" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Injured before the event");
    await dialog.getByRole("button", { name: "Review refund" }).click();
    // The strong confirmation restates the amount, who gets it and that it is final.
    await expect(dialog.getByRole("definition").first()).toContainText(
      "to the card they paid with",
    );
    await expect(dialog.getByText(/can't be undone/)).toBeVisible();
    await dialog.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(first).toContainText("Refunded", { timeout: 15_000 });
  });

  test("a coach sees the event but not its money", async ({ page }) => {
    await as(page, "coach");
    await page.goto(hq(`/events/${live}`));
    await expect(
      page.getByRole("heading", { name: "Harbor Doubles Classic", level: 1 }),
    ).toBeVisible();
    const main = page.getByRole("main");
    // None of the club's money on the event, and no Money tab. The one
    // amount a coach sees is the prize table the club published: never the
    // entry fees behind it, and never what a team is owed.
    await expect(main.locator(".ev-objhead")).not.toContainText("$");
    await expect(main).not.toContainText("Net");
    const prizes = main.getByRole("region", { name: "Prize money" });
    await expect(prizes).toContainText("Prize pool");
    await expect(prizes.locator("[data-prize-fees]")).toHaveCount(0);
    await expect(
      prizes.getByRole("region", { name: "Prize awards" }),
    ).toHaveCount(0);
    await expect(main.locator(".ev-grid")).not.toContainText("$");
    await expect(
      main.getByRole("link", { name: "Money", exact: true }),
    ).toHaveCount(0);
    await page.goto(hq(`/events/${live}/entries`));
    await expect(main.getByText("Chen / Smith")).toBeVisible();
    await expect(main).not.toContainText("$");
    await page.goto(hq(`/events/${live}/money`));
    await expect(main.getByText(/have access to Event money/)).toBeVisible();
    await expect(main).not.toContainText("$");
  });

  test("division controls sit inside the event and say what a bigger field changes", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${draftDoubles}/entries`));
    await page.getByRole("link", { name: "Division controls" }).first().click();
    await expect(page).toHaveURL(
      new RegExp(`/events/${draftDoubles}/divisions/${coedDoubles}$`),
    );
    // The event's own header and tabs stay, with a way back.
    await expect(
      page.getByRole("heading", { name: "Thursday Night Doubles", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "All divisions" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Getting the division ready" }),
    ).toContainText("Entries not open yet");
    await page.getByRole("button", { name: "Make the field bigger" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Room for").fill("14");
    await dialog.getByLabel("Why").fill("Two more courts this season");
    await expect(dialog.getByRole("status")).toContainText(
      "Nobody fully paid is waiting",
    );
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(
      dialog.getByText("Room for 14 in Coed doubles?"),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Make it bigger" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/of 14 teams/).first()).toBeVisible();
    await noOverflow(page);
  });

  test("players change teams by dragging or from the Move button, with Undo", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${draftDoubles}/divisions/${coedDoubles}`));
    const board = page.getByRole("list", {
      name: "Coed doubles: players by team",
    });
    const teams = board.locator(":scope > li");
    await expect(teams.nth(0)).toContainText("Noah Kim");

    // Drag Noah by the handle onto Mateo: the two change places.
    const grip = teams.nth(0).locator("[data-drop-player] > span").first();
    const target = teams.nth(1).getByText("Mateo Silva");
    await target.scrollIntoViewIfNeeded();
    const from = (await grip.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 10, to.y + 5, { steps: 8 });
    await page.mouse.up();
    await expect(teams.nth(0)).toContainText("Mateo Silva");
    await expect(teams.nth(1)).toContainText("Noah Kim");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(teams.nth(0)).toContainText("Noah Kim");
    await expect(teams.nth(1)).toContainText("Mateo Silva");

    // The same with the keyboard only.
    await board.getByRole("button", { name: "Move Liam Torres" }).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Move Liam Torres" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("To").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: /Nguyen \/ Silva/ }).press("Enter");
    await expect(
      dialog.getByRole("button", { name: "Move player" }),
    ).toBeDisabled();
    await dialog.getByLabel("Changes places with").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: "Sofia Nguyen" }).press("Enter");
    await dialog.getByRole("button", { name: "Change places" }).press("Enter");
    await expect(teams.nth(0)).toContainText("Sofia Nguyen");
    await expect(teams.nth(1)).toContainText("Liam Torres");
    await noOverflow(page);
  });

  test("a team is named, renamed back with Undo, and can't take another's name", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${draftDoubles}/divisions/${coedDoubles}`));
    const board = page.getByRole("list", {
      name: "Coed doubles: players by team",
    });
    const teams = board.locator(":scope > li");
    const heading = (at: number) => teams.nth(at).getByRole("heading");
    const before = (await heading(0).textContent())!;

    await teams
      .nth(0)
      .getByRole("button", { name: /^Name / })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Team name").fill("Twin Palms");
    await page.keyboard.press("Enter");
    await expect(heading(0)).toContainText("Twin Palms");
    await expect(
      teams.nth(0).getByRole("button", { name: "Rename Twin Palms" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(heading(0)).toHaveText(before);

    await teams
      .nth(0)
      .getByRole("button", { name: /^Name / })
      .click();
    await dialog.getByLabel("Team name").fill("nguyen / silva");
    await dialog.getByRole("button", { name: "Save name" }).click();
    await expect(dialog).toContainText("There is already a team called");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(heading(0)).toHaveText(before);
    await noOverflow(page);
  });

  test("a pasted team list is checked team by team before anything is added", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${draftDoubles}/divisions/${coedDoubles}`));
    await page.getByRole("button", { name: "Paste a team list" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Your list").fill("just some words");
    await dialog.getByRole("button", { name: "Read the list" }).click();
    await expect(dialog).toContainText("We couldn't find teams in this list");
    await dialog
      .getByLabel("Your list")
      .fill(
        "\tTeam 1 (Twin Palms)\tTeam 2\nOpen\tRobin Vale (XL)\tRobin Vale\nSetter\tMaya Chen\tPat Quill",
      );
    await dialog.getByRole("button", { name: "Read the list" }).click();
    await expect(dialog).toContainText("Robin Vale is on 2 teams");
    await expect(dialog).toContainText("1 player matched to your club");
    await expect(dialog).toContainText("Notes in brackets are left out: XL");
    const next = dialog.getByRole("button", { name: "Review and add" });
    await expect(next).toBeDisabled();
    await dialog
      .getByRole("radio", { name: /Different people with the same name/ })
      .click();
    await next.click();
    await expect(dialog).toContainText("Add 2 teams to Coed doubles?");
    await expect(dialog).toContainText("Nobody is messaged or charged.");
    await noOverflow(page);
  });

  test("correcting a result says it changes the standings and the bracket", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${live}/divisions/${openDoubles}`));
    await expect(page.getByRole("heading", { name: "Pools" })).toBeVisible();
    await page.getByRole("button", { name: "Correct result" }).first().click();
    const dialog = page.getByRole("dialog");
    // A correction is kept with its reason.
    await expect(dialog.getByRole("button", { name: "Review" })).toBeDisabled();
    await dialog.getByLabel("Why").fill("Scorer swapped the sets.");
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(dialog).toContainText(
      "The result updates the standings and the bracket.",
    );
    await expect(
      dialog.getByRole("button", { name: "Record result" }),
    ).toBeVisible();
  });

  test("a player match: check-in with Undo, and no money for a coach", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/matches/${playerMatch}`));
    await expect(
      page.getByRole("heading", { name: "Evening doubles", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText("$45.00");
    await page.getByRole("button", { name: "Ava is here" }).click();
    await expect(page.getByText("Ava Patel is here")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Undo Ava here" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Undo Ava here" }),
    ).toBeVisible();
    await noOverflow(page);

    await as(page, "coach");
    await page.goto(hq(`/events/matches/${playerMatch}`));
    const main = page.getByRole("main");
    await expect(main.getByText("Liam Torres")).toBeVisible();
    await expect(main).not.toContainText("$");
    await page.goto(hq(`/events/${live}/divisions/${openDoubles}`));
    await expect(main.getByText("Chen / Smith").first()).toBeVisible();
    await expect(main).not.toContainText("$");
  });
});
