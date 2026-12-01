import { expect, test, type Page } from "@playwright/test";

/**
 * Reports on the new shell (H-REPORTS), in demo mode: the owner's questions
 * answered with charts and headlines, the period switch, the rows behind a
 * number, CSV downloads (a names file is confirmed first), a coach who sees
 * participation and attendance but no money, phone width, and that no
 * legacy stylesheet is loaded.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();

async function signIn(page: Page, persona: string) {
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

/** Any currency amount: "$1,240", "$12", "USD 40.00". */
const CURRENCY = /\$\s?\d|USD\s?\d|€\s?\d|£\s?\d/;

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
});

test("the owner's reports answer each question, with the rows behind a number", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/reports"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reports");
  for (const question of [
    "How busy were we?",
    "What is filling, and what is not",
    "Who is new?",
    "Who is slipping away?",
    "What did we earn, and from what?",
  ]) {
    await expect(
      page.getByRole("heading", { level: 2, name: question }),
    ).toBeVisible();
  }
  // Each chart has an accessible summary and its data as a table.
  await expect(
    page.getByRole("figure", { name: /Places booked each week/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("figure", { name: /How full each kind of session was/ }),
  ).toBeAttached();
  await expect(page.getByText("Noah Martinez")).toBeVisible();

  // The period switch keeps the period in the address.
  const periods = page.getByRole("navigation", { name: "Report period" });
  await periods.getByRole("link", { name: "Last 90 days" }).click();
  await expect(page).toHaveURL(/period=last-90-days/);
  await expect(
    periods.getByRole("link", { name: "Last 90 days" }),
  ).toHaveAttribute("aria-current", "page");

  // A number opens the rows behind it, for the same period.
  await page.getByRole("link", { name: /Places filled/ }).click();
  await expect(page).toHaveURL(/\/reports\/filling\?period=last-90-days/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What is filling",
  );
  await expect(page.getByRole("table")).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "Filled" }),
  ).toBeVisible();

  // A sessions file downloads straight away.
  const sessions = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect((await sessions).suggestedFilename()).toMatch(
    /^filling-last-90-days-.*\.csv$/,
  );
});

test("a file that names people is confirmed before it downloads", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await page.goto(hq("/reports/slipping?period=this-month"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Slipping away",
  );
  await page.getByRole("button", { name: "Download CSV" }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("Download 1 person?");
  await dialog.getByRole("button", { name: "Don't download" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Download CSV" }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download 1 person" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^slipping-this-month-.*\.csv$/);
  const path = await file.path();
  const { readFile } = await import("node:fs/promises");
  const csv = await readFile(path!, "utf8");
  expect(csv.split("\r\n")[0]).toBe(
    "Name,Last played,Days quiet,Sessions in the 12 weeks before",
  );
  expect(csv).toContain("Noah Martinez");
});

test("a coach sees participation and attendance, and no money anywhere", async ({
  page,
}) => {
  await signIn(page, "coach");
  for (const path of [
    "/reports",
    "/reports?period=last-90-days",
    "/reports/activity?period=last-90-days",
    "/reports/filling",
    "/reports/new-people",
    "/reports/slipping",
  ]) {
    await page.goto(hq(path));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(CURRENCY);
    await expect(page.locator("main")).not.toContainText("Collected");
  }
  // Ninety days, not the default month: on the first days of a month nothing
  // has been attended yet and the attendance line is rightly absent.
  await page.goto(hq("/reports?period=last-90-days"));
  await expect(
    page.getByRole("heading", { level: 2, name: "How busy were we?" }),
  ).toBeVisible();
  await expect(page.getByText(/Attendance recorded:/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "What did we earn, and from what?" }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Showing the people you coach.").first(),
  ).toBeVisible();
  // The earnings rows are refused, not empty.
  await page.goto(hq("/reports/earnings"));
  await expect(page.getByText(/You don't have access/)).toBeVisible();
  await expect(page.locator("main")).not.toContainText(CURRENCY);
  await expect(page.getByRole("button", { name: "Download CSV" })).toHaveCount(
    0,
  );
});

test("someone who is not club staff sees the access state, never a report", async ({
  page,
}) => {
  // The demo persona switch has no front desk; a parent is not staff.
  await signIn(page, "parent");
  const response = await page.goto(hq("/reports"));
  expect(response!.status()).toBeLessThan(500);
  await expect(page.locator("main")).not.toContainText(CURRENCY);
});

test("Reports fits a phone, light and dark, and loads no legacy stylesheet", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  const stylesheets: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "stylesheet")
      stylesheets.push(request.url());
  });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [
        "/reports?period=last-90-days",
        "/reports/activity?period=last-90-days",
        "/reports/earnings",
      ]) {
        await page.goto(hq(path));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${path} at ${width} (${scheme})`).toBeLessThanOrEqual(
          2,
        );
      }
    }
  }
  expect(
    stylesheets.filter((url) =>
      /globals|design-v3|work-focus|forms\.css|legacy/.test(url),
    ),
  ).toEqual([]);
});
