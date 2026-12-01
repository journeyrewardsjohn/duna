import { expect, test, type Locator, type Page } from "@playwright/test";

const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const navigationTimeout = 30_000;

async function clickAndWaitForUrl(
  page: Page,
  locator: Locator,
  expected: RegExp | string,
) {
  await Promise.all([
    page.waitForURL(expected, {
      timeout: navigationTimeout,
      waitUntil: "commit",
    }),
    locator.click(),
  ]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));

  expect(dimensions.scrollWidth).toBeLessThanOrEqual(
    dimensions.clientWidth + 2,
  );
}

async function getBox(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

test("marketing and player discovery stay usable", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Meet you at the net.",
  );
  await expect(page.getByRole("search", { name: "Find a game" })).toBeVisible();
  await expect(
    page.getByRole("img", {
      name: /Two players at sunset/,
    }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

// Find a game (`/discover`, results, map and venues): site-discover.spec.ts.

test("wide, short homepages keep the hero clear of fixed navigation", async ({
  page,
}) => {
  for (const viewport of [
    { width: 1374, height: 741 },
    { width: 1832, height: 988 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const header = page.locator(".site-header");
    const heading = page.getByRole("heading", {
      level: 1,
      name: "Meet you at the net.",
    });
    const where = page.getByRole("button", { name: /^Where/ });
    await expect(heading).toBeVisible();
    await expect(where).toBeVisible();

    const [headerBox, headingBox, whereBox] = await Promise.all([
      getBox(header),
      getBox(heading),
      getBox(where),
    ]);
    expect(headingBox.y).toBeGreaterThanOrEqual(
      headerBox.y + headerBox.height + 8,
    );
    // The search, docked on the photograph, is on the first screen.
    expect(whereBox.y + whereBox.height).toBeLessThanOrEqual(viewport.height);
    await expectNoHorizontalOverflow(page);
  }
});

test("mobile public navigation opens as a full-screen product sheet", async ({
  page,
}) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    // A page still on the legacy header (home, rankings and /avp are in app/(next)).
    await page.goto("/checkout/sunset-open-qualifier");
    await page.getByRole("button", { name: "Open navigation menu" }).click();

    const sheet = page.getByRole("dialog", {
      name: "Where do you want to go?",
    });
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole("link", { name: /Duna Player/ }),
    ).toBeVisible();
    await expect(sheet.getByRole("link", { name: /Duna HQ/ })).toBeVisible();
    await expect(
      sheet.getByRole("navigation", { name: "Mobile navigation" }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("button", { name: /Color theme/ }),
    ).toBeVisible();

    const bounds = await sheet.boundingBox();
    expect(bounds?.x).toBeLessThanOrEqual(1);
    expect(bounds?.y).toBeLessThanOrEqual(1);
    expect(bounds?.width).toBeGreaterThanOrEqual(viewport.width - 2);
    expect(bounds?.height).toBeGreaterThanOrEqual(viewport.height - 2);
    await expectNoHorizontalOverflow(page);

    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  }
});

test("club and coach marketing keeps both operating paths clear", async ({
  page,
}) => {
  await page.goto("/run-your-club");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Run the whole club from one place.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Open for bookings in three steps" }),
  ).toBeVisible();
  const plans = page.locator("#plans");
  for (const name of ["Free", "Club", "Scale"]) {
    await expect(plans.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(plans.getByText("$999", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Talk to us" }).first(),
  ).toHaveAttribute("href", /^mailto:support@duna\.coach/);
  await expect(
    page.getByRole("link", { name: "Start your club free" }).first(),
  ).toHaveAttribute("href", /\/sign-up\?returnTo=/);
  await expectNoHorizontalOverflow(page);
});

test("landing pages remain usable with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // `/players` now redirects home (proxy.ts); the clubs chapter is on it.
  for (const path of ["/", "/players"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("#clubs")).toBeAttached();
    await expectNoHorizontalOverflow(page);
  }
});

test("public rankings and rating evidence stay open and responsive", async ({
  page,
}) => {
  await page.goto("/rankings?view=world&gender=women");
  await expect(
    page.getByRole("heading", {
      name: "The players shaping beach volleyball now.",
    }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Ranking system" })
      .getByRole("link", { name: "World ranking", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page
      .getByRole("navigation", { name: "Ranking system" })
      .getByRole("link", { name: "Sand Rating", exact: true }),
  ).toHaveAttribute("href", "/rankings?view=duna&gender=women");
  await expectNoHorizontalOverflow(page);

  await page.goto("/sand-rating");
  await expect(
    page.getByRole("heading", {
      name: "Predict first. Learn second. Prove every gain.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No look-ahead" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A person promotes" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("branded identity entry preserves the secure auth handoff", async ({
  page,
}) => {
  await page.goto("/sign-in?returnTo=%2Fapp%2Fprofile");
  await expect(
    page.getByRole("heading", { name: "Pick up where you left off." }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Continue to Duna" }),
  ).toHaveAttribute("href", "/sign-in/start?returnTo=%2Fapp%2Fprofile");
  await expect(
    page.getByText("Secure authentication · Duna never sees your password"),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto("/sign-up");
  await expect(
    page.getByRole("link", { name: "Create my Duna account" }),
  ).toHaveAttribute("href", "/sign-up/start?returnTo=%2Fapp");
  await expectNoHorizontalOverflow(page);

  const purchaseReturnTo =
    "/clubs/beach-elite-vb-academy-X3N0ZSW4/products/beach-elite-academy-membership?resume_checkout=1#purchase";
  const purchaseContext = new URLSearchParams({
    returnTo: purchaseReturnTo,
    product: "Beach Elite Academy Membership",
    organization: "Beach Elite VB Academy",
  });
  await page.goto(`/sign-in?${purchaseContext.toString()}`);
  await expect(
    page.getByRole("heading", { name: "Continue where you left off." }),
  ).toBeVisible();
  await expect(
    page.getByText(
      /pick up your purchase of Beach Elite Academy Membership from Beach Elite VB Academy and take you straight to secure payment/,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign in and continue" }),
  ).toHaveAttribute(
    "href",
    `/sign-in/start?returnTo=${encodeURIComponent(purchaseReturnTo)}`,
  );
  await expect(
    page.getByRole("link", { name: "Create a free account" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await clickAndWaitForUrl(
    page,
    page.getByRole("link", { name: "Create a free account" }),
    /\/sign-up\?.*returnTo=/,
  );
  await expect(
    page.getByRole("link", { name: "Create account and continue" }),
  ).toHaveAttribute(
    "href",
    `/sign-up/start?returnTo=${encodeURIComponent(purchaseReturnTo)}`,
  );
  await expect(
    page.getByRole("link", { name: "Sign in instead" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("light mode starts cleanly and the dark choice persists", async ({
  page,
}) => {
  // The legacy header carries the theme control (home and /avp are in app/(next)).
  await page.goto("/checkout/sunset-open-qualifier");
  const mobileMenu = page.getByRole("button", {
    name: "Open navigation menu",
  });
  const usesMobileNavigation = (page.viewportSize()?.width ?? 1_281) <= 1_180;
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-preference",
    "system",
  );
  if (usesMobileNavigation) {
    await expect(mobileMenu).toBeVisible();
    await mobileMenu.click();
  }
  const themeToggle = usesMobileNavigation
    ? page
        .getByRole("dialog", { name: "Where do you want to go?" })
        .getByRole("button", { name: /Color theme:/ })
    : page.getByRole("button", { name: /Color theme:/ }).first();
  await themeToggle.click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-preference",
    "light",
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await themeToggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expectNoHorizontalOverflow(page);
});

test("paid checkout exposes a secure payment handoff and honest wallet state", async ({
  page,
}) => {
  await page.goto("/app/checkout/serve-receive-lab");
  await expect(
    page.getByRole("heading", { name: "Join in a few clear steps." }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: /Use Duna Wallet/ }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Continue to payment/ }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "View Premium" })).toBeVisible();
  await expect(page.getByText("Card details never touch Duna.")).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("public event creation carries a clean starter into guided HQ", async ({
  page,
}) => {
  await page.goto("/create");
  await expect(
    page.getByRole("heading", { name: "Put your event on Duna." }),
  ).toBeVisible();
  await expect(page.getByText("$0", { exact: true })).toBeVisible();
  await expect(page.getByText("5%", { exact: true })).toBeVisible();
  await expect(page.getByText(/separate 7.5% service fee/)).toBeVisible();
  await page.getByRole("radio", { name: /League/ }).check();
  await page
    .getByRole("textbox", { name: "Name" })
    .fill("Hermosa Moonlight League");
  await page
    .getByLabel("One-line summary")
    .fill("Six weeks of balanced teams and live standings.");
  await page.getByLabel(/Venue or city/).fill("Hermosa Beach");
  const continueButton = page.getByRole("button", {
    name: /Continue the guided setup/,
  });
  await expect(continueButton).toBeEnabled();
  const handoffRequestPromise = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return request.isNavigationRequest() && url.pathname === "/events/create";
  });
  await continueButton.click();
  const handoffUrl = new URL((await handoffRequestPromise).url());
  expect(handoffUrl.searchParams.get("type")).toBe("league");
  expect(handoffUrl.searchParams.get("title")).toBe("Hermosa Moonlight League");
  expect(handoffUrl.searchParams.get("source")).toBe("public-create");
  const localHqHandoff = new URL("/events/create", hqBaseUrl);
  localHqHandoff.search = handoffUrl.search;
  await page.goto(localHqHandoff.href);
  // The starter skips the words box and opens the studio's steps, filled in.
  await expect(
    page.getByRole("heading", { name: "Create league", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Event name", { exact: true })).toHaveValue(
    "Hermosa Moonlight League",
  );
  await expect(page.getByLabel("One-line summary")).toHaveValue(
    "Six weeks of balanced teams and live standings.",
  );
  // The place is on its own step; the starter filled it in too.
  const steps = page.getByRole("navigation", { name: "Steps" });
  await steps.getByRole("button", { name: /Where and when/ }).click();
  await expect(page.getByLabel("Place name")).toHaveValue("Hermosa Beach");
  await steps.getByRole("button", { name: /Divisions/ }).click();
  await expect(
    page.getByRole("heading", { name: "Divisions", level: 2, exact: true }),
  ).toBeVisible();
  // No fee is filled in for the club: it sets each one.
  await expect(page.getByLabel("Entry fee").first()).toHaveValue("");
  await expectNoHorizontalOverflow(page);
});

test("tournament pages and checkout expose divisions, tickets, teams, and waivers", async ({
  page,
}) => {
  // The event page itself is covered in site-club-pages.spec.ts (SITE-5).
  await page.goto("/events/sunset-open-qualifier");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sunset Open — Qualifier" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(
    "/checkout/sunset-open-qualifier?division=20000000-0000-4000-8000-000000000001",
  );
  await expect(
    page.getByRole("heading", { name: "Review your place on the sand." }),
  ).toBeVisible();
  await expect(
    page.getByText("No account wall before this point."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Create free account/ }),
  ).toHaveAttribute(
    "href",
    /\/sign-up\?returnTo=%2Fapp%2Fcheckout%2Fsunset-open-qualifier/,
  );
  await expectNoHorizontalOverflow(page);

  await page.goto(
    "/app/checkout/sunset-open-qualifier?division=20000000-0000-4000-8000-000000000001",
  );
  await expect(page.getByRole("tab", { name: /Play/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Attend/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Complete your team" }),
  ).toBeVisible();
  const partner = page.getByLabel("Search Duna players");
  await partner.fill("Theo Park");
  await page
    .locator(".checkout-team-suggestions article")
    .filter({ hasText: "Theo Park" })
    .getByRole("button", { name: "Add" })
    .click();
  const weatherAgreement = page
    .locator(".checkout-agreement-list article")
    .filter({ hasText: "Weather and event policy" });
  const weatherCheckbox = weatherAgreement.locator('input[type="checkbox"]');
  await weatherAgreement.locator("label").click();
  await expect(weatherCheckbox).toBeChecked();
  const waiverAgreement = page
    .locator(".checkout-agreement-list article")
    .filter({ hasText: "Participation waiver" });
  await expect(waiverAgreement).toHaveCount(0);
  await expect(
    page.getByText(
      "Required waivers unlock after you reach the end. Duna records the exact document and acceptance state with your order.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Continue to payment/ }),
  ).toBeEnabled();

  await page.getByRole("tab", { name: /Attend/ }).click();
  await page.getByLabel("Sunset Club").check();
  await expect(page.getByText(/Payment reserves the ticket/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("the live scorer (old design, /app/score/live) starts with a completed result and offers live scoring", async ({
  page,
}) => {
  await page.goto("/app/score/live");
  await expect(
    page.getByRole("heading", { name: "How did you play?" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Add a finished result/ }),
  ).toHaveClass(/is-selected/);
  await expect(
    page.getByRole("button", { name: "Record this match" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /3v3/ }).click();
  await expect(page.getByText("Your side · 3 players")).toBeVisible();
  await page.getByRole("button", { name: /Score it live/ }).click();
  await expect(
    page.getByRole("button", { name: "Start live scoring" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sideout" }).click();
  await expect(page.getByRole("button", { name: "Sideout" })).toHaveClass(
    /is-selected/,
  );
  await page
    .getByRole("button", { name: /Add player Search Duna players/ })
    .first()
    .click();
  await expect(
    page.getByRole("dialog", { name: "Add a player" }),
  ).toBeVisible();
  await expect(
    page.getByPlaceholder("Search by name, handle, or home market"),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("account controls, profile editing, and legal documents stay reachable", async ({
  page,
}) => {
  await page.goto("/app/profile");
  await expect(
    page.getByRole("link", { name: "Edit profile" }),
  ).toHaveAttribute("href", "/app/settings#profile");

  await page.goto("/app/settings");
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" }),
  ).toBeVisible();
  const settingsNavigation = page.getByRole("navigation", {
    name: "Settings",
  });
  await expect(
    settingsNavigation.getByRole("link", { name: /^Profile/ }),
  ).toHaveAttribute("href", "#profile");
  await expect(
    settingsNavigation.getByRole("link", { name: /Playing profile/ }),
  ).toHaveAttribute("href", "#playing");
  await expect(
    page.getByRole("heading", { level: 2, name: "Your data" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto("/legal");
  await expect(
    page.getByRole("heading", { level: 1, name: "Duna Legal Center" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: "Duna HQ Organization Terms of Service" }),
  ).toBeVisible();
  await page.goto("/legal/terms");
  await expect(
    page.getByRole("heading", { name: "Duna Consumer Terms of Service" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "14. Suspension, termination, and account deletion",
    }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`${hqBaseUrl}/account`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Your account" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "See what deleting needs" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("HQ, admin, and AI changes preserve explicit control", async ({
  page,
}) => {
  test.slow();
  // Today is on the design system (S1/H1): the schedule, what needs the
  // owner and Ask Duna, with no legacy "More tools" drawers.
  await page.goto(`${hqBaseUrl}/`);
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "What would you like Duna to do?" }),
  ).toBeVisible();
  await expect(page.getByText("More tools", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/stripe/i)).toHaveCount(0);

  const schedule = page.getByRole("region", { name: "Schedule" });
  await expect(schedule.locator("li.today-row")).toHaveCount(5);
  await expect(schedule.getByText(/^scheduled$/i)).toHaveCount(0);
  const firstSession = schedule.getByRole("link", {
    name: "Sunset doubles training",
    exact: true,
  });
  await expect(firstSession).toHaveAttribute(
    "href",
    "/events/10000000-0000-4000-8000-000000000301",
  );
  await expect(
    schedule
      .locator("li.today-row")
      .filter({ hasText: "Sunset doubles training" })
      .getByRole("progressbar", { name: "6 of 8 joined" }),
  ).toBeVisible();
  const playerView = schedule.getByRole("link", { name: /Golden Hour 4s/ });
  await expect(playerView).toHaveAttribute(
    "href",
    /\/events\/golden-hour-fours$/,
  );
  await expect(playerView).toHaveAttribute("target", "_blank");
  await expectNoHorizontalOverflow(page);

  // A rebuilt page links into a page that is not rebuilt yet (full load).
  await clickAndWaitForUrl(
    page,
    firstSession,
    /\/events\/10000000-0000-4000-8000-000000000301$/,
  );
  await expect(
    page.getByRole("heading", { name: "Sunset doubles training" }),
  ).toBeVisible({ timeout: navigationTimeout });

  await page.goto(`${hqBaseUrl}/setup/places`);
  await expect(
    page.getByRole("heading", { name: "Places and courts", level: 1 }),
  ).toBeVisible();
  const venueWorkspace = page.getByRole("link", {
    name: /Beach Elite Training Center/,
  });
  await expect(venueWorkspace).toBeVisible();
  await clickAndWaitForUrl(
    page,
    venueWorkspace,
    /\/setup\/places\/10000000-0000-4000-8000-000000000101$/,
  );
  await expect(
    page.getByRole("heading", { name: "Beach Elite Training Center" }).first(),
  ).toBeVisible({ timeout: navigationTimeout });
  // The place's details editor opens from its "Details and pricing" tab.
  await clickAndWaitForUrl(
    page,
    page.getByRole("link", { name: "Details and pricing" }),
    /\/setup\/places\/10000000-0000-4000-8000-000000000101\/details$/,
  );
  const placeForm = page.getByRole("form", { name: "Place details" });
  await expect(placeForm).toBeVisible({ timeout: navigationTimeout });
  await expect(
    placeForm.getByRole("radio", { name: /Public location/ }),
  ).toBeVisible();
  await expect(
    placeForm.getByRole("radio", { name: /Private venue/ }),
  ).toBeChecked();
  const exactPin = page.getByRole("button", { name: /Exact venue pin/ });
  await expect(exactPin).toBeVisible();
  const pinBefore = await page.getByTestId("pin-coordinates").textContent();
  await exactPin.press("ArrowRight");
  await expect(page.getByTestId("pin-coordinates")).not.toHaveText(
    pinBefore ?? "",
  );
  // Moving the pin is an unsaved change until Save.
  await expect(placeForm.getByText("Unsaved changes")).toBeVisible();
  for (const name of [
    "Free parking on-site",
    "Paid parking on-site",
    "Public restrooms",
    "Private restrooms",
  ]) {
    await expect(placeForm.getByRole("radio", { name })).toBeVisible();
  }
  const prices = page.getByRole("list", { name: "Court prices" });
  await expect(prices.getByText("Standard court time")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.goto(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101`,
  );
  await clickAndWaitForUrl(
    page,
    page.getByRole("link", { name: /Championship Court/ }),
    /\/setup\/places\/10000000-0000-4000-8000-000000000101\/courts\/10000000-0000-4000-8000-000000000103$/,
  );
  await expect(
    page.getByRole("heading", { name: "Championship Court", level: 1 }),
  ).toBeVisible({ timeout: navigationTimeout });
  await page.getByRole("tab", { name: "Availability", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Set recurring court hours." }),
  ).toBeVisible();
  await expect(page.getByLabel("Monday start time")).toHaveValue("07:00");
  await page
    .getByRole("tab", { name: "Pricing and rules", exact: true })
    .click();
  await expect(page.getByTestId("court-price-count")).toHaveText(
    "1 price attached",
  );
  await expect(
    page.getByRole("list", { name: "Prices for this court" }),
  ).toContainText("Standard court time");
  await expectNoHorizontalOverflow(page);

  await page.goto(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  await expect(page.getByText("Venue layout studio")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Player preview" }),
  ).toBeVisible();
  const addToLayout = page.getByRole("button", { name: "Add to layout" });
  await expect(addToLayout).toBeVisible();
  await addToLayout.click();
  await page
    .getByRole("button", { name: /Duna short court 16 × 8 m court/ })
    .click();
  const courtLayoutDialog = page.getByRole("dialog", {
    name: "Add Duna short court",
  });
  await expect(courtLayoutDialog).toBeVisible();
  await expect(
    courtLayoutDialog.getByText("Visual court → real court"),
  ).toBeVisible();
  await courtLayoutDialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Publish & automation" }).click();
  await expect(
    page.getByRole("heading", { name: "AI Court Assignment" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish event map" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`${hqBaseUrl}/setup/places/create`);
  await expect(
    page.getByRole("heading", { name: "Add venue", level: 1 }),
  ).toBeVisible({ timeout: navigationTimeout });
  const newPlace = page.getByRole("form", { name: "New place" });
  await expect(
    newPlace.getByRole("radio", { name: /Public location/ }),
  ).toBeChecked();
  await expect(
    newPlace.getByRole("radio", { name: /Private venue/ }),
  ).toBeVisible();
  // Saving with nothing filled in says what is missing and saves nothing.
  await newPlace.getByRole("button", { name: "Save place as a draft" }).click();
  await expect(newPlace.getByText(/things need attention/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`${hqBaseUrl}/schedule?view=day`);
  await expect(
    page.getByRole("heading", { name: "Schedule", level: 1 }),
  ).toBeVisible();
  const grid = page.getByTestId("schedule-grid");
  await expect(
    grid.getByText("Championship Court", { exact: true }),
  ).toBeVisible();
  await expect(
    grid.getByText("Community Court", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("No courts yet")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page.goto(`${hqBaseUrl}/events`);
  await expect(
    page.getByRole("heading", { name: "Events", level: 1 }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("radiogroup", { name: "Events to show" })
      .or(page.getByRole("group", { name: "Events to show" })),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Create event/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`${hqBaseUrl}/admin`, { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", {
      name: "Platform administration access required.",
    }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`${hqBaseUrl}/events?type=league`);
  await expect(
    page.getByRole("heading", { name: "Leagues", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Create league/ })).toBeVisible();
  await clickAndWaitForUrl(
    page,
    page.getByRole("link", { name: /Create league/ }),
    /\/events\/create\?type=league$/,
  );
  // The studio opens on the words box: nothing is drafted until a person
  // asks, and filling it in by hand creates nothing either.
  await expect(
    page.getByRole("heading", { name: "Create league", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with Duna" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Fill it in yourself" }).click();
  await expect(
    page.getByRole("heading", { name: "What kind of event", level: 2 }),
  ).toBeFocused();
  await expect(
    page.getByRole("radio", { name: "League", exact: true }),
  ).toBeChecked();
  await page.getByLabel("Event name", { exact: true }).fill("QA league");
  // Typing keeps the draft in this browser; nothing is saved to Duna or
  // published without the Review step's confirmation.
  await expect(page.getByText(/Kept in this browser/)).toBeVisible();
  await expect(page).toHaveURL(/\/events\/create\?type=league$/);

  // Ask Duna is the docked panel: `/ask` opens it on Today. In demo data it
  // says honestly that it needs a signed-in club account.
  await page.goto(`${hqBaseUrl}/ask`);
  await expect(page).toHaveURL(`${hqBaseUrl}/?duna=ask`);
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(docked).toBeVisible({ timeout: navigationTimeout });
  await expect(
    docked.getByText("Duna proposes. You approve every change."),
  ).toBeVisible();
  await docked.getByRole("button", { name: "Close Ask Duna" }).click();
  await expect(docked).toBeHidden();
  await page.keyboard.press("Meta+K");
  await expect(
    page.getByRole("dialog", { name: "Search Duna HQ" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
