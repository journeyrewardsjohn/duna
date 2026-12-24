import { expect, hq, test } from "./support/fixtures";
import {
  expectNoLayoutShift,
  expectPageReady,
  expectToast,
  fillForm,
  openHqArea,
  pressAndConfirm,
} from "./support/moves";

/**
 * Club owner / director: journeys CO-1 … CO-14 of
 * docs/plan/persona-journeys.md. A `test.fixme` names the work package that
 * makes the step pass; that package removes the `fixme`.
 */
test.use({ persona: "club-owner" });

test.describe("CO-1 Sign up and open the club's workspace", () => {
  test("CO-1.1 The club landing page leads to sign-up", async ({ page }) => {
    await page.goto("/run-your-club");
    await expectPageReady(page, /Run the whole club/);
    await page.goto("/sign-up");
    await expect(
      page.getByRole("link", { name: "Create my Duna account" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  });

  test.fixme("CO-1.2 Create the account and name the organisation, landing in the first run [S1]", async () => {
    // Expected: the secure sign-up hand-off returns to HQ's first run with the
    // organisation created and the switcher showing it. Demo mode has no
    // identity provider, so this runs once S1 gives demo a stand-in hand-off.
  });

  test("CO-1.3 HQ's first run opens for the new organisation", async ({
    page,
  }) => {
    await page.goto(hq("/setup/start"));
    await expectPageReady(page, /^Let.s set up /);
    await expect(
      page.getByRole("heading", { name: "Do you have a website?" }),
    ).toBeVisible();
    await expectNoLayoutShift(page);
  });
});

test.describe("CO-2 Set up the club from its website", () => {
  test("CO-2.1 Enter the club's website and Duna reads it", async ({
    page,
  }) => {
    await page
      .context()
      .addCookies([{ name: "duna-demo-setup", value: "fresh", url: hq("/") }]);
    await page.goto(hq("/setup/start"));
    await page.getByLabel("Your club's website").fill("club.example");
    await page.getByRole("button", { name: "Read my website" }).click();
    // A Rally loader and the pages being read, by name.
    await expect(
      page.getByRole("button", { name: "Stop reading" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Review what Duna found" })
      .click({ timeout: 20_000 });
    for (const group of [
      "Identity and brand",
      "Contact and hours",
      "Places and courts",
      "Offerings and prices",
    ]) {
      await expect(page.getByRole("heading", { name: group })).toBeVisible();
    }
  });
  test("CO-2.2 Review each proposal with Keep, Edit or Skip", async ({
    page,
  }) => {
    await page
      .context()
      .addCookies([{ name: "duna-demo-setup", value: "fresh", url: hq("/") }]);
    await page.goto(hq("/setup/start?path=website"));
    await page.getByLabel("Your club's website").fill("club.example");
    await page.getByRole("button", { name: "Read my website" }).click();
    await page
      .getByRole("button", { name: "Review what Duna found" })
      .click({ timeout: 20_000 });
    // Nothing applies until the person confirms.
    await expect(page.locator("article[data-decision='applied']")).toHaveCount(
      0,
    );
    const venue = page.locator("article", {
      has: page.getByRole("heading", { name: "Venue", exact: true }),
    });
    // Edit opens the same form a person fills.
    await venue.getByRole("button", { name: "Edit" }).click();
    await venue.getByLabel("Place name").fill("North beach");
    await venue.getByRole("button", { name: "Keep my edit" }).click();
    await expect(venue).toContainText("You edited this");
    const team = page.locator("article", {
      has: page.getByRole("heading", { name: "Head coach", exact: true }),
    });
    await team.getByRole("button", { name: "Skip" }).click();
    await expect(team).toContainText("Skipped");
    await expect(
      page.getByRole("complementary", { name: "What Apply will do" }),
    ).toContainText("Creates a draft place");
  });
  test("CO-2.3 Club setup shows what is left, one decision at a time", async ({
    page,
  }) => {
    await openHqArea(page, "Club setup");
    await expect(
      page.getByRole("heading", { name: "What's left" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Set up payments" }).first(),
    ).toBeVisible();
  });
});

test.describe("CO-3 Connect payments (Duna Pay)", () => {
  test("CO-3.1 Money leads to Duna Pay setup", async ({ page }) => {
    await page.goto(hq("/money/setup"));
    await expect(page).toHaveURL(/\/money\/duna-pay$/);
    await expectPageReady(page, "Duna Pay");
    await expect(
      page.getByRole("navigation", { name: "Duna Pay setup" }),
    ).toBeVisible();
  });
  test("CO-3.2 See the account status and what verification needs (not configured without keys) [B2, H10]", async ({
    page,
  }) => {
    // Demo has no payment keys: one of the six statuses, what is wrong, and
    // the honest "can't connect here yet" instead of a link that can't open.
    await page.goto(hq("/money/duna-pay"));
    await expectPageReady(page, "Duna Pay");
    const card = page.getByRole("region", { name: "Where you stand" });
    await expect(card).toContainText("Action needed");
    await expect(card).toContainText("Bank account was declined");
    await expect(
      page.getByText("Duna Pay isn't switched on for your club yet"),
    ).toBeVisible();
    await page.goto(hq("/money/duna-pay/verify"));
    await expectPageReady(page, "Verify your identity");
    await expect(
      page.getByText("Identity verification isn't set up yet"),
    ).toBeVisible();
  });
  test("CO-3.3 Choose the payout schedule and the refund policy [H10]", async ({
    page,
  }) => {
    await page.goto(hq("/money/payouts"));
    await expectPageReady(page, "Payouts");
    const schedule = page.getByRole("form", { name: "Payout schedule" });
    await schedule.getByLabel("How often").click();
    await page.getByRole("option", { name: "once a week" }).click();
    await pressAndConfirm(
      page,
      schedule.getByRole("button", { name: "Save payout schedule" }),
      "strong",
      {
        confirmButton: "Change payout schedule",
        restates: [/once a week|Every/i, /Takes effect from the next payout/],
      },
    );
    await expectToast(page, /Payout schedule saved/);
    await page.goto(hq("/money/refund-policies"));
    await expectPageReady(page, "Refunds");
    await page.getByRole("button", { name: "Add a refund policy" }).click();
    await expect(page.getByLabel("Terms")).toHaveValue("[club policy]");
  });
});

test.describe("CO-4 Add places and courts", () => {
  test("CO-4.1 Start adding a venue by describing it or by hand", async ({
    page,
  }) => {
    await page.goto(hq("/setup/places/create"));
    await expectPageReady(page, "Add venue");
    await expect(
      page.getByRole("textbox", { name: "What would you like to create?" }),
    ).toBeVisible();
    await expect(page.getByRole("form", { name: "New place" })).toBeVisible();
  });
  test("CO-4.2 The place lists its courts with surface and lights", async ({
    page,
  }) => {
    await page.goto(hq("/setup/places"));
    await page
      .getByRole("link", { name: /Beach Elite Training Center/ })
      .click();
    await expectPageReady(page, "Beach Elite Training Center");
    const courts = page.getByRole("region", { name: "Courts" });
    await expect(courts).toContainText("Championship Court");
    await expect(courts).toContainText(/Sand · Lit after dark/);
    await expect(
      courts.getByRole("link", { name: "Add a court" }),
    ).toBeVisible();
  });
  test.fixme("CO-4.3 Set opening hours, layout and court orientation [H11, B11]", async () => {
    // Expected: hours per weekday; orientation feeds wind-on-court.
  });
});

test.describe("CO-5 Publish a lesson and a program", () => {
  test.fixme("CO-5.1 Create a private lesson offering with price and capacity [H9]", async () => {
    // Expected: Offerings › new; price in minor units with currency.
  });
  test.fixme("CO-5.2 Publish it through the payments-ready gate with a confirm [H10, S4]", async () => {
    // Expected: tier 1 confirm "Publish to your club page"; blocked with the
    // reason while Duna Pay is not ready.
  });
  test("CO-5.3 Create a training program from a sentence and review the proposal [B4, H6]", async ({
    page,
  }) => {
    await page.goto(hq("/training/programs/create"));
    await expectPageReady(page, "New program");
    await page
      .getByRole("textbox", { name: "Describe the season in one sentence" })
      .fill(
        "U16 girls, Tuesdays and Thursdays 5 to 7 and Saturdays 9 to 11, 6 January to 28 March, no practice 14 February",
      );
    await page.getByRole("button", { name: "Read it" }).click();
    // Weekdays with their own times, dates off and coaches, all editable.
    await expect(page.getByLabel("Saturday starts")).toHaveValue("09:00");
    await expect(page.getByRole("list", { name: "Dates off" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Coaches" })).toBeVisible();
    // Nothing is saved until the person confirms.
    await expect(page.getByText("Saving creates a draft only")).toBeVisible();
    await expect(page).toHaveURL(/\/training\/programs\/create$/);
  });
  test("CO-5.4 Publish the program with its linked offering [H6]", async ({
    page,
  }) => {
    await page.goto(
      hq("/training/programs/d0060000-0000-4000-8000-000000000002"),
    );
    await expectPageReady(page, "Spring juniors");
    await pressAndConfirm(
      page,
      page.getByRole("button", { name: "Activate", exact: true }),
      "confirm",
      { confirmButton: /^Activate and create/ },
    );
    await expectToast(page, "Spring juniors is active");
    await page.goto(
      hq("/training/programs/d0060000-0000-4000-8000-000000000001/settings"),
    );
    await expect(
      page.getByRole("link", { name: "Open the offering" }),
    ).toBeVisible();
  });
  test.fixme("CO-5.5 The lesson and the program appear on the public club page [P4]", async () => {});
});

test.describe("CO-6 Invite a coach", () => {
  test("CO-6.1 Start a coach's invitation: name, contact, role and classification", async ({
    page,
  }) => {
    await openHqArea(page, "Team");
    await page.getByRole("link", { name: "Invite someone" }).first().click();
    await expectPageReady(page, "Invite someone");
    await page.getByRole("textbox", { name: "Name" }).fill("Jordan Coach");
    await expect(page.getByRole("radio", { name: /^Coach/ })).toBeChecked();
    await expect(
      page.getByRole("radio", { name: "Contractor (1099)" }),
    ).toBeChecked();
    await expect(page.getByText(/with your own adviser/).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Review invitation" }),
    ).toBeVisible();
  });
  test("CO-6.2 Review who, how and as what, then send once", async ({
    page,
  }) => {
    await page.goto(hq("/team/invite"));
    await expectPageReady(page, "Invite someone");
    await page.getByRole("textbox", { name: "Name" }).fill("Jordan Coach");
    await page
      .getByRole("textbox", { name: /Email or mobile/ })
      .fill("jordan@example.com");
    await page.getByRole("button", { name: "Review invitation" }).click();
    const review = page.getByRole("region", { name: "Check before it goes" });
    await expect(review).toContainText("by email to jordan@example.com");
    await expect(review).toContainText("Coach");
    await review
      .getByRole("button", { name: "Send invitation to Jordan" })
      .click();
    // Demo has no connected database or delivery provider: the honest state.
    await expect(
      page
        .getByText(
          /isn't (available|set up) yet|Invitation sent|Invitation created/,
        )
        .first(),
    ).toBeVisible();
  });
  test.fixme("CO-6.3 The coach accepts and shows as active in Team [H5]", async () => {});
});

test.describe("CO-7 See a booking arrive", () => {
  test("CO-7.1 Today lists today's sessions with how full they are", async ({
    page,
  }) => {
    await openHqArea(page, "Today");
    const row = page
      .getByRole("region", { name: "Schedule" })
      .locator("li.today-row")
      .filter({ hasText: "Sunset doubles training" });
    await expect(
      row.getByRole("link", { name: "Sunset doubles training", exact: true }),
    ).toBeVisible();
    await expect(
      row.getByRole("progressbar", { name: /\d+ of \d+ joined/ }),
    ).toBeVisible();
  });
  test("CO-7.2 Schedule shows the day by court and by coach", async ({
    page,
  }) => {
    await openHqArea(page, "Schedule");
    await expect(
      page.getByRole("button", { name: "Courts", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Coaches", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Coaches", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  test.fixme("CO-7.3 A new booking arrives as a notification and lands in Today without a reload [S1, H1]", async () => {});
});

test.describe("CO-8 Message the roster", () => {
  test("CO-8.1 The inbox opens with the club's threads", async ({ page }) => {
    await openHqArea(page, "Inbox");
    await expect(
      page.getByRole("searchbox", { name: "Search conversations" }),
    ).toBeVisible();
  });
  test("CO-8.2 Write to a session's roster from the Send card, seeing each person's channel [H3, B7]", async ({
    page,
  }) => {
    await openHqArea(page, "Inbox");
    await page
      .getByRole("link", { name: /Saturday clinic · Beginners/ })
      .click();
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Courts 3 and 4 are dry again: clinic is back on at 4 PM.");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    const review = page.getByRole("region", { name: "Send review" });
    await expect(review).toBeVisible();
    const who = review.getByRole("list", { name: "Who gets it" });
    // One channel per person, and who can't be reached says why.
    await expect(who.getByText("Duna app")).toBeVisible();
    await expect(who.getByText("WhatsApp")).toBeVisible();
    await expect(
      who.getByText("Has no Duna account they can sign in to yet"),
    ).toBeVisible();
    // Reviewing sent nothing.
    await expect(
      page.getByRole("list", { name: "Each person's delivery" }),
    ).toHaveCount(0);
  });
  test("CO-8.3 Confirm 'Send to N people' and see each person's delivery [H3]", async ({
    page,
  }) => {
    await openHqArea(page, "Inbox");
    await page
      .getByRole("link", { name: /Saturday clinic · Beginners/ })
      .click();
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Courts 3 and 4 are dry again: clinic is back on at 4 PM.");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await pressAndConfirm(
      page,
      page
        .getByRole("region", { name: "Send review" })
        .getByRole("button", { name: "Send to 2 people" }),
      "confirm",
      { confirmButton: "Send to 2 people" },
    );
    await expect(
      page.getByRole("list", { name: "Each person's delivery" }),
    ).toBeVisible();
  });
});

test.describe("CO-9 Refund a booking", () => {
  test("CO-9.1 Find the booking's payment in Money › Transactions", async ({
    page,
  }) => {
    await page.goto(hq("/money/transactions"));
    await expectPageReady(page, "Transactions");
    await expect(
      page.getByRole("searchbox", { name: "Search transactions" }),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: "Sales and payments" }),
    ).toBeVisible();
  });
  test("CO-9.2 Open the transaction", async ({ page }) => {
    await page.goto(hq("/money/transactions"));
    await page
      .getByRole("link", { name: /^Open .* transaction$/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/money\/transactions\/[^/]+$/);
    await expectPageReady(page);
  });
  test("CO-9.3 Refund it with a strong confirm that restates amount, person and consequence [H10, B2]", async ({
    page,
  }) => {
    await page.goto(hq("/money/transactions"));
    await page
      .getByRole("link", { name: /^Open Junior program .* transaction$/ })
      .click();
    await expectPageReady(page, "Junior program · 8 weeks");
    await page.getByRole("button", { name: "Refund this sale" }).click();
    await page.getByLabel("Reason").fill("Coach was ill for two sessions");
    await page.getByRole("button", { name: "Review refund" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("$240.00 (USD)");
    await expect(dialog).toContainText("Theo Park, to the card they paid with");
    await expect(dialog).toContainText("A refund cannot be undone.");
    await expect(
      dialog.getByRole("button", { name: "Refund $240.00" }),
    ).toHaveAttribute("data-agent-confirm", /Refunds \$240\.00 to Theo Park/);
    // The refund itself needs the connected database (B2); demo has none.
  });
  test.fixme("CO-9.4 The person is told, and the refund shows in their wallet [B7, P6]", async () => {});
});

test.describe("CO-10 See a payout", () => {
  test("CO-10.1 Money shows the balance and the payout rhythm", async ({
    page,
  }) => {
    await openHqArea(page, "Money");
    await expect(
      page.getByRole("group", { name: "Ready to pay out" }),
    ).toContainText("Every business day");
    await expect(
      page.getByRole("button", { name: "Request a payout" }),
    ).toBeVisible();
  });
  test("CO-10.2 Open a payout and see its arrival date and the payments in it [H10, B2]", async ({
    page,
  }) => {
    await page.goto(hq("/money/payouts"));
    await page
      .getByRole("list", { name: "Payouts" })
      .getByRole("link")
      .first()
      .click();
    await expect(page).toHaveURL(/\/money\/payouts\/[^/]+$/);
    await expectPageReady(page, /^Payout to /);
    await expect(page.getByText("Expected", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Sales in this payout" }),
    ).toBeVisible();
  });
});

test.describe("CO-11 Ask Duna to do it", () => {
  test("CO-11.1 Today offers Ask Duna for a task", async ({ page }) => {
    await openHqArea(page, "Today");
    await expect(
      page.getByRole("textbox", { name: "What would you like Duna to do?" }),
    ).toBeVisible();
  });
  test("CO-11.2 Ask Duna opens as a docked panel from the top bar or Cmd+J", async ({
    page,
  }) => {
    await openHqArea(page, "Today");
    const panel = page.getByRole("complementary", { name: "Ask Duna" });
    await page.getByRole("button", { name: "Ask Duna" }).first().click();
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(panel).toBeVisible();
    // Demo mode: the honest state instead of a request that would fail.
    await expect(panel.getByText("Ask Duna isn't set up yet")).toBeVisible();
  });
  test.fixme("CO-11.3 Ask Duna fills the same form a person uses and applies only after a confirm [S4]", async () => {});
});

test.describe("CO-12 Grow: reports, marketing and the website", () => {
  test("CO-12.1 Reports open", async ({ page }) => {
    await openHqArea(page, "Reports");
  });
  test("CO-12.2 Send a campaign to an audience after a confirm restating the count", async ({
    page,
  }) => {
    await openHqArea(page, "Marketing");
    await page.getByRole("link", { name: "New campaign" }).first().click();
    await expectPageReady(page, "New campaign");
    await fillForm(page, {
      "Campaign name": "Spring clinics",
      Audience: { option: "Active players · 3 people" },
      Message: "Spring clinics start on Monday. Book in the Duna app.",
    });
    await page.getByRole("button", { name: "Review who gets it" }).click();
    // The review: who gets it on which channel. Nothing is sent yet.
    const reached = page.getByRole("list", { name: "People who get it" });
    await expect(reached).toContainText("Duna app");
    await expect(reached).toContainText("Maya Chen");
    await expect(page.getByText(/Nothing has been sent/)).toBeVisible();
    await pressAndConfirm(
      page,
      page.getByRole("button", { name: "Send campaign" }),
      "confirm",
      { confirmButton: /^Send to \d+ (person|people)$/ },
    );
    await expectToast(page, /^Sent to \d+ (person|people)/);
    await expect(page).toHaveURL(/\/marketing\/campaigns\//);
    // The new page's title streams in after the client navigation.
    await expect(page).toHaveTitle(/Campaign/);
    await expect(
      page.getByRole("list", { name: "Delivery to each person" }),
    ).toContainText("Maya Chen");
  });
  test("CO-12.3 Change the website, preview it and publish after a confirm", async ({
    page,
  }) => {
    await openHqArea(page, "Website");
    // Undo exists: the latest version can be taken back.
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await page
      .getByLabel("What should change on your website?")
      .fill("Say that winter leagues start 6 January.");
    await page.getByRole("button", { name: "Make a preview" }).click();
    await expect(page.getByText("Duna is working on it").first()).toBeVisible();
    // The demo club keeps nothing, so a change that is ready stands in for it.
    await openHqArea(page, "Website");
    await page
      .getByRole("link", { name: /New hero photo and a clearer Book button/ })
      .click();
    await expect(page.getByText("Ready to review")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Open the preview" }),
    ).toBeVisible();
    await pressAndConfirm(
      page,
      page.getByRole("button", { name: "Publish", exact: true }),
      "confirm",
      { confirmButton: "Put it live" },
    );
    await expectToast(page, "Going live. It takes a minute or two");
  });
});

test.describe("CO-13 Identity chrome", () => {
  test("CO-13.1 Switch organisation and create a new one from the switcher", async ({
    page,
  }) => {
    await openHqArea(page, "Today");
    await page.getByRole("button", { name: /Switch club\. Current:/ }).click();
    const menu = page.getByRole("menu");
    await expect(
      menu.getByRole("menuitem", { name: /Current organisation/ }),
    ).toBeVisible();
    await menu
      .getByRole("menuitem", { name: "Create new organisation" })
      .click();
    await expect(page).toHaveURL(/\/setup\/start\?mode=create$/);
    await expectPageReady(page);
  });

  test.describe("as a player", () => {
    test.use({ persona: "player" });
    test("CO-13.2 A coach or player who opens an owner page sees 'You need access', not an error page", async ({
      page,
    }) => {
      await page.goto(hq("/"));
      await expect(
        page.getByText("You don't have access to Duna HQ"),
      ).toBeVisible();
      await expect(
        page.getByText(/This page didn.t load|couldn.t load/),
      ).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Open Duna" })).toBeVisible();
    });
  });
});

test.describe("CO-14 Pay the team", () => {
  test("CO-14.1 Run a pay period for coaches and export it", async ({
    page,
  }) => {
    await openHqArea(page, "Team");
    await page
      .getByRole("navigation", { name: "Team" })
      .getByRole("link", { name: "Pay" })
      .click();
    await expectPageReady(page, "Team pay");
    await pressAndConfirm(
      page,
      page.getByRole("button", { name: "Work out pay" }).first(),
      "confirm",
      { confirmButton: "Work out pay" },
    );
    await expectPageReady(page, "Pay run");
    await pressAndConfirm(
      page,
      page.getByRole("button", { name: "Approve the pay run" }),
      "strong",
      {
        confirmButton: "Approve the pay run",
        restates: ["Approval is final", "$", "Theo Park"],
      },
    );
    await expect(
      page.getByLabel("Totals").getByText("Approved", { exact: true }),
    ).toBeVisible();
    await pressAndConfirm(
      page,
      page.getByRole("button", { name: "Create the file" }),
      "confirm",
      { confirmButton: "Create the file" },
    );
    await expect(
      page.getByRole("link", { name: /Download the file/ }),
    ).toBeVisible();
  });
});

test.describe("CO-15 Group sessions that fill up", () => {
  test("CO-15.1 Sets the club booking rule as a sentence; offerings without their own rule show “Club default”", async ({
    page,
  }) => {
    await page.goto(hq("/offerings/settings"));
    await expectPageReady(page, "Booking rules");
    const fewest = page.getByLabel("Fewest players it runs with");
    await fewest.fill("4");
    await fewest.press("Tab");
    await expect(
      page.getByText(
        "That time is also the last moment players can cancel for free.",
      ),
    ).toBeVisible();
    await page.getByRole("button", { name: "Save the club's rule" }).click();
    await expectToast(page, "The club's booking rule saved");
    await page.goto(hq("/offerings"));
    await expect(
      page
        .getByRole("list", { name: "Offerings" })
        .getByText(/club default/)
        .first(),
    ).toBeVisible();
  });
  test("CO-15.2 Picks “Clinic” on an offering and enters a price ladder; sees the cliff warning and the live preview", async ({
    page,
  }) => {
    await page.goto(
      hq("/offerings/d0130000-0000-4000-8000-000000000103/group-size"),
    );
    await expectPageReady(page, "Small group training");
    await page
      .getByRole("button", { name: "Change for this offering" })
      .click();
    await page.getByRole("radio", { name: /^Clinic/ }).check();
    await expect(
      page.getByRole("switch", { name: "Price by group size" }),
    ).toBeChecked();
    await page.getByLabel("Row 1: credits each").fill("3");
    await page.getByRole("button", { name: "Add a group size" }).click();
    await page.getByLabel("Row 2: from how many players").fill("8");
    await page.getByLabel("Row 2: credits each").fill("1");
    await page.getByLabel("Row 2: credits each").press("Tab");
    await expect(
      page.getByText(/8th player lowers your total from 21 to 8 credits/),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Show a fix" }),
    ).toBeVisible();
    const preview = page.getByRole("complementary", {
      name: "What players see",
    });
    await expect(preview).toContainText("8 or more · 1 credit each");
  });
  test.fixme("CO-15.3 Opens Today; “At risk this week” lists a session with “Needs 2 by Thu 6:00 PM” [PART-7]", async () => {});
  test("CO-15.4 Cancels a thin session after a strong confirmation restating people and refunds; it shows “Cancelled”", async ({
    page,
  }) => {
    await page.goto(
      hq(
        "/offerings/d0130000-0000-4000-8000-000000000101/schedule?session=d0130000-0000-4000-8000-000000000001",
      ),
    );
    const panel = page.getByRole("dialog", { name: "Saturday semi-private" });
    await panel.getByRole("button", { name: "Cancel and refund" }).click();
    await panel
      .getByRole("button", { name: "Review the cancellation" })
      .click();
    await expect(panel).toContainText("Mara Lewis");
    await expect(panel).toContainText("4 credits back to wallets");
    await panel
      .getByRole("button", { name: "Cancel and refund 1 person" })
      .click();
    await expectToast(page, /Saturday semi-private cancelled/);
    await expect(
      page.getByRole("list", { name: "Sessions of Saturday semi-private" }),
    ).toContainText("Cancelled by");
  });
  test.fixme("CO-15.5 Asks Duna to make every clinic need 4 players; a proposal card shows before, after and affected sessions [PART-6]", async () => {});
});

test.describe("CO-16 Look after the club's people", () => {
  test("CO-16.1 Find a member by name or phone and see what needs attention", async ({
    page,
  }) => {
    await openHqArea(page, "People");
    await page.getByRole("searchbox", { name: "Search people" }).fill("0122");
    const list = page.getByRole("list", { name: "People" });
    await expect(
      list.getByRole("link", { name: "Jordan Smith" }),
    ).toBeVisible();
    await expect(list).toContainText("Payment failed");
    await page.getByRole("searchbox", { name: "Search people" }).fill("");
    await page.getByRole("button", { name: /^Needs attention, \d+$/ }).click();
    await expect(page).toHaveURL(/segment=attention/);
    await expect(list.getByRole("link", { name: "Maya Chen" })).toHaveCount(0);
  });

  test("CO-16.2 A junior's page says who the guardian is and shows no contact for the child", async ({
    page,
  }) => {
    await page.goto(hq("/people?segment=juniors"));
    await page
      .getByRole("list", { name: "People" })
      .getByRole("link", { name: "Ava Patel" })
      .click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]+$/);
    await expectPageReady(page, "Ava Patel");
    await expect(page.getByText(/^Junior\./).first()).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("@example.com");
    await page
      .getByRole("navigation", { name: "Ava Patel" })
      .getByRole("link", { name: "Family" })
      .click();
    await expect(page.getByText(/never contacts Ava directly/)).toBeVisible();
  });

  test("CO-16.3 Give a member credits through a strong confirmation that restates them", async ({
    page,
  }) => {
    await page.goto(
      hq("/people/10000000-0000-4000-8000-000000000201/memberships"),
    );
    await expectPageReady(page, "Maya Chen");
    const form = page.getByRole("form", { name: "Give credits" });
    await form.getByRole("spinbutton", { name: "Credits" }).fill("2");
    await form.getByRole("textbox", { name: "Why" }).fill("Rained-out clinic");
    await form.getByRole("button", { name: "Review credits" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Give Maya Chen 2 credits?");
    await expect(dialog).toContainText("2 credits");
    await expect(dialog).toContainText("Maya Chen");
    await dialog.getByRole("button", { name: "Don't give credits" }).click();
    await expect(dialog).toHaveCount(0);
  });
});
