import { expect, test, type Page } from "@playwright/test";

/**
 * Website in HQ, in demo mode. The demo club answers from fixtures and keeps
 * nothing, so this covers what each person sees and can press: asking for a
 * change with files, reviewing one, the confirmation before it goes live, a
 * manager who can't publish, a coach without access, and the phone. The
 * engine itself is tested in packages/api (services/website-workspace).
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();
const READY = "New hero photo and a clearer Book button";

async function open(page: Page, persona?: string, path = "/website") {
  if (persona)
    await page
      .context()
      .addCookies([
        { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
      ]);
  await page.goto(hq(path));
}
const openReady = async (page: Page) => {
  await page.getByRole("link", { name: new RegExp(READY) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(READY);
};

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
});

test("ask for a change in words; the demo club takes no files", async ({
  page,
}) => {
  await open(page, "club-owner");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Website");
  await page
    .getByLabel("What should change on your website?")
    .fill("Use this photo at the top of the home page.");
  await page.locator('input[type="file"]').setInputFiles({
    name: "team.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  // The demo club says it keeps no files; the request itself still goes.
  await expect(
    page.getByRole("main").getByText(/The demo club can't take files/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Make a preview" }).click();
  await expect(page.getByText("Duna is working on it").first()).toBeVisible();
});

test("review a change, then put it live only after the confirmation", async ({
  page,
}) => {
  await open(page, "club-owner");
  await openReady(page);
  await expect(
    page.getByText("Use the sunset photo at the top."),
  ).toBeVisible();
  await expect(page.getByText("Duna's parts are untouched")).toBeVisible();
  await page.getByRole("button", { name: "Publish" }).click();
  const question = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(question).toContainText(`Publish “${READY}”?`);
  await expect(question).toContainText("you can undo it");
  await question.getByRole("button", { name: "Not yet" }).click();
  await expect(question).toBeHidden();
  await expect(page.getByText("Ready to review")).toBeVisible();
});

test("Duna's pages, approved websites and versions are on the page", async ({
  page,
}) => {
  await open(page, "club-owner");
  await expect(page.getByText("Run by Duna")).toHaveCount(2);
  await expect(page.getByText("southbayvolleyball.example.com")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Go back to this" }).first(),
  ).toBeVisible();
  await expect(page.getByText("$200 a month")).toBeVisible();
  // The template editor is gone.
  await expect(page.getByText(/template/i)).toHaveCount(0);
});

test("a manager asks but only an owner publishes; a coach has no access", async ({
  page,
}) => {
  await open(page); // The default demo actor is a manager.
  await expect(
    page.getByRole("button", { name: "Make a preview" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await openReady(page);
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(page.getByText(/owner/i).first()).toBeVisible();

  await open(page, "coach");
  await expect(
    page.getByRole("button", { name: "Make a preview" }),
  ).toHaveCount(0);
  await expect(page.getByText(/an owner of/)).toBeVisible();
});

for (const width of [390, 1440])
  test(`fits ${width} wide, light and dark`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await open(page, "club-owner");
      const shot = (name: string) =>
        page.screenshot({
          path: testInfo.outputPath(`${name}-${width}-${colorScheme}.png`),
          fullPage: width !== 390,
          animations: "disabled",
        });
      const overflow = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
      await expect(page.getByText("Changes", { exact: true })).toBeVisible();
      expect(await overflow()).toBeLessThanOrEqual(0);
      await shot("website");
      await openReady(page);
      expect(await overflow()).toBeLessThanOrEqual(0);
      await shot("change");
    }
  });
