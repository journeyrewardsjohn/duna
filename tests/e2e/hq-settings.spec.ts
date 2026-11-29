import { expect, test, type Page } from "@playwright/test";

/**
 * Settings and Your account on the new shell (H-SETTINGS), in demo mode:
 * the overview of every setting with its value now and where it changes,
 * plan and billing for the owner (honest "not set up" without payment
 * keys, a strong confirmation that restates the price), the time zone and
 * legal address confirmed before saving, the waiver library and editor, a
 * coach who never sees the plan, the personal account with its deletion
 * request, phone width in light and dark, and no legacy stylesheet.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/** Any currency amount: "$199", "USD 40.00". */
const CURRENCY = /\$\s?\d|USD\s?\d|€\s?\d|£\s?\d/;

/** Set to save each width and scheme as a picture for review. */
const screenshotDir = process.env.SETTINGS_SCREENSHOT_DIR;

async function signIn(page: Page, persona: string) {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
});

test("the owner's overview lists each setting, its value now and where it changes", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/settings"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  for (const name of [
    "Overview",
    "Plan and billing",
    "Business details",
    "Waivers and releases",
  ]) {
    await expect(
      sections.getByRole("link", { name: new RegExp(name) }),
    ).toBeVisible();
  }
  // Each row: what it is, its value now, and where it changes.
  const club = page.getByRole("list", { name: "Club settings" });
  for (const [name, href] of [
    ["Plan and billing", "/settings/plan"],
    ["Time zone", "/settings/business#time-zone-title"],
    ["Legal name and address", "/settings/business#legal-title"],
    ["Waivers and releases", "/settings/waivers"],
  ] as const) {
    await expect(
      club.getByRole("link", { name: `Change: ${name}` }),
    ).toHaveAttribute("href", href);
  }
  await expect(club.getByText("America / Los Angeles")).toBeVisible();

  // What already has a home elsewhere links there instead of living twice.
  const elsewhere = page.getByRole("list", { name: "Set up elsewhere in HQ" });
  await expect(
    elsewhere.getByRole("link", {
      name: /Club name, sports and brand \(in Club setup\)/,
    }),
  ).toHaveAttribute("href", "/setup/identity");
  await expect(
    elsewhere.getByRole("link", { name: /Team, roles and access \(in Team\)/ }),
  ).toHaveAttribute("href", "/team");
  await expect(
    elsewhere.getByRole("link", { name: /Getting paid \(in Money\)/ }),
  ).toHaveAttribute("href", "/money/duna-pay");
  await expect(
    elsewhere.getByRole("link", { name: /Your account/ }),
  ).toHaveAttribute("href", "/account");

  await club.getByRole("link", { name: /Plan and billing/ }).click();
  await expect(page).toHaveURL(/\/settings\/plan$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Plan and billing",
  );
});

test("changing the plan restates the price, or says payment isn't set up", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/settings/plan"));
  await expect(
    page.getByRole("heading", { level: 2, name: "Your plan now" }),
  ).toBeVisible();
  await expect(page.getByText("Organisation fee")).toBeVisible();
  const change = page.getByRole("button", { name: "Continue to payment" });
  const manage = page.getByRole("button", { name: "Open the billing page" });
  if (await manage.isVisible().catch(() => false)) {
    // A paying club changes its plan on the provider's own billing page.
    await expect(manage).toBeEnabled();
    return;
  }
  await expect(change).toBeVisible();
  if (await change.isDisabled()) {
    // Without payment keys the page says so instead of offering a dead end.
    await expect(
      page.getByText(/Paying for a plan isn.t set up/),
    ).toBeVisible();
    return;
  }
  await page.getByRole("radio", { name: /Scale/ }).check();
  await change.click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText(/Scale plan/);
  await expect(dialog).toContainText(CURRENCY);
  await dialog.getByRole("button", { name: "Keep the current plan" }).click();
  await expect(dialog).toBeHidden();
});

test("back from the payment page, the plan page says what happened", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/settings/plan?billing=cancelled"));
  await expect(
    page.getByText("Nothing changed", { exact: true }),
  ).toBeVisible();
  await page.goto(hq("/settings/plan?billing=success"));
  await expect(
    page.getByText("Payment received", { exact: true }),
  ).toBeVisible();
});

test("the time zone and legal address show their value, then ask before saving", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/settings/business"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Business details",
  );
  // Name and sports live in Club identity: shown here, changed there.
  await expect(
    page.getByRole("link", { name: "Club identity" }),
  ).toHaveAttribute("href", "/setup/identity");

  const zone = page.getByRole("form", { name: "Time zone" });
  await expect(zone.getByText("Now", { exact: true })).toBeVisible();
  const save = zone.getByRole("button", { name: "Save time zone" });
  await expect(save).toBeDisabled();
  await zone.getByRole("combobox").click();
  await page.getByRole("option", { name: "America / Denver" }).click();
  await expect(save).toBeEnabled();
  await save.click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("Use America / Denver");
  await dialog.getByRole("button", { name: /^Keep / }).click();
  await expect(dialog).toBeHidden();

  const legal = page.getByRole("form", { name: "Legal name and address" });
  await legal.getByRole("button", { name: /legal address/ }).click();
  await legal.getByRole("textbox", { name: "Country" }).fill("U");
  await legal
    .getByRole("textbox", { name: "Street address" })
    .fill("1 Ocean Way");
  await legal.getByRole("button", { name: "Save legal address" }).click();
  // Checked before anything is sent.
  await expect(
    legal.getByText("Use the two-letter country code, like US."),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("the waiver library starts empty and the editor checks before saving", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/settings/waivers"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Waivers and releases",
  );
  await expect(page.getByText("No waivers yet")).toBeVisible();
  await page.getByRole("link", { name: "Add a waiver" }).click();
  await expect(page).toHaveURL(/\/settings\/waivers\/new$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "New waiver",
  );

  // Nothing saves until the answers are complete.
  await page.getByRole("button", { name: "Add to library" }).click();
  await expect(page.getByText("Give the waiver a name.")).toBeVisible();
  // The message can be on screen twice for a moment while it animates in.
  await expect(
    page.getByText("Add the full waiver text.").first(),
  ).toBeVisible();

  await page
    .getByRole("textbox", { name: "Name" })
    .fill("Participation waiver");
  await page
    .getByRole("textbox", { name: "Full text" })
    .fill("I understand beach volleyball carries a risk of injury.");
  await page
    .getByRole("checkbox", { name: "Every member of the club" })
    .check();
  await page.getByRole("button", { name: "Add a key section" }).click();
  await page
    .getByRole("textbox", { name: "Section 1 title" })
    .fill("Release of liability");
  await page
    .getByRole("textbox", { name: "Section 1 text" })
    .fill("I release the club from claims.");
  await page.getByRole("button", { name: "Add to library" }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText(
    "Add Participation waiver to the library?",
  );
  await expect(dialog).toContainText("every member");
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("textbox", { name: "Section 1 title" }),
  ).toHaveValue("Release of liability");
});

test("a coach sees the club's settings but never the plan or its price", async ({
  page,
}) => {
  await signIn(page, "coach");
  await page.goto(hq("/settings"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(
    sections.getByRole("link", { name: /Plan and billing/ }),
  ).toHaveCount(0);
  await expect(page.getByText("Plan and billing")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(CURRENCY);
  await expect(page.getByRole("link", { name: /Getting paid/ })).toHaveCount(0);

  // The plan page refuses on the server: no figures, no plan names.
  await page.goto(hq("/settings/plan"));
  await expect(
    page.getByText(/You don't have access|You need access/),
  ).toBeVisible();
  await expect(page.locator("main")).not.toContainText(CURRENCY);
  await expect(page.locator("main")).not.toContainText("Organisation fee");

  // A coach reads the time zone but cannot change it.
  await page.goto(hq("/settings/business"));
  await expect(
    page.getByText(/Only an owner or manager of .* can change the time zone/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save time zone" }),
  ).toHaveCount(0);
});

test("your account shows the profile, hands off sign-in and asks before deletion", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/account"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your account",
  );
  await expect(
    page.getByRole("link", { name: "Edit your profile in the Duna app" }),
  ).toHaveAttribute("href", /\/app\/settings#profile$/);
  // HQ never shows a password field.
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 2, name: "Signing in" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "See what deleting needs" }).click();
  await expect(page.getByRole("button", { name: "Not now" })).toBeVisible();
  const remove = page.getByRole("button", { name: "Delete my account" });
  if (await remove.isEnabled()) {
    await remove.click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText("Ask Duna to delete your account?");
    await dialog.getByRole("button", { name: "Keep my account" }).click();
    await expect(dialog).toBeHidden();
  } else {
    // Something stops the request (an owned club, money still settling).
    await expect(page.getByText("Sort these out first")).toBeVisible();
  }
});

test("Settings fits a phone, light and dark, and loads no legacy stylesheet", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  const stylesheets: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "stylesheet")
      stylesheets.push(request.url());
  });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [
        "/settings",
        "/settings/plan",
        "/settings/business",
        "/settings/waivers",
        "/settings/waivers/new",
        "/account",
      ]) {
        await page.goto(hq(path));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${path} at ${width} (${scheme})`).toBeLessThanOrEqual(
          2,
        );
        if (screenshotDir) {
          await page.screenshot({
            fullPage: true,
            path: `${screenshotDir}/${path.replaceAll("/", "_").slice(1) || "settings"}-${width}-${scheme}.png`,
          });
        }
      }
    }
  }
  expect(
    stylesheets.filter((url) =>
      /globals|design-v3|work-focus|forms\.css|legacy/.test(url),
    ),
  ).toEqual([]);
});
