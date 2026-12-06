import { expect, test, type Page } from "@playwright/test";

/**
 * Shared court bookings, join requests and open-match courts on the player
 * web app and in HQ, in demo mode (`@duna/core/demo/shared-bookings`
 * answers every procedure; its state lives in each server's memory).
 *
 * Because that state is shared by everything that talks to one server, the
 * suite runs at one width only, and each step that changes it (a nudge, a
 * vote, a waive) also passes when an earlier run already made the change:
 * the end state is what is checked.
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();
const zone = "America/Los_Angeles";

/** Set to save each surface as pictures for review. */
const shots = process.env.SHARED_SCREENSHOT_DIR;

/** Any currency amount. */
const CURRENCY = /\$\s?\d/;

async function signIn(page: Page, persona: string) {
  await page.context().addCookies(
    [webBaseUrl, hqBaseUrl].map((url) => ({
      name: "duna-demo-persona",
      value: persona,
      url,
    })),
  );
}

async function shot(page: Page, name: string) {
  if (!shots) return;
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Light and dark, desktop and 390 px, of the page as it stands. */
async function shotAll(page: Page, name: string) {
  if (!shots) return;
  const size = page.viewportSize();
  for (const [label, width, height] of [
    ["desktop", 1440, 900],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        document.body.dataset.theme = theme;
      }, scheme);
      await page.waitForTimeout(150);
      await shot(page, `${name}-${label}-${scheme}`);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
    document.body.dataset.theme = "light";
  });
  if (size) await page.setViewportSize(size);
}

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
}

function placeDate(offset: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
    new Date(Date.now() + offset * 86_400_000),
  );
}

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Demo state is shared by the server: one width only.",
  );
});

test.describe("player web", () => {
  test("Play shows the shared bookings, most urgent first, each with one next action; a nudge then goes", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto("/app/play");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Your plans",
    );
    const cards = page.getByTestId("shared-booking");
    await expect(cards).toHaveCount(3);

    // 1. A balance the automatic charge could not take: pay it now.
    const balance = cards.nth(0);
    await expect(
      balance.getByRole("button", { name: "Pay $40.00 now" }),
    ).toBeVisible();
    await expect(balance).toContainText("could not be charged $40.00");

    // 2. The player's own unpaid share, with the deadline and what follows.
    const share = cards.nth(1);
    await expect(
      share.getByRole("link", { name: "Pay my share · $18.00" }),
    ).toHaveAttribute("href", /\/app\/booking-invite\//);
    await expect(share).toContainText(
      "After that the owner is charged your share.",
    );
    await expect(share.getByRole("timer")).toContainText(/left|Time is up/);
    await expect(
      share.getByRole("list", { name: "Who has paid" }),
    ).toContainText("Not paid yet");

    // 3. The booking the player owns: two unpaid players to nudge.
    const owned = cards.nth(2);
    await expect(owned).toContainText("2 of 4 paid");
    await expect(owned).toContainText("Jonah Kim");
    await expect(owned).toContainText("$20.00");
    const nudge = owned.getByRole("button", { name: "Nudge 2 unpaid players" });
    await shotAll(page, "web-play");
    if (await nudge.isVisible()) {
      await nudge.click();
      const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
      await expect(dialog).toContainText("Nudge 2 unpaid players?");
      await dialog.getByRole("button", { name: "Send the reminder" }).click();
      await expect(
        page.getByText("Reminder sent to 2 players", { exact: true }),
      ).toBeVisible();
    }
    // Once nudged the action is gone; the owner's next one is to invite.
    await expect(nudge).toHaveCount(0);
    await expect(
      owned.getByRole("button", { name: "Invite players" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Nudge 2 unpaid players" }),
    ).toHaveCount(0);

    // The owner can take an unpaid player off, after a confirmation that
    // says where the share goes (dismissed here: nothing is removed).
    const ownedAgain = page.getByTestId("shared-booking").nth(2);
    await ownedAgain.getByRole("button", { name: "Remove Jonah Kim" }).click();
    const question = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(question).toContainText(
      "The removed player's share stays with the owner",
    );
    await question.getByRole("button", { name: "Keep them" }).click();

    // The rules open from the card, in Duna's own words.
    await ownedAgain
      .getByRole("button", { name: "How shared payment works" })
      .click();
    const rules = page.getByRole("dialog", {
      name: "How shared payment works",
    });
    await expect(rules).toContainText("How does shared payment work?");
    await expect(
      rules.getByRole("link", { name: "Read all the rules" }),
    ).toHaveAttribute("href", "/help/shared-bookings#shared-payment");
    await rules.getByRole("button", { name: "Done" }).click();

    // Updates: the server's notices, each leading to its place.
    const updates = page.getByRole("region", { name: /Updates/ });
    await expect(updates.getByRole("link")).toHaveCount(4);
    await expect(updates).toContainText("Leo Marin asked to join your match");
    await expectNoOverflow(page);
  });

  test("a court invitation to a shared booking says by when to pay and what happens after", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto("/app/play");
    await page
      .getByRole("link", { name: "Pay my share · $18.00" })
      .first()
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Sam Torres invited you to play",
    );
    await expect(page.getByTestId("invite-deadline")).toContainText(
      "Sam Torres is charged your share after that.",
    );
    await expect(page.getByText("Pay by", { exact: true })).toBeVisible();
    await expect(page.getByTestId("shared-booking")).toContainText(
      "3 of 4 paid",
    );
    // The page's own button pays; the card does not repeat it.
    await expect(
      page.getByRole("button", { name: "Pay my share: $18.00" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Pay my share · $18.00" }),
    ).toHaveCount(0);
    await shotAll(page, "web-invite");
    await expectNoOverflow(page);
  });

  test("a match shows its court line, and a request to join is approved to 2 of 2", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto("/events/golden-hour-fours");
    const court = page.getByTestId("match-court");
    await expect(court.getByTestId("match-court-line")).toHaveText(
      /^Court held until .+\. 1 more player to lock it\.$/,
    );
    await expect(court).toContainText("Court held");
    await expect(court).toContainText("3 of 4 confirmed");
    await expect(court).toContainText("Held until");
    await expect(court).toContainText("Cancels itself at");
    await court.getByRole("button", { name: "How open matches work" }).click();
    const rules = page.getByRole("dialog", { name: "How open matches work" });
    await expect(rules).toContainText(
      "When is the court held, and when is it released?",
    );
    await rules.getByRole("button", { name: "Done" }).click();

    const request = page.getByTestId("join-request");
    await expect(request).toContainText("Leo Marin");
    await expect(request).toContainText("Sand Rating 2.4");
    await expect(request).toContainText("this match is 3.0 to 4.0");
    await shotAll(page, "web-match");
    const approve = request.getByRole("button", { name: "Approve Leo Marin" });
    if (await approve.isVisible()) {
      await expect(request.getByTestId("join-request-tally")).toHaveText(
        "1 of 2 approvals",
      );
      await expect(
        request.getByRole("button", { name: "Decline Leo Marin" }),
      ).toBeVisible();
      await approve.click();
    }
    await expect(request.getByTestId("join-request-tally")).toHaveText(
      "2 of 2 approvals",
    );
    await expect(request).toContainText("Approved");
    await expect(approve).toHaveCount(0);
    await shot(page, "web-match-approved-desktop-light");
    await expectNoOverflow(page);
  });

  test("Messages lists Match requests first and opens the thread of request cards", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto("/app/messages");
    const item = page.getByTestId("match-requests-thread");
    await expect(item).toContainText("Match requests");
    await expect(
      page
        .getByRole("navigation", { name: "Message conversations" })
        .getByRole("link")
        .first(),
    ).toContainText("Match requests");
    await item.click();
    await expect(page).toHaveURL(/thread=match-requests/);
    await expect(
      page.getByRole("heading", { level: 2, name: "Match requests" }),
    ).toBeVisible();
    const card = page.getByTestId("join-request");
    await expect(card).toContainText("Leo Marin");
    await expect(card.getByTestId("join-request-tally")).toHaveText(
      /of 2 approvals/,
    );
    await expect(
      page.getByRole("link", { name: "Friday doubles" }),
    ).toHaveAttribute("href", /\/events\/pickup-/);
    await shotAll(page, "web-messages");
    await expectNoOverflow(page);
  });
});

test.describe("HQ", () => {
  test("settings: shared bookings are read, changed, saved and read again", async ({
    page,
  }) => {
    await signIn(page, "club-owner");
    await page.goto(hq("/settings"));
    await expect(
      page
        .getByRole("list", { name: "Club settings" })
        .getByRole("link", { name: /Shared bookings and open matches/ }),
    ).toHaveAttribute("href", "/settings/business#shared-bookings-title");

    await page.goto(hq("/settings/business"));
    const form = page.getByRole("form", {
      name: "Shared bookings and open matches",
    });
    await expect(
      form.getByRole("switch", { name: "Offer shared payment" }),
    ).toBeChecked();
    const grace = form.getByRole("textbox", {
      name: /Time to pay after a failed charge/,
    });
    const preview = form.getByTestId("shared-settings-preview");
    await expect(form).toContainText("Duna’s default is 48 hours.");
    // Read-only: what Duna fixes for every club.
    await expect(form).toContainText("2 hours after the booking ends");
    await expect(form).toContainText("7 days");
    await shotAll(page, "hq-settings");

    // Choose a value that differs from what is saved, whichever run this is.
    const before = await grace.inputValue();
    const next = before === "24" ? "36" : "24";
    await grace.fill(next);
    await grace.blur();
    // The rule, in Duna's words, follows the value as it changes.
    await expect(preview).toContainText(`They have ${next} hours to do so`);
    await form
      .getByRole("button", { name: "Save shared booking settings" })
      .click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await dialog.getByRole("button", { name: "Save these settings" }).click();
    await expect(
      page.getByText("Shared booking settings saved", { exact: true }),
    ).toBeVisible();

    await page.reload();
    await expect(
      page
        .getByRole("form", { name: "Shared bookings and open matches" })
        .getByRole("textbox", { name: /Time to pay after a failed charge/ }),
    ).toHaveValue(next);
    await page.goto(hq("/settings"));
    await expect(
      page.getByRole("list", { name: "Club settings" }),
    ).toContainText(`${next} h to pay after a failed charge`);
    await expectNoOverflow(page);
  });

  test("settings are read-only, with the reason, for a role that cannot manage payments", async ({
    page,
  }) => {
    await signIn(page, "coach");
    await page.goto(hq("/settings/business"));
    const form = page.getByRole("form", {
      name: "Shared bookings and open matches",
    });
    // A coach who may open this page reads the values and cannot change them.
    test.skip(
      (await form.count()) === 0,
      "This role cannot open Business details at all.",
    );
    await expect(form).toContainText("You can read these settings.");
    await expect(
      form.getByRole("switch", { name: "Offer shared payment" }),
    ).toBeDisabled();
    await expect(
      form.getByRole("button", { name: "Save shared booking settings" }),
    ).toHaveCount(0);
  });

  test("Money lists balances owed; one is waived with a reason", async ({
    page,
  }) => {
    await signIn(page, "club-owner");
    await page.goto(hq("/money"));
    const section = page.getByRole("region", { name: "Balances owed" });
    await expect(section).toBeVisible();
    await shotAll(page, "hq-balances");
    const rows = section.getByRole("listitem");
    const riley = rows.filter({ hasText: "Riley Chen" });
    const alex = rows.filter({ hasText: "Alex Morgan" });
    const target = (await riley.count()) > 0 ? riley : alex;
    test.skip(
      (await target.count()) === 0,
      "Both demo balances were waived by an earlier run on this server.",
    );
    const owner = (await riley.count()) > 0 ? "Riley Chen" : "Alex Morgan";
    await expect(target).toContainText(CURRENCY);
    await expect(target).toContainText("since");
    await expect(target).toContainText(/Owed|Asked to pay/);
    const before = await rows.count();

    await target
      .getByRole("button", { name: `Waive the balance ${owner} owes` })
      .click();
    const reason = section.getByRole("textbox", {
      name: `Why waive what ${owner} owes?`,
    });
    // A reason is required.
    await section.getByRole("button", { name: /^Waive \$/ }).click();
    await expect(section.getByText("Say why in a few words.")).toBeVisible();
    await reason.fill("Card terminal fault at the desk");
    await section.getByRole("button", { name: /^Waive \$/ }).click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText(owner);
    await expect(dialog).toContainText("Card terminal fault at the desk");
    await shot(page, "hq-waive-confirm-desktop-light");
    await dialog.getByRole("button", { name: /^Waive \$/ }).click();
    await expect(page.getByText(/waived for/)).toBeVisible();
    await expect(rows).toHaveCount(before - 1);
    await expectNoOverflow(page);
  });

  test("a coach has no balances list in Money", async ({ page }) => {
    await signIn(page, "coach");
    await page.goto(hq("/money"));
    await expect(
      page.getByRole("region", { name: "Balances owed" }),
    ).toHaveCount(0);
  });

  test("a booking's split: the owner sees who paid and amounts and can record a desk share", async ({
    page,
  }) => {
    await signIn(page, "club-owner");
    await page.goto(hq(`/schedule?date=${placeDate(1)}&view=agenda`));
    await page
      .getByRole("button", { name: /Court hire/ })
      .first()
      .click();
    const split = page
      .getByRole("dialog", { name: "Court hire" })
      .getByTestId("booking-split");
    await expect(split).toContainText("2 of 4 paid");
    await expect(split).toContainText("Jonah Kim");
    await expect(split).toContainText("Share unpaid");
    await expect(split).toContainText("$20.00");
    await expect(split).toContainText("Shares are due");
    await shot(page, "hq-booking-split-desktop-light");
    await split
      .getByRole("button", {
        name: "Record Jonah Kim’s share paid at the desk",
      })
      .click();
    await split.getByRole("button", { name: "Record as paid…" }).click();
    const question = page.getByRole("dialog", { name: "Court hire" });
    await expect(question).toContainText("Record $20.00 paid at the desk?");
    await expect(question).toContainText("No card is charged");
    await question.getByRole("button", { name: "Not yet" }).click();
  });

  test("a coach sees the names on a shared booking, never who paid or any amount", async ({
    page,
  }) => {
    await signIn(page, "coach");
    // A coach's schedule shows their own day, so the court hire is opened
    // by its address (as a link from Today or a message would).
    const day = placeDate(1);
    await page.goto(
      hq(`/schedule?date=${day}&view=day&open=demo:demo-${day}-hire`),
    );
    const split = page
      .getByRole("dialog", { name: "Court hire" })
      .getByTestId("booking-split");
    for (const name of [
      "Alex Morgan",
      "Maya Reyes",
      "Jonah Kim",
      "Priya Shah",
    ]) {
      await expect(split).toContainText(name);
    }
    await expect(split).not.toContainText(CURRENCY);
    await expect(split).not.toContainText(/paid|unpaid|owe|charged/i);
    await expect(
      split.getByRole("button", { name: /paid at the desk/ }),
    ).toHaveCount(0);
    await shot(page, "hq-booking-split-coach-desktop-light");
  });
});
