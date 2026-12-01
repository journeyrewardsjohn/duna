import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * The event-day desk with a sixteen-court day (H-LIVE), on the gallery's
 * fixture: the three columns of the approved board, a proposal the person
 * approves or leaves, a call that says who is called, and a role that can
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

test("a proposal is a card: approve asks and says who is told; not now puts it away", async ({
  page,
}) => {
  await open(page);
  const card = page.getByRole("region", { name: "Ask Duna proposes" });
  await expect(card).toContainText(
    "Send Men's Open · Quarter-final 3 (Tran / Fisher v Okafor / Bell) to Court 5.",
  );
  await card.getByRole("button", { name: "Approve" }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText("The players of 2 teams are told");
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Not now" }).click();
  await expect(card).toHaveCount(0);
  // Auto-assign is a setting, off by default, and turning it on asks.
  const auto = page.getByRole("switch", { name: "Auto-assign free courts" });
  await expect(auto).not.toBeChecked();
  await auto.click();
  await expect(
    page.getByRole("alertdialog").or(page.getByRole("dialog")),
  ).toContainText("without asking you first");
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
    panel.getByRole("button", { name: "Assign here" }),
  ).toBeVisible();

  await open(page, "?role=coach");
  await expect(
    page.getByRole("button", { name: /^Call next matches/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Ask Duna proposes" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Assign/ })).toHaveCount(0);
});
