import { expect, type Page, test } from "@playwright/test";

/**
 * Tryouts and the team builder (TEAMS-HQ), in demo mode: attendance marked
 * on the tryout list; a player placed from the list with "Move to…"; a
 * drag that saves like any other change (demo writes answer "saved" one
 * version on, so a second change is never falsely stale); the move undone
 * from the keyboard menu; "Preview the reveal" read from the server; the
 * publish check with its problem (people who came and were not placed);
 * and Publish now behind the strong confirmation that counts the players
 * and verified guardians told. Then both pages at 375 px with no
 * horizontal scroll.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/**
 * Demo fixtures (`@duna/core/demo/training-teams`, on the training-programs
 * demo's active program); not secrets.
 */
const program = "d0060000-0000-4000-8000-000000000001";
const programTitle = "Fall competition build";
const tryouts = `/training/programs/${program}/tryouts`;
const teams = `/training/programs/${program}/teams`;

async function signIn(page: Page) {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: "club-owner", url: hqBaseUrl },
    ]);
}

async function toast(page: Page, text: string | RegExp) {
  await expect(
    page.locator(".td-toast").filter({ hasText: text }).first(),
  ).toBeVisible();
}

async function moveWithMenu(page: Page, name: string, team: string) {
  await page.getByRole("button", { name: `Move ${name} to…` }).click();
  await page.getByRole("menuitem", { name: team, exact: true }).click();
}

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
});

test("tryout to published teams: attendance, place, move, check, publish", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);

  // Mark attendance on the tryout list.
  await page.goto(hq(tryouts));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    programTitle,
  );
  const list = page.getByRole("list", { name: "Sign-ups" });
  await expect(list).toBeVisible();
  const attendance = page.getByRole("radiogroup", {
    name: "Attendance for Hana Kim",
  });
  await attendance.getByRole("radio", { name: "Came" }).click();
  await expect(attendance.getByRole("radio", { name: "Came" })).toBeChecked();
  await expect(page.getByText(/27 signed up · 25 came/)).toBeVisible();

  // Place a player from the list onto Swell.
  await page.goto(hq(teams));
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await moveWithMenu(page, "Ivy Sato", "Swell");
  const swell = page.getByRole("list", { name: "Swell players" });
  await expect(swell).toContainText("Ivy Sato");
  await expect(
    page.getByRole("status").filter({ hasText: /saved \d/ }),
  ).toBeVisible();

  // Drag Mara Lewis to Swell: the second change saves too.
  const grip = page
    .getByRole("list", { name: "Tide players" })
    .getByRole("listitem")
    .filter({ hasText: "Mara Lewis" })
    .locator(".tt-grip");
  const target = page.locator("#team-d0250000-0000-4000-8000-000000000011");
  await grip.scrollIntoViewIfNeeded();
  const from = await grip.boundingBox();
  const to = await target.locator(".tt-column__head").boundingBox();
  if (!from || !to) throw new Error("The board did not lay out");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + 10, { steps: 8 });
  await page.mouse.up();
  await expect(swell).toContainText("Mara Lewis");
  await expect(
    page.getByRole("list", { name: "Tide players" }),
  ).not.toContainText("Mara Lewis");
  await expect(page.getByText("Someone else changed the teams")).toHaveCount(0);

  // And back from the keyboard menu: a third change, saved as well.
  await moveWithMenu(page, "Mara Lewis", "Tide");
  await expect(page.getByRole("list", { name: "Tide players" })).toContainText(
    "Mara Lewis",
  );
  await expect(page.getByText("Someone else changed the teams")).toHaveCount(0);

  // The preview is what the player would see, read from the server.
  await page.getByRole("button", { name: "Preview the reveal" }).click();
  const preview = page.getByRole("dialog");
  await expect(
    preview.getByRole("article", { name: /^What .+ sees$/ }),
  ).toContainText("Maya Rivera");
  await preview.getByRole("button", { name: "Close preview" }).click();

  // Publish: the check lists its problem, the note is required, and the
  // strong confirmation counts who is told.
  await page.reload();
  await page.getByRole("button", { name: "Publish…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("list", { name: "Problems" })).toContainText(
    "5 who attended are not on a team",
  );
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByRole("radio", { name: /^Now/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Review and publish…" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Write the note");
  await dialog
    .getByRole("textbox", { name: "The club's note" })
    .fill("Thank you for trying out. Join Spring juniors in March.");
  await dialog.getByRole("button", { name: "Review and publish…" }).click();
  await expect(dialog).toContainText("Publish the teams now?");
  await expect(dialog).toContainText("and 23 verified guardians");
  await dialog
    .getByRole("button", { name: "Publish and notify 24 players" })
    .click();
  await toast(page, "Teams published");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /^Published/ })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish…" })).toHaveCount(0);
});

test("a tryout's fee, places and programs, and asking families to accept", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq(tryouts));
  await page.getByRole("button", { name: "New tryout" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: /date/i }).first().click();
  await page.getByRole("gridcell").last().click();
  // The programs a family can choose from are the club's own.
  await form.getByRole("checkbox", { name: "Spring juniors" }).click();
  await form.getByLabel(/^Places/).fill("0");
  const add = form.getByRole("button", { name: /^Add/ });
  await add.click();
  await expect(form.getByRole("alert").first()).toContainText(
    "Places is a whole number",
  );
  await form.getByLabel(/^Places/).fill("24");
  await form.getByLabel(/^Fee/).fill("45.00");
  await add.click();
  await toast(page, /added/);

  await page.goto(hq(teams));
  await expect(page.getByText("Players are placed directly")).toBeVisible();
  await page
    .getByRole("region", { name: "How families answer" })
    .getByRole("button", { name: "Change" })
    .click();
  const answers = page.getByRole("dialog");
  await answers
    .getByRole("switch", { name: "Ask families to accept their place" })
    .click();
  await answers.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("region", { name: "How families answer" }),
  ).toContainText("Families accept or decline their place");
});

test("tryouts and teams fit a phone with no horizontal scroll", async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of [tryouts, teams]) {
    await page.goto(hq(path));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      programTitle,
    );
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
