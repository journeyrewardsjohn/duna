import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./personas/support/a11y";

/**
 * Tryouts and teams on the Player web (TEAMS-WEB, docs/plan/tryouts-teams.md).
 * Demo mode: the demo player (Mara Lewis) has one sealed result for
 * "Sunset Juniors 16U" and made Tide; one "second look" tryout is open. The
 * test-only `duna-demo-result=not-placed` turns that result into one where
 * she was not placed (never on production; components/player/teams/teams-data.ts).
 */
const webBaseUrl =
  process.env.PLAYWRIGHT_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? "3000"}`;

async function signIn(page: Page, extra: Record<string, string> = {}) {
  await page.context().addCookies([
    { name: "duna-demo-persona", value: "player", url: webBaseUrl },
    ...Object.entries(extra).map(([name, value]) => ({
      name,
      value,
      url: webBaseUrl,
    })),
  ]);
  const octet = () => Math.floor(Math.random() * 250) + 1;
  await page.setExtraHTTPHeaders({
    "x-forwarded-for": `10.${octet()}.${octet()}.${octet()}`,
  });
}

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
}

test("the sealed card opens to the reveal, and the reveal leads to the team page", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/app/teams");
  await expect(
    page.getByRole("heading", { level: 1, name: "Tryouts and teams" }),
  ).toBeVisible();
  // The notice and the card are neutral: no team name before it is opened.
  await expect(
    page.getByRole("link", { name: /Tryout results are in/ }),
  ).toBeVisible();
  await expect(page.getByText("Your result is sealed.")).toBeVisible();
  await expect(page.getByText(/Tide/)).toHaveCount(0);
  // The open tryout, with its day, time and place, and Sign up.
  await expect(
    page.getByRole("heading", { name: "Sunset Juniors 16U second look" }),
  ).toBeVisible();
  await expect(page.getByText("Courts 1–4, north of the pier")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await expectNoSideScroll(page);

  await page.getByRole("link", { name: "Open your result" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Teams are out." }),
  ).toBeVisible();
  await expect(page.getByText("Open it when you’re ready.")).toBeVisible();
  await expect(page.getByText(/Tide/)).toHaveCount(0);
  await expectAccessible(page);

  // Keyboard: the one button is reachable and opens the reveal.
  const see = page.getByRole("button", { name: "See your team" });
  await see.focus();
  await page.keyboard.press("Enter");
  const title = page.getByRole("heading", {
    level: 1,
    name: "You made Tide.",
  });
  await expect(title).toBeVisible();
  await expect(title).toBeFocused();
  await expect(page.getByText("Maya Rivera")).toBeVisible();
  await expect(page.getByText("Head coach")).toBeVisible();
  await expect(page.getByText("Theo Park")).toBeVisible();
  await expect(
    page.getByText(/Your teammates · 10 on the roster/),
  ).toBeVisible();
  await expect(page.getByText(/First practice/)).toBeVisible();

  // The ring waits for its turn: invisible at rest, filling forwards only.
  const ring = page.locator(".td-outcome__ring").first();
  await expect(ring).toHaveCSS("opacity", "0");
  expect(
    await ring.evaluate(
      (element) => getComputedStyle(element).animationFillMode,
    ),
  ).toBe("forwards");

  await page.getByRole("link", { name: "Meet your team" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Tide" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coaches" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Teammates/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Next practices" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Replay the reveal" }),
  ).toHaveAttribute("href", /\/app\/teams\/results\/.+\?replay=1$/);
  await expectNoSideScroll(page);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Replay the reveal" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "You made Tide." }),
  ).toBeVisible();
});

test("under reduced motion the reveal shows everything at once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await signIn(page);
  await page.goto("/app/teams");
  await page.getByRole("link", { name: "Open your result" }).click();
  await page.getByRole("button", { name: "See your team" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "You made Tide." }),
  ).toBeVisible();
  await expect(page.locator(".td-outcome__ring").first()).toBeHidden();
  // Within the 200 ms fade, the last beat is already in place.
  await expect(page.getByRole("link", { name: "Meet your team" })).toBeVisible({
    timeout: 1_000,
  });
});

test("not placed: a plain page with the club's note and the next step, no seal and no rings", async ({
  page,
}) => {
  await signIn(page, { "duna-demo-result": "not-placed" });
  await page.goto("/app/teams");
  await page.getByRole("link", { name: "Read the result" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Tryout results are in." }),
  ).toBeVisible();
  await expect(
    page.getByText("You were not placed on a team this season."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /A note from / }),
  ).toBeVisible();
  await expect(page.getByText(/Thank you for trying out/)).toBeVisible();
  await expect(
    page.getByText("Sunset Development", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Teams are out.")).toHaveCount(0);
  await expect(page.locator(".td-outcome")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /share/i })).toHaveCount(0);
  await expectNoSideScroll(page);
  await expectAccessible(page);
});
