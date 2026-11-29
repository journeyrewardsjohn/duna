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
const draftLeague = "7e000000-0000-4000-8000-000000000002";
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
    await page.goto(hq("/events?type=league&view=drafts"));
    await expect(
      page.getByRole("heading", { name: "Leagues", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Thursday night league/ }),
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
    await expect(
      page.getByRole("heading", { name: "Getting to game day" }),
    ).toBeVisible();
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
    // No amounts anywhere on the event, and no Money tab.
    await expect(main).not.toContainText("$");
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

  test("the studio checks each step, keeps the draft, and says what publishing makes public", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq("/events/create"));
    await page.getByRole("button", { name: "Fill it in yourself" }).click();
    await expect(
      page.getByRole("heading", { name: "Basics", level: 2 }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Still to do here" }),
    ).toContainText("Give the event a name of at least 3 letters.");
    await page
      .getByLabel("Event name", { exact: true })
      .fill("Harbor Winter Open");
    await page
      .getByLabel("One-line summary")
      .fill("Two divisions on the sand.");
    const summary = page.getByRole("complementary", {
      name: "What will be created",
    });
    await expect(summary).toContainText("Tournament: Harbor Winter Open");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByRole("heading", { name: "Divisions and fees", level: 2 }),
    ).toBeVisible();
    // No fee is invented: moving on asks for one.
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Still to do here" }),
    ).toContainText("Set Open's entry fee (0 if it's free).");
    await page.getByLabel("Entry fee").fill("0");
    await page.getByLabel("Entry fee").blur();
    await expect(summary).toContainText("Open: Free");
    await noOverflow(page);

    // Left and resumed: the demo club keeps it in this browser.
    await expect(page.getByText(/Kept in this browser at/)).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "Pick up where you left off" })
      .click();
    await expect(page.getByLabel("Event name", { exact: true })).toHaveValue(
      "Harbor Winter Open",
    );

    await page
      .getByRole("navigation", { name: "Steps" })
      .getByRole("button", { name: /Review/ })
      .click();
    const publicPart = page.getByRole("region", { name: "When you publish" });
    await expect(publicPart).toContainText(
      "The public page for Harbor Winter Open",
    );
    await expect(publicPart).toContainText(
      "Open: open to enter, Free, up to 16 teams.",
    );
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("Publish Harbor Winter Open?");
    await expect(question).toContainText("Entries stay open until it starts.");
    await question
      .getByRole("button", { name: "Publish and open entries" })
      .click();
    // The demo club never publishes; it says so and nothing changes.
    await expect(
      page.getByText(
        "The demo club can't publish new events. Nothing was published.",
      ),
    ).toBeVisible();
  });

  test("division controls sit inside the event and say what a bigger field changes", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${draftLeague}/entries`));
    await page.getByRole("link", { name: "Division controls" }).first().click();
    await expect(page).toHaveURL(
      new RegExp(`/events/${draftLeague}/divisions/${coedDoubles}$`),
    );
    // The event's own header and tabs stay, with a way back.
    await expect(
      page.getByRole("heading", { name: "Thursday night league", level: 1 }),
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

  test("correcting a result says it changes the standings and the bracket", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await page.goto(hq(`/events/${live}/divisions/${openDoubles}`));
    await expect(page.getByRole("heading", { name: "Pools" })).toBeVisible();
    await page.getByRole("button", { name: "Correct result" }).first().click();
    const dialog = page.getByRole("dialog");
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
