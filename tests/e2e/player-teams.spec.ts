import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * Tryouts and teams on the Player web (TEAMS-WEB, docs/plan/tryouts-teams.md).
 * Demo mode (`@duna/core/demo/training-teams`): the demo player (Mara
 * Lewis) has a sealed result for "Fall competition build", where she made
 * Tide, and an older one for "Summer elite", where she was not placed; one
 * "second look" tryout is open, and next season's, with a fee, a waiver and
 * a choice of program. Tide asks for an answer; Swell has room below it.
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;

async function signIn(page: Page) {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: "player", url: webBaseUrl },
    ]);
  const octet = () => Math.floor(Math.random() * 250) + 1;
  await page.setExtraHTTPHeaders({
    "x-forwarded-for": `10.${octet()}.${octet()}.${octet()}`,
  });
}

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
}

test("the sealed card opens to the reveal, and the reveal leads to the team page", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/app/teams");
  await expect(
    page.getByRole("heading", { level: 1, name: "Tryouts and teams" }),
  ).toBeVisible();
  // The notice and the card are neutral: no team name before it is opened.
  await expect(
    page.getByRole("link", { name: /Tryout results are in/ }),
  ).toBeVisible();
  await expect(page.getByText("Your result is sealed.")).toBeVisible();
  await expect(page.getByText(/Tide/)).toHaveCount(0);
  // The open tryout, with its day, time and place, and Sign up.
  await expect(
    page.getByRole("heading", { name: "Fall competition build second look" }),
  ).toBeVisible();
  await expect(
    page.getByText("Courts 1–4, north of the pier").first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await expectNoSideScroll(page);

  await page.getByRole("link", { name: "Open your result" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Teams are out." }),
  ).toBeVisible();
  await expect(page.getByText("Open it when you’re ready.")).toBeVisible();
  await expect(page.getByText(/Tide/)).toHaveCount(0);
  await expectAccessible(page);

  // Keyboard: the one button is reachable and opens the reveal.
  const see = page.getByRole("button", { name: "See your team" });
  await see.focus();
  await page.keyboard.press("Enter");
  const title = page.getByRole("heading", {
    level: 1,
    name: "You made Tide.",
  });
  await expect(title).toBeVisible();
  await expect(title).toBeFocused();
  await expect(page.getByText("Maya Rivera")).toBeVisible();
  await expect(page.getByText("Head coach")).toBeVisible();
  await expect(page.getByText("Theo Park")).toBeVisible();
  await expect(
    page.getByText(/Your teammates · 10 on the roster/),
  ).toBeVisible();
  await expect(page.getByText(/First practice/)).toBeVisible();

  // The ring waits for its turn: invisible at rest, filling forwards only.
  const ring = page.locator(".td-outcome__ring").first();
  await expect(ring).toHaveCSS("opacity", "0");
  expect(
    await ring.evaluate(
      (element) => getComputedStyle(element).animationFillMode,
    ),
  ).toBe("forwards");

  await page.getByRole("link", { name: "Meet your team" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Tide" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coaches" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Teammates/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Next practices" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Replay the reveal" }),
  ).toHaveAttribute("href", /\/app\/teams\/results\/.+\?replay=1$/);
  await expectNoSideScroll(page);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Replay the reveal" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "You made Tide." }),
  ).toBeVisible();
});

test("under reduced motion the reveal shows everything at once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await signIn(page);
  await page.goto("/app/teams");
  await page.getByRole("link", { name: "Open your result" }).click();
  await page.getByRole("button", { name: "See your team" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "You made Tide." }),
  ).toBeVisible();
  await expect(page.locator(".td-outcome__ring").first()).toBeHidden();
  // Within the 200 ms fade, the last beat is already in place.
  await expect(page.getByRole("link", { name: "Meet your team" })).toBeVisible({
    timeout: 1_000,
  });
});

test("not placed: a plain page with the club's note and the next step, no seal and no rings", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/app/teams");
  await page.getByRole("link", { name: "Read the result" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Tryout results are in." }),
  ).toBeVisible();
  await expect(
    page.getByText("You were not placed on a team this season."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /A note from / }),
  ).toBeVisible();
  await expect(page.getByText(/Thank you for trying out/)).toBeVisible();
  await expect(page.getByText("Spring juniors", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Message coach" }),
  ).toHaveAttribute("href", "/app/messages?club=south-bay-volleyball");
  await expect(page.getByText("Teams are out.")).toHaveCount(0);
  await expect(page.locator(".td-outcome")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /share/i })).toHaveCount(0);
  await expectNoSideScroll(page);
  await expectAccessible(page);
});

test("registering: the player, the program, the waiver, then the fee and the assigned date", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/app/teams");
  await expect(page.getByText(/\$45\.00 to register/)).toBeVisible();
  await page.getByRole("link", { name: "Register", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Spring season tryout" }),
  ).toBeVisible();
  const pay = page.getByRole("button", { name: "Continue to pay $45.00" });

  // Nothing is sent until the form holds what the club asked for.
  await pay.click();
  await expect(page.getByText("Choose a program of interest.")).toBeVisible();
  await page.getByRole("radio", { name: "Spring juniors" }).click();
  await pay.click();
  await expect(page.getByText("Sign the waiver first.")).toBeVisible();
  await page
    .getByRole("region", { name: /full text/ })
    .evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await page.getByRole("button", { name: /I verify I read/ }).click();
  await page.getByLabel(/full legal name/).fill("Mara Lewis");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Sign and agree" }).click();
  await expect(page.getByText("The waiver is signed for you.")).toBeVisible();
  await expectNoSideScroll(page);

  await pay.click();
  const done = page.getByRole("heading", {
    level: 1,
    name: "You’re registered.",
  });
  await expect(done).toBeVisible();
  await expect(done).toBeFocused();
  await expect(page.getByText("Sat, Jan 16")).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible(page);
});

async function openTide(page: Page) {
  await signIn(page);
  await page.goto("/app/teams");
  await page.getByRole("link", { name: "Open your result" }).click();
  await page.getByRole("button", { name: "See your team" }).click();
  await expect(page.getByText(/Answer by Fri, Jan 8/)).toBeVisible();
}

test("accepting a place asks first, then says so", async ({ page }) => {
  await openTide(page);
  await page.getByRole("button", { name: "Accept your place" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("Accept your place on Tide?");
  await ask.getByRole("button", { name: "Accept your place" }).click();
  await expect(page.getByText("You accepted your place.")).toBeVisible();
  await expect(page.getByRole("button", { name: "I can’t join" })).toHaveCount(
    0,
  );
  await expectNoSideScroll(page);
});

test("declining for travel offers the lower team with room; a clash of dates doesn't", async ({
  page,
}) => {
  await openTide(page);
  await page.getByRole("button", { name: "I can’t join" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Decline Tide" }).click();
  await expect(dialog.getByText("Choose a reason to continue.")).toBeVisible();

  await dialog.getByRole("radio", { name: "The schedule" }).click();
  await expect(dialog.getByText("Swell")).toHaveCount(0);
  await dialog.getByRole("radio", { name: "The travel" }).click();
  await expect(dialog.getByRole("heading", { name: "Swell" })).toBeVisible();
  await expect(dialog.getByText("3 places left")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Join Swell instead" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "You turned down Tide." }),
  ).toBeVisible();
  await expect(page.getByText("You’re on Swell instead.")).toBeVisible();
});

test("“I’m in” goes at once, and “Can’t make it” asks why", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/app/teams");
  const coming = page.getByRole("list", { name: "Coming up", exact: true });
  await expect(coming.getByRole("article")).toHaveCount(4);
  // A cancelled practice says why and asks nothing.
  const cancelled = coming
    .getByRole("article")
    .filter({ hasText: "Cancelled: The courts are closed that day" });
  await expect(cancelled).toHaveCount(1);
  await expect(cancelled.getByRole("button")).toHaveCount(0);
  // The match moved after the answer, so it asks again.
  await expect(
    coming.getByText("The time changed, answer again"),
  ).toBeVisible();
  await expectNoSideScroll(page);

  const next = coming.getByRole("article").filter({
    hasText: "Not answered yet",
  });
  const first = coming.getByRole("article").first();
  await expect(next).toHaveCount(1);
  await first.getByRole("button", { name: /^I’m in/ }).click();
  await expect(first.getByText("You’re in")).toBeVisible();

  await first.getByRole("button", { name: /^Can’t make it/ }).click();
  const dialog = page.getByRole("dialog", { name: "Can’t make it?" });
  await expect(dialog).toContainText("Only the coaches see why.");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Tell the coaches" }).click();
  await expect(dialog.getByText("Choose a reason to continue.")).toBeVisible();
  await dialog.getByRole("radio", { name: "School or homework" }).click();
  await dialog
    .getByLabel("Anything the coach should know?")
    .fill("Exam week, back on Thursday.");
  await dialog.getByRole("button", { name: "Tell the coaches" }).click();
  await expect(first.getByText("You can’t make it")).toBeVisible();
  await expect(first).toContainText(
    "School or homework · Exam week, back on Thursday.",
  );
  // Minds change until it starts.
  await expect(first.getByRole("button", { name: /^I’m in/ })).toBeVisible();
});
