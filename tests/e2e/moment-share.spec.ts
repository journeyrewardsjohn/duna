import { expect, test } from "@playwright/test";

/**
 * A shared moment's public page (`/s/<token>`, docs/product/moments.md), in
 * demo mode: a demo token stands for one of the demo player's moments. The
 * page is never indexed, carries complete link-preview tags, serves the card
 * in three sizes plus the animation, and a revoked link shows nothing.
 */
const GOLD = "demo-division_won_d0260000_0000_4000_8000_000000000010-00";
const LOST = "demo-match_lost_d0260000_0000_4000_8000_000000000002-00";
const REVOKED = "demo-revoked-share-link-00";

const meta = (html: string, key: string) =>
  [
    ...html.matchAll(
      new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`, "g"),
    ),
  ].map((match) => match[1]!);

test("a shared win has its card, its facts and complete preview tags", async ({
  page,
  request,
}) => {
  const response = await page.goto(`/s/${GOLD}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Mara Lewis won",
  );
  await expect(
    page.getByRole("link", { name: "See it on Duna" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: /Mara Lewis won\. Sunset Open/ }),
  ).toBeVisible();
  // Nothing private: no money, no rating.
  await expect(page.locator("main")).not.toContainText(/\$|rating/i);
  // Duna signs the page, and the place is said in words beside the card.
  await expect(page.getByRole("link", { name: "Duna home" })).toBeVisible();
  await expect(page.locator("[data-moment-place]")).toContainText("1st");

  const html = await (await request.get(`/s/${GOLD}`)).text();
  expect(meta(html, "robots")[0]).toContain("noindex");
  expect(meta(html, "og:title")).toEqual(["Mara Lewis won"]);
  expect(meta(html, "og:type")).toEqual(["website"]);
  expect(meta(html, "og:site_name")).toEqual(["Duna"]);
  expect(meta(html, "og:url")[0]).toContain(`/s/${GOLD}`);
  expect(meta(html, "og:description")[0]).toContain("Sunset Open");
  expect(meta(html, "og:image")[0]).toContain(`/s/${GOLD}/card?f=link`);
  expect(meta(html, "og:image:width")[0]).toBe("1200");
  expect(meta(html, "og:image:height")[0]).toBe("630");
  expect(meta(html, "og:image:alt")[0]).toContain("1st place");
  expect(meta(html, "twitter:card")).toEqual(["summary_large_image"]);
  expect(meta(html, "twitter:image")[0]).toContain("/card?f=link");

  for (const [format, type] of [
    ["link", "image/png"],
    ["square", "image/png"],
    ["story", "image/png"],
  ] as const) {
    const image = await request.get(`/s/${GOLD}/card?f=${format}`);
    expect(image.status(), format).toBe(200);
    expect(image.headers()["content-type"]).toBe(type);
    expect(image.headers()["x-robots-tag"]).toBe("noindex");
  }
  // WhatsApp shows a link's image only under 600 KB.
  const link = await request.get(`/s/${GOLD}/card?f=link`);
  expect((await link.body()).byteLength).toBeLessThan(600_000);
  const animation = await request.get(`/s/${GOLD}/card.gif`);
  expect(animation.status()).toBe(200);
  expect(animation.headers()["content-type"]).toBe("image/gif");
  // Small enough to send in a message.
  expect((await animation.body()).byteLength).toBeLessThan(1_500_000);
});

test("a shared loss is quiet: a card, no animation", async ({ request }) => {
  expect((await request.get(`/s/${LOST}/card?f=link`)).status()).toBe(200);
  expect((await request.get(`/s/${LOST}/card.gif`)).status()).toBe(404);
});

test("a revoked or unknown link shows nothing of the moment", async ({
  page,
  request,
}) => {
  for (const token of [REVOKED, "demo-no-such-share-link-000"]) {
    await page.goto(`/s/${token}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "This link is no longer shared.",
    );
    await expect(page.locator("main")).not.toContainText("Mara");
    const html = await (await request.get(`/s/${token}`)).text();
    expect(meta(html, "robots")[0]).toContain("noindex");
    // Only the site's own card is left, never the moment's.
    expect(meta(html, "og:image").join(" ")).not.toContain("/card");
  }
  expect((await request.get(`/s/${REVOKED}/card?f=link`)).status()).toBe(410);
  expect((await request.get(`/s/${REVOKED}/card.gif`)).status()).toBe(410);
});
