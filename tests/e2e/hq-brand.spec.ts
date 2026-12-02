import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The club brand tools (BRAND) in Club setup › Identity, in demo mode: one
 * Brand section with four logo slots (one upload fills the rest; each slot
 * takes its own; a hard-to-see logo is warned about with its fix; a slot
 * clears to automatic; one save, once; a file that is not an image is
 * refused by its bytes), and a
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
    brand: page.getByRole("region", { name: "Brand", exact: true }),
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

const svg = (fill: string, width = 200, height = 200, extra = "") =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"${extra}><rect x="10" y="10" width="${width - 20}" height="${height - 20}" rx="16" fill="${fill}"/></svg>`,
  );
const slotNames = {
  squareLight: "Square, for light backgrounds",
  squareDark: "Square, for dark backgrounds",
  wideLight: "Horizontal, for light backgrounds",
  wideDark: "Horizontal, for dark backgrounds",
} as const;
const upload = (slot: Locator, name: string, buffer: Buffer) =>
  slot.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: name.endsWith(".svg") ? "image/svg+xml" : "image/png",
    buffer,
  });

test("one upload fills every slot, and says where each logo comes from", async ({
  page,
}) => {
  const { brand } = await open(page);
  const slot = (name: string) =>
    brand.getByRole("region", { name, exact: true });
  // One Brand section: no second logo section, no address fields for logos.
  await expect(
    page.getByRole("region", { name: "Logo", exact: true }),
  ).toHaveCount(0);
  await expect(brand.getByLabel("Logo for dark backgrounds")).toHaveCount(0);
  for (const name of Object.values(slotNames)) {
    await expect(slot(name)).toContainText("Automatic. No logo yet.");
    await expect(
      slot(name).getByRole("button", { name: "Upload" }),
    ).toBeVisible();
  }

  // Not an image, whatever it is called: refused before and after sending.
  const squareLight = slot(slotNames.squareLight);
  await squareLight.locator('input[type="file"]').setInputFiles({
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect(brand.getByRole("alert")).toHaveText(
    "Use a PNG, JPG, SVG or WebP image for your logo.",
  );
  const refused = page.waitForResponse((response) =>
    response.url().endsWith("/api/brand/logo"),
  );
  await upload(
    squareLight,
    "logo.png",
    Buffer.from("#!/bin/sh\necho not a picture\n"),
  );
  expect((await refused).status()).toBe(400);
  await expect(squareLight).toContainText("Automatic. No logo yet.");

  // An SVG is accepted in its safe form and kept as a vector, with no crop asked for.
  await upload(
    squareLight,
    "logo.svg",
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" onload="window.__ran = 1"><script>window.__ran = 1</script><rect x="20" y="20" width="160" height="160" rx="24" fill="#1f6f78"/></svg>',
    ),
  );
  await expect(squareLight).toContainText("Your SVG, kept as a vector.");
  expect(await page.evaluate(() => "__ran" in window)).toBe(false);
  await expect(squareLight.getByRole("slider")).toHaveCount(0);
  await expect(squareLight.getByRole("status")).toHaveCount(0);

  // The other three borrow it, and say so.
  await expect(slot(slotNames.squareDark)).toContainText(
    "Automatic. Using the light version: add a dark one if this is hard to read.",
  );
  for (const name of [slotNames.wideLight, slotNames.wideDark])
    await expect(slot(name)).toContainText(
      "Automatic. Using your square logo here until you add a horizontal one.",
    );
  for (const name of Object.values(slotNames))
    await expect(slot(name).getByRole("img")).toHaveAttribute(
      "src",
      /^data:image\/png;base64,/,
    );

  // The real surfaces follow at once, in light and in dark, before saving.
  const surfaces = brand.getByRole("group", {
    name: "How your logos look in light",
  });
  for (const name of [
    "Duna HQ sidebar",
    "Club page",
    "Player app",
    "Membership card",
  ])
    await expect(surfaces.getByText(name, { exact: true })).toBeVisible();
  await expect(
    surfaces.locator('img[src^="data:image/png"]').first(),
  ).toBeVisible();
  await brand.getByRole("radio", { name: "Dark", exact: true }).first().click();
  await expect(
    brand.getByRole("group", { name: "How your logos look in dark" }),
  ).toBeVisible();
  await expect(
    brand.getByText("Brand changes aren't saved yet."),
  ).toBeVisible();
});

test("each slot takes its own logo, warns when it is hard to see, clears, and all save at once", async ({
  page,
}) => {
  const { brand } = await open(page);
  const slot = (name: string) =>
    brand.getByRole("region", { name, exact: true });
  const squareLight = slot(slotNames.squareLight);
  const wideDark = slot(slotNames.wideDark);
  const wideLight = slot(slotNames.wideLight);

  // A pale horizontal logo, for dark backgrounds. It is all the club has, so
  // the light slot borrows it, warns that it is hard to see, and offers the fix.
  await upload(wideDark, "wide.svg", svg("#f4f2ec", 400, 100));
  await expect(wideDark).toContainText("Your SVG, kept as a vector.");
  await expect(wideDark.getByRole("status")).toHaveCount(0);
  await expect(wideLight).toContainText(
    "Automatic. Using the dark version: add a light one if this is hard to read.",
  );
  await expect(wideLight.getByRole("status")).toHaveText(
    "This logo is hard to see on a light background. Put a dark ground behind it, or add a dark-coloured version.",
  );
  await wideLight
    .getByRole("button", { name: "Put a dark ground behind it" })
    .click();
  await expect(wideLight).toContainText("Your upload.");
  await expect(wideLight.getByRole("status")).toHaveCount(0);

  // A white square logo for light backgrounds: the same warning, the same fix.
  await upload(squareLight, "white.svg", svg("#ffffff"));
  await expect(squareLight.getByRole("status")).toContainText(
    "hard to see on a light background",
  );
  await squareLight
    .getByRole("button", { name: "Put a dark ground behind it" })
    .click();
  await expect(squareLight.getByRole("status")).toHaveCount(0);
  await expect(squareLight).toContainText("Your upload.");

  // Adjusting is there when wanted: size, position, ground.
  await wideDark.getByRole("button", { name: "Adjust" }).click();
  await wideDark.getByLabel("Size").fill("1.3");
  await expect(wideDark.getByText("130%")).toBeVisible();
  await wideDark.getByRole("img").focus();
  await page.keyboard.press("ArrowRight");
  await wideDark.getByRole("button", { name: "Fit it again" }).click();
  await expect(wideDark.getByText("100%")).toBeVisible();
  await wideDark.getByRole("button", { name: "Done adjusting" }).click();

  // A slot goes back to automatic. Now that a logo that reads on light exists
  // (the square one, on its ground), the pale wordmark is not borrowed there.
  await wideLight.getByRole("button", { name: "Use automatic" }).click();
  await expect(wideLight).toContainText(
    "Automatic. Using your square logo here until you add a horizontal one.",
  );
  await expect(wideLight.getByRole("status")).toHaveCount(0);

  // Wide spaces draw the horizontal logo where it reads: on dark, not on light.
  await expect(
    brand
      .getByRole("group", { name: "How your logos look in light" })
      .locator("img.brand-surface__wide"),
  ).toHaveCount(0);
  await brand.getByRole("radio", { name: "Dark", exact: true }).first().click();
  await expect(
    brand
      .getByRole("group", { name: "How your logos look in dark" })
      .locator("img.brand-surface__wide"),
  ).toHaveCount(2);

  // One save for the whole section, once.
  let saves = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/brand/logo")) saves += 1;
  });
  await brand.getByRole("button", { name: "Save brand" }).dblclick();
  await expect(page.getByText("Brand saved").first()).toBeVisible();
  expect(saves).toBe(1);
  await expect(squareLight).toContainText("Your logo.");
  await expect(wideDark).toContainText("Your logo.");
  await expect(wideLight).toContainText("Automatic. Using your square logo");
  await expect(slot(slotNames.squareDark)).toContainText(
    "Automatic. Using the light version",
  );
  // What shows now are the sizes Duna made on the server (PNG).
  expect(
    await wideDark
      .getByRole("img")
      .evaluate((image: HTMLImageElement) => [
        image.naturalWidth,
        image.naturalHeight,
      ]),
  ).toEqual([800, 200]);
  await expect(brand.getByText("Brand changes aren't saved yet.")).toHaveCount(
    0,
  );
  await expect(
    brand.getByRole("button", { name: "Save brand" }),
  ).toBeDisabled();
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
  const { brand, card } = await open(page);
  const wide = brand.getByRole("region", {
    name: slotNames.wideLight,
    exact: true,
  });
  await upload(wide, "logo.svg", svg("#1f6f78", 400, 100));
  await expect(wide).toContainText("Your SVG, kept as a vector.");
  await expect(card.getByRole("button", { name: "Generate" })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(2);
});
