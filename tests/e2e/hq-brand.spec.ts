import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The club brand tools (BRAND) in Club setup › Identity, in demo mode: a
 * logo uploaded, cropped and saved (Duna makes the sizes; a double click
 * saves once; a file that is not an image is refused by its bytes), and a
 * card background generated, previewed on a real card and published (the
 * fake maker walks queued → making → ready with the loop made in code).
 * Also: the video service not set up, a request that fails with its
 * reference, the allowance spent, and phone width. Scenarios come from the
 * `duna-demo-brand` cookie (apps/hq/components/brand/brand-demo.ts).
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

async function open(page: Page, scenario?: string) {
  await page.context().addCookies(
    Object.entries({
      "duna-demo-persona": "club-owner",
      ...(scenario ? { "duna-demo-brand": scenario } : {}),
    }).map(([name, value]) => ({ name, value, url: hqBaseUrl })),
  );
  await page.goto(hq("/setup/identity"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Club identity",
  );
  return {
    logo: page.getByRole("region", { name: "Logo", exact: true }),
    card: page.getByRole("region", { name: "Card background" }),
  };
}

const state = (result: Locator, words: string) =>
  result.locator(".td-statuschip", { hasText: words });

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
});

test("a logo is uploaded, cropped, saved once and shown on every surface", async ({
  page,
}) => {
  const { logo } = await open(page);
  await expect(logo.getByText("No logo yet.")).toBeVisible();
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/brand/logo")) requests += 1;
  });

  // Not an image, whatever it is called: refused before and after sending.
  const file = logo.getByLabel("Logo file");
  await file.setInputFiles({
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect(logo.getByRole("alert")).toHaveText(
    "Use a PNG, JPG, SVG or WebP image for your logo.",
  );
  // Called a PNG, but its bytes are a script: the server refuses it.
  const refused = page.waitForResponse((response) =>
    response.url().endsWith("/api/brand/logo"),
  );
  await file.setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("#!/bin/sh\necho not a picture\n"),
  });
  expect((await refused).status()).toBe(400);
  await expect(logo.getByRole("alert")).toHaveText(
    /^Use a PNG, JPG, SVG or WebP image for your logo\./,
  );
  await expect(
    logo.getByRole("button", { name: "Upload a logo" }),
  ).toBeEnabled();
  await expect(logo.getByRole("group", { name: "Square mark" })).toHaveCount(0);

  // An SVG is accepted in its safe form (the script never reaches the page).
  await file.setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80" onload="window.__ran = 1"><script>window.__ran = 1</script><rect width="200" height="80" rx="16" fill="#1f6f78"/><circle cx="60" cy="40" r="22" fill="#f4f2ec"/></svg>',
    ),
  });
  const square = logo.getByRole("group", { name: "Square mark" });
  const wide = logo.getByRole("group", { name: "Wide wordmark" });
  await expect(square).toBeVisible();
  await expect(wide).toBeVisible();
  expect(await page.evaluate(() => "__ran" in window)).toBe(false);
  await expect(logo.getByText("Your logo isn't saved yet.")).toBeVisible();
  // A vector logo has nothing to improve.
  await expect(logo.getByRole("button", { name: "Improve it" })).toHaveCount(0);

  // Crop: size, position by keyboard, and a ground per shape.
  await square.getByLabel("Size").fill("1.4");
  await expect(square.getByText("140%")).toBeVisible();
  await square.getByRole("img").focus();
  await page.keyboard.press("ArrowRight");
  await square.getByRole("radio", { name: "Dark" }).click();
  await wide.getByRole("radio", { name: "Light" }).click();
  await square.getByRole("button", { name: "Centre it" }).click();
  await expect(square.getByText("100%")).toBeVisible();

  // The surfaces follow the crop before anything is saved.
  const surfaces = logo.getByRole("group", { name: "How your logo looks" });
  for (const name of [
    "Duna HQ, top bar",
    "Club page",
    "Membership card",
    "On a light ground",
    "On a dark ground",
  ])
    await expect(surfaces.getByText(name, { exact: true })).toBeVisible();

  const before = requests;
  await logo.getByRole("button", { name: "Save logo" }).dblclick();
  await expect(page.getByText("Logo saved").first()).toBeVisible();
  expect(requests - before).toBe(1);
  await expect(square).toHaveCount(0);
  await expect(logo.getByText("Your logo isn't saved yet.")).toHaveCount(0);
  // What shows now are the sizes Duna made on the server (PNG).
  const wordmark = surfaces.getByRole("img", { name: /wordmark$/ }).first();
  await expect(wordmark).toHaveAttribute("src", /^data:image\/png;base64,/);
  expect(
    await wordmark.evaluate((image: HTMLImageElement) => [
      image.naturalWidth,
      image.naturalHeight,
    ]),
  ).toEqual([800, 200]);
  await expect(
    logo.getByRole("button", { name: "Upload a different logo" }),
  ).toBeVisible();
});

test("a card background is generated, previewed on a real card and published", async ({
  page,
}) => {
  test.slow();
  const { card } = await open(page);
  await expect(card.getByText("7 of 10 left this month")).toBeVisible();
  await expect(card.getByText("Nothing made yet.")).toBeVisible();
  await expect(card.getByRole("radio")).toHaveCount(4);

  await card.getByRole("radio", { name: /^Dusk sky/ }).check();
  await card.getByLabel(/Describe the mood/).fill("Early morning, pale gold");
  await card.getByRole("button", { name: "Generate" }).dblclick();

  const results = card.getByTestId("card-background");
  await expect(results).toHaveCount(1);
  const result = results.first();
  await expect(state(result, "Queued")).toBeVisible();
  // One at a time: Generate waits while this one is made.
  await expect(card.getByRole("button", { name: "Generate" })).toBeDisabled();
  await expect(card.getByText("One is being made.")).toBeVisible();
  await expect(state(result, "Making it")).toBeVisible({ timeout: 15_000 });
  await expect(state(result, "Ready")).toBeVisible({ timeout: 20_000 });
  await expect(card.getByText("6 of 10 left this month")).toBeVisible();
  await expect(
    result.getByText(/Dusk sky · “Early morning, pale gold”/),
  ).toBeVisible();

  // A real card: the member's name and balance over a muted, looping video.
  await expect(result.getByLabel(/^Preview: /).first()).toBeVisible();
  await expect(result.getByText("Member name")).toBeVisible();
  await expect(result.getByText("credits")).toBeVisible();
  const video = result.locator("video");
  await result.scrollIntoViewIfNeeded();
  await expect(video).toHaveCount(1);
  expect(
    await video.evaluate((element: HTMLVideoElement) => ({
      muted: element.muted,
      loop: element.loop,
      controls: element.controls,
      source: new URL(element.currentSrc).pathname,
    })),
  ).toEqual({
    muted: true,
    loop: true,
    controls: false,
    source: "/media/brand/demo-card-loop.mp4",
  });
  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.paused))
    .toBe(false);

  // Off screen the loop is taken away (the poster stands in); back, it returns.
  await page.getByRole("heading", { level: 1 }).scrollIntoViewIfNeeded();
  await expect(video).toHaveCount(0);
  await result.scrollIntoViewIfNeeded();
  await expect(video).toHaveCount(1);

  // Publishing is confirmed by a person, then said on the result.
  await result
    .getByRole("button", { name: "Publish to members' cards" })
    .click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("Put this background on members' cards?");
  await dialog.getByRole("button", { name: "Publish background" }).click();
  await expect(state(result, "On members' cards")).toBeVisible();
  await expect(
    card.getByText("A background you made is on members' cards."),
  ).toBeVisible();
  await expect(result.getByRole("button", { name: "Discard" })).toHaveCount(0);

  // It is still published after a reload, and the club can go back.
  await page.reload();
  await expect(state(results.first(), "On members' cards")).toBeVisible();
  await card.getByRole("button", { name: "Use Duna's art again" }).click();
  await dialog.getByRole("button", { name: "Use Duna's art" }).click();
  await expect(state(results.first(), "Ready")).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Go back to the previous background" }),
  ).toBeVisible();
});

test("reduced motion shows the still and no video in the preview", async ({
  page,
}) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { card } = await open(page);
  await card.getByRole("button", { name: "Generate" }).click();
  const result = card.getByTestId("card-background").first();
  await expect(state(result, "Ready")).toBeVisible({ timeout: 30_000 });
  await expect(result.locator("video")).toHaveCount(0);
  await expect(result.locator(".td-cardart__poster")).toHaveAttribute(
    "src",
    "/media/brand/demo-card-poster.png",
  );
});

test("without the video service the studio is there and Generate is a plain sentence", async ({
  page,
}) => {
  const { card } = await open(page, "not-configured");
  await expect(card.getByRole("radio")).toHaveCount(4);
  await expect(card.getByLabel(/Describe the mood/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Generate" })).toHaveCount(0);
  await expect(
    card.getByText("Making card backgrounds isn't set up yet"),
  ).toBeVisible();
  // The owner is told what it needs, in product words, and no maker is named.
  await expect(card).toContainText(
    "It needs Duna's video service and file storage.",
  );
  await expect(card).not.toContainText(/higgsfield|api key|token|environment/i);
});

test("a request that cannot be made says why, with a reference, and is not counted", async ({
  page,
}) => {
  test.slow();
  const { card } = await open(page, "fail");
  await card.getByRole("button", { name: "Generate" }).click();
  const result = card.getByTestId("card-background").first();
  await expect(state(result, "Couldn't be made")).toBeVisible({
    timeout: 30_000,
  });
  await expect(result).toContainText(
    /The video couldn't be made this time\. Try again in a few minutes\. Reference CB-[0-9A-F]{8}\./,
  );
  await expect(card.getByText("7 of 10 left this month")).toBeVisible();
  await expect(card.getByRole("button", { name: "Generate" })).toBeEnabled();
  await result.getByRole("button", { name: "Remove" }).click();
  await page
    .getByRole("alertdialog")
    .or(page.getByRole("dialog"))
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(card.getByTestId("card-background")).toHaveCount(0);
});

test("a spent allowance stops Generate and says when more arrive", async ({
  page,
}) => {
  const { card } = await open(page, "spent");
  await expect(card.getByText("0 of 10 left this month")).toBeVisible();
  await expect(card.getByText("More are available next month.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Generate" })).toBeDisabled();
});

test("the brand tools fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { logo, card } = await open(page);
  await logo.getByLabel("Logo file").setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><rect width="200" height="80" fill="#1f6f78"/></svg>',
    ),
  });
  await expect(
    logo.getByRole("group", { name: "Wide wordmark" }),
  ).toBeVisible();
  await expect(card.getByRole("button", { name: "Generate" })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(2);
});
