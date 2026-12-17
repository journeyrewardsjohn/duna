import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * The place layout studio (H-LAST-2), in demo mode: a place's courts and
 * spaces drawn to scale as a private draft and published on purpose. The
 * demo club's Beach Elite Training Center has a draft event layout with two
 * courts and a ticketed space. No map key is set in the test servers, so
 * the studio draws on its plain grid and says so.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const venue = "10000000-0000-4000-8000-000000000101";
const studio = `${hqBaseUrl}/setup/places/${venue}/layout`;

async function as(page: Page, persona: "club-owner" | "coach" | "manager") {
  await page.context().clearCookies();
  if (persona !== "manager")
    await page
      .context()
      .addCookies([
        { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
      ]);
}

async function open(page: Page) {
  await page.goto(studio);
  await waitForHydration(page);
}

const canvas = (page: Page) =>
  page.getByRole("group", { name: /^Draft layout of / });
const element = (page: Page, name: string) =>
  canvas(page).getByRole("button", { name: new RegExp(`^${name}: `) });
const dialogOf = (page: Page) =>
  page.getByRole("alertdialog").or(page.getByRole("dialog")).last();

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

test.describe("Place layout studio", () => {
  test("says what visitors see and what is on screen, inside the new shell", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page);
    await expect(page.locator(".hqs")).toHaveCount(1);
    const status = page.getByRole("region", { name: "What visitors see" });
    await expect(status).toContainText(/visitors see/i);
    await expect(status).toContainText("a private draft");
    await expect(status).toContainText("Draft");
    await expect(canvas(page)).toBeVisible();
    await expect(element(page, "Championship Court")).toBeVisible();
    // No money anywhere on this screen.
    await expect(page.locator(".lay")).not.toContainText(/\$\d/);
    await noOverflow(page);
  });

  test("the keyboard moves, turns, removes and undoes; every step is one undo", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "A keyboard journey.");
    await as(page, "club-owner");
    await open(page);
    const court = element(page, "Championship Court");
    const save = page.getByRole("button", { name: /^Saved$|^Save draft$/ });
    await expect(save).toHaveText("Saved");
    await court.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("complementary", { name: "Layout details" });
    await expect(panel.getByLabel("Name", { exact: true })).toHaveValue(
      "Championship Court",
    );
    const turned = panel.getByRole("textbox", { name: "Turned, in degrees" });
    const before = await turned.inputValue();

    await page.keyboard.press("]");
    await expect(turned).not.toHaveValue(before);
    await expect(save).toHaveText("Save draft");
    await expect(
      page.getByRole("region", { name: "What visitors see" }),
    ).toContainText("Unsaved changes");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("ArrowDown");

    // Three changes, three undos, and the draft is as it was saved.
    const undo = page.getByRole("button", { name: "Undo" });
    await undo.click();
    await undo.click();
    await expect(turned).not.toHaveValue(before);
    await undo.click();
    await expect(turned).toHaveValue(before);
    await expect(save).toHaveText("Saved");
    await expect(undo).toBeDisabled();
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(turned).not.toHaveValue(before);

    // Delete takes it off the draft; Ctrl+Z brings it back.
    await court.focus();
    await page.keyboard.press("Delete");
    await expect(court).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(court).toBeVisible();
  });

  test("add a space, rename it, number the courts", async ({ page }) => {
    await as(page, "club-owner");
    await open(page);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const add = dialogOf(page);
    await expect(add).toContainText("Your courts");
    await add.getByRole("button", { name: /^Restrooms/ }).click();
    await expect(add).toBeHidden();
    await expect(element(page, "Restrooms")).toBeVisible();

    const panel = page.getByRole("complementary", { name: "Layout details" });
    await panel
      .getByLabel("Name", { exact: true })
      .fill("Restrooms by court 2");
    await expect(element(page, "Restrooms by court 2")).toBeVisible();

    await page.getByRole("button", { name: "Number the courts" }).click();
    await panel.getByRole("tab", { name: /^All/ }).click();
    const all = panel.getByRole("list", { name: "On this layout" });
    await expect(all).toContainText("number 1");
    await expect(all).toContainText("number 2");
    await expect(all).toContainText("Restrooms by court 2");
    await noOverflow(page);
  });

  test("a new court is a real form, and closing it with input asks first", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await dialogOf(page)
      .getByRole("button", { name: /^Duna short court/ })
      .click();
    const form = dialogOf(page);
    await expect(form).toContainText("Create a court");
    await form.getByLabel("Name", { exact: true }).fill("Court 9");
    await page.keyboard.press("Escape");
    await expect(form).toContainText("Close this?");
    await form.getByRole("button", { name: "Keep editing" }).click();
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue(
      "Court 9",
    );
    await form.getByRole("button", { name: "Not now" }).click();
    await expect(form).toBeHidden();
  });

  test("publishing is reviewed and confirmed; an unsaved draft is saved first", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page);
    await page.getByRole("button", { name: "Review and publish" }).click();
    const review = dialogOf(page);
    await expect(review).toContainText("Today");
    await expect(review).toContainText("After you publish");
    await expect(
      review.getByRole("group", { name: /as visitors will see it/ }),
    ).toBeVisible();
    await expect(review).toContainText("Saved and ready");
    await review.getByRole("button", { name: "Publish…" }).click();
    // The question says where it shows and that nobody is told.
    await expect(dialogOf(page)).toContainText(
      "Publish this map for visitors?",
    );
    await expect(dialogOf(page)).toContainText("Nobody is sent a message");
    await dialogOf(page).getByRole("button", { name: "Not yet" }).click();
    await expect(review).toContainText("After you publish");
    await review.getByRole("button", { name: "Close" }).first().click();
    // Until the closed review has faded out, a press on the page behind it
    // is ignored and the outgoing review would answer the checks below.
    await expect(review).toBeHidden();

    // With unsaved changes the review asks for the save, not the publish.
    await element(page, "Community Court").focus();
    await page.keyboard.press("ArrowLeft");
    await page.getByRole("button", { name: "Review and publish" }).click();
    await expect(dialogOf(page)).toContainText("Save the draft first");
    await expect(
      dialogOf(page).getByRole("button", { name: "Publish…" }),
    ).toHaveCount(0);
    await expect(
      dialogOf(page).getByRole("button", { name: "Save the draft" }),
    ).toBeVisible();
  });

  test("versions, a visitor's view and the event's courts are all reachable", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page);
    const panel = page.getByRole("complementary", { name: "Layout details" });
    await panel.getByRole("tab", { name: /^Versions/ }).click();
    await expect(
      panel.getByRole("list", { name: "Versions" }).getByRole("button"),
    ).not.toHaveCount(0);
    await expect(
      panel.getByRole("button", { name: "Make a draft" }),
    ).toBeVisible();
    await panel.getByRole("tab", { name: "Event" }).click();
    await expect(panel).toContainText("Suggest courts for scheduled matches");
    await panel.getByRole("button", { name: "Work out a plan" }).click();
    await expect(
      panel
        .getByRole("list", { name: "Planned courts" })
        .or(panel.getByText(/No scheduled match is waiting/)),
    ).toBeVisible();

    await page.getByRole("button", { name: "Look at it as a visitor" }).click();
    await expect(
      page.getByRole("toolbar", { name: "Layout tools" }),
    ).toHaveCount(0);
    await expect(page.getByText("as a visitor would see it")).toBeVisible();
    await page.getByRole("button", { name: "Back to editing" }).click();
    await expect(
      page.getByRole("toolbar", { name: "Layout tools" }),
    ).toBeVisible();
    await noOverflow(page);
  });

  test("without a map key it works on a grid; only the owner reads what is missing", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page);
    await expect(
      page.getByText(
        "The satellite picture behind the layout isn't set up yet",
      ),
    ).toBeVisible();
    await expect(page.getByText(/It needs the map service/)).toBeVisible();
    await expect(page.getByText(/plain grid/).first()).toBeVisible();

    // The default demo person is a manager: one plain sentence, and who can.
    await as(page, "manager");
    await open(page);
    await expect(
      page.getByText(
        "The satellite picture behind the layout isn't available yet",
      ),
    ).toBeVisible();
    await expect(
      page.getByText(/An owner or admin of .* can get it set up\./),
    ).toBeVisible();
    await expect(
      page.getByText(/map service|map key|Duna support/),
    ).toHaveCount(0);
    await expect(canvas(page)).toBeVisible();
  });

  test("a coach cannot open the studio", async ({ page }) => {
    await as(page, "coach");
    await open(page);
    await expect(
      page.getByText("You don't have access to Club setup"),
    ).toBeVisible();
    await expect(page.locator(".lay")).toHaveCount(0);
  });
});
