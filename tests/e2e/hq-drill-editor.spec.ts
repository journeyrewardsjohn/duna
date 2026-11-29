import { expect, test, type Page } from "@playwright/test";

/**
 * The drill editor (H-DRILL), in demo mode: Ask Duna's proposal is shown
 * playing and is never saved without the coach (only the describe call is
 * made until Save); people are placed by keyboard alone and undo / redo
 * work with Ctrl (CI runs on Linux); paths are drawn per step; Play runs
 * the scene player; a phone can play and edit steps but not draw; the old
 * classic addresses open the editor; a drill can be duplicated and
 * archived behind a confirmation.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

/** Demo fixtures (`@duna/core/demo/training-drills`); not secrets. */
const clubDrill = "d0070000-0000-4000-8000-000000000001";

const words =
  "3 player serve receive, passer rotates after each ball, 15 minutes, intermediate";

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

function positionField(page: Page, name: string) {
  return page
    .getByRole("complementary", { name: "Selected" })
    .getByRole("textbox", { name });
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Ask Duna proposes a drill, shown playing; nothing is saved until the coach saves", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq("/training/drills/create"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New drill");
  const posts = actions(page);
  const describe = page.getByRole("textbox", {
    name: "What should the drill do?",
  });
  await describe.fill(words);
  await page.getByRole("button", { name: "Draft it with Duna" }).click();
  const proposal = page.getByRole("region", { name: "Duna's proposed drill" });
  await expect(proposal).toContainText("Serve receive to side-out");
  await expect(
    proposal.getByRole("list", { name: "What Duna assumed" }),
  ).toContainText("demo club");
  // The proposal plays on the real scene player, and it is announced in
  // place: no toast sits over "Use this drill".
  await expect(proposal.locator(".td-scene--player")).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Review it below" }),
  ).toBeVisible();
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  expect(posts).toHaveLength(1);

  // Discarding changes nothing and calls nothing.
  await proposal.getByRole("button", { name: "Discard" }).click();
  await expect(proposal).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Steps" })).toContainText(
    "passes to P2",
  );
  expect(posts).toHaveLength(1);

  // Using it puts it in the editor (undo takes it back); still not saved.
  await describe.fill(words);
  await page.getByRole("button", { name: "Draft it with Duna" }).click();
  await proposal.getByRole("button", { name: "Use this drill" }).click();
  await toast(page, "nothing is saved until you save");
  const steps = page.getByRole("list", { name: "Steps" });
  await expect(steps).toContainText("serves to P2");
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Serve receive to side-out",
  );
  expect(posts).toHaveLength(2);
  await page.keyboard.press("Control+z");
  await expect(steps).toContainText("passes to P2");
  await page.keyboard.press("Control+Shift+z");
  await expect(steps).toContainText("serves to P2");
  expect(posts).toHaveLength(2);

  // The coach saves it: now, and only now, it is saved.
  await page.getByRole("button", { name: "Save the drill" }).click();
  await toast(page, /saved$/);
  expect(posts).toHaveLength(3);
  await page.waitForURL(/\/training\/drills\/[0-9a-f-]{36}$/);
});

test("people are placed with the keyboard alone, and undo and redo work with Ctrl", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq("/training/drills/create"));
  const add = page.getByRole("button", { name: "Player, side B" });
  await add.focus();
  await page.keyboard.press("Enter");
  const court = page.getByRole("group", { name: /the court/ });
  const placed = court.getByRole("button", { name: /^P3, Player, side B/ });
  await expect(placed).toBeFocused();
  const fromNet = positionField(page, "From the net");
  const before = Number(await fromNet.inputValue());
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(fromNet).toHaveValue(String(before + 1));
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(fromNet).toHaveValue((before + 0.9).toFixed(1));
  // Undo: the arrow moves are one step; then the player itself.
  await page.keyboard.press("Control+z");
  await expect(fromNet).toHaveValue(String(before));
  await page.keyboard.press("Control+z");
  await expect(placed).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(court.getByRole("button", { name: /^P3,/ })).toHaveCount(1);
  // The list beside the court says the same thing in words.
  await page
    .getByRole("button", { name: "Setup Where everyone starts" })
    .click();
  await expect(
    page.getByRole("list", { name: "People and equipment" }),
  ).toContainText("P3, Player");
});

test("a path is drawn in a step by pointing, and listed in words", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq("/training/drills/create"));
  await page.getByRole("button", { name: "Add a step" }).click();
  const timeline = page.getByRole("list", { name: "Steps" });
  await expect(
    timeline.getByRole("button", { name: /^Step 2/ }),
  ).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  const court = page.getByRole("group", { name: /the court/ });
  await court.getByRole("button", { name: /^P2, Setter/ }).click();
  await court.getByRole("button", { name: /^P1, Passer/ }).click();
  await expect(
    page.getByRole("list", { name: "Step 2 actions" }),
  ).toContainText("P2 (Setter) sets to P1 (Passer)");
  await expect(timeline).toContainText("sets to P1");
  // Play runs the scene player on the draft.
  await page.getByRole("radio", { name: "Play" }).click();
  await expect(page.locator(".de-stage .td-scene--player")).toBeVisible();
});

test("on a phone the drill plays and its steps change, the court asks for a wider screen", async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(hq(`/training/drills/${clubDrill}/edit`));
  await expect(
    page.getByText("Drawing on the court needs a wider screen"),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: /the court/ })).toBeHidden();
  await page
    .getByRole("list", { name: "Steps" })
    .getByRole("button", { name: /^Step 1/ })
    .click();
  await expect(
    page.getByRole("group", { name: "Add an action" }),
  ).toBeVisible();
  await page.getByRole("radio", { name: "Play" }).click();
  await expect(page.locator(".de-stage .td-scene--player")).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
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
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
    /^Copy of /,
  );
  await page.goto(hq(`/training/drills/${clubDrill}`));
  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await expect(dialog).toContainText("keep their version");
  await dialog.getByRole("button", { name: "Archive it" }).click();
  await toast(page, "Drill archived");
});

test("the classic studio's old addresses open the drill editor", async ({
  page,
}) => {
  await signIn(page);
  for (const path of [
    "/training/drills/classic",
    "/training/drills/classic/advanced",
    "/training/drills/create/advanced",
  ]) {
    await page.goto(hq(path));
    await expect(page).toHaveURL(/\/training\/drills\/create$/);
    await expect(page.locator(".hqs")).toHaveCount(1);
  }
});

test("Duna writes the coaching notes from the drawing; they change nothing until used", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(hq(`/training/drills/${clubDrill}/edit`));
  const posts = actions(page);
  await page
    .getByRole("button", { name: "Write the coaching notes with Duna" })
    .click();
  const notes = page.getByRole("region", { name: "Duna's coaching notes" });
  await expect(notes).toContainText("Coaching notes for your drawing");
  expect(posts).toHaveLength(1);
  const variations = page.getByRole("textbox", {
    name: /^Variations and notes/,
  });
  const before = await variations.inputValue();
  await notes.getByRole("button", { name: "Use these words" }).click();
  await expect(variations).toHaveValue(/How to run it/);
  await page.keyboard.press("Control+z");
  await expect(variations).toHaveValue(before);
  expect(posts).toHaveLength(1);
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
