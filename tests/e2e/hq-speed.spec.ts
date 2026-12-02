import { expect, test, type Page } from "@playwright/test";

/**
 * HQ-SPEED: moving between HQ pages stays quick, and the shell stays small.
 * Two budgets, each with generous headroom over what was measured on a
 * production build in demo mode (2 December 2026), so a slow runner does
 * not fail them but a real regression does:
 *
 * - A sidebar click is answered (the address and the page area change) and
 *   the destination's title is on screen within the budgets below. Measured:
 *   about 30 ms to answer and 30 to 340 ms to the title (React holds a
 *   skeleton for 300 ms once it has painted).
 * - The scripts a first visit to Today downloads. Measured: 417 KB
 *   compressed, down from 778 KB when Ask Duna's code came with every page.
 *   Ask Duna's code is fetched only when someone reaches for it.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/** A click must be answered within this long (measured about 30 ms). */
const ANSWER_BUDGET_MS = 1_000;
/** The destination's title must be on screen within this long. */
const TITLE_BUDGET_MS = 4_000;
/** Compressed script a first visit to Today may download (measured 417 KB). */
const SHELL_SCRIPT_BUDGET_BYTES = 520_000;

test.beforeEach(async ({ context }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "One desktop width is enough for a timing and a size budget.",
  );
  // The dev server compiles a page on its first request and serves
  // unminified code: neither number means anything there.
  // (HQ_SPEED=1 runs them locally against a server you built and started.)
  test.skip(
    !process.env.CI && process.env.HQ_SPEED !== "1",
    "Budgets apply to the production build (CI).",
  );
  await context.addCookies([
    { name: "duna-demo-persona", value: "club-owner", url: hqBaseUrl },
  ]);
});

/**
 * Clicks a sidebar item and times, in the page, when the click was answered
 * (the address or the page area changed) and when the title was drawn.
 */
async function timedSidebarClick(
  page: Page,
  item: string,
  path: string,
  title: string,
) {
  const timing = page.evaluate(
    ({ item, path, title, limit }) =>
      new Promise<{ answered: number; titled: number }>((resolve, reject) => {
        const link = document.querySelector<HTMLElement>(
          `#hqs-side [data-nav-id="${item}"]`,
        );
        if (!link) return reject(new Error(`No sidebar item "${item}"`));
        const main = document.querySelector("main");
        const before = main?.innerHTML.length;
        let clicked: number | undefined;
        let answered: number | undefined;
        const frame = () => {
          const now = performance.now();
          if (clicked === undefined) return;
          if (
            answered === undefined &&
            (location.pathname === path || main?.innerHTML.length !== before)
          ) {
            answered = now - clicked;
          }
          const heading = document.querySelector("main h1");
          if (
            location.pathname === path &&
            heading?.textContent?.trim() === title
          ) {
            return resolve({
              answered: answered ?? now - clicked,
              titled: now - clicked,
            });
          }
          if (now - clicked > limit) {
            return reject(
              new Error(`"${title}" did not arrive in ${limit} ms`),
            );
          }
          requestAnimationFrame(frame);
        };
        link.addEventListener(
          "click",
          () => {
            clicked = performance.now();
            requestAnimationFrame(frame);
          },
          { capture: true, once: true },
        );
      }),
    { item, path, title, limit: 15_000 },
  );
  await page.locator(`#hqs-side [data-nav-id="${item}"]`).click();
  return timing;
}

test("a sidebar click is answered at once and the page arrives within budget", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(hq("/"));
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
  // The shell stays mounted between pages: this mark must survive them all.
  await page.evaluate(() => {
    document.querySelector("#hqs-side")?.setAttribute("data-speed-mark", "1");
  });
  const journey = [
    ["schedule", "/schedule", "Schedule"],
    ["people", "/people", "People"],
    ["money", "/money", "Money"],
    ["reports", "/reports", "Reports"],
    ["today", "/", "Today"],
    // A second visit: the page's code is already in the browser.
    ["people", "/people", "People"],
  ] as const;
  for (const [item, path, title] of journey) {
    const { answered, titled } = await timedSidebarClick(
      page,
      item,
      path,
      title,
    );
    testInfo.annotations.push({
      type: "navigation",
      description: `${title}: answered in ${Math.round(answered)} ms, title in ${Math.round(titled)} ms`,
    });
    expect(
      answered,
      `${title} answered the click in ${Math.round(answered)} ms`,
    ).toBeLessThan(ANSWER_BUDGET_MS);
    expect(
      titled,
      `${title} showed its title in ${Math.round(titled)} ms`,
    ).toBeLessThan(TITLE_BUDGET_MS);
    await expect(
      page.locator(`#hqs-side [data-nav-id="${item}"]`),
    ).toHaveAttribute("aria-current", "page");
  }
  await expect(page.locator("#hqs-side")).toHaveAttribute(
    "data-speed-mark",
    "1",
  );
});

test("the shell's scripts stay within budget and Ask Duna's code waits to be asked for", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const scripts: Promise<number>[] = [];
  let scriptRequests = 0;
  page.on("requestfinished", (request) => {
    if (request.resourceType() !== "script") return;
    scriptRequests += 1;
    scripts.push(
      request
        .sizes()
        .then((sizes) => sizes.responseBodySize)
        .catch(() => 0),
    );
  });
  await page.goto(hq("/"), { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  const firstVisitRequests = scriptRequests;
  const bytes = (await Promise.all(scripts)).reduce((a, b) => a + b, 0);
  testInfo.annotations.push({
    type: "shell scripts",
    description: `${Math.round(bytes / 1024)} KB compressed in ${firstVisitRequests} files`,
  });
  expect(
    bytes,
    `Today downloaded ${Math.round(bytes / 1024)} KB of compressed script`,
  ).toBeLessThan(SHELL_SCRIPT_BUDGET_BYTES);

  // The panel's code arrives when someone reaches for Ask Duna, and the
  // panel then opens as before.
  const panel = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "Ask Duna" }).first().click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Ask Duna" })).toBeVisible();
  expect(scriptRequests, "Opening Ask Duna fetched its code").toBeGreaterThan(
    firstVisitRequests,
  );
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Ask Duna" }).first(),
  ).toBeFocused();
});
