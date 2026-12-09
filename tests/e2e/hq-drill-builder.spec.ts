import { expect, test, type Page } from "@playwright/test";

/**
 * The drill builder (H-DRILL), in demo mode: a coach describes a drill and
 * Duna builds all of it (the demo club answers with an example and says
 * so); only the build call is made until the coach saves; the coach changes
 * it in words; a saved drill is changed the same way and saved as a new
 * version; a drill can be duplicated and archived behind a confirmation.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/** Demo fixtures (`@duna/core/demo/training-drills`); not secrets. */
const clubDrill = "d0070000-0000-4000-8000-000000000001";

const words =
  "3 player serve receive, passer rotates after each ball, 15 minutes, intermediate";

const built = (page: Page) =>
  page.getByRole("region", { name: /the drill Duna built$/ });

async function signIn(page: Page, persona = "club-owner") {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

/** Server action POSTs (each is a call the page made to the server). */
function actions(page: Page): string[] {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) {
      posts.push(request.url());
    }
  });
  return posts;
}

async function toast(page: Page, text: string | RegExp) {
  await expect(
    page
      .locator("[data-sonner-toast], [role='status'], [role='alert']")
      .filter({ hasText: text })
      .first(),
  ).toBeVisible();
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Duna builds the whole drill from a description; nothing is saved until the coach saves", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq("/training/drills/create"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New drill");
  const posts = actions(page);
  await page
    .getByRole("textbox", { name: "What happens in the drill?" })
    .fill(words);
  await page.getByRole("button", { name: "Build with Duna" }).click();
  const drill = built(page);
  await expect(
    drill.getByRole("heading", { name: "Serve receive to side-out" }),
  ).toBeVisible();
  // Everything a coach needs is on the page, and it plays on the scene player.
  await expect(drill.locator(".td-scene--player")).toBeVisible();
  await expect(drill).toContainText("Touches, each player");
  await expect(drill).toContainText("4 touches a rep");
  for (const heading of [
    "How to run it",
    "Everyone stays busy",
    "With fewer players",
    "With more players",
  ]) {
    await expect(drill.getByRole("heading", { name: heading })).toBeVisible();
  }
  await expect(drill).toContainText("demo club");
  expect(posts).toHaveLength(1);

  // A change in words builds again and still saves nothing.
  await page
    .getByRole("button", { name: "Make it work for 3 players" })
    .click();
  await expect(drill).toBeVisible();
  expect(posts).toHaveLength(2);

  await page.getByRole("button", { name: "Save drill" }).click();
  await toast(page, /saved$/);
  expect(posts).toHaveLength(3);
  await page.waitForURL(/\/training\/drills\/[0-9a-f-]{36}$/);
});

test("a saved drill is changed in words and saved as a new version", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq(`/training/drills/${clubDrill}/edit`));
  await page
    .getByRole("textbox", { name: "What should be different?" })
    .fill("Add a point for every pass on target");
  await page.getByRole("button", { name: "Update the drill" }).click();
  await expect(built(page)).toBeVisible();
  await page.getByRole("button", { name: "Save drill" }).click();
  await toast(page, /Saved as version \d+/);
});

test("the builder fits a phone", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(hq("/training/drills/create"));
  await page
    .getByRole("textbox", { name: "What happens in the drill?" })
    .fill(words);
  await page.getByRole("button", { name: "Build with Duna" }).click();
  await expect(built(page)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
});

test("a drill is duplicated and archived behind a confirmation", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq(`/training/drills/${clubDrill}`));
  await page.getByRole("link", { name: "Duplicate" }).click();
  await expect(page).toHaveURL(new RegExp(`copy=${clubDrill}`));
  await expect(
    page.getByRole("button", { name: "Save the copy as it is" }),
  ).toBeVisible();
  await page.goto(hq(`/training/drills/${clubDrill}`));
  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await expect(dialog).toContainText("keep their version");
  await dialog.getByRole("button", { name: "Archive it" }).click();
  await toast(page, "Drill archived");
});

test("a drill's steps print as a sheet drawn by the scene renderer", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq(`/training/drills/${clubDrill}`));
  await page.getByRole("link", { name: "Step sheet" }).click();
  const sheet = page.getByRole("article", { name: "Step sheet" });
  await expect(sheet.getByRole("figure").first()).toBeVisible();
  expect(await sheet.getByRole("figure").count()).toBeGreaterThan(1);
  await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
});
