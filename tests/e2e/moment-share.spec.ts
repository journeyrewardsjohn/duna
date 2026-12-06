import { expect, test } from "@playwright/test";

/**
 * A shared moment's public page (`/s/<token>`, docs/product/moments.md), in
 * demo mode: a demo token stands for one of the demo player's moments. The
 * page is never indexed, carries complete link-preview tags, serves the card
 * in three sizes plus the animation (a GIF to send, a short video for the
 * link preview), and a revoked link shows nothing.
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
  // Both partners: the snapshot names the one who is public.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Mara Lewis / Theo Park won",
  );
  await expect(
    page.getByRole("link", { name: "See it on Duna" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", {
      name: /Mara Lewis \/ Theo Park won\. Sunset Open/,
    }),
  ).toBeVisible();
  // Nothing private: no money, no rating.
  await expect(page.locator("main")).not.toContainText(/\$|rating/i);
  // Duna signs the page, and the place is said in words beside the card.
  await expect(page.getByRole("link", { name: "Duna home" })).toBeVisible();
  await expect(page.locator("[data-moment-place]")).toContainText("1st");

  const html = await (await request.get(`/s/${GOLD}`)).text();
  expect(meta(html, "robots")[0]).toContain("noindex");
  expect(meta(html, "og:title")).toEqual(["Mara Lewis / Theo Park won"]);
  // `video.other` so Discord plays the video; the still stays the image.
  expect(meta(html, "og:type")).toEqual(["video.other"]);
  expect(meta(html, "og:site_name")).toEqual(["Duna"]);
  expect(meta(html, "og:url")[0]).toContain(`/s/${GOLD}`);
  expect(meta(html, "og:description")[0]).toContain("Sunset Open");
  expect(meta(html, "og:image")[0]).toContain(`/s/${GOLD}/card?f=link`);
  expect(meta(html, "og:image:width")[0]).toBe("1200");
  expect(meta(html, "og:image:height")[0]).toBe("630");
  expect(meta(html, "og:image:alt")[0]).toContain("1st place");
  expect(meta(html, "twitter:card")).toEqual(["summary_large_image"]);
  expect(meta(html, "twitter:image")[0]).toContain("/card?f=link");
  // The animated preview: a direct MP4, with its type and size declared.
  expect(meta(html, "og:video")).toHaveLength(1);
  expect(meta(html, "og:video")[0]).toMatch(
    new RegExp(`^https?://[^/]+/s/${GOLD}/video\\.mp4$`),
  );
  expect(meta(html, "og:video:secure_url")).toEqual(meta(html, "og:video"));
  expect(meta(html, "og:video:type")).toEqual(["video/mp4"]);
  expect(meta(html, "og:video:width")).toEqual(["1200"]);
  expect(meta(html, "og:video:height")).toEqual(["630"]);
  // Messages reads a page of under 1 MB and runs no script to find the tags.
  expect(Buffer.byteLength(html)).toBeLessThan(1_000_000);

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

test("a shared win has a short video a link preview can play", async ({
  request,
}) => {
  const whole = await request.get(`/s/${GOLD}/video.mp4`);
  expect(whole.status()).toBe(200);
  expect(whole.headers()["content-type"]).toBe("video/mp4");
  expect(whole.headers()["accept-ranges"]).toBe("bytes");
  expect(whole.headers()["x-robots-tag"]).toBe("noindex");
  const bytes = await whole.body();
  expect(Number(whole.headers()["content-length"])).toBe(bytes.byteLength);
  // Messages allows 10 MB for a page's icons, images and video together.
  expect(bytes.byteLength).toBeGreaterThan(10_000);
  expect(bytes.byteLength).toBeLessThan(1_500_000);
  // An MP4 whose index comes before its pictures (it starts playing as it
  // arrives): `ftyp`, then `moov` ahead of `mdat`.
  expect(bytes.subarray(4, 8).toString("latin1")).toBe("ftyp");
  const moov = bytes.indexOf("moov", 0, "latin1");
  expect(moov).toBeGreaterThan(0);
  expect(moov).toBeLessThan(bytes.indexOf("mdat", 0, "latin1"));

  // Apple's player asks for byte ranges.
  const first = await request.get(`/s/${GOLD}/video.mp4`, {
    headers: { Range: "bytes=0-1" },
  });
  expect(first.status()).toBe(206);
  expect(first.headers()["content-range"]).toBe(
    `bytes 0-1/${bytes.byteLength}`,
  );
  expect((await first.body()).byteLength).toBe(2);
  const tail = await request.get(`/s/${GOLD}/video.mp4`, {
    headers: { Range: "bytes=-100" },
  });
  expect(tail.status()).toBe(206);
  expect(Buffer.compare(await tail.body(), bytes.subarray(-100))).toBe(0);
  const beyond = await request.get(`/s/${GOLD}/video.mp4`, {
    headers: { Range: `bytes=${bytes.byteLength}-` },
  });
  expect(beyond.status()).toBe(416);
});

test("a shared loss is quiet: a card, no animation", async ({ request }) => {
  expect((await request.get(`/s/${LOST}/card?f=link`)).status()).toBe(200);
  expect((await request.get(`/s/${LOST}/card.gif`)).status()).toBe(404);
  expect((await request.get(`/s/${LOST}/video.mp4`)).status()).toBe(404);
  const html = await (await request.get(`/s/${LOST}`)).text();
  expect(meta(html, "og:type")).toEqual(["website"]);
  expect(meta(html, "og:video")).toEqual([]);
  expect(meta(html, "og:image")[0]).toContain(`/s/${LOST}/card?f=link`);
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
    expect(meta(html, "og:video")).toEqual([]);
  }
  expect((await request.get(`/s/${REVOKED}/card?f=link`)).status()).toBe(410);
  expect((await request.get(`/s/${REVOKED}/card.gif`)).status()).toBe(410);
  expect((await request.get(`/s/${REVOKED}/video.mp4`)).status()).toBe(410);
  expect(
    (await request.get("/s/demo-no-such-share-link-000/video.mp4")).status(),
  ).toBe(404);
});
