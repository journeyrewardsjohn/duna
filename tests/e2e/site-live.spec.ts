import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type Request,
} from "@playwright/test";

/**
 * Duna Live on the public site and Player web (SITE-LIVE,
 * docs/product/duna-live.md): the event's live pages (overview, schedule,
 * pools, bracket, courts, players, a player's page) and "my day" in the
 * signed-in app. Runs against the demo tournament day (`golden-hour-open`:
 * sixteen courts, a pool division, live matches, a junior and a player
 * hidden from search). In demo mode the browser is the demo player (Mara
 * Lewis, who plays in it) unless a test signs out with the persona cookie.
 */

const SLUG = "golden-hour-open";
const EVENT = `/events/${SLUG}`;
const WOMEN = "d0230000-0000-4000-8000-000000001003";
const SNAPSHOT_POLL = `**/api/live/${SLUG}/snapshot**`;
const DAY_POLL = `**/api/live/${SLUG}/day**`;
const SEARCH = `**/api/live/${SLUG}/players**`;

interface Hit {
  readonly kind: "player" | "team";
  readonly playerKey?: string;
  readonly name: string;
  readonly avatarUrl?: string;
  readonly team: { readonly id: string; readonly name: string };
}

async function search(request: APIRequestContext, query: string) {
  const response = await request.get(
    `/api/live/${SLUG}/players?q=${encodeURIComponent(query)}`,
  );
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { results: Hit[] }).results;
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

/** Signed out: the persona switch's "visitor" (demo mode only). */
async function signOut(context: BrowserContext, baseURL: string | undefined) {
  await context.addCookies([
    { name: "duna-demo-persona", value: "visitor", url: baseURL! },
  ]);
}

/** Hides or shows the tab, as the browser does when a person switches away. */
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (value ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

const livePages = [
  { path: EVENT, name: "overview" },
  { path: `${EVENT}/schedule`, name: "schedule" },
  { path: `${EVENT}/pools`, name: "pools" },
  { path: `${EVENT}/bracket?division=${WOMEN}`, name: "bracket" },
  { path: `${EVENT}/courts`, name: "courts" },
  { path: `${EVENT}/players?q=ma`, name: "players" },
] as const;

test.describe("an event's live pages", () => {
  test("every section has its own address, a white page and no sideways scroll", async ({
    page,
  }) => {
    for (const { path } of livePages) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { level: 1, name: "Golden Hour Open" }),
      ).toBeVisible();
      const index = page.getByRole("navigation", { name: "Event sections" });
      for (const label of [
        "Overview",
        "Schedule",
        "Pools",
        "Bracket",
        "Courts",
        "Players",
        "Tickets",
      ]) {
        await expect(index.getByRole("link", { name: label })).toHaveCount(1);
      }
      await expect(index.locator('[aria-current="page"]')).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
      // White is the page; no legacy sheet arrives.
      expect(
        await page.evaluate(() => getComputedStyle(document.body).colorScheme),
      ).toBeTruthy();
      await expect(page.locator(".site-loading, .duna-loader")).toHaveCount(0);
    }
  });

  test("event day: the live match on the Night court panel, Solar only where play is", async ({
    page,
  }) => {
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    const panel = page.getByRole("region", { name: "Live now" });
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute("data-sf", "night-court");
    await expect(
      panel.getByText("Tess Fox / Ines Bauer", { exact: true }),
    ).toBeVisible();
    await expect(panel.getByText(/Live on Court \d+/)).toBeVisible();
    // The photograph carries the title and is the first thing fetched.
    const photo = page.locator(".live-hero__photo img");
    await expect(photo).toHaveAttribute("loading", "eager");
    await expect(photo).toHaveAttribute("fetchpriority", "high");
    // A finished event has no live panel and no Solar.
    await page.goto("/events/sunset-open-qualifier", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("region", { name: "Live now" })).toHaveCount(0);
    await expect(page.locator("main .td-chip--live")).toHaveCount(0);
  });

  test("bracket: live match ringed, division switcher, own team's path", async ({
    page,
  }) => {
    await page.goto(`${EVENT}/bracket?division=${WOMEN}`, {
      waitUntil: "domcontentloaded",
    });
    const bracket = page.getByRole("group", { name: "Women's Open bracket" });
    await expect(bracket.locator(".td-match--live").first()).toBeAttached();
    await expect(
      page
        .getByRole("navigation", { name: "Divisions" })
        .locator('[aria-current="true"]'),
    ).toHaveText("Women's Open");
    await page
      .getByRole("navigation", { name: "Divisions" })
      .getByRole("link", { name: "Coed AA" })
      .click();
    await expect(page).toHaveURL(
      /division=d0230000-0000-4000-8000-000000001002/,
    );
    await expect(
      page.getByRole("group", { name: "Coed AA bracket" }),
    ).toBeVisible();
    // Pools decide the sides: only what the format says, never a guess.
    await expect(
      page.getByText("1st in Pool B").locator("visible=true").first(),
    ).toBeVisible();
  });

  test("pools: each table says who advances", async ({ page }) => {
    await page.goto(`${EVENT}/pools`, { waitUntil: "domcontentloaded" });
    const poolA = page.getByRole("region", { name: "Pool A" });
    await expect(poolA.getByText("Kai Ortega / Ana Lim")).toBeVisible();
    await expect(
      poolA.getByText("Final standings. The top 2 advance."),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Pool B" })
        .getByText("4 of 6 played. The top 2 advance."),
    ).toBeVisible();
    // The signed-in player's own team is marked in their pool.
    await expect(
      page
        .getByRole("region", { name: "Pool B" })
        .locator(".td-pool__row--followed"),
    ).toHaveCount(1);
  });

  test("courts: sixteen courts with now and next", async ({ page }) => {
    await page.goto(`${EVENT}/courts`, { waitUntil: "domcontentloaded" });
    const courts = page.getByRole("list", { name: "Courts" });
    await expect(courts.getByRole("listitem")).toHaveCount(16);
    const seven = courts.getByRole("listitem").nth(6);
    await expect(seven.getByText(/Live, set \d/)).toBeVisible();
    await expect(
      seven.getByText("Greta Lang / Nora Price", { exact: true }),
    ).toBeVisible();
    await expect(seven.getByText(/Next: Aiko Abe/)).toBeVisible();
  });

  test("sharing: an indexable bracket with its own title, description and card", async ({
    page,
  }) => {
    await page.goto(`${EVENT}/bracket`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveTitle(/Golden Hour Open: bracket/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/events\/golden-hour-open\/bracket$/,
    );
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      "Golden Hour Open: bracket",
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /.+/,
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /bracket of Golden Hour Open/,
    );
    await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute(
      "content",
      /noindex/,
    );
    // The event page's structured data is still there and valid JSON.
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    const blocks = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    const types = blocks.flatMap((block) => {
      const parsed = JSON.parse(block) as {
        "@graph"?: { "@type": string }[];
        "@type"?: string;
      };
      return parsed["@graph"]
        ? parsed["@graph"].map((node) => node["@type"])
        : [parsed["@type"]];
    });
    expect(types).toContain("SportsEvent");
  });

  test("old addresses lead to the new pages", async ({ page, request }) => {
    const snapshot = (await (
      await request.get(`/api/live/${SLUG}/snapshot`)
    ).json()) as {
      data: { divisions: { id: string; matches: { id: string }[] }[] };
    };
    const division = snapshot.data.divisions[1]!;
    const matchId = division.matches[0]!.id;
    await page.goto(`/live/${matchId}`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(
      new RegExp(`/events/${SLUG}/schedule\\?division=${division.id}#match-`),
    );
    await expect(page.locator(`#match-${matchId}`)).toBeVisible();
    await page.goto(`${EVENT}/my-day`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/app/events/${SLUG}$`));
  });
});

test.describe("complete without script", () => {
  test("every live page is whole and correct at request time", async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    await page.goto(EVENT);
    const panel = page.getByRole("region", { name: "Live now" });
    await expect(
      panel.getByText("Tess Fox / Ines Bauer", { exact: true }),
    ).toBeVisible();
    await expect(panel.locator(".live-board__sets").first()).toContainText(
      /\d/,
    );
    await expect(
      page.getByRole("heading", { name: "Find your division" }),
    ).toBeVisible();

    await page.goto(`${EVENT}/bracket?division=${WOMEN}`);
    await expect(
      page.getByText("Elena Shah / Priya Bell").first(),
    ).toBeVisible();
    await expect(page.locator(".td-match--live").first()).toBeAttached();

    await page.goto(`${EVENT}/pools`);
    await expect(page.getByRole("table").first()).toBeVisible();
    await expect(
      page.getByText("Mara Lewis / Theo Park").first(),
    ).toBeVisible();

    await page.goto(`${EVENT}/courts`);
    await expect(
      page.getByRole("list", { name: "Courts" }).getByRole("listitem"),
    ).toHaveCount(16);

    await page.goto(`${EVENT}/schedule`);
    await expect(
      page
        .getByRole("list", { name: "Coed AA schedule" })
        .getByRole("listitem"),
    ).toHaveCount(15);

    // A search in the address is answered by the server.
    await page.goto(`${EVENT}/players?q=ju`);
    const results = page.getByRole("list", { name: "Players and teams" });
    await expect(results.getByText("Juno R.", { exact: true })).toBeVisible();
    await expect(results.getByText(/Playing now on Court 12/)).toBeVisible();
    await results.getByRole("link").first().click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Juno R." }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Right now" })).toContainText(
      "Court 12",
    );
    await context.close();
  });
});

test.describe("find a player", () => {
  test("a junior is shown as the server says, has no photo, and their page is never indexed", async ({
    page,
    request,
  }) => {
    const [junior] = await search(request, "ju");
    expect(junior).toMatchObject({ kind: "player", name: "Juno R." });
    expect(junior!.avatarUrl).toBeUndefined();
    // A surname finds no junior.
    expect(
      (await search(request, "reyes")).filter((hit) =>
        hit.name.startsWith("Juno"),
      ),
    ).toEqual([]);

    await page.goto(`${EVENT}/players/${junior!.playerKey}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { level: 1, name: "Juno R." }),
    ).toBeVisible();
    await expect(page.getByText("Juno R. / Sam C.").first()).toBeVisible();
    // Nothing on the page (or in its head) rebuilds the surname or a photo.
    const html = await page.content();
    expect(html).not.toContain("Juno Reyes");
    expect(html).not.toContain("Sam Cole");
    await expect(page.locator("main img")).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(page).toHaveTitle(/Juno R\. at Golden Hour Open/);

    // An adult's page is not indexed either, and no player page is in the sitemap.
    const [adult] = await search(request, "ana");
    await page.goto(`${EVENT}/players/${adult!.playerKey}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).not.toMatch(/\/events\/[^<]+\/players/);
  });

  test("a hidden player is not found and has no page; their team still is", async ({
    page,
    request,
  }) => {
    const byName = await search(request, "cole");
    expect(byName.map((hit) => hit.name)).not.toContain("Cole Diaz");
    const [partner] = await search(request, "iris");
    expect(partner!.team.name).toBe("Iris Nguyen / Cole Diaz");
    const teamId = partner!.team.id;
    // Both member keys of the team: one is the partner, the other is hidden.
    const statuses = await Promise.all(
      [0, 1].map(async (index) =>
        (await request.get(`${EVENT}/players/${teamId}.${index}`)).status(),
      ),
    );
    expect(statuses.sort()).toEqual([200, 404]);
    await page.goto(`${EVENT}/players/team.${teamId}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { level: 1, name: "Iris Nguyen / Cole Diaz" }),
    ).toBeVisible();
  });

  test("typing waits, aborts the request it replaces and keeps the last results on screen", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    const requests: Request[] = [];
    let slow = false;
    await page.route(SEARCH, async (route) => {
      requests.push(route.request());
      if (slow) await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue().catch(() => undefined);
    });
    await page.goto(`${EVENT}/players`, { waitUntil: "domcontentloaded" });
    const field = page.getByRole("searchbox", {
      name: "Find a player or a team",
    });
    const results = page.getByRole("list", { name: "Players and teams" });
    // The field answers once the page has hydrated: retry until it does.
    await expect(async () => {
      await field.fill("");
      await field.pressSequentially("ma", { delay: 20 });
      await expect(results.getByText("Mara Lewis").first()).toBeVisible({
        timeout: 3_000,
      });
    }).toPass({ timeout: 30_000 });
    await expect(results.getByText(/Up next, Court 7/).first()).toBeVisible();

    // One keystroke at a time, fast: only the settled text is asked for.
    requests.length = 0;
    slow = true;
    await field.pressSequentially("y", { delay: 0 });
    await expect.poll(() => requests.length).toBe(1);
    expect(new URL(requests[0]!.url()).searchParams.get("q")).toBe("may");
    // The last results stay while the next ones load.
    await expect(results.getByText("Mara Lewis").first()).toBeVisible();
    await expect(page.locator(".td-search__results")).toHaveAttribute(
      "data-stale",
      "",
    );
    // Typing on replaces the request in flight: the first one is aborted.
    await field.press("Backspace");
    await field.pressSequentially("r", { delay: 0 });
    await expect.poll(() => requests.length).toBe(2);
    expect(new URL(requests[1]!.url()).searchParams.get("q")).toBe("mar");
    await expect
      .poll(() => requests[0]!.failure()?.errorText ?? "")
      .toMatch(/abort/i);
    slow = false;
    await expect(results.getByText("Mara Lewis").first()).toBeVisible();
    await expect(page).toHaveURL(/q=mar/);
  });
});

test.describe("following a team", () => {
  test("signed out: a pin stays on this device and never calls the server", async ({
    browser,
    baseURL,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    const [hit] = await search(request, "greta");
    const context = await browser.newContext({ baseURL });
    await signOut(context, baseURL);
    const page = await context.newPage();
    const writes: string[] = [];
    page.on("request", (sent) => {
      if (sent.method() !== "GET")
        writes.push(`${sent.method()} ${sent.url()}`);
    });
    await page.goto(`${EVENT}/players/team.${hit!.team.id}`, {
      waitUntil: "domcontentloaded",
    });
    const pin = page.getByRole("button", { name: /Pin Greta Lang/ });
    await expect(
      page.getByText("Pins stay on this device: no account, and no notices."),
    ).toBeVisible();
    await expect(async () => {
      await pin.click();
      await expect(
        page.getByRole("button", { name: /Pinned: Greta Lang/ }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(
      page.getByText("Pinned on this device. Nothing is saved to an account."),
    ).toBeVisible();
    expect(
      await page.evaluate(
        (key) => window.localStorage.getItem(key),
        `duna.live.pins.${SLUG}`,
      ),
    ).toBe(JSON.stringify([hit!.team.id]));
    // The pinned team is outlined across the bracket, with its path first.
    await page.goto(`${EVENT}/bracket?division=${WOMEN}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("region", { name: "Greta Lang / Nora Price's path" }),
    ).toBeVisible();
    await expect(page.locator(".td-match--followed").first()).toBeAttached();
    // Not one write left the browser.
    expect(writes).toEqual([]);
    await context.close();
  });

  test("signed in: a follow is saved and says what it brings", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    const [hit] = await search(request, "greta");
    const writes: string[] = [];
    page.on("request", (sent) => {
      if (sent.method() === "POST") writes.push(sent.url());
    });
    await page.goto(`${EVENT}/players/team.${hit!.team.id}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByText(
        "Follow to get this team's court, time and result notices.",
      ),
    ).toBeVisible();
    await expect(async () => {
      await page.getByRole("button", { name: /Follow Greta Lang/ }).click();
      await expect(
        page.getByRole("button", { name: /Following: Greta Lang/ }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(
      page.getByText("You'll get this team's court, time and result notices."),
    ).toBeVisible();
    expect(writes.length).toBeGreaterThan(0);
    expect(
      await page.evaluate(
        (key) => window.localStorage.getItem(key),
        `duna.live.pins.${SLUG}`,
      ),
    ).toBeNull();
  });
});

test.describe("live updates", () => {
  test("polls by version, stops while the tab is hidden, resumes, and updates in place", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    const polls: string[] = [];
    let answer: "pass" | "changed" | "fail" = "pass";
    await page.route(SNAPSHOT_POLL, async (route) => {
      polls.push(route.request().url());
      if (answer === "fail") {
        return route.fulfill({
          status: 500,
          json: { error: "failed", reference: "ref-live-1" },
        });
      }
      if (answer === "pass") return route.continue();
      const response = await route.fetch({
        url: route
          .request()
          .url()
          .replace(/version=[^&]*/, "version=none"),
      });
      const body = (await response.json()) as {
        changed: true;
        version: string;
        data: {
          divisions: {
            matches: { state: string; score?: { sets: number[][] } }[];
          }[];
        };
      };
      const live = body.data.divisions
        .flatMap((division) => division.matches)
        .filter((match) => match.state === "live");
      for (const match of live) match.score!.sets.at(-1)![0] = 20;
      return route.fulfill({ json: { ...body, version: "test.2" } });
    });
    await page.clock.install();
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    const panel = page.getByRole("region", { name: "Live now" });
    await expect(panel).toBeVisible();
    // Hydrated when the first poll goes out, 5 s after the page starts. A
    // poll is answered in real time, so the clock is stepped until it lands.
    const stepUntil = async (count: number) => {
      let steps = 0;
      await expect(async () => {
        if (polls.length < count) {
          steps += 1;
          await page.clock.runFor(5_000);
        }
        expect(polls.length).toBeGreaterThanOrEqual(count);
      }).toPass({ timeout: 30_000 });
      return steps;
    };
    await stepUntil(1);
    expect(new URL(polls[0]!).searchParams.get("version")).toBeTruthy();
    // One request per interval, never more.
    const before = polls.length;
    const steps = await stepUntil(before + 2);
    expect(polls.length - before).toBeLessThanOrEqual(steps);
    await page.waitForLoadState("networkidle");

    // Hidden: nothing is asked, however long.
    await setHidden(page, true);
    const hiddenAt = polls.length;
    await page.clock.runFor(60_000);
    expect(polls.length).toBe(hiddenAt);
    // Shown again: asked at once.
    await page.evaluate(() => {
      (window as unknown as { __mark: number }).__mark = 1;
    });
    answer = "changed";
    await setHidden(page, false);
    await expect.poll(() => polls.length).toBe(hiddenAt + 1);
    // The new score lands in place: same document, no reload, no shift.
    const top = await panel.evaluate(
      (node) => node.getBoundingClientRect().top,
    );
    await expect(panel.locator(".live-board__sets").first()).toContainText(
      "20",
    );
    expect(
      await page.evaluate(
        () => (window as unknown as { __mark?: number }).__mark,
      ),
    ).toBe(1);
    expect(
      await panel.evaluate((node) => node.getBoundingClientRect().top),
    ).toBe(top);
    expect(new URL(polls.at(-1)!).searchParams.get("version")).not.toBe(
      "test.2",
    );
    answer = "pass";
    await stepUntil(hiddenAt + 2);
    expect(new URL(polls.at(-1)!).searchParams.get("version")).toBe("test.2");
    await page.waitForLoadState("networkidle");

    // A failure keeps the page, says so with its reference and waits longer.
    answer = "fail";
    await stepUntil(polls.length + 1);
    await expect(
      page.getByText(/We couldn't reach the latest scores/),
    ).toBeVisible();
    await expect(page.getByText(/ref-live-1/)).toBeVisible();
    await expect(
      panel.getByText("Tess Fox / Ines Bauer", { exact: true }),
    ).toBeVisible();
    const failedAt = polls.length;
    await page.clock.runFor(9_000);
    expect(polls.length).toBe(failedAt);
    answer = "pass";
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(
      page.getByText(/We couldn't reach the latest scores/),
    ).toHaveCount(0);
  });
});

test.describe("my day", () => {
  test("the court is the answer, with the courts lit, the day in order and what comes next", async ({
    page,
  }) => {
    await page.goto(`/app/events/${SLUG}`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { level: 1, name: "Your next match" }),
    ).toBeVisible();
    const hero = page.getByRole("region", { name: "Your next match" });
    await expect(hero.locator(".live-myday__court")).toContainText("Court");
    await expect(hero.locator(".live-myday__court")).toContainText("7");
    await expect(
      hero.getByText(/against Jonas Haas \/ Lena Brandt/),
    ).toBeVisible();
    await expect(hero.getByText("You're up in 2 matches")).toBeVisible();
    // The map in words: every court, mine, and which are in play.
    await expect(hero.locator(".td-courtmap .td-sr")).toHaveText(
      /^16 courts\. Your court is 7, in play now\. Courts 4, 6, 7 and 12 are in play\./,
    );
    const day = page.getByRole("list", { name: "Your matches in order" });
    await expect(day.getByRole("listitem")).toHaveCount(3);
    await expect(day.getByText(/^Won 21–14, 21–18$/)).toBeVisible();
    await expect(day.getByText("Up next")).toBeVisible();
    const next = page.getByRole("list", { name: "What happens next" });
    await expect(next.getByText("Finish 1st in Pool B")).toBeVisible();
    await expect(
      next.getByText(/Semi-final 2 against Maya Rivera \/ Jordan Cruz/),
    ).toBeVisible();
    await expect(page.getByText(/likely|chance|odds/i)).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Take me there" }),
    ).toHaveAttribute("href", /google\.com\/maps/);
    await expectNoHorizontalOverflow(page);
  });

  test("a court change turns the number over and says so once; offline keeps the last answer with its time", async ({
    page,
    context,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "one width is enough");
    let moved = false;
    await page.route(DAY_POLL, async (route) => {
      if (!moved) return route.continue();
      // The day as the server has it, with the player's court moved.
      const fresh = await request.get(
        route
          .request()
          .url()
          .replace(/version=[^&]*/, "version=none"),
      );
      const text = (await fresh.text()).replaceAll(
        '"name":"Court 7"',
        '"name":"Court 9"',
      );
      return route.fulfill({
        json: { ...(JSON.parse(text) as object), version: "test.moved" },
      });
    });
    await page.clock.install();
    await page.goto(`/app/events/${SLUG}`, { waitUntil: "domcontentloaded" });
    const court = page.locator(".live-myday__court");
    await expect(court).toContainText("7");
    moved = true;
    await expect(async () => {
      await page.clock.runFor(5_000);
      await expect(court).toContainText("9", { timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByText("Court changed: 7 to 9")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "Your next match" }),
    ).toBeVisible();

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByText(/^Offline\. Showing \d/)).toBeVisible();
    await expect(court).toContainText("9");
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText(/^Offline\. Showing/)).toHaveCount(0);
  });

  test("Home shows the event that is in play, with the court", async ({
    page,
  }) => {
    await page.goto("/app", { waitUntil: "domcontentloaded" });
    const card = page.getByRole("region", {
      name: "Golden Hour Open: your day",
    });
    await expect(card.getByText("Live now")).toBeVisible();
    await expect(card.getByText(/^Court 7, /)).toBeVisible();
    await expect(card.getByRole("link", { name: "My day" })).toHaveAttribute(
      "href",
      `/app/events/${SLUG}`,
    );
  });

  test("an event with no public draw says so, with the way back", async ({
    page,
  }) => {
    await page.goto("/app/events/no-such-event", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("The draw isn't published yet")).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("link", { name: "Back to Home" }),
    ).toBeVisible();
  });
});

test.describe("phones", () => {
  test("390 wide: one floating action per page, nothing covered, no sideways scroll", async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "the phone project");
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    for (const { path } of [...livePages, { path: `/app/events/${SLUG}` }]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      // At most one dark button in view: the floating action.
      await expect(page.locator(".td-fab--primary:visible")).toHaveCount(1);
      await expect(page.locator(".site-fab:visible")).toHaveCount(0);
      await expect(page.locator(".live-inpage-action:visible")).toHaveCount(0);
    }
    // An entrant's action on event day is their court.
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "My court" })).toHaveAttribute(
      "href",
      `/app/events/${SLUG}`,
    );
    // The last line of the page clears the floating action.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const clearance = await page.evaluate(() => {
      const main = document.querySelector("main")!;
      return Number.parseFloat(getComputedStyle(main).paddingBottom);
    });
    expect(clearance).toBeGreaterThanOrEqual(124);
    await context.close();

    // A visitor on event day is offered the search; before it, Register.
    const visitor = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    await signOut(visitor, baseURL);
    const guest = await visitor.newPage();
    await guest.goto(EVENT, { waitUntil: "domcontentloaded" });
    await expect(
      guest.getByRole("link", { name: "Find a player" }),
    ).toHaveAttribute("href", `${EVENT}/players`);
    await visitor.close();
  });
});
