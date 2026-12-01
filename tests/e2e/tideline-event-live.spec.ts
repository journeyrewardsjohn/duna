import { expect, test, type Page } from "@playwright/test";
import { waitForHydration } from "./gallery-hydration";

/**
 * Scorekeepers, prize tables and prize awards (H-LIVE-2) in the states the
 * demo day does not have, on the gallery's fixtures: a projected pool, a
 * role that only reads, a junior division, an award changed after it was
 * paid, a scorekeeper gone quiet, a hidden one, a match locked to staff.
 * Like the other gallery specs it needs HQ running with TIDELINE_GALLERY=1.
 */
const base =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

test.skip(
  process.env.TIDELINE_GALLERY !== "1",
  "Needs HQ running with TIDELINE_GALLERY=1",
);

async function open(page: Page, show: string) {
  await page.goto(`${base}/tideline/event-live?show=${show}`);
  await waitForHydration(page);
}

const noOverflow = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);

test("a percentage pool says projected at N entries, as the server gave it", async ({
  page,
}) => {
  await open(page, "prizes");
  const projected = page.getByRole("region", {
    name: "A percentage pool, projected",
  });
  await expect(projected.locator("[data-prize-basis]")).toHaveText(
    "Projected at 12 entries",
  );
  await expect(projected).toContainText("60% of entry fees");
  await expect(projected.locator("[data-prize-total]")).toContainText(
    "$1,814.00",
  );
  await expect(projected.locator("[data-prize-total]")).toContainText(
    "Projected: it moves with entries",
  );
  const editing = page.getByRole("region", {
    name: "Setting prize money (owner or director)",
  });
  await expect(editing).toContainText("95% of 100%: 5% still to share out");
  const reading = page.getByRole("region", {
    name: "A role that reads the published table only",
  });
  await expect(reading.getByRole("radio")).toHaveCount(0);
  await expect(reading).toContainText("Your role sees the published table");
  const junior = page.getByRole("region", {
    name: "A prize division that became a junior division",
  });
  await expect(junior.getByRole("alert")).toContainText(
    "Prize money is for adult divisions only",
  );
  await expect(junior.getByRole("radio")).toHaveCount(0);
  await expect(
    page.getByRole("region", {
      name: "Settings that were not saved, and not loaded",
    }),
  ).toContainText("Reference:");
  await noOverflow(page);
});

test("awards: paid, owed, an edited split, and one that no longer stands", async ({
  page,
}) => {
  await open(page, "awards");
  const owner = page.getByRole("region", {
    name: "Prize awards after a second confirmation",
  });
  await expect(owner).toContainText("The club pays winners itself");
  await expect(owner.locator("[data-prize-fees]")).toContainText(
    "$1,440.00 counted",
  );
  await expect(owner).toContainText("The split was edited by the club.");
  await owner.getByText("1 earlier award no longer stands").click();
  await expect(owner).toContainText("was marked paid: settle it with the team");
  const coach = page.getByRole("region", {
    name: "The same event for a coach: no fee totals, no awards",
  });
  await expect(coach.locator("[data-prize-total]")).toContainText("$1,814.00");
  await expect(coach.locator("[data-prize-fees]")).toHaveCount(0);
  await expect(coach.getByRole("region", { name: "Prize awards" })).toHaveCount(
    0,
  );
  await expect(coach.getByRole("button")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Loading, and failed with a reference" }),
  ).toContainText("Reference:");
  await noOverflow(page);
});

test("scorekeepers: quiet, hidden, locked to staff, and a coach's view", async ({
  page,
}) => {
  await open(page, "scoring");
  const quiet = page.getByRole("region", {
    name: "A player keeping score, gone quiet",
  });
  await expect(quiet).toContainText("Greta Lang is keeping score");
  await expect(quiet).toContainText("quiet for more than 3 minutes");
  const hidden = page.getByRole("region", {
    name: "A scorekeeper hidden from event search",
  });
  await expect(hidden).toContainText(
    "A signed-in Duna member is keeping score",
  );
  await expect(hidden).toContainText("Officiating team: Mina Lee / Cora Stein");
  const locked = page.getByRole("region", {
    name: "Locked to staff, taken over, corrected after play",
  });
  await expect(locked).toContainText("Locked to staff");
  await expect(locked).toContainText("Corrected after play");
  await expect(
    locked.getByRole("button", { name: "Remove the staff lock" }),
  ).toBeVisible();
  const coach = page.getByRole("region", {
    name: "A coach: the line, no actions",
  });
  await expect(coach).toContainText("Greta Lang is keeping score");
  await expect(coach.getByRole("button")).toHaveCount(0);
  await noOverflow(page);
});
