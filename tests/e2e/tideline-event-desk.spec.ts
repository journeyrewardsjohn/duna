import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * The event-day desk with a sixteen-court day (H-LIVE), on the gallery's
 * fixture: the three columns of the approved board, the court Duna suggests
 * for a waiting match, a call that says who is called, and a role that can
 * change nothing. Like the other gallery specs it needs HQ running with
 * TIDELINE_GALLERY=1.
 */
const base =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

test.skip(
  process.env.TIDELINE_GALLERY !== "1",
  "Needs HQ running with TIDELINE_GALLERY=1",
);

async function open(page: Page, query = "") {
  await page.goto(`${base}/tideline/event-desk${query}`);
  await waitForHydration(page);
}

test("sixteen courts in the board's states, with nothing overflowing", async ({
  page,
}) => {
  await open(page);
  const courts = page.getByRole("region", { name: /^Courts/ });
  await expect(courts.getByRole("button")).toHaveCount(16);
  await expect(courts).toContainText("7 live, 2 up next, 6 open, 1 delayed");
  await expect(courts.getByRole("button", { name: /Court 8/ })).toContainText(
    "Delayed 20 min",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  // No money anywhere on the desk.
  await expect(page.locator("main")).not.toContainText(/\$\d/);
});

test("a waiting match carries the court Duna suggests: sending asks and says who is told", async ({
  page,
}) => {
  await open(page);
  const queue = page.getByRole("region", { name: "Waiting for a court" });
  const row = queue
    .getByRole("listitem")
    .filter({ hasText: "Quarter-final 3" });
  await expect(row).toContainText("Tran / Fisher v Okafor / Bell");
  await row.getByRole("button", { name: "Send to Court 5" }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("Both teams are told");
  await dialog.getByRole("button", { name: "Not yet" }).click();
  await expect(dialog).toHaveCount(0);
  // Auto-assign is a setting, off by default, and turning it on asks.
  await page.getByRole("button", { name: "More for the desk" }).click();
  await page.getByRole("menuitem", { name: "Desk settings" }).click();
  const auto = page.getByRole("switch", { name: "Auto-assign free courts" });
  await expect(auto).not.toBeChecked();
  await auto.click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "without asking you first",
  );
});

test("calling the next matches names every team that is called", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Call next matches (1)" }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("Vega / Long, Ito / Marsh");
  await expect(dialog).toContainText("Go to Court 11 now");
  await expect(dialog).toContainText("verified guardian of each junior");
});

test("an open court offers the waiting match; a role without rights gets no controls", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("region", { name: /^Courts/ })
    .getByRole("button", { name: /Court 5/ })
    .click();
  const panel = page.getByRole("region", { name: "Court 5" });
  await expect(panel).toContainText("No match on this court yet.");
  await expect(
    panel.getByRole("button", { name: "Send here" }).first(),
  ).toBeVisible();

  await open(page, "?role=coach");
  await expect(
    page.getByRole("button", { name: /^Call next matches/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Send/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "More for the desk" }),
  ).toHaveCount(0);
});
