import { expect, test, type Page } from "@playwright/test";

/**
 * The event setup (H-LIVE), in demo mode: six steps with one main action
 * each, a format card with a live preview of a full field, divisions from
 * templates in a table (a card each on a phone), spectators free or with
 * tickets, courts in play with a schedule fit, registration, then a
 * readiness checklist where every missing thing has one fix-it action that
 * lands on its field, and a confirmed publish that restates what becomes
 * public. A coach cannot create events and sees no money.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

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

/** Opens the steps. Retries the press until the page answers (hydration). */
async function openSteps(page: Page) {
  await page.goto(hq("/events/create"));
  const heading = page.getByRole("heading", {
    name: "What kind of event",
    level: 2,
  });
  await expect(async () => {
    const manual = page.getByRole("button", { name: "Fill it in yourself" });
    if (await manual.isVisible()) await manual.click();
    await expect(heading).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return heading;
}

const next = (page: Page) =>
  page.getByRole("button", { name: "Continue", exact: true }).click();

const stepHeading = (page: Page, name: string) =>
  page.getByRole("heading", { name, level: 2, exact: true });

test.describe("Event setup", () => {
  test("six steps from a format card to readiness, one dark button each", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await openSteps(page);
    const steps = page.getByRole("navigation", { name: "Steps" });
    await expect(steps.getByRole("button")).toHaveText([
      /Kind and format/,
      /Divisions/,
      /Spectators/,
      /Where and when/,
      /Registration/,
      /Review/,
    ]);
    const oneDarkButton = async () =>
      expect(page.locator(".ev-studio .td-btn--primary:visible")).toHaveCount(
        1,
      );
    await oneDarkButton();

    // Step 1: moving on without a name lands on the name.
    await next(page);
    await expect(
      page.getByRole("alert").filter({ hasText: "Still to do here" }),
    ).toContainText("Give the event a name of at least 3 letters.");
    await expect(page.getByLabel("Event name", { exact: true })).toBeFocused();
    await page
      .getByLabel("Event name", { exact: true })
      .fill("Harbor Winter Open");
    await page
      .getByLabel("One-line summary")
      .fill("Two divisions on the sand.");

    // The format cards: plain words, one chosen, a live preview.
    const formats = page.getByRole("radiogroup", { name: "Format" });
    await expect(formats.getByRole("radio")).toHaveCount(4);
    await expect(
      formats.getByRole("radio", { name: /Pool play into a bracket/ }),
    ).toBeChecked();
    const sentence = page.locator(".ev-setup__preview .ev-setup__sentence");
    await expect(sentence).toContainText(
      "16 teams → 4 pools of 4 → top 2 advance → 8-team double elimination. About 38 matches",
    );
    await page.getByRole("combobox", { name: "Then they play" }).click();
    await page
      .getByRole("option", { name: "Single elimination", exact: true })
      .click();
    await expect(sentence).toHaveText(
      "16 teams → 4 pools of 4 → top 2 advance → 8-team bracket. About 31 matches.",
    );
    // Arrow keys move between the cards.
    await formats.getByRole("radio", { name: /Pool play/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      formats.getByRole("radio", { name: /Single elimination/ }),
    ).toBeChecked();
    await expect(sentence).toHaveText(
      "16 teams → 4 rounds of knockout → 1 champion. About 15 matches.",
    );
    await page.keyboard.press("ArrowLeft");
    await expect(sentence).toContainText("4 pools of 4");
    const summary = page.getByRole("complementary", {
      name: "What will be created",
    });
    await expect(summary).toContainText("Tournament: Harbor Winter Open");
    await expect(summary).toContainText("Pool play into single elimination");
    await noOverflow(page);

    // Step 2: templates, a table, no fee invented.
    await next(page);
    await expect(stepHeading(page, "Divisions")).toBeFocused();
    await oneDarkButton();
    await page.getByRole("button", { name: "Men's Open", exact: true }).click();
    await page
      .getByRole("button", { name: "Women's Open", exact: true })
      .click();
    const table = page.getByRole("table", { name: /Divisions/ });
    // The untouched "Open" made way for the first template.
    await expect(
      table.getByRole("rowgroup", { name: "Open", exact: true }),
    ).toHaveCount(0);
    const mens = table.getByRole("rowgroup", {
      name: "Men's Open",
      exact: true,
    });
    const womens = table.getByRole("rowgroup", {
      name: "Women's Open",
      exact: true,
    });
    await expect(mens).toBeVisible();
    await expect(womens).toContainText("Women's");
    await expect(
      page.getByRole("button", { name: "Men's Open", exact: true }),
    ).toBeDisabled();
    await next(page);
    await expect(
      page.getByRole("alert").filter({ hasText: "Still to do here" }),
    ).toContainText("Set Men's Open's entry fee (0 if it's free).");
    await mens.getByLabel("Entry fee").fill("80");
    await mens.getByLabel("Entry fee").blur();
    // "More" holds the rest, and the division's own preview.
    await womens
      .getByRole("button", { name: "More settings for Women's Open" })
      .click();
    await expect(womens).toContainText("About 31 matches.");
    await expect(womens.getByLabel("Seeds come from")).toBeVisible();
    await noOverflow(page);

    // Review first: the checklist names what is missing, with one fix each.
    await steps.getByRole("button", { name: /Review/ }).click();
    await expect(stepHeading(page, "Review and readiness")).toBeFocused();
    const readiness = page.getByRole("region", {
      name: "Readiness",
      exact: true,
    });
    // The fee and Duna Pay both stop publishing: the heading counts both.
    await expect(readiness).toContainText("2 things are still missing");
    const todo = readiness.getByRole("list", { name: "To do" });
    const fee = todo.getByRole("listitem").filter({
      hasText: "Women's Open has no entry fee: set a fee or mark it free.",
    });
    await expect(fee.getByRole("button")).toHaveText([
      "Set the fee",
      "Mark it free",
    ]);
    await expect(
      page.getByRole("button", { name: "Publish", exact: true }),
    ).toBeDisabled();
    await oneDarkButton();
    // The fix-it action lands on the field.
    await fee.getByRole("button", { name: "Set the fee" }).click();
    await expect(stepHeading(page, "Divisions")).toBeVisible();
    await expect(womens.getByLabel("Entry fee")).toBeFocused();
    await womens.getByLabel("Entry fee").fill("60");
    await womens.getByLabel("Entry fee").blur();

    // Step 3: free to watch, or tickets.
    await next(page);
    await expect(stepHeading(page, "Spectators")).toBeFocused();
    await expect(
      page.getByRole("radio", { name: /Free to watch/ }),
    ).toBeChecked();
    await page.getByRole("radio", { name: /Tickets/ }).click();
    const ticket = page.getByRole("group", { name: "Spectator" });
    await ticket.getByLabel("Price").fill("10");
    await ticket.getByLabel("Price").blur();
    // The owner sees the all-in price, from the quote checkout uses.
    await expect(ticket).toContainText(/The buyer pays \$\d+(\.\d\d)? by card/);
    await expect(
      page.getByText("Court numbers, the bracket, pool tables and live scores"),
    ).toBeVisible();
    await oneDarkButton();

    // Step 4: courts in play and how the day fits.
    await next(page);
    await expect(stepHeading(page, "Where and when")).toBeFocused();
    const fit = page.getByRole("region", { name: "How the day fits" });
    await expect(fit).toContainText("Choose the courts in play");
    const courts = page.getByRole("group", { name: /Courts in play/ });
    await courts.locator(".ev-setup__court").first().click();
    await expect(courts).toContainText(/1 of \d+ chosen/);
    // Two full divisions do not fit one court in a day, and it says so.
    await expect(fit).toContainText(
      /of 62 matches do not fit before 5:00 PM on 1 court/,
    );
    await courts.getByRole("button", { name: /Use all/ }).click();
    await expect(fit).toContainText("First serve");
    await expect(fit).toContainText("9:00 AM");
    await noOverflow(page);
    await oneDarkButton();

    // Step 5: registration.
    await next(page);
    await expect(stepHeading(page, "Registration")).toBeFocused();
    await expect(page.getByRole("switch", { name: "Waitlist" })).toBeChecked();
    await expect(
      page.getByRole("region", { name: "Who can enter" }),
    ).toContainText("Men's Open");
    await oneDarkButton();

    // Step 6: nothing is missing; what becomes public; what the club
    // receives. The demo club has no online payments, and a paid event says
    // so with the one place to fix it.
    await next(page);
    await expect(readiness).toContainText("One thing is still missing");
    const payments = readiness
      .getByRole("list", { name: "To do" })
      .getByRole("listitem")
      .filter({ hasText: "The club can't take online payments yet" });
    await expect(
      payments.getByRole("link", { name: "Set up Duna Pay" }),
    ).toHaveAttribute("href", "/money/duna-pay");
    await expect(
      readiness.getByRole("list", { name: "Ready" }).getByRole("listitem"),
    ).toHaveCount(5);
    const publicPart = page.getByRole("region", { name: "When you publish" });
    await expect(publicPart).toContainText(
      "The public page for Harbor Winter Open",
    );
    await expect(publicPart).toContainText(
      "Men's Open: open to enter, $80 a team, up to 16 teams.",
    );
    await expect(publicPart).toContainText("Spectator tickets at $10.");
    const money = page.getByRole("region", { name: "What the club receives" });
    await expect(money).toContainText("Men's Open");
    await expect(money).toContainText(/The club receives \$\d/);
    await expect(money).toContainText(/A team pays \$\d+\.\d\d by card/);
    await expect(
      page.getByRole("button", { name: "Publish", exact: true }),
    ).toBeDisabled();
    await oneDarkButton();
    await noOverflow(page);
  });

  test("the draft is kept as it is typed and picked up after a reload", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await openSteps(page);
    await page
      .getByLabel("Event name", { exact: true })
      .fill("Kept Between Visits");
    await expect(page.getByText(/Kept in this browser at/)).toBeVisible();
    await page.reload();
    await expect(async () => {
      const resume = page.getByRole("button", {
        name: "Pick up where you left off",
      });
      if (await resume.isVisible()) await resume.click();
      await expect(page.getByLabel("Event name", { exact: true })).toHaveValue(
        "Kept Between Visits",
        { timeout: 1_000 },
      );
    }).toPass();
  });

  test("a missing fee is settled in place, then publishing is confirmed and restates what becomes public", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await openSteps(page);
    await page.getByLabel("Event name", { exact: true }).fill("Free Friday");
    await page.getByLabel("One-line summary").fill("Come and play.");
    await page
      .getByRole("navigation", { name: "Steps" })
      .getByRole("button", { name: /Review/ })
      .click();
    const readiness = page.getByRole("region", {
      name: "Readiness",
      exact: true,
    });
    await readiness.getByRole("button", { name: "Mark it free" }).click();
    await expect(readiness).toContainText("Ready to publish");
    await expect(
      page.getByRole("region", { name: "When you publish" }),
    ).toContainText("Open: open to enter, Free, up to 16 teams.");
    // A free event has nothing to collect.
    await expect(
      page.getByRole("region", { name: "What the club receives" }),
    ).toContainText("Free: nothing is collected.");

    // Publishing is confirmed and restates what becomes public.
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("Publish Free Friday?");
    await expect(question).toContainText(
      "Open: open to enter, Free, up to 16 teams.",
    );
    await expect(question).toContainText(
      "Watching is free: there are no tickets.",
    );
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

  test("on a phone a division is a card with its own labels, and nothing overflows", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await as(page, "club-owner");
    await openSteps(page);
    await noOverflow(page);
    await page.getByLabel("Event name", { exact: true }).fill("Phone Open");
    await page.getByLabel("One-line summary").fill("Set up on a phone.");
    await next(page);
    await expect(stepHeading(page, "Divisions")).toBeVisible();
    const card = page.getByRole("rowgroup", { name: "Open", exact: true });
    // The column heads are gone; each control shows its label.
    await expect(card.getByText("Entry fee", { exact: true })).toBeVisible();
    await expect(
      card.getByText("Who can enter", { exact: true }),
    ).toBeVisible();
    await noOverflow(page);
    for (const name of [
      /Spectators/,
      /Where and when/,
      /Registration/,
      /Review/,
    ]) {
      await page
        .getByRole("navigation", { name: "Steps" })
        .getByRole("button", { name })
        .click();
      await noOverflow(page);
    }
  });

  test("a coach cannot create events, and no fee is asked for on their behalf", async ({
    page,
  }) => {
    await as(page, "coach");
    const quoted: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.url().includes("/events/create")
      )
        quoted.push(request.url());
    });
    await page.goto(hq("/events/create"));
    await expect(page.getByText(/Creating events/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Fill it in yourself" }),
    ).toHaveCount(0);
    expect(quoted).toEqual([]);
  });
});
