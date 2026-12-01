import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * The scan station (CHECKIN, docs/product/check-in.md) in demo mode, with a
 * simulated barcode scanner: a scanner is a keyboard that types the pass
 * code and presses Enter far faster than a person can. A scan checks someone
 * in with one press; a person typing the same characters is never captured;
 * blocked states say what to do; each role sees the money it may; a scan
 * anywhere in HQ pops the same card; the station says so when it is offline
 * and keeps the scan; nothing overflows at any width.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/** The demo club's people (packages/core/src/demo/check-in.ts); not secrets. */
const pass = (n: number) =>
  `DP1DEMQ${String(n).padStart(22, "0")}000000DEMQS1GNATVRE`;
const noa = pass(1); // one class, nothing in the way
const sam = pass(2); // owes for a court
const elena = pass(3); // waiver not signed
const mia = pass(4); // a junior
const theo = pass(5); // a coach arriving
const jordan = pass(6); // not booked on anything
const marcus = pass(8); // two things ready
const revoked = pass(90);

async function signIn(page: Page, persona = "club-owner") {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

async function openStation(page: Page) {
  await page.goto(hq("/schedule/check-in"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check-in");
  await waitForHydration(page);
  await expect(page.getByTestId("check-in-ready")).toBeVisible();
}

/**
 * What a keyboard-wedge scanner does: every key in one burst (a symbology
 * prefix first), then Enter. Dispatched in the page so the keys are as close
 * together as a real scanner's.
 */
async function scan(page: Page, code: string, prefix = "]Q1") {
  await page.evaluate((text) => {
    for (const key of [...text, "Enter"]) {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    }
  }, `${prefix}${code}`);
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
}

const card = (page: Page) => page.locator(".ci-card");

test.describe("scan station", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("a scan shows the person and checks them in with one press", async ({
    page,
  }) => {
    await openStation(page);
    await noOverflow(page);
    await scan(page, noa);
    await expect(
      page.getByRole("heading", { name: "Noa Williams" }),
    ).toBeVisible();
    await expect(card(page)).toContainText("Morning skills class");
    await expect(card(page)).toContainText("Sand Club · active");
    await noOverflow(page);
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(card(page)).toContainText("Noa Williams is checked in");
    const today = page.getByRole("complementary", {
      name: "Checked in today",
    });
    await expect(today).toContainText("Noa Williams");
    await expect(today).toContainText("Morning skills class");
    // Ready for the next person without a click.
    await scan(page, theo, "");
    await expect(
      page.getByRole("heading", { name: "Theo Park" }),
    ).toBeVisible();
    await expect(card(page)).toContainText("Coaching 3 sessions today");
    await page.getByRole("button", { name: "Mark arrived" }).click();
    await expect(card(page)).toContainText("Theo Park is checked in");
    await expect(today).toContainText("Coach");
  });

  test("a person typing the same characters is never captured", async ({
    page,
  }) => {
    await openStation(page);
    await page.keyboard.type(noa, { delay: 90 });
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("check-in-ready")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Noa Williams" }),
    ).toHaveCount(0);
    // Ordinary words at any speed are not a pass.
    await scan(page, "hello there, book court two please", "");
    await expect(page.getByTestId("check-in-ready")).toBeVisible();
  });

  test("an unknown code and a replaced pass say so, with nobody named", async ({
    page,
  }) => {
    await openStation(page);
    await scan(page, pass(77));
    await expect(card(page)).toContainText("Not a pass we know");
    await scan(page, revoked);
    await expect(card(page)).toContainText("This pass was replaced");
    await page.getByRole("button", { name: "Next person" }).click();
    await expect(page.getByTestId("check-in-ready")).toBeVisible();
  });

  test("payment owed: the owner sees the amount and the way to take it", async ({
    page,
  }) => {
    await openStation(page);
    await scan(page, sam);
    await expect(
      page.getByRole("heading", { name: "Sam Rivera" }),
    ).toBeVisible();
    await expect(card(page)).toContainText("$20 owed");
    await expect(
      page.getByRole("link", { name: "Take payment" }),
    ).toHaveAttribute("href", /\/schedule\?date=.*open=court-booking/);
    await expect(
      page.getByRole("button", { name: "Check in", exact: true }),
    ).toHaveCount(0);
    // Checked in anyway needs a reason, and says so in today's list.
    await page.getByRole("button", { name: "Check in anyway…" }).click();
    const anyway = page.getByRole("button", { name: "Check in anyway" });
    await expect(anyway).toBeDisabled();
    await page
      .getByLabel("Why are you checking them in anyway?")
      .fill("Paying after the game, agreed at the desk");
    await anyway.click();
    await expect(card(page)).toContainText("Sam Rivera is checked in");
    await expect(
      page.getByRole("complementary", { name: "Checked in today" }),
    ).toContainText("Checked in anyway");
  });

  test("a waiver shows a code to sign; a junior is a first name and an initial", async ({
    page,
  }) => {
    await openStation(page);
    await scan(page, elena);
    await expect(card(page)).toContainText("Waiver not signed");
    await expect(
      page.getByRole("img", { name: "Sign Club waiver" }),
    ).toBeVisible();
    await expect(card(page)).toContainText("It could also be");
    await expect(card(page)).toContainText("Too early");
    await noOverflow(page);
    await scan(page, mia);
    await expect(page.getByRole("heading", { name: "Mia L." })).toBeVisible();
    await expect(card(page)).toContainText("Junior");
  });

  test("not booked on anything offers the booking flow; two ready things let the desk choose", async ({
    page,
  }) => {
    await openStation(page);
    await scan(page, jordan);
    await expect(card(page)).toContainText("Not booked on anything");
    await expect(
      page.getByRole("link", { name: "Book them in" }),
    ).toHaveAttribute("href", "/schedule?intent=book");
    await scan(page, marcus);
    await expect(card(page)).toContainText("Private lesson with Theo");
    await page.getByRole("button", { name: "Check in to Open play" }).click();
    await expect(card(page)).toContainText("Marcus Hale is checked in");
  });

  test("a name finds someone, and a code typed into the box is looked up", async ({
    page,
  }) => {
    await openStation(page);
    const box = page
      .getByRole("searchbox")
      .or(page.getByPlaceholder("A name, or a pass code"));
    await box.first().fill("priya");
    await page.getByRole("button", { name: /Priya Nair/ }).click();
    await expect(
      page.getByRole("heading", { name: "Priya Nair" }),
    ).toBeVisible();
    await expect(card(page)).toContainText("Membership has lapsed");
    await box.first().fill(noa);
    await box.first().press("Enter");
    await expect(
      page.getByRole("heading", { name: "Noa Williams" }),
    ).toBeVisible();
  });

  test("auto check-in counts down in sight and can be stopped", async ({
    page,
  }) => {
    await openStation(page);
    await page.getByRole("switch", { name: "Check in by itself" }).click();
    await expect(
      page.getByText("Auto check-in is on for the club"),
    ).toBeVisible();
    await scan(page, noa);
    await expect(card(page)).toContainText("Checking in by itself in");
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(card(page)).not.toContainText("Checking in by itself in");
    await expect(
      page.getByRole("button", { name: "Check in", exact: true }),
    ).toBeVisible();
    // Left alone, the next scan checks in by itself.
    await scan(page, mia);
    await expect(card(page)).toContainText("Mia L. is checked in", {
      timeout: 10_000,
    });
  });

  test("offline: it says so, keeps the scan and sends it when back", async ({
    page,
    context,
  }) => {
    await openStation(page);
    await context.setOffline(true);
    await scan(page, noa);
    await expect(card(page)).toContainText("You're offline");
    await expect(card(page)).toContainText("The scan is kept");
    await context.setOffline(false);
    await expect(
      page.getByRole("heading", { name: "Noa Williams" }),
    ).toBeVisible();
  });

  test("the camera gives its reason first and says when it cannot be used", async ({
    page,
  }) => {
    await openStation(page);
    await page
      .getByRole("button", { name: "Use this device's camera" })
      .click();
    await expect(
      page.getByText("Duna will ask to use the camera"),
    ).toBeVisible();
    await expect(page.getByText(/Nothing is\s+recorded/)).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    // A test browser has no camera, or refuses it: either is said in words.
    await expect(
      page
        .getByText(
          /No camera Duna can use|The camera is turned off|The camera did not start|Hold a pass in front of the camera/,
        )
        .first(),
    ).toBeVisible();
  });
});

test.describe("getting there and where the desk is", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("Schedule links to the station at every width", async ({ page }) => {
    await page.goto(hq("/schedule"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Schedule",
    );
    await waitForHydration(page);
    const link = page.locator("a:visible", { hasText: "Check-in" }).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Check-in",
    );
    await noOverflow(page);
  });

  test("a club with one place is not asked which place the desk is at", async ({
    page,
  }) => {
    // The demo club has one place; the picker is for clubs with several
    // (its rule is unit-tested in check-in-model.test.ts).
    await openStation(page);
    await expect(page.getByText("This desk is at")).toHaveCount(0);
  });
});

test.describe("roles", () => {
  test("a coach sees that payment is owed, never the amount, and cannot override", async ({
    page,
  }) => {
    await signIn(page, "coach");
    await openStation(page);
    await scan(page, sam);
    await expect(
      page.getByRole("heading", { name: "Sam Rivera" }),
    ).toBeVisible();
    await expect(card(page)).toContainText("Payment owed");
    await expect(card(page)).not.toContainText("$");
    await expect(page.getByRole("link", { name: "Take payment" })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("button", { name: "Check in anyway…" }),
    ).toHaveCount(0);
    // No name search and no club setting for a coach.
    await expect(page.getByPlaceholder("A name, or a pass code")).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("switch", { name: "Check in by itself" }),
    ).toHaveCount(0);
  });

  test("a player has no scan station", async ({ page }) => {
    await signIn(page, "player");
    await page.goto(hq("/schedule/check-in"));
    await expect(page.getByTestId("check-in-ready")).toHaveCount(0);
  });
});

test.describe("a scan anywhere in HQ", () => {
  test("pops the card on another screen, and ordinary typing does not", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto(hq("/people"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("People");
    await waitForHydration(page);
    await scan(page, "just some fast keys that are not a pass", "");
    await expect(page.getByRole("dialog", { name: "Check-in" })).toHaveCount(0);
    await scan(page, noa);
    const sheet = page.getByRole("dialog", { name: "Check-in" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Noa Williams");
    await sheet.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(sheet).toContainText("Noa Williams is checked in");
    await sheet.getByRole("button", { name: "Next person" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("People");
  });

  test("a field with focus keeps its keys", async ({ page }) => {
    await signIn(page);
    await page.goto(hq("/people"));
    await waitForHydration(page);
    const field = page.getByPlaceholder("Name, email or phone");
    await field.click();
    await field.evaluate((element, text) => {
      for (const key of [...text, "Enter"]) {
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    }, noa);
    await expect(page.getByRole("dialog", { name: "Check-in" })).toHaveCount(0);
  });
});
