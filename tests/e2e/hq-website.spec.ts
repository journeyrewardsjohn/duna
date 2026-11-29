import { expect, test, type Page } from "@playwright/test";

/**
 * Website on the new shell (H-WEBSITE), in demo mode: the demo club's site
 * lives in a cookie (apps/hq/components/website/website-demo.ts), so edits,
 * Duna's proposals, Publish, Undo and Discard run end to end. Covers: a
 * section edited directly, shown before / after, published only after the
 * confirmation that restates it; a proposal from Ask Duna that never
 * publishes and can be undone; discarding; a manager who edits but cannot
 * publish; a coach without access; and the phone width as two steps with a
 * way back. Screenshots at 390 and 1440, light and dark.
 */
const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;
const hq = (path: string) => new URL(path, hqBaseUrl).toString();
const shots = process.env.H_WEBSITE_SHOTS;

async function signIn(page: Page, persona?: string) {
  if (!persona) return;
  await page
    .context()
    .addCookies([
      { name: "duna-demo-persona", value: persona, url: hqBaseUrl },
    ]);
}

const preview = (page: Page) =>
  page.frameLocator('iframe[title^="Preview"]').getByRole("heading", {
    level: 1,
  });

async function open(page: Page) {
  await page.goto(hq("/website"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Website");
  await expect(preview(page)).toBeVisible();
}

async function shot(
  page: Page,
  name: string,
  testInfo: { outputPath: (n: string) => string },
) {
  const phone = (page.viewportSize()?.width ?? 1440) < 600;
  // Let the step's Cross and any smooth scroll settle first.
  await page.waitForTimeout(700);
  await page.screenshot({
    path: shots ? `${shots}/${name}.png` : testInfo.outputPath(`${name}.png`),
    fullPage: !phone,
    animations: "disabled",
    style: "nextjs-portal { display: none; }",
  });
}

test.beforeEach(async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "The spec sets its own widths.",
  );
});

test("edit a section, see before and after, and publish only after the confirmation", async ({
  page,
}, testInfo) => {
  await signIn(page, "club-owner");
  await open(page);
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();

  await page
    .getByRole("button", { name: /^Headline and introduction/ })
    .click();
  const headline = page.getByRole("textbox", { name: "Headline" });
  await headline.fill("Winter leagues start 6 January");
  // The preview follows the typing before anything is saved.
  await expect(preview(page)).toHaveText("Winter leagues start 6 January");
  await expect(
    page.getByText("Showing your edit. It isn't saved yet."),
  ).toBeVisible();
  const save = page.getByRole("button", { name: "Save change" });
  await save.dblclick();
  await expect(
    page.getByText("1 unpublished change", { exact: true }),
  ).toBeVisible();
  // A double press saved once.
  await expect(
    page.locator(".ws-change", { hasText: "Edited headline" }),
  ).toHaveCount(1);
  await expect(
    page.locator(".ws-change", { hasText: "Edited headline" }),
  ).toContainText("Not published");

  // Before is what visitors see now; After has the change.
  await page.getByRole("radio", { name: "Before" }).click();
  await expect(preview(page)).toHaveText(/^Welcome to /);
  await page.getByRole("radio", { name: "After" }).click();
  await expect(preview(page)).toHaveText("Winter leagues start 6 January");
  await shot(page, "website-1440-light-unpublished", testInfo);

  // Publish restates what changes; "Not yet" publishes nothing.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Publish these changes to your website?");
  await expect(dialog).toContainText("Headline");
  await expect(dialog).toContainText("Winter leagues start 6 January");
  await shot(page, "website-1440-light-publish-confirm", testInfo);
  await dialog.getByRole("button", { name: "Not yet" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("1 unpublished change", { exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await dialog.getByRole("button", { name: "Publish to website" }).click();
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();
  await expect(
    page.locator(".ws-change", { hasText: "Edited headline" }),
  ).toContainText("Live");
  await expect(preview(page)).toHaveText("Winter leagues start 6 January");
});

test("Ask Duna proposes a change, shows it before and after, and never publishes it", async ({
  page,
}) => {
  await signIn(page, "club-owner");
  await open(page);
  await page
    .getByLabel("Ask Duna to change something")
    .fill("Change the headline to: Winter leagues start 6 January");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Ask Duna", exact: true })
    .click();
  const proposal = page.locator(".td-proposal, section", {
    hasText: "Nothing is published until someone presses Publish.",
  });
  await expect(proposal.first()).toContainText(
    "Winter leagues start 6 January",
  );
  await expect(proposal.first()).toContainText(/Welcome to /);
  await expect(
    page.getByText("1 unpublished change", { exact: true }),
  ).toBeVisible();
  // Still not live: the Before side is unchanged.
  await page.getByRole("radio", { name: "Before" }).click();
  await expect(preview(page)).toHaveText(/^Welcome to /);
  await page.reload();
  await expect(
    page.getByText("1 unpublished change", { exact: true }),
  ).toBeVisible();

  // Undo asks first, then the site is back to what is live.
  await page.getByRole("button", { name: "Undo this change" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Undo this change?");
  await dialog.getByRole("button", { name: "Undo change" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();
  await expect(preview(page)).toHaveText(/^Welcome to /);

  // A request the demo can't read is answered, never guessed at.
  await page.getByLabel("Ask Duna to change something").fill("Make it pop");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Ask Duna", exact: true })
    .click();
  await expect(
    page.getByText(/The demo club understands requests like/),
  ).toBeVisible();
});

test("discard puts the site back to what is live", async ({ page }) => {
  await signIn(page, "club-owner");
  await open(page);
  await page.getByRole("button", { name: /^About the club/ }).click();
  await page.getByRole("textbox", { name: "Text" }).fill("We play all year.");
  await page.getByRole("button", { name: "Save change" }).click();
  await expect(
    page.getByText("1 unpublished change", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Discard changes" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Discard 1 unpublished change?");
  await dialog.getByRole("button", { name: "Discard change" }).click();
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();
  await expect(
    page.locator(".ws-change", { hasText: "We play all year" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".ws-change").filter({ hasText: "Discarded" }),
  ).toHaveCount(1);
});

test("a manager edits but only an owner publishes; a coach has no access", async ({
  page,
}) => {
  // The default demo actor is a manager.
  await open(page);
  await page
    .getByRole("button", { name: /^Headline and introduction/ })
    .click();
  await page.getByRole("textbox", { name: "Button" }).fill("Book a court");
  await page.getByRole("button", { name: "Save change" }).click();
  await expect(
    page.getByText("1 unpublished change", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText(
      "Only a club owner can publish. Your changes are saved for them.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Make live again" }),
  ).toHaveCount(0);

  await signIn(page, "coach");
  await page.goto(hq("/website"));
  await expect(
    page.getByText("You don't have access to Website"),
  ).toBeVisible();
  await expect(page.locator('iframe[title^="Preview"]')).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`phone width: sections and preview are two steps with a way back (${scheme})`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, "club-owner");
    await page.goto(hq("/website"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Website");
    await expect(page.locator('iframe[title^="Preview"]')).toBeHidden();
    await shot(page, `website-390-${scheme}-sections`, testInfo);
    await page.getByRole("button", { name: "Preview the site" }).click();
    await expect(preview(page)).toBeVisible();
    await expect(page.getByRole("radio", { name: "Phone" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await shot(page, `website-390-${scheme}-preview`, testInfo);
    await page.getByRole("button", { name: "Back to sections" }).click();
    await expect(
      page.getByRole("button", { name: /^About the club/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    if (scheme === "dark") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(hq("/website"));
      await expect(preview(page)).toBeVisible();
      await shot(page, "website-1440-dark", testInfo);
    }
  });
}
