import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * Streams on a match on the web (STREAMS,
 * docs/design/duna-live-streams.md): "Watch" where a stream exists, a
 * player that asks the video service for nothing until play is pressed, a
 * switcher, add by link with the server's verdict as it is pasted, remove,
 * report, club-only events and what a signed-out visitor gets.
 *
 * Runs against the demo events. `golden-hour-open` has the club's stream on
 * Court 4 and a Fan video on Court 6; the finished `golden-hour-classic`
 * takes the club's streams only. In demo mode the browser is the demo
 * player with a manager's role (so "the club"); a change answers with what
 * it would have done and saves nothing. The video ids are made up, and the
 * video service is never reached: its address is answered here.
 */

const OPEN = "/events/golden-hour-open";
const COURT_4 = `${OPEN}/matches/d0230000-0000-4000-8000-000000001742`;
const COURT_6 = `${OPEN}/matches/d0230000-0000-4000-8000-000000001712`;
const CLASSIC_FINAL =
  "/events/golden-hour-classic/matches/d0230000-0000-4000-8000-000000002403";
const EMBED = "https://www.youtube-nocookie.com/embed/DunaDemo001";

async function persona(
  context: BrowserContext,
  baseURL: string | undefined,
  value: "visitor" | "player",
) {
  await context.addCookies([
    { name: "duna-demo-persona", value, url: baseURL! },
  ]);
}

/** Every request that leaves Duna, with the video service answered locally. */
async function watchThirdParties(page: Page) {
  const outside: string[] = [];
  await page.route(/youtube|vimeo|cloudflarestream|videodelivery/, (route) => {
    outside.push(route.request().url());
    return route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>player</title>",
    });
  });
  return outside;
}

const watch = (page: Page) => page.getByRole("region", { name: "Watch" });

test.describe("watching", () => {
  test("the player asks the video service for nothing until play is pressed", async ({
    page,
  }) => {
    const outside = await watchThirdParties(page);
    const response = await page.goto(COURT_4, {
      waitUntil: "domcontentloaded",
    });
    // The page may frame the accepted services' players and nothing else.
    const policy = response?.headers()["content-security-policy"] ?? "";
    expect(policy).toContain("frame-src 'self' ");
    expect(policy).toContain("https://www.youtube-nocookie.com");
    expect(policy).not.toMatch(/frame-src[^;]*(\s\*|https:)(\s|;|$)/);

    const region = watch(page);
    await expect(region.locator("[data-stream-credit]")).toHaveText(
      "From the club · YouTube",
    );
    await expect(region.locator("[data-stream-mode='embed']")).toContainText(
      "Nothing loads from YouTube until you press play.",
    );
    await expect(region.locator("iframe")).toHaveCount(0);
    expect(outside).toEqual([]);

    await region.getByRole("button", { name: "Play" }).click();
    const frame = region.locator("iframe");
    await expect(frame).toHaveAttribute("src", EMBED);
    await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);
    await expect.poll(() => outside).toEqual([EMBED]);
  });

  test("a Fan video says so, and the live panel and the courts lead to Watch", async ({
    page,
  }) => {
    await page.goto(COURT_6, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await expect(region.locator("[data-stream-credit]")).toContainText(
      "Fan video from Rosa I. · YouTube",
    );
    await expect(
      region.locator("[data-stream-credit]").getByText("Fan video", {
        exact: true,
      }),
    ).toBeVisible();

    await page.goto(OPEN, { waitUntil: "domcontentloaded" });
    const panel = page.getByRole("region", { name: "Live now" });
    await expect(panel.locator("[data-watch]")).toHaveAttribute(
      "href",
      /\/matches\/[0-9a-f-]+#watch$/,
    );
    await page.goto(`${OPEN}/courts`, { waitUntil: "domcontentloaded" });
    const courts = page.getByRole("list", { name: "Courts" });
    await expect(courts.locator("[data-watch]")).toHaveCount(2);
    await courts.locator("[data-watch]").first().click();
    await expect(page).toHaveURL(/\/matches\/[0-9a-f-]+#watch$/);
    await expect(watch(page)).toBeVisible();
  });

  test("a match with no stream says so", async ({ page }) => {
    await page.goto(`${OPEN}/matches/d0230000-0000-4000-8000-000000001821`, {
      waitUntil: "domcontentloaded",
    });
    await expect(watch(page).locator("[data-streams-empty]")).toHaveText(
      "No one is filming this match yet.",
    );
  });
});

test.describe("a Duna camera on a match (STREAMS-2)", () => {
  // The demo's Court 4 has the club's link and a second camera a player in
  // the match invited. Its video id is made up: the server refuses playback.
  const CAMERA = "d0230000-0000-4000-8000-000000004005";
  const VIDEO = "d0230000-0000-4000-8000-000000004801";

  /** Every request for a camera's recording, optionally answered here. */
  async function playbackRequests(
    page: Page,
    answer?: { status: number; json: unknown },
  ) {
    const asked: string[] = [];
    await page.route("**/api/video/playback?**", async (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("videoId")!);
      if (answer) await route.fulfill(answer);
      else await route.continue();
    });
    return asked;
  }
  async function chooseCamera(page: Page) {
    await page.goto(COURT_4, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    const list = region.getByRole("list", { name: "Streams of this match" });
    // The switcher treats the link and the camera alike.
    await expect(list.getByRole("button")).toHaveCount(2);
    const option = list.locator(`[data-stream='${CAMERA}']`);
    await expect(option).toContainText("Second camera, invited by Tess F.");
    await option.click();
    await expect(region.locator("[data-stream-credit]")).toHaveText(
      "Second camera, invited by Tess F.",
    );
    return region;
  }

  test("is in the switcher, asks for nothing until play, and says the recording is on its way while it films", async ({
    page,
  }) => {
    const outside = await watchThirdParties(page);
    const asked = await playbackRequests(page);
    const region = await chooseCamera(page);
    await expect(region.locator("[data-stream-mode='duna']")).toContainText(
      "Nothing loads until you press play.",
    );
    expect(asked).toEqual([]);

    await region.getByRole("button", { name: "Play" }).click();
    const state = region.locator("[data-capture-state='on-its-way']");
    await expect(state).toContainText("Recording on its way");
    await expect(state).toContainText("Second camera, invited by Tess F.");
    await expect(state).toContainText("filming now");
    await expect(region.locator("video, iframe")).toHaveCount(0);
    // One request (a development server mounts twice).
    expect([...new Set(asked)]).toEqual([VIDEO]);
    expect(outside).toEqual([]);
  });

  test("a recording that is still being prepared is on its way", async ({
    page,
  }) => {
    await playbackRequests(page, {
      status: 404,
      json: { reason: "not_ready", error: "Still being prepared." },
    });
    const region = await chooseCamera(page);
    await region.getByRole("button", { name: "Play" }).click();
    await expect(
      region.locator("[data-capture-state='on-its-way']"),
    ).toContainText("Recording on its way");
  });

  test("a recording the visitor may watch plays in Duna's own player", async ({
    page,
  }) => {
    await page.route("**/e2e-recording.mp4", (route) =>
      route.fulfill({ status: 200, contentType: "video/mp4", body: "" }),
    );
    await page.route("**/api/video/view", (route) =>
      route.fulfill({ json: { recorded: true } }),
    );
    await playbackRequests(page, {
      status: 200,
      json: {
        playback: {
          video: {
            id: VIDEO,
            title: "Court 4, second camera",
            status: "ready",
          },
          provider: "r2",
          sourceUrl: "https://media.example.test/e2e-recording.mp4",
          viewSessionId: "11111111-1111-4111-8111-111111111111",
          isOwner: false,
          isLinkedPlayer: false,
          canEditPrivateNote: false,
        },
      },
    });
    const region = await chooseCamera(page);
    await region.getByRole("button", { name: "Play" }).click();
    const player = region.locator("[data-capture-state='play'] video");
    await expect(player).toHaveAttribute(
      "src",
      "https://media.example.test/e2e-recording.mp4",
    );
    await expect(player).toHaveAttribute("title", "Court 4, second camera");
  });

  test("after the camera ended, a refused recording was kept private", async ({
    page,
  }) => {
    // The match poll says the camera ended (its phone stopped answering).
    await page.route(
      "**/api/live/match/d0230000-0000-4000-8000-000000001742?**",
      async (route) => {
        const whole = await page.request.get(
          "/api/live/match/d0230000-0000-4000-8000-000000001742",
        );
        const full = (await whole.json()) as {
          data: {
            streams: {
              items: { id: string; status: string; endedAt?: string }[];
            };
          };
        };
        for (const item of full.data.streams.items) {
          if (item.id !== CAMERA) continue;
          item.status = "ended";
          item.endedAt = new Date().toISOString();
        }
        await route.fulfill({
          json: { changed: true, version: "e2e-ended", data: full.data },
          headers: { "cache-control": "private, no-store" },
        });
      },
    );
    const asked = await playbackRequests(page);
    const region = await chooseCamera(page);
    await expect(
      region.getByRole("button", { name: "Play the recording" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(region.locator("[data-stream-credit]")).toContainText("Ended");
    await region.getByRole("button", { name: "Play the recording" }).click();
    const state = region.locator("[data-capture-state='private']");
    await expect(state).toContainText("Recording kept private");
    await expect(state).toContainText("Second camera, invited by Tess F.");
    // One request (a development server mounts twice).
    expect([...new Set(asked)]).toEqual([VIDEO]);
  });

  test("a camera that lost its signal says so and offers nothing to play", async ({
    page,
  }) => {
    await page.route(
      "**/api/live/match/d0230000-0000-4000-8000-000000001742?**",
      async (route) => {
        const whole = await page.request.get(
          "/api/live/match/d0230000-0000-4000-8000-000000001742",
        );
        const full = (await whole.json()) as {
          data: { streams: { items: { id: string; status: string }[] } };
        };
        for (const item of full.data.streams.items)
          if (item.id === CAMERA) item.status = "lost";
        await route.fulfill({
          json: { changed: true, version: "e2e-lost", data: full.data },
          headers: { "cache-control": "private, no-store" },
        });
      },
    );
    const asked = await playbackRequests(page);
    const region = await chooseCamera(page);
    const poster = region.locator("[data-stream-mode='lost']");
    await expect(poster).toContainText("Camera lost signal", {
      timeout: 30_000,
    });
    await expect(poster).toContainText("Second camera, invited by Tess F.");
    await expect(poster.getByRole("button")).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test("the states fit a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const region = await chooseCamera(page);
    await region.getByRole("button", { name: "Play" }).click();
    await expect(
      region.locator("[data-capture-state='on-its-way']"),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe("adding, removing and reporting", () => {
  test("a pasted link is accepted or refused at once, added, switched to and removed", async ({
    page,
  }) => {
    const outside = await watchThirdParties(page);
    await page.goto(COURT_6, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await region.getByRole("button", { name: "Add a stream" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a stream" });
    await expect(dialog.locator("[data-adding-as]")).toContainText(
      "as the club",
    );
    const link = dialog.getByLabel("Stream link");
    const add = dialog.getByRole("button", { name: "Add stream" });

    // Not an accepted service: refused, with the accepted ones by name.
    await link.fill("https://example.com/live/court-6");
    await expect(
      dialog.getByText("Links from that site aren't accepted."),
    ).toContainText("YouTube");
    await expect(add).toBeDisabled();

    // A service that cannot be framed is accepted and says how it opens.
    await link.fill("https://www.avp.com/watch/court-6");
    await expect(dialog.locator("[data-link-accepted]")).toContainText(
      "AVP link accepted. It opens on AVP in a new tab.",
    );

    await link.fill("https://www.youtube.com/watch?v=DunaDemo009");
    await expect(dialog.locator("[data-link-accepted]")).toContainText(
      "YouTube link accepted. It plays on this page.",
    );
    await dialog.getByLabel("Label").fill("Baseline");
    await add.click();
    await expect(dialog).toBeHidden();
    await expect(
      page.locator(".td-toast__title", {
        hasText: "Stream added to this match",
      }),
    ).toBeVisible();

    // Two streams now: a switcher, the new one chosen, still nothing loaded.
    const list = region.getByRole("list", { name: "Streams of this match" });
    await expect(list.getByRole("button")).toHaveCount(2);
    await expect(
      list.getByRole("button", { name: /Baseline/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(region.locator("[data-stream-credit]")).toHaveText(
      "From the club · YouTube",
    );
    expect(outside).toEqual([]);
    await list.getByRole("button", { name: /From the dune side/ }).click();
    await expect(region.locator("[data-stream-credit]")).toContainText(
      "Fan video from Rosa I.",
    );

    // Remove my own stream, after a confirmation.
    await list.getByRole("button", { name: /Baseline/ }).click();
    await region.getByRole("button", { name: "Remove my stream" }).click();
    await page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .getByRole("button", { name: "Remove stream" })
      .click();
    await expect(
      page.locator(".td-toast__title", { hasText: "Stream removed" }),
    ).toBeVisible();
    await expect(list).toHaveCount(0);
    await expect(region.locator("[data-stream-credit]")).toContainText(
      "Fan video from Rosa I.",
    );
  });

  test("a stream that cannot be framed opens in a new tab, clearly labelled", async ({
    page,
  }) => {
    await page.goto(COURT_6, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await region.getByRole("button", { name: "Add a stream" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a stream" });
    await dialog
      .getByLabel("Stream link")
      .fill("https://www.avp.com/watch/court-6");
    await expect(dialog.locator("[data-link-accepted]")).toBeVisible();
    await dialog.getByRole("button", { name: "Add stream" }).click();
    await expect(dialog).toBeHidden();
    const outsideLink = region.getByRole("link", { name: "Watch on AVP" });
    await expect(outsideLink).toHaveAttribute(
      "href",
      "https://www.avp.com/watch/court-6",
    );
    await expect(outsideLink).toHaveAttribute("target", "_blank");
    await expect(outsideLink).toHaveAttribute("rel", /noopener/);
    await expect(region.locator("[data-stream-mode='outside']")).toContainText(
      "Opens in a new tab",
    );
  });

  test("anyone signed in reports a stream to the club", async ({ page }) => {
    await page.goto(COURT_6, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await region.getByRole("button", { name: "Report this stream" }).click();
    const dialog = page.getByRole("dialog", { name: "Report this stream" });
    await dialog.getByRole("radio", { name: "It isn't this match" }).check();
    await dialog.getByRole("button", { name: "Send report" }).click();
    await expect(dialog).toBeHidden();
    await expect(region.locator("[data-stream-reported]")).toHaveText(
      /Reported to the club/,
    );
  });
});

test.describe("who may add", () => {
  test("a member who is not in the match is told Premium is needed", async ({
    page,
    context,
    baseURL,
  }) => {
    await persona(context, baseURL, "player");
    await page.goto(COURT_6, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await expect(
      region.locator("[data-add-stream='premium_required']"),
    ).toContainText("Anyone else needs Duna Premium");
    await expect(
      region.getByRole("button", { name: "Add a stream" }),
    ).toHaveCount(0);
    // They can still watch and report.
    await expect(
      region.getByRole("button", { name: "Report this stream" }),
    ).toBeVisible();
  });

  test("a club-only event shows the club's stream and tells a member why they cannot add", async ({
    page,
    context,
    baseURL,
  }) => {
    await persona(context, baseURL, "player");
    await page.goto(CLASSIC_FINAL, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await expect(region).toHaveAttribute("data-setting", "club_only");
    await expect(region.locator("[data-stream-credit]")).toContainText(
      "From the club · YouTube",
    );
    await expect(region.locator("[data-stream-credit]")).toContainText("Ended");
    await expect(
      region.getByRole("button", { name: "Play the recording" }),
    ).toBeVisible();
    await expect(region.locator("[data-add-stream='club_only']")).toContainText(
      "only the club adds streams",
    );
    await expect(region.locator("[data-streams-rule]")).toHaveText(
      "Only the club adds streams at this event.",
    );
  });

  test("signed out: watch, and sign in to add or report", async ({
    page,
    context,
    baseURL,
  }) => {
    await persona(context, baseURL, "visitor");
    await page.goto(COURT_4, { waitUntil: "domcontentloaded" });
    const region = watch(page);
    await expect(region.getByRole("button", { name: "Play" })).toBeVisible();
    await expect(
      region.getByRole("button", { name: "Add a stream" }),
    ).toHaveCount(0);
    await expect(
      region.getByRole("link", { name: "Sign in to add a stream" }),
    ).toHaveAttribute("href", /^\/sign-in\?returnTo=/);
    await expect(
      region.getByRole("link", { name: "Sign in to report this stream" }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
