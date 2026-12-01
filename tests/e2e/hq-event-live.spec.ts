import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * From ready to live, and the event-day desk (H-LIVE), in demo mode: the
 * stage rail and its one next action, each stage's confirmation, the desk
 * on the demo club's live day (the selected court, the result preview that
 * names what advances, find a player, offline), and the role rules: no
 * money on the desk for anyone, nothing to change for a coach.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

const live = "7e000000-0000-4000-8000-000000000001";
const draftLeague = "7e000000-0000-4000-8000-000000000002";

async function as(page: Page, persona: string) {
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

async function open(page: Page, path: string) {
  await page.goto(hq(path));
  await waitForHydration(page);
}

/** Nothing is wider than the screen (a phone grows its layout to fit, so compare with the screen itself). */
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

const phone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 700;

test.describe("From ready to live", () => {
  test("a draft says where it is, and publishing restates what becomes public", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${draftLeague}`);
    const stage = page.getByRole("region", { name: "Event stage" });
    await expect(stage).toContainText("Stage 1 of 7: Draft.");
    await expect(stage).toContainText("Can be undone.");
    await stage.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText("This becomes public:");
    await expect(dialog).toContainText("opens for entries");
    await expect(dialog).toContainText("Publishing can't be undone");
    await dialog.getByRole("button", { name: "Publish event" }).click();
    await expect(stage).toContainText("Stage 2 of 7: Published.");
    // Published can't be undone, and the words say what to do instead.
    await expect(stage).toContainText("Can't be undone.");
    await expect(stage).toContainText("cancel it in Settings");

    // Close registration: a note, then a confirmation that says who is told.
    await stage.getByRole("button", { name: "Close registration" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Review and close" })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Nobody is sent a message.",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close registration" })
      .click();
    await expect(stage).toContainText("Stage 3 of 7: Registration closed.");
    // Undo is offered while no seeds are final; the next action names the division.
    await expect(
      stage.getByRole("button", { name: "Reopen registration" }),
    ).toBeVisible();
    await expect(
      stage.getByRole("link", { name: /^Seed and draw / }),
    ).toBeVisible();
    await noOverflow(page);
  });

  test("a coach sees the stage but has no action to move it", async ({
    page,
  }) => {
    await as(page, "coach");
    await open(page, `/events/${draftLeague}`);
    const stage = page.getByRole("region", { name: "Event stage" });
    await expect(stage).toContainText("Stage 1 of 7: Draft.");
    await expect(stage).toContainText("Your role can't move this event");
    await expect(stage.getByRole("button", { name: "Publish" })).toHaveCount(0);
  });
});

test.describe("Event-day desk", () => {
  test("the live event opens its desk: courts, the selected court, no money", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}`);
    await page
      .getByRole("region", { name: "Event stage" })
      .getByRole("link", { name: "Open the event-day desk" })
      .click();
    await expect(page).toHaveURL(new RegExp(`/events/${live}/desk$`));
    await waitForHydration(page);
    const courts = page.getByRole("region", { name: /^Courts/ });
    await expect(courts.getByRole("button")).toHaveCount(2);
    await expect(courts).toContainText("1 live, 1 up next");
    // Money is nowhere on the desk, the header included, even for the owner.
    await expect(page.locator(".ev")).not.toContainText(/\$\d/);
    await expect(page.locator(".ev")).not.toContainText("Net");
    await noOverflow(page);

    // One dark button: Call next matches.
    await expect(
      page.getByRole("button", { name: /^Call next matches/ }),
    ).toBeVisible();

    await courts.getByRole("button", { name: /Court 2/ }).click();
    const panel = page.getByRole("region", { name: "Court 2" });
    await expect(panel).toContainText("Live, set 2");
    // The steppers say whose point they change and step the score.
    const group = panel.getByRole("group", { name: /Noa Williams.* score/ });
    await expect(group).toContainText("14");
    await group.getByRole("button", { name: /^Add a point/ }).click();
    await expect(group).toContainText("15");
    await group.getByRole("button", { name: /^Remove a point/ }).click();
    await expect(group).toContainText("14");
  });

  test("ending a match previews what advances before anything is saved", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    await page
      .getByRole("region", { name: /^Courts/ })
      .getByRole("button", { name: /Court 2/ })
      .click();
    const panel = page.getByRole("region", { name: "Court 2" });
    const group = panel.getByRole("group", { name: /Noa Williams.* score/ });
    const add = group.getByRole("button", { name: /^Add a point/ });
    for (let point = 14; point < 21; point += 1) await add.click();
    await expect(group).toContainText("21");
    await panel.getByRole("button", { name: "End match" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("21–18, 21–12");
    await expect(dialog).toContainText("What advances");
    // The final gets its second team: the downstream change is named.
    await expect(dialog).toContainText(/Championship.*becomes/);
    const record = dialog.getByRole("button", { name: "Review and record" });
    await expect(record).toBeDisabled();
    await dialog.getByLabel("Why").fill("Final score from the court.");
    await record.click();
    await expect(dialog).toContainText(
      "Both teams are told the result and their next match",
    );
    await dialog.getByRole("button", { name: "Record result" }).click();
    await expect(page.getByText("Score saved. Bracket updated.")).toBeVisible();
  });

  test("Cmd or Ctrl with Enter reviews the end of the match", async ({
    page,
  }) => {
    test.skip(phone(page), "A keyboard shortcut is for a keyboard.");
    await as(page, "club-owner");
    for (const modifier of ["Control", "Meta"] as const) {
      await open(page, `/events/${live}/desk`);
      await page
        .getByRole("region", { name: /^Courts/ })
        .getByRole("button", { name: /Court 2/ })
        .click();
      const add = page
        .getByRole("region", { name: "Court 2" })
        .getByRole("button", { name: /^Add a point for Noa/ });
      await add.click();
      // Right after load the panel may not have its listener yet: retry.
      await expect(async () => {
        await add.focus();
        await page.keyboard.press(`${modifier}+Enter`);
        await expect(
          page.getByRole("dialog").getByText("What advances"),
        ).toBeVisible({ timeout: 2_000 });
      }).toPass();
    }
  });

  test("find a player answers where they are, with check-in", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const box = page.getByRole("searchbox", { name: "Find a player" });
    await box.fill("ma");
    const hits = page.getByRole("list", { name: "Players" });
    await expect(hits.getByRole("listitem").first()).toBeVisible();
    await expect(hits).toContainText("Mara Lewis");
    await expect(hits).toContainText("Not checked in");
    const row = hits.getByRole("listitem").filter({ hasText: "Mara Lewis" });
    await row.getByRole("button", { name: "Check in" }).click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText("Nobody is told.");
    await dialog.getByRole("button", { name: "Check in" }).click();
    await expect(row).toContainText("Checked in");
    await noOverflow(page);
  });

  test("Cmd or Ctrl with Shift and F goes to find a player", async ({
    page,
  }) => {
    test.skip(phone(page), "A keyboard shortcut is for a keyboard.");
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const box = page.getByRole("searchbox", { name: "Find a player" });
    for (const modifier of ["Control", "Meta"] as const) {
      await box.blur();
      await expect(async () => {
        await page.keyboard.press(`${modifier}+Shift+F`);
        await expect(box).toBeFocused({ timeout: 1_000 });
      }).toPass();
    }
  });

  test("offline keeps the last answer on screen with its time", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    await expect(page.getByRole("region", { name: /^Courts/ })).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByText(/^Offline\. Showing \d/)).toBeVisible();
    await expect(
      page.getByRole("region", { name: /^Courts/ }).getByRole("button"),
    ).toHaveCount(2);
    await page.context().setOffline(false);
    await expect(page.getByText(/^Offline\./)).toHaveCount(0);
  });

  test("a coach reads the desk and can change nothing on it", async ({
    page,
  }) => {
    await as(page, "coach");
    await open(page, `/events/${live}/desk`);
    const courts = page.getByRole("region", { name: /^Courts/ });
    await expect(courts.getByRole("button")).toHaveCount(2);
    await expect(page.locator(".ev")).not.toContainText(/\$\d/);
    await expect(
      page.getByRole("button", { name: /^Call next matches/ }),
    ).toHaveCount(0);
    await courts.getByRole("button", { name: /Court 2/ }).click();
    const panel = page.getByRole("region", { name: "Court 2" });
    await expect(panel).toContainText("Your role can't enter a result");
    await expect(panel.getByRole("button", { name: "End match" })).toHaveCount(
      0,
    );
    await expect(
      panel.getByRole("button", { name: /^Add a point/ }),
    ).toHaveCount(0);
  });

  test("on a phone: the courts list, then the court", async ({ page }) => {
    test.skip(!phone(page), "The phone layout.");
    await as(page, "club-owner");
    await open(page, `/events/${live}/desk`);
    const courts = page.getByRole("region", { name: /^Courts/ });
    await expect(courts).toBeVisible();
    await courts.getByRole("button", { name: /Court 2/ }).click();
    await expect(courts).toBeHidden();
    const panel = page.getByRole("region", { name: "Court 2" });
    await expect(
      panel.getByRole("button", { name: "End match" }),
    ).toBeVisible();
    await noOverflow(page);
    await panel.getByRole("button", { name: "All courts" }).click();
    await expect(courts).toBeVisible();
  });

  test("before the event is live the desk says when it opens", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, `/events/${draftLeague}/desk`);
    await expect(
      page.getByText("The desk opens when the event is live"),
    ).toBeVisible();
  });
});
