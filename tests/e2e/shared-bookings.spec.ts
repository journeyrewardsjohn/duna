import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Shared court bookings, join requests and open-match courts on the player
 * web app and in HQ, in demo mode (`@duna/core/demo/shared-bookings`
 * answers every procedure; its state lives in each server's memory).
 *
 * Because that state is shared by everything that talks to one server,
 * each step that changes it (a nudge, a vote, a waive) also passes when an
 * earlier run already made the change: the end state is what is checked.
 * The first round's journeys run at one width; the court checkout, the
 * invitation, the open match, the request inside the match's conversation
 * and the desk figure run at desktop and at phone width.
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();
const zone = "America/Los_Angeles";
/** `@duna/core/demo/court-booking` and `/demo/shared-bookings`. */
const demoVenue = "5c000000-0000-4000-8000-000000000001";
const demoInvite = "5b000000-0000-4000-8000-0000000000d1";
const demoConversation = "5d000000-0000-4000-8000-000000000001";

/** Set to save each surface as pictures for review (desktop run only). */
let shots = process.env.SHARED_SCREENSHOT_DIR;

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

async function shot(page: Page, name: string, fullPage = true) {
  if (!shots) return;
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage });
}

/** Light and dark, desktop and 390 px, of the page as it stands. */
async function shotAll(page: Page, name: string, fullPage = true) {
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
      await shot(page, `${name}-${label}-${scheme}`, fullPage);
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

/** The describe whose journeys also run at phone width. */
const BOTH_WIDTHS = "second round, desktop and phone";

const shotDirectory = shots;
test.beforeEach(async ({}, testInfo) => {
  // Pictures are taken once, from the desktop run (it sizes the page itself).
  shots = testInfo.project.name === "desktop" ? shotDirectory : undefined;
  test.skip(
    testInfo.project.name !== "desktop" &&
      !(
        testInfo.project.name === "mobile" &&
        testInfo.titlePath.includes(BOTH_WIDTHS)
      ),
    "Demo state is shared by the server: these widths only.",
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
    // Let the confirmation finish closing before opening the next sheet.
    await expect(question).toHaveCount(0);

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

    // The request sits in the match's own conversation: the match links there.
    const request = court
      .page()
      .getByTestId("join-request-link")
      .filter({ hasText: "Leo Marin asked to join" });
    await expect(request).toHaveAttribute(
      "href",
      `/app/messages?thread=${demoConversation}`,
    );
    await expect(request).toContainText(/of 2 approvals|Approved/);
    await expect(page.getByTestId("join-request")).toHaveCount(0);
    await shotAll(page, "web2-match-held");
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
    // Other journeys on this server can add a balance while this one runs,
    // so the check is that this person's row has gone, not the list length.
    await expect(target).toHaveCount(0);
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
    // Opened by its address: late in the evening today's walk-in court
    // hire runs past midnight and would be the first "Court hire" listed.
    const day = placeDate(1);
    await page.goto(
      hq(`/schedule?date=${day}&view=agenda&open=demo:demo-${day}-hire`),
    );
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
    await split
      .getByRole("button", { name: "Record $20.00 from Jonah Kim…" })
      .click();
    const question = page.getByRole("dialog", { name: "Court hire" });
    await expect(question).toContainText("Record $20.00 from Jonah Kim?");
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

/** The first control with this name that is on screen at this width. */
function onScreen(page: Page, name: RegExp | string) {
  return page.getByRole("button", { name }).filter({ visible: true }).first();
}

/**
 * Brings a control inside the review sheet to its middle by scrolling the
 * sheet alone. On a phone the sheet sits in a snapping container, and the
 * browser-wide scroll a click would otherwise ask for moves that container
 * (which closes the sheet); a finger never does that.
 */
async function inSheet(target: Locator) {
  await target.evaluate((node) => {
    const sheet = node.closest<HTMLElement>(".td-sheet");
    if (!sheet) return;
    const box = node.getBoundingClientRect();
    const frame = sheet.getBoundingClientRect();
    sheet.scrollTop +=
      box.top - frame.top - (sheet.clientHeight - box.height) / 2;
  });
  return target;
}

/** The review sheet once it has finished sliding in (it moves while it opens). */
async function openedSheet(page: Page, name: string) {
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  let last = Number.NaN;
  let still = 0;
  await expect
    .poll(
      async () => {
        const top = await sheet.evaluate((node) =>
          Math.round(node.getBoundingClientRect().top),
        );
        still = top === last ? still + 1 : 0;
        last = top;
        return still;
      },
      { intervals: [150] },
    )
    .toBeGreaterThanOrEqual(3);
  return sheet;
}

/** The venue, a free time chosen, the review open on "Split it" with three players. */
async function toConsentStep(page: Page) {
  await signIn(page, "player");
  await page.goto(`/app/venues/${demoVenue}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Beach Elite",
  );
  await onScreen(page, /^Book · \$72\.00$/).click();
  const review = await openedSheet(page, "Your court");
  await (await inSheet(review.getByText("Split it", { exact: true }))).click();
  await expect(review.getByRole("radio", { name: /Split it/ })).toBeChecked();
  const known = review.getByRole("group", { name: "Players you know" });
  for (let player = 0; player < 3; player += 1) {
    await (await inSheet(known.getByRole("button").first())).click();
  }
  await expect(review.getByTestId("consent-text")).toContainText(
    "at most $54.00 in total, including any sales tax",
  );
  return review;
}

async function expectCourtConfirmed(page: Page) {
  await expect(page.getByTestId("court-confirmed")).toBeVisible();
  await expect(
    page
      .getByText(
        "Your court is confirmed. The other shares stay open until the deadline below.",
      )
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  // Demo mode says so where the charge is listed: nothing was charged.
  await expect(page.getByTestId("court-charge")).toContainText(
    "Demo: no real charge",
  );
  const card = page.getByTestId("shared-booking");
  await expect(card).toContainText("1 of 4 paid");
  await expect(card.getByRole("list", { name: "Who has paid" })).toContainText(
    "Not paid yet",
  );
}

test.describe(BOTH_WIDTHS, () => {
  test("court checkout: the pay button is never off; without the agreement it leads to the consent, and with it the court is confirmed with the other shares open", async ({
    page,
  }) => {
    const review = await toConsentStep(page);
    await expect(review.getByTestId("consent-cap")).toHaveText(
      "At most $54.00 in total, including any sales tax",
    );
    await expect(review.getByText("Players pay by")).toBeVisible();
    await shotAll(page, "web2-consent", false);

    const pay = review.getByTestId("court-pay");
    const helper = review.getByTestId("court-pay-helper");
    const consent = review.getByRole("checkbox", { name: "I agree" });
    await expect(pay).toBeEnabled();
    await expect(pay).toHaveText("Continue to secure payment");
    await expect(helper).toHaveText(
      "Agree to cover unpaid shares to continue · 2 of 2 agreements left",
    );

    // A press without the agreement pays nothing: it goes to the consent.
    await (await inSheet(pay)).click();
    await expect(consent).toBeFocused();
    await expect(review.locator("#vn-required-guarantee")).toHaveAttribute(
      "data-pointed",
      "",
    );
    await expect(review.getByRole("alert")).toHaveText(
      "Agree to cover unpaid shares to continue",
    );
    await expect(page.getByTestId("court-confirmed")).toHaveCount(0);
    await shotAll(page, "web2-pay-without-consent", false);

    await consent.check();
    await expect(helper).toHaveText(
      "Agree to the cancellation policy to continue · 1 of 2 agreements left",
    );
    await (await inSheet(pay)).click();
    await expect(
      review.getByRole("checkbox", {
        name: "I’ve read and accept the cancellation policy",
      }),
    ).toBeFocused();
    await expect(page.getByTestId("court-confirmed")).toHaveCount(0);
    await review
      .getByRole("checkbox", {
        name: "I’ve read and accept the cancellation policy",
      })
      .check();
    await expect(helper).toHaveText("You pay on the secure payment page.");
    await (await inSheet(pay)).click();

    await expectCourtConfirmed(page);
    // Each invited player has a link of their own to pay from.
    await expect(page.getByText("$18.00").first()).toBeVisible();
    await shotAll(page, "web2-status-owner");
    await expectNoOverflow(page);

    // Leaving the confirmation lands on the bookings, and Back from there
    // never returns to the court times the booking started from.
    await page
      .getByTestId("court-confirmed")
      .getByRole("link", { name: "Your bookings" })
      .click();
    await expect(page).toHaveURL(/\/app\/play$/);
    await page.goBack().catch(() => null);
    await expect(page).not.toHaveURL(/\/app\/venues\//);
  });

  test("the invited player's pay screen: by when, what happens after, and a share paid without a provider in demo", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto(`/app/booking-invite/${demoInvite}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Sam Torres invited you to play",
    );
    await expect(page.getByTestId("shared-booking")).toContainText(
      "3 of 4 paid",
    );
    const pay = page.getByRole("button", { name: "Pay my share: $18.00" });
    await expect(pay).toBeEnabled();
    await shotAll(page, "web2-status-invitee");
    // Never silently off: without the policy it leads there and pays nothing.
    await pay.click();
    const policy = page.getByRole("checkbox", {
      name: "I’ve read and accept this cancellation policy",
    });
    await expect(policy).toBeFocused();
    await expect(page.locator('p[role="alert"]')).toHaveText(
      "Accept the cancellation policy to continue",
    );
    await policy.check();
    await pay.click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText("Pay your share of $18.00?");
    await dialog.getByRole("button", { name: "Pay $18.00" }).click();
    await expect(
      page.locator(".td-notice__title", { hasText: "You’re in" }),
    ).toBeVisible();
    await expectNoOverflow(page);

    // Leaving "You're in" lands on the plans; Back never returns to paying.
    await page.getByRole("link", { name: "Your plans" }).click();
    await expect(page).toHaveURL(/\/app\/play$/);
    await page.goBack().catch(() => null);
    await expect(page).not.toHaveURL(/\/app\/booking-invite\//);
  });

  test("an open match: the place price, the players needed and the court rules, then created and straight to the match", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto(`/app/venues/${demoVenue}`);
    await onScreen(page, "Start an open match").click();
    const review = await openedSheet(page, "Start an open match");
    await expect(
      review.getByRole("radio", { name: /Start an open match/ }),
    ).toBeChecked();
    const step = review.getByTestId("open-match-step");
    const quote = step.getByTestId("open-match-quote");
    await expect(quote).toContainText("A place, for each player");
    await expect(quote).toContainText("$18.00");
    await expect(quote).toContainText("Players needed");
    await expect(quote).toContainText("Cancels itself, if not full, at");
    // Half a match holds a court only until the half-hold time before play;
    // the slot the sheet offers can be closer than that depending on the
    // time of day the suite runs, and then it takes one short of full.
    await expect(step.getByTestId("open-match-line")).toHaveText(
      /^No court held yet\. [23] more players to hold one\.$/,
    );
    await expect(step).toContainText(
      "When is the court held, and when is it released?",
    );
    await expect(step).toContainText("When is an open match cancelled?");
    // Fours need eight players: the server's quote follows the format.
    await (
      await inSheet(
        step
          .getByRole("group", { name: "Format" })
          .getByRole("button", { name: "4s" }),
      )
    ).click();
    await expect(quote).toContainText("$9.00");
    await step
      .getByRole("group", { name: "Format" })
      .getByRole("button", { name: "2s" })
      .click();
    await expect(quote).toContainText("$18.00");
    await step
      .getByRole("group", { name: "Match type" })
      .getByRole("button", { name: "Competitive" })
      .click();

    // A range the wrong way round is said, and nothing is created.
    const lowest = step.getByRole("textbox", { name: "Lowest Duna Rating" });
    const highest = step.getByRole("textbox", { name: "Highest Duna Rating" });
    await lowest.fill("4.5");
    await highest.fill("3.0");
    const create = review.getByTestId("court-pay");
    await expect(create).toHaveText("Create the open match");
    await (await inSheet(create)).click();
    await expect(review.getByRole("alert")).toHaveText(
      "Put the lowest Duna Rating first",
    );
    await expect(page).toHaveURL(/\/app\/venues\//);
    await lowest.fill("3.0");
    await highest.fill("4.5");
    await expect(review.getByTestId("court-pay-helper")).toHaveText(
      "A place is $18.00. You pay yours next, on the match page.",
    );
    await shotAll(page, "web2-open-match-create", false);
    await (await inSheet(create)).click();

    // Demo mode: the demo match's address is the demo pickup's page.
    await expect(page).toHaveURL(/\/events\/golden-hour-fours$/);
    await expect(page.getByTestId("match-court")).toBeVisible();
    await expect(page.getByTestId("match-court-line")).toContainText("Court");
    await expectNoOverflow(page);
  });

  test("a request to join sits in the match's own conversation and is approved there to 2 of 2", async ({
    page,
  }) => {
    await signIn(page, "player");
    await page.goto("/app/play");
    const updates = page.getByRole("region", { name: /Updates/ });
    await expect(
      updates.getByRole("link", { name: /Leo Marin asked to join your match/ }),
    ).toHaveAttribute("href", `/app/messages?thread=${demoConversation}`);
    await shotAll(page, "web2-play-updates");
    if (shots) {
      await updates.screenshot({ path: `${shots}/web2-updates-list.png` });
      await page
        .getByTestId("shared-booking")
        .filter({ hasText: "could not be charged" })
        .screenshot({ path: `${shots}/web2-balance-owed-card.png` });
    }

    await page.goto("/app/messages");
    const inbox = page.getByRole("navigation", {
      name: "Message conversations",
    });
    // No separate "Match requests" item: the match's conversation carries them.
    await expect(inbox).not.toContainText("Match requests");
    await inbox.getByRole("link", { name: /Friday doubles/ }).click();
    await expect(page).toHaveURL(new RegExp(`thread=${demoConversation}`));
    await expect(
      page.getByRole("heading", { level: 2, name: "Friday doubles" }),
    ).toBeVisible();

    const thread = page.getByRole("log", {
      name: "Messages in Friday doubles",
    });
    const card = thread.getByTestId("join-request");
    await expect(card).toContainText("Leo Marin");
    await expect(card).toContainText("Duna Rating 2.4");
    await expect(card).toContainText("Played up all summer");
    // The card follows the message that announced the request.
    const order = await thread.evaluate((log) =>
      [...log.children].map((child) =>
        child.matches("ul")
          ? "request"
          : (child.textContent ?? "").includes("Leo Marin asked to join")
            ? "announcement"
            : "message",
      ),
    );
    expect(order.indexOf("request")).toBe(order.indexOf("announcement") + 1);
    await shotAll(page, "web2-thread-request");

    const approve = card.getByRole("button", { name: "Approve Leo Marin" });
    if (await approve.isVisible()) {
      await expect(card.getByTestId("join-request-tally")).toHaveText(
        "1 of 2 approvals",
      );
      await expect(
        card.getByRole("button", { name: "Decline Leo Marin" }),
      ).toBeVisible();
      await approve.click();
    }
    await expect(card.getByTestId("join-request-tally")).toHaveText(
      "2 of 2 approvals",
    );
    await expect(card).toContainText("Approved");
    await expect(approve).toHaveCount(0);
    await shot(page, "web2-thread-request-approved-desktop-light");
    await expectNoOverflow(page);
  });

  test("HQ desk: recording a share asks the server for that one amount and names it in the confirmation", async ({
    page,
  }, testInfo) => {
    // The desk works at a desktop; on a phone this job belongs to Duna Pro.
    test.skip(
      testInfo.project.name !== "desktop",
      "HQ's desk flow is a desktop surface",
    );
    await signIn(page, "club-owner");
    // Opened by its address: late in the evening today's walk-in court
    // hire runs past midnight and would be the first "Court hire" listed.
    const day = placeDate(1);
    await page.goto(
      hq(`/schedule?date=${day}&view=agenda&open=demo:demo-${day}-hire`),
    );
    const split = page
      .getByRole("dialog", { name: "Court hire" })
      .getByTestId("booking-split");
    await split
      .getByRole("button", {
        name: "Record Jonah Kim’s share paid at the desk",
      })
      .click();
    const figure = split.getByTestId("desk-share-quote");
    await expect(figure).toHaveText(/To record\s*\$20\.00/);
    await split
      .getByRole("button", { name: "Record $20.00 from Jonah Kim…" })
      .click();
    const question = page.getByRole("dialog", { name: "Court hire" });
    await expect(question).toContainText("Record $20.00 from Jonah Kim?");
    await expect(
      question.getByRole("button", { name: "Record $20.00 from Jonah Kim" }),
    ).toBeVisible();
    await shotAll(page, "hq2-desk-confirm", false);
    await question.getByRole("button", { name: "Not yet" }).click();
  });
});

test.describe("second round, one width", () => {
  test("the consent step by keyboard alone: tab to the checkbox, space, tab to pay, enter", async ({
    page,
  }) => {
    const review = await toConsentStep(page);
    const consent = review.getByRole("checkbox", { name: "I agree" });
    const policy = review.getByRole("checkbox", {
      name: "I’ve read and accept the cancellation policy",
    });
    const pay = review.getByTestId("court-pay");
    const tabTo = async (target: typeof consent) => {
      for (let presses = 0; presses < 40; presses += 1) {
        if (await target.evaluate((node) => node === document.activeElement)) {
          return;
        }
        await page.keyboard.press("Tab");
      }
      await expect(target).toBeFocused();
    };
    await review.getByRole("radio", { name: /Split it/ }).focus();
    await tabTo(consent);
    await page.keyboard.press("Space");
    await expect(consent).toBeChecked();
    await tabTo(policy);
    await page.keyboard.press("Space");
    await expect(policy).toBeChecked();
    await tabTo(pay);
    await page.keyboard.press("Enter");
    await expectCourtConfirmed(page);
  });

  test("the consent step with reduced motion: the same path, and the consent is still reached", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const review = await toConsentStep(page);
    const pay = review.getByTestId("court-pay");
    await (await inSheet(pay)).click();
    const consent = review.getByRole("checkbox", { name: "I agree" });
    await expect(consent).toBeFocused();
    await expect(consent).toBeInViewport();
    await consent.check();
    await review
      .getByRole("checkbox", {
        name: "I’ve read and accept the cancellation policy",
      })
      .check();
    await (await inSheet(pay)).click();
    await expectCourtConfirmed(page);
  });
});
