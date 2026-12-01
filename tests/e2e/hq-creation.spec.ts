import { expect, test, type Page } from "@playwright/test";
import { installAskDunaFixture } from "../ask-duna-fixture";

const base =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

async function contained(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.route(
    /^https:\/\/(?:api|cdn)\.fontshare\.com\//,
    async (route) => {
      const headers = route.request().headers();
      delete headers["x-forwarded-for"];
      await route.continue({ headers });
    },
  );
});

// These are UI contract checks with a mocked assistant. They do not establish
// model capability, resource creation, provider transactions or production data.
test("describing an event hands it to Ask Duna and nothing is created until a person approves", async ({
  page,
}, info) => {
  const { writes, turns } = await installAskDunaFixture(page);
  await page.goto(`${base}/events/create`);
  await expect(
    page.getByRole("heading", { name: "Create event", level: 1 }),
  ).toBeVisible();
  const brief = page.getByRole("textbox", {
    name: "What would you like to create?",
  });
  const submit = page.getByRole("button", { name: "Continue with Duna" });
  await expect(submit).toBeDisabled();
  const example = page.getByRole("button", {
    name: "Plan a doubles tournament with two divisions and a waitlist.",
    exact: true,
  });
  await example.click();
  await expect(brief).toHaveValue(await example.innerText());
  await expect(brief).toBeFocused();
  expect(writes).toHaveLength(0);
  expect(turns).toHaveLength(0);
  const panel = page.getByRole("complementary", { name: "Ask Duna" });
  await expect(panel).toBeHidden();
  await contained(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await page.screenshot({
    path: info.outputPath("creation-ai-entry.png"),
    fullPage: true,
  });
  await submit.click();
  await expect(panel).toBeVisible();
  // Ask Duna proposes the draft; approving it asks first.
  const approve = panel.getByRole("button", { name: "Approve change" });
  await expect(approve).toBeVisible();
  await expect(page.getByText("Ask Duna is drafting it")).toBeVisible();
  expect(writes.filter((row) => row.path === "conversations")).toHaveLength(1);
  await expect.poll(() => turns.length).toBe(1);
  expect(JSON.stringify(turns[0])).toContain("two divisions and a waitlist");
  expect(JSON.stringify(turns[0])).toContain(
    "Don't publish, charge or message",
  );
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
  await expect(page).toHaveURL(`${base}/events/create`);
  await approve.click();
  const question = page.getByRole("alertdialog");
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Not yet" }).click();
  expect(writes.filter((row) => row.path.endsWith("/review"))).toHaveLength(0);
});

test("filling in an event yourself keeps keyboard focus and fits a dark screen", async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("duna-theme", "dark"));
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto(`${base}/events/create`);
  const manual = page.getByRole("button", { name: "Fill it in yourself" });
  await manual.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "What kind of event", level: 2 }),
  ).toBeFocused();
  await expect(
    page.getByRole("textbox", { name: "What would you like to create?" }),
  ).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await contained(page);
  const outside = await page
    .locator(".ev-studio input:not([type=hidden]), .ev-studio textarea")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const bounds = node.getBoundingClientRect();
          return (
            bounds.width > 0 &&
            bounds.height > 0 &&
            (bounds.left < -1 || bounds.right > window.innerWidth + 1)
          );
        })
        .map((node) => node.getAttribute("name") ?? node.tagName),
    );
  expect(outside).toEqual([]);
  await page.screenshot({
    path: info.outputPath("manual-form-dark.png"),
    fullPage: true,
  });
});

test("/setup/places/create offers describing it and the form by hand, with keyboard focus and dark containment", async ({
  page,
}, info) => {
  const path = "/setup/places/create";
  const heading = "Add venue";
  const builder = 'form[aria-label="New place"]';
  {
    await page.addInitScript(() => localStorage.setItem("duna-theme", "dark"));
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto(`${base}${path}`);
    await expect(
      page.getByRole("heading", { name: heading, level: 1, exact: true }),
    ).toBeVisible();
    // Describe it (to Ask Duna) and the form by hand are both on the page.
    await expect(
      page.getByRole("textbox", { name: "What would you like to create?" }),
    ).toBeVisible();
    await expect(page.locator(builder)).toBeVisible();
    // The keyboard reaches the form: the first choice takes focus.
    await page
      .locator(builder)
      .getByRole("radio", { name: /Public location/ })
      .focus();
    await expect(
      page.locator(builder).getByRole("radio", { name: /Public location/ }),
    ).toBeFocused();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await contained(page);
    const outside = await page
      .locator(
        `${builder} input:not([type=hidden]), ${builder} select, ${builder} textarea`,
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => {
            const bounds = node.getBoundingClientRect();
            return (
              bounds.width > 0 &&
              bounds.height > 0 &&
              (bounds.left < -1 || bounds.right > window.innerWidth + 1)
            );
          })
          .map((node) => node.getAttribute("name") ?? node.tagName),
      );
    expect(outside).toEqual([]);
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: info.outputPath("manual-form-dark.png"),
      fullPage: true,
    });
  }
});

test("an event starter from the public site skips the words box and fills the studio", async ({
  page,
}) => {
  await page.goto(
    `${base}/events/create?title=QA%20junior%20league&type=league`,
  );
  await expect(
    page.getByRole("heading", { name: "Create league", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "What would you like to create?" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Event name", { exact: true })).toHaveValue(
    "QA junior league",
  );
  await expect(
    page.getByRole("radio", { name: "League", exact: true }),
  ).toBeChecked();
});
