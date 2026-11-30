import { expect, test, type Page } from "@playwright/test";
import { askConversationId, installAskDunaFixture } from "../ask-duna-fixture";

const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

/**
 * The place layout studio (the one page left on the old operator shell)
 * is immersive: the old header is hidden, so Ctrl or Cmd + J opens the
 * floating surface, and once open its own launcher brings it back.
 */
async function openFloating(page: Page) {
  const launcher = floatingReturnTarget(page);
  if (await launcher.isVisible()) {
    await launcher.click();
    return;
  }
  // The shortcut listens once the page has hydrated.
  const floating = page.getByRole("region", { name: "Floating Ask Duna" });
  await expect(async () => {
    await page.keyboard.press("Control+j");
    await expect(floating).toBeVisible({ timeout: 1000 });
  }).toPass();
}

function floatingReturnTarget(page: Page) {
  return page.getByRole("button", { name: "Open Ask Duna", exact: true });
}

/**
 * Minimised, focus returns to the floating launcher on phones and tablets.
 * On a desktop the old shell hides that launcher in favour of its header
 * button, which the immersive studio also hides (a gap on the last
 * old-design page, reported in H-DRILL): there, Ctrl or Cmd + J reopens.
 */
async function expectReturnTarget(page: Page) {
  if ((page.viewportSize()?.width ?? 1440) <= 1100) {
    await expect(floatingReturnTarget(page)).toBeFocused();
  } else {
    await expect(floatingReturnTarget(page)).toBeHidden();
  }
}

test("Ask Duna opens product links within HQ and still reviews external links", async ({
  page,
  context,
}) => {
  await installAskDunaFixture(page, {
    assistantReply:
      "Open the [Theme Kit](/setup/identity), or review an [external reference](https://example.com/reference).",
  });
  await page.goto(`${hqBaseUrl}/ask/${askConversationId}`);
  const initialTabs = context.pages().length;
  await page.getByRole("link", { name: "Theme Kit", exact: true }).click();
  await expect(page).toHaveURL(`${hqBaseUrl}/setup/identity`);
  expect(context.pages()).toHaveLength(initialTabs);
  await expect(
    page.getByText("Open external link?", { exact: true }),
  ).toHaveCount(0);

  await page.goto(`${hqBaseUrl}/ask/${askConversationId}`);
  await page
    .getByRole("button", { name: "external reference", exact: true })
    .click();
  await expect(
    page.getByText("Open external link?", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("https://example.com/reference")).toBeVisible();
  expect(context.pages()).toHaveLength(initialTabs);
});

test("HQ assistant deep links open Ask Duna in the new shell and the floating surface on older pages", async ({
  page,
}) => {
  await installAskDunaFixture(page);
  // Today is on the new shell: ?duna=ask opens the docked panel.
  await page.goto(`${hqBaseUrl}/?duna=ask`);
  await expect(page).toHaveURL(`${hqBaseUrl}/?duna=ask`);
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(docked).toBeVisible();
  await expect(
    docked.getByRole("textbox", { name: "Ask Duna anything" }),
  ).toBeVisible();
  // The place layout studio (a map editor) is still on the old design: the
  // legacy floating surface opens there (the drill editor, Marketing and the
  // event studio moved to the new shell).
  await page.goto(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  await expect(
    page.getByRole("region", { name: "Floating Ask Duna" }),
  ).toBeHidden();
  await openFloating(page);
  await expect(page).toHaveURL(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  await expect(
    page.getByRole("region", { name: "Floating Ask Duna" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Ask Duna anything" }),
  ).toBeFocused();
});

test("Floating Ask Duna keeps drafts, files and reviewed conversations across HQ pages", async ({
  page,
}, testInfo) => {
  const { writes, turns } = await installAskDunaFixture(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The place layout studio is still a legacy page that offers the
  // floating surface at every width (the drill editor and Marketing moved
  // to the new shell; creation flows hide its phone button).
  await page.goto(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  const floating = page.getByRole("region", { name: "Floating Ask Duna" });
  const input = floating.getByRole("textbox", { name: "Ask Duna anything" });
  await expect(floating).toBeHidden();
  expect(writes).toHaveLength(0);
  await openFloating(page);
  await expect(floating).toBeVisible();
  await input.fill("Help plan next week");
  await floating.locator('input[type="file"]').setInputFiles({
    name: "courts.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Two courts available"),
  });
  // Minimised and reopened, the draft and the file are still there.
  await floating.getByRole("button", { name: "Minimize Ask Duna" }).click();
  await expect(floating).toBeHidden();
  await openFloating(page);
  await expect(input).toHaveValue("Help plan next week");
  await expect(floating.getByText("courts.txt", { exact: true })).toBeVisible();
  await expect(floating.locator(".ask-duna-context")).toContainText(
    "Club setup",
  );
  await page.screenshot({
    path: testInfo.outputPath("floating-ask-duna.png"),
    style: "nextjs-portal { display: none; }",
  });
  const box = await floating.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box!.y + box!.height).toBeLessThan(page.viewportSize()!.height);
  await floating.getByRole("button", { name: "Send message" }).click();
  await expect(
    floating.getByText("Ready for your review", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  expect(writes.filter((row) => row.path === "conversations")).toHaveLength(1);
  expect(writes.find((row) => row.path === "conversations")?.body.page).toBe(
    "/setup/places/10000000-0000-4000-8000-000000000101/layout",
  );
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
  await floating.getByRole("button", { name: "Minimize Ask Duna" }).click();
  await expect(floating).toBeHidden();
  await expectReturnTarget(page);
  await expect(page).toHaveURL(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  await openFloating(page);
  await expect(input).toBeEnabled();
  await input.fill("Use the people on this page");
  await floating.getByRole("button", { name: "Send message" }).click();
  await expect
    .poll(() =>
      turns.some((turn) =>
        JSON.stringify(turn.message).includes(
          "Current Duna page: /setup/places/10000000-0000-4000-8000-000000000101/layout",
        ),
      ),
    )
    .toBe(true);
  await floating.getByRole("button", { name: "Approve change" }).click();
  await expect(
    floating.getByText("Action receipt", { exact: true }),
  ).toBeVisible();
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(1);
  // The studio hides the old header and its theme switch; the theme follows
  // the device ("Match device").
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(floating).toHaveCSS("background-color", "rgb(23, 38, 47)");
  await page.screenshot({
    path: testInfo.outputPath("floating-ask-duna-thread-dark.png"),
    style: "nextjs-portal { display: none; }",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  // Expanding carries the conversation to the docked panel on Today (Ask
  // Duna has no page of its own on the new shell), receipt and all.
  await floating.getByRole("link", { name: "Expand conversation" }).click();
  await expect(page).toHaveURL(
    `${hqBaseUrl}/?duna=ask&conversation=${askConversationId}`,
  );
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(docked).toBeVisible();
  // The docked panel shows the reviewed change as applied (its receipt).
  await expect(docked.getByText("Applied", { exact: true })).toBeVisible();
  await expect(docked.getByText("Add Court 2 to your venue")).toBeVisible();
  expect(writes.filter((row) => row.path === "conversations")).toHaveLength(1);
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("Floating Ask Duna respects protected pages and its menus dismiss accessibly", async ({
  page,
}) => {
  await installAskDunaFixture(page);
  await page.goto(
    `${hqBaseUrl}/setup/places/10000000-0000-4000-8000-000000000101/layout`,
  );
  const floating = page.getByRole("region", { name: "Floating Ask Duna" });
  await expect(floating).toBeHidden();
  await openFloating(page);
  await expect(floating).toBeVisible();
  await expect(floating.locator(".ask-duna-context")).toContainText(
    "Club setup",
  );
  await floating.getByRole("button", { name: "Duna Medium" }).click();
  await page.keyboard.press("Escape");
  await expect(floating.getByRole("dialog")).toHaveCount(0);
  await expect(
    floating.getByRole("textbox", { name: "Ask Duna anything" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(floating).toBeHidden();
  await expectReturnTarget(page);
  // The studio hides the old header (and its Duna Admin link).
  await page.goto(`${hqBaseUrl}/admin`);
  await expect(
    page.getByRole("heading", {
      name: "Platform administration access required.",
    }),
  ).toBeVisible();
  await expect(floating).toBeHidden();
});

test("Ask Duna composer supports references, files, effort and accessible responsive themes", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await installAskDunaFixture(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // `/ask` opens the docked panel on Today.
  await page.goto(`${hqBaseUrl}/ask`);
  await expect(page).toHaveURL(`${hqBaseUrl}/?duna=ask`);
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(docked).toBeVisible();
  await expect(
    docked.getByRole("list", { name: "Suggested questions" }),
  ).toBeVisible();
  await docked
    .getByRole("textbox", { name: "Ask Duna anything" })
    .fill("What needs my attention today?");
  await page.getByRole("button", { name: "Add files or references" }).click();
  await page.getByRole("button", { name: "Reference a person" }).click();
  await page.getByRole("button", { name: "Devon Parker" }).click();
  await expect(
    page.getByRole("button", { name: "Remove Devon Parker" }),
  ).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles([
    {
      name: "one.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(1_400_000),
    },
    {
      name: "two.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(1_400_000),
    },
  ]);
  await expect(page.locator(".ask-duna-dock").getByRole("alert")).toContainText(
    "combined file size under 2.5 MB",
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: "schedule.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Monday: two courts available"),
  });
  await expect(page.getByText("schedule.txt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Duna Medium" }).click();
  await page.getByRole("button", { name: "Ultra", exact: true }).click();
  await expect(
    page.getByRole("slider", { name: "Thinking effort" }),
  ).toHaveValue("4");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("textbox", { name: "Ask Duna anything" }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("ask-duna-light.png"),
    fullPage: true,
    style: "nextjs-portal { display: none; }",
  });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await page.screenshot({
    path: testInfo.outputPath("ask-duna-dark.png"),
    fullPage: true,
    style: "nextjs-portal { display: none; }",
  });
  expect(errors).toEqual([]);
});

test("Ask Duna resumes a thread and only executes a reviewed proposal after an explicit click", async ({
  page,
}, testInfo) => {
  const { writes, turns } = await installAskDunaFixture(page);
  await page.goto(`${hqBaseUrl}/ask/${askConversationId}`);
  await expect(page).toHaveURL(
    `${hqBaseUrl}/?duna=ask&conversation=${askConversationId}`,
  );
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(
    docked.getByText("I’ve prepared the change for your review.", {
      exact: false,
    }),
  ).toBeVisible();
  const approve = docked.getByRole("button", { name: "Approve change" });
  await expect(approve).toBeVisible();
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
  await expect(docked.getByText("Court 2").first()).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("ask-duna-review.png"),
    fullPage: true,
    style: "nextjs-portal { display: none; }",
  });
  // Approve asks once more, at the action's tier; only then does it run.
  await approve.click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
  await confirm.getByRole("button", { name: /^Approve:/ }).click();
  await expect(docked.getByText("Applied", { exact: true })).toBeVisible();
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(1);
  await expect
    .poll(() => turns)
    .toEqual([
      expect.objectContaining({
        message: expect.stringContaining("I approved proposal"),
      }),
    ]);
  await page.reload();
  await expect(docked.getByText("Applied", { exact: true })).toBeVisible();
  await docked
    .getByRole("button", { name: "Archive conversation", exact: true })
    .click();
  await expect(
    docked.getByText("This conversation is archived.", { exact: false }),
  ).toBeVisible();
  await docked
    .getByRole("button", { name: "Restore conversation", exact: true })
    .click();
  await expect(
    docked.getByRole("textbox", { name: "Ask Duna anything" }),
  ).toBeVisible();
  await docked.getByRole("button", { name: "New conversation" }).click();
  await expect(
    docked.getByRole("list", { name: "Suggested questions" }),
  ).toBeVisible();
});

test("Ask Duna creates a durable thread from a new message", async ({
  page,
}) => {
  const { writes } = await installAskDunaFixture(page);
  await page.goto(`${hqBaseUrl}/ask`);
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  await docked
    .getByRole("textbox", { name: "Ask Duna anything" })
    .fill("Add a second court for next week");
  await docked.getByRole("button", { name: "Send message" }).click();
  await expect(
    docked.getByRole("button", { name: "Approve change" }),
  ).toBeVisible();
  expect(writes.filter((row) => row.path === "conversations")).toHaveLength(1);
  expect(writes.find((row) => row.path === "conversations")?.body.page).toBe(
    "/",
  );
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
});

test("Ask Duna preserves the draft when its connection fails and searches saved history", async ({
  page,
}) => {
  await installAskDunaFixture(page, { creationFails: true });
  await page.goto(`${hqBaseUrl}/ask`);
  const docked = page.getByRole("complementary", { name: "Ask Duna" });
  const input = docked.getByRole("textbox", { name: "Ask Duna anything" });
  await input.fill("Please keep this draft");
  await docked.getByRole("button", { name: "Send message" }).click();
  await expect(input).toHaveValue("Please keep this draft");
  await expect(docked.getByRole("alert").first()).toContainText(
    "could not start",
  );
  // Every conversation, searched, in the panel.
  await page.goto(`${hqBaseUrl}/ask/history`);
  await expect(page).toHaveURL(`${hqBaseUrl}/?duna=ask&ask=history`);
  await expect(
    docked.getByRole("region", { name: "All conversations" }),
  ).toBeVisible();
  await expect(docked.getByText("Plan next week")).toBeVisible();
  await docked
    .getByRole("searchbox", { name: "Search conversations" })
    .fill("unmatched search");
  await expect(
    docked.getByText("No conversations match your search."),
  ).toBeVisible();
});

test("Ask Duna preserves recoverable model failures across reload and retries only on request", async ({
  page,
}) => {
  const { turns, recoverModel } = await installAskDunaFixture(page, {
    recoverableFailure: true,
  });
  await page.goto(`${hqBaseUrl}/ask/${askConversationId}`);
  const failure = page
    .getByRole("alert")
    .filter({ hasText: "AI spending limit" });
  await expect(failure).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy Duna response" }),
  ).toHaveCount(0);
  expect(turns).toHaveLength(0);
  await page.reload();
  await expect(failure).toBeVisible();
  expect(turns).toHaveLength(0);
  recoverModel();
  await failure.getByRole("button", { name: "Retry response" }).click();
  await expect(failure).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Copy Duna response" }),
  ).toBeVisible();
  expect(turns).toHaveLength(1);
  expect(JSON.stringify(turns[0])).toContain(
    "do not repeat any completed changes",
  );
});

test("The real Eve endpoint rejects unsigned traffic and Ask Duna rejects cross-origin writes", async ({
  request,
}) => {
  const eve = await request.post(`${hqBaseUrl}/eve/v1/session`, {
    data: { message: "Do not run" },
  });
  expect(eve.status()).toBe(401);
  const write = await request.post(`${hqBaseUrl}/api/ask-duna/conversations`, {
    headers: { origin: "https://untrusted.example" },
    data: {},
  });
  expect([401, 403]).toContain(write.status());
});
