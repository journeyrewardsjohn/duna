import { expect, test } from "@playwright/test";
import { installAskDunaFixture } from "../ask-duna-fixture";

const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

test("HQ Today hands a task to Ask Duna and every change waits for a person", async ({
  page,
}, testInfo) => {
  const { writes } = await installAskDunaFixture(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(hqBaseUrl);
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
  const input = page.getByRole("textbox", {
    name: "What would you like Duna to do?",
  });
  expect(writes).toHaveLength(0);
  await input.fill("Prepare a draft clinic for next week.");
  await input.press("Enter");
  await expect(page).toHaveURL(`${hqBaseUrl}/`);
  const panel = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(panel).toBeVisible();
  const approve = panel.getByRole("button", { name: "Approve change" });
  await expect(approve).toBeVisible();
  expect(writes.filter((row) => row.path === "conversations")).toEqual([
    expect.objectContaining({
      body: expect.objectContaining({
        title: "Prepare a draft clinic for next week.",
        page: "/",
      }),
    }),
  ]);
  // Approving asks first (the interaction kit's confirmation tier); saying
  // "Not yet" changes nothing.
  await approve.click();
  const question = page.getByRole("alertdialog");
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Not yet" }).click();
  await expect(question).toBeHidden();
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
  await page.screenshot({
    path: testInfo.outputPath("hq-ask-duna-review.png"),
    style: "nextjs-portal { display: none; }",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("secondary navigation stays reachable from every width", async ({
  page,
}) => {
  // The IA has no "More tools": the new shell's sidebar reaches every area
  // (club settings are in the account menu); phones keep a More sheet.
  await page.goto(hqBaseUrl);
  const sidebar = page.getByRole("navigation", { name: "Duna HQ" });
  if (await sidebar.isVisible()) {
    await expect(
      sidebar.getByRole("link", { name: "Offerings", exact: true }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Reports", exact: true }),
    ).toBeVisible();
  } else {
    await page
      .getByRole("navigation", { name: "Quick navigation" })
      .getByRole("button", { name: "More" })
      .click();
    const more = page.getByRole("dialog", { name: "Duna HQ" });
    await expect(
      more.getByRole("link", { name: "Offerings", exact: true }),
    ).toBeVisible();
    await expect(
      more.getByRole("link", { name: "Reports", exact: true }),
    ).toBeVisible();
  }
});
