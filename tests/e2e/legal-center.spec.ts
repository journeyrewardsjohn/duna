import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * The legal center (/legal): every document in the index is on the hub,
 * each document renders at its own address with one h1 and working section
 * links, search finds a heading, nothing scrolls sideways at 375 px, and
 * print gives clean pages.
 */
interface IndexEntry {
  readonly slug: string;
  readonly title: string;
}

const index = JSON.parse(
  readFileSync(
    join(process.cwd(), "apps/web/content/legal/index.json"),
    "utf8",
  ),
) as { documents: IndexEntry[] };
const documents = index.documents;

async function expectNoHorizontalOverflow(page: Page) {
  const { clientWidth, scrollWidth } = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 2);
}

test.describe("Legal center", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Runs once; sets its own viewports",
    );
  });

  test("the hub lists every document in the index at its own address", async ({
    page,
  }) => {
    await page.goto("/legal");
    await expect(
      page.getByRole("heading", { level: 1, name: "Duna Legal Center" }),
    ).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    const main = page.getByRole("main");
    for (const entry of documents) {
      await expect(
        main.locator(`.lc-row a[href="/${entry.slug}"]`),
        entry.slug,
      ).toHaveText(entry.title);
    }
    await expect(main.getByText("legal@duna.coach")).toBeVisible();
    await expect(main.locator('a[href^="tel:"]')).toHaveCount(0);
    // Which terms apply to me?
    await main.getByText("I run a club").click();
    await expect(
      main.getByRole("link", { name: "Duna Pay Terms" }).first(),
    ).toBeVisible();
  });

  test("search finds a heading inside a document", async ({ page }) => {
    await page.goto("/legal");
    await page
      .getByRole("searchbox", { name: "Search terms and policies" })
      .fill("what we do not use");
    const result = page.locator(".lc-search__result", {
      hasText: "4. What we do not use",
    });
    await expect(result).toBeVisible();
    await expect(result).toContainText("Section of Cookie Policy");
    await result.click();
    await expect(page).toHaveURL(/\/cookies#4-what-we-do-not-use$/);

    await page.goto("/legal");
    await page
      .getByRole("searchbox", { name: "Search terms and policies" })
      .fill("zzqx nothing");
    await expect(
      page.getByText("Nothing matches “zzqx nothing”"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).last().click();
    await expect(
      page.getByRole("searchbox", { name: "Search terms and policies" }),
    ).toHaveValue("");
  });

  for (const entry of documents) {
    const path = `/${entry.slug}`;
    test(`${path} renders one h1, its date and working section links`, async ({
      page,
    }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.locator("h1")).toHaveText(entry.title);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        new RegExp(`${path}$`),
      );
      await expect(page.locator(".lc-meta")).toContainText("January 1, 2027");
      await expect(page.locator(".lc-tbc")).toHaveCount(0);
      const list = page
        .getByRole("navigation", { name: /^Sections of the / })
        .first();
      const links = list.getByRole("link");
      expect(await links.count()).toBeGreaterThan(0);
      const target = links.nth(Math.min(2, (await links.count()) - 1));
      const href = (await target.getAttribute("href")) ?? "";
      await target.click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await expect(page.locator(`[id="${href.slice(1)}"]`)).toBeInViewport();
    });
  }

  test("the addresses from before lead to the new ones", async ({ page }) => {
    for (const [from, to] of [
      ["/legal/terms", "/terms"],
      ["/legal/terms/draft", "/terms"],
      ["/legal/eula", "/eula"],
      ["/refunds", "/booking-and-refunds"],
    ] as const) {
      await page.goto(from);
      expect(new URL(page.url()).pathname, from).toBe(to);
    }
    await page.goto("/legal/no-such-document");
    await expect(
      page.getByText("We couldn’t find that document"),
    ).toBeVisible();
    await expect(
      page.getByRole("searchbox", { name: "Search terms and policies" }),
    ).toBeVisible();
  });

  test("every document has a Markdown companion", async ({ request }) => {
    for (const path of ["/legal", ...documents.map((d) => `/${d.slug}`)]) {
      const response = await request.get(`${path}.md`);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"]).toContain("text/markdown");
    }
    const terms = await (await request.get("/terms.md")).text();
    expect(terms).toContain("Duna, LLC, a North Carolina limited liability");
  });

  test("moving between documents keeps the root address", async ({ page }) => {
    await page.goto("/terms");
    await page.locator('.lc-pager a[data-direction="next"]').click();
    await expect(page).toHaveURL(/\/guardians-and-youth$/);
    await expect(page.locator("h1")).toHaveText("Guardian and Youth Terms");
  });

  test("sign-up links to the terms and the privacy policy", async ({
    page,
  }) => {
    await page.goto("/sign-up");
    const main = page.getByRole("main");
    await expect(
      main.getByRole("link", { name: "Terms of Service" }),
    ).toHaveAttribute("href", "/terms");
    await expect(
      main.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");
  });

  test("the footer has a Legal group", async ({ page }) => {
    await page.goto("/legal");
    const footer = page.locator("footer.site-footer");
    await expect(
      footer.getByRole("link", { name: "Legal center" }),
    ).toHaveAttribute("href", "/legal");
    await expect(
      footer.getByRole("link", { name: "Cookie Policy" }),
    ).toHaveAttribute("href", "/cookies");
  });

  test("skip link, keyboard and copy link", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/cookies");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    const copy = page.getByRole("button", {
      name: "Copy link to “4. What we do not use”",
    });
    await copy.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(/Link copied|Link is in the address bar/).first(),
    ).toBeVisible();
  });

  test("no horizontal scroll at 375 px, tables scroll inside themselves", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of [
      "/legal",
      "/duna-pay",
      "/subprocessors",
      "/terms",
      "/privacy",
    ]) {
      await page.goto(path);
      await expectNoHorizontalOverflow(page);
    }
    await page.goto("/duna-pay");
    const table = page.getByRole("region", { name: "Release by product type" });
    const widths = await table.evaluate((element) => ({
      client: element.clientWidth,
      scroll: element.scrollWidth,
    }));
    expect(widths.scroll).toBeGreaterThan(widths.client);
    // The phone section list is a disclosure.
    await page.getByText("On this page").last().click();
    await expect(
      page
        .getByRole("navigation", { name: "Sections of the Duna Pay Terms" })
        .last()
        .getByRole("link")
        .first(),
    ).toBeVisible();
  });

  test("dark theme and reduced motion", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/cookies");
    await expect(page.locator("#legal-scope")).toHaveAttribute(
      "data-theme",
      "dark",
    );
    await expectNoHorizontalOverflow(page);
  });

  test("print renders clean pages", async ({ page }) => {
    await page.goto("/duna-pay");
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".site-header")).toBeHidden();
    await expect(page.locator(".td-doc-toc")).toBeHidden();
    await expect(page.locator(".lc-print-address")).toBeVisible();
    const color = await page
      .locator(".td-doc-prose p")
      .first()
      .evaluate((element) => getComputedStyle(element).color);
    expect(color).toBe("rgb(0, 0, 0)");
    const pdf = await page.pdf({ format: "Letter" });
    expect(pdf.byteLength).toBeGreaterThan(10_000);
  });
});
