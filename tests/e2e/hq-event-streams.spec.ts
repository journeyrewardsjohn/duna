import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * Streams on a match in HQ (STREAMS, docs/design/duna-live-streams.md), in
 * demo mode: the community-streams setting in event setup and on the
 * event-day desk, each court's streams with who added each and Watch, the
 * club's own stream by link, Remove, and reported streams in Needs you with
 * keep and remove.
 *
 * The demo day (Golden Hour Open) has the club's stream on Court 4, a Fan
 * video on Court 6 and a Fan video on Court 7 that three viewers reported.
 * The demo answers a change with what it would have done and saves nothing.
 * A coach is opened too, to prove the desk is read-only for that role.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();
const live = "7e000000-0000-4000-8000-000000000001";

async function as(page: Page, persona: "club-owner" | "coach" | "manager") {
  await page.context().clearCookies();
  if (persona !== "manager")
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

const dialogOf = (page: Page) =>
  page.getByRole("alertdialog").or(page.getByRole("dialog")).last();

async function court(page: Page, name: string) {
  await page
    .getByRole("region", { name: /^Courts/ })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  return page.getByRole("region", { name, exact: true });
}

const needsYou = (page: Page) =>
  page.getByRole("region", { name: /^Needs you/ });

async function deskSettings(page: Page) {
  await page.getByRole("button", { name: "More for the desk" }).click();
  await page.getByRole("menuitem", { name: "Desk settings" }).click();
  return page.getByRole("dialog", { name: "Desk settings" });
}

test.describe("Setup", () => {
  test("registration sets who may add streams, and the review says it", async ({
    page,
  }) => {
    await as(page, "club-owner");
    await open(page, "/events/create");
    const manual = page.getByRole("button", { name: "Fill it in yourself" });
    if (await manual.isVisible()) await manual.click();
    const steps = page.getByRole("navigation", { name: "Steps" });
    await steps.getByRole("button", { name: /Registration/ }).click();
    const group = page.getByRole("region", { name: "Streams on matches" });
    await expect(group.getByRole("radio")).toHaveCount(3);
    await expect(group.getByRole("radio", { name: /^On/ })).toBeChecked();
    await expect(group).toContainText("labelled Fan video");
    await group.getByRole("radio", { name: /^Club only/ }).click();
    await expect(
      group.getByRole("radio", { name: /^Club only/ }),
    ).toBeChecked();
    await steps.getByRole("button", { name: /Review/ }).click();
    await expect(page.locator(".ev-studio")).toContainText(
      "Streams on matches: Club only.",
    );
  });
});

test.describe("The event-day desk", () => {
  test("a court shows its match's streams with who added each, and the club adds and removes one", async ({
    page,
  }) => {
    await as(page, "manager");
    await open(page, `/events/${live}/desk`);
    const panel = await court(page, "Court 4");
    const list = panel.locator("[data-court-streams]");
    // The club's link, and the second camera a player in the match invited.
    await expect(list.locator("[data-stream-byline]")).toHaveText([
      "From the club (Dana Okafor)",
      "Second camera, invited by Tess Fox",
    ]);
    await expect(list).toContainText("Court 4 camera");
    // Watch plays the link here, and Escape closes it.
    await list.getByRole("button", { name: "Watch Court 4 camera" }).click();
    const player = page.getByRole("dialog", { name: "Court 4 camera" });
    await expect(player.locator("iframe")).toHaveAttribute(
      "src",
      /youtube-nocookie\.com\/embed\/DunaDemo001/,
    );
    await expect(
      player.getByRole("link", { name: /^Open on YouTube/ }),
    ).toHaveAttribute("target", "_blank");
    await page.keyboard.press("Escape");
    await expect(player).toHaveCount(0);
    // A camera in the Duna app opens too; the demo's has no video.
    await list.getByRole("button", { name: "Watch Duna camera" }).click();
    const camera = page.getByRole("dialog", { name: "Duna camera" });
    await expect(camera).toContainText("On a real event it plays here.");
    await page.keyboard.press("Escape");
    await expect(camera).toHaveCount(0);

    // A link from a service that is not accepted is refused in words.
    await list.getByRole("button", { name: "Add a stream by link" }).click();
    const link = list.getByLabel("Stream link");
    await link.fill("https://example.com/court-4");
    await list.getByRole("button", { name: "Add the club's stream" }).click();
    await expect(list).toContainText("Links from that site aren't accepted.");
    await expect(list.locator("[data-stream]")).toHaveCount(2);

    await link.fill("https://vimeo.com/123456789");
    await list.getByLabel("Label").fill("Sideline");
    await list.getByRole("button", { name: "Add the club's stream" }).click();
    await expect(list.locator("[data-stream]")).toHaveCount(3);
    await expect(list).toContainText("Sideline");

    await list
      .locator("[data-stream]", { hasText: "Sideline" })
      .getByRole("button", { name: "More for Sideline" })
      .click();
    await page.getByRole("menuitem", { name: "Remove stream" }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("for everyone at once");
    await dialog.getByRole("button", { name: "Remove stream" }).click();
    await expect(list.locator("[data-stream]")).toHaveCount(2);
  });

  test("a Fan video is marked, and the reports queue keeps or removes a reported stream", async ({
    page,
  }) => {
    await as(page, "manager");
    await open(page, `/events/${live}/desk`);
    const desk = needsYou(page);
    const reported = desk.locator("[data-reported-stream]");
    await expect(reported).toHaveCount(1);
    await expect(reported).toContainText("Fan video from Noel Achterberg");
    await expect(reported).toContainText(
      "3 reports: isn't this match (2), shows something it shouldn't (1)",
    );
    await expect(reported).toContainText(
      "Hidden from viewers until you keep or remove it",
    );
    await reported.getByRole("button", { name: "Keep" }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText("viewers see it again");
    await dialog.getByRole("button", { name: "Keep stream" }).click();
    await expect(reported).toHaveCount(0);

    const fan = (await court(page, "Court 6")).locator("[data-court-streams]");
    await expect(fan.locator("[data-stream-byline]")).toHaveText([
      "Fan video from Rosa Ibarra",
    ]);
    await expect(fan.getByText("Fan video", { exact: true })).toBeVisible();
  });

  test("a reported stream can be removed from the queue", async ({ page }) => {
    await as(page, "manager");
    await open(page, `/events/${live}/desk`);
    const desk = needsYou(page);
    await desk
      .locator("[data-reported-stream]")
      .getByRole("button", { name: "Remove" })
      .click();
    await dialogOf(page).getByRole("button", { name: "Remove stream" }).click();
    await expect(desk.locator("[data-reported-stream]")).toHaveCount(0);
  });

  test("the desk sets community streams: on, club only, off", async ({
    page,
  }) => {
    await as(page, "manager");
    await open(page, `/events/${live}/desk`);
    const settings = await deskSettings(page);
    const desk = settings.locator("[data-stream-setting]");
    await expect(desk).toHaveAttribute("data-stream-setting", "on");
    await expect(desk.getByRole("radio", { name: /^On/ })).toBeChecked();
    await desk.getByRole("radio", { name: /^Club only/ }).click();
    await expect(desk).toHaveAttribute("data-stream-setting", "club_only");
    await expect(page.locator(".ev-desk__said")).toContainText(
      "Only the club adds streams now.",
    );
    await desk.getByRole("radio", { name: /^Off/ }).click();
    await expect(desk).toHaveAttribute("data-stream-setting", "off");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  });

  test("a coach sees the streams and can change nothing", async ({ page }) => {
    await as(page, "coach");
    await open(page, `/events/${live}/desk`);
    const desk = needsYou(page);
    await expect(desk.locator("[data-reported-stream]")).toHaveCount(1);
    await expect(
      desk.getByRole("button", { name: /^(Keep|Remove)$/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "More for the desk" }),
    ).toHaveCount(0);
    const panel = await court(page, "Court 4");
    const list = panel.locator("[data-court-streams]");
    await expect(list.locator("[data-stream]")).toHaveCount(2);
    // Watching is all a coach may do.
    await expect(list.getByRole("button")).toHaveCount(2);
    await expect(list.getByRole("button", { name: /^Watch/ })).toHaveCount(2);
  });
});
