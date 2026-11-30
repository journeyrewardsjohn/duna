import { expect, test, type Page } from "@playwright/test";

/**
 * Duna Admin on the new shell (H-LAST), as a Duna staff member in demo mode
 * (the test-only `duna-staff` persona, honoured only where every demo persona
 * is: packages/api/src/demo-persona.ts), and as people who are not staff.
 * Each page's main table shows rows; each page with an action still asks a
 * person to confirm it; nobody else gets the data, decided on the server.
 */

const hq =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

async function asStaff(page: Page) {
  await page
    .context()
    .addCookies([{ name: "duna-demo-persona", value: "duna-staff", url: hq }]);
}

/** Each moved page, the table it leads with and a value one of its rows shows. */
const tablePages = [
  ["/admin", "Connected organizations", "South Bay Volleyball Club"],
  [
    "/admin/organizations",
    "Connected organizations",
    "South Bay Volleyball Club",
  ],
  ["/admin/ratings", "Audit events", "rating.replay_verified"],
  ["/admin/payments", "Audit events", "payout.reconciled"],
  ["/admin/audit", "Audit events", "eligibility.overridden"],
  ["/admin/health", "Configuration health", "Payment webhooks"],
  ["/admin/trust", "Needs review", "Minor-safety report"],
] as const;

test.describe("Duna Admin (staff)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name === "tablet",
      "Desktop and phone cover the admin layouts.",
    );
  });

  for (const [path, table, value] of tablePages) {
    test(`${path} shows its table with rows`, async ({ page }) => {
      await asStaff(page);
      await page.goto(`${hq}${path}`);
      await expect(
        page.getByRole("navigation", { name: "Duna administration" }),
      ).toBeVisible();
      const rows = page.getByRole("table", { name: table }).locator("tbody tr");
      await expect(rows.first()).toBeVisible();
      await expect(
        page.getByRole("table", { name: table }).getByText(value).first(),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    });
  }

  test("trust: verifying a guardian asks first and needs a reason", async ({
    page,
  }) => {
    await asStaff(page);
    await page.goto(`${hq}/admin/trust`);
    const review = page.getByRole("article", {
      name: "Jordan Rivera and Ava Rivera",
    });
    const verify = review.getByRole("button", { name: "Verify relationship" });
    await expect(verify).toBeDisabled();
    await review
      .getByLabel("Review reason")
      .fill("Checked the birth certificate and the signed attestation.");
    await verify.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(
      "Verify Jordan Rivera as Ava Rivera's guardian?",
    );
    await dialog.getByRole("button", { name: "Verify relationship" }).click();
    await expect(page.getByText("Relationship verified")).toBeVisible();
    // No consent on record: verifying is not offered.
    const missing = page.getByRole("article", {
      name: "Sam Okafor and Theo Okafor",
    });
    await missing.getByLabel("Review reason").fill("No consent evidence yet.");
    await expect(
      missing.getByRole("button", { name: "Verify relationship" }),
    ).toBeDisabled();
  });

  test("message safety: a decision on a held message asks first", async ({
    page,
  }) => {
    await asStaff(page);
    await page.goto(`${hq}/admin/messaging-safety`);
    const held = page.getByRole("list", { name: "Held messages" });
    await expect(held.getByRole("listitem")).toHaveCount(1);
    await held.getByRole("button", { name: "Keep blocked" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Keep this message blocked?");
    await dialog.getByRole("button", { name: "Not yet" }).click();
    await expect(dialog).toBeHidden();
    await held.getByRole("button", { name: "Clear" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Deliver the message" })
      .click();
    await expect(page.getByText("Decision saved")).toBeVisible();
  });

  test("support: a reply is sent only after a confirmation", async ({
    page,
  }) => {
    await asStaff(page);
    await page.goto(`${hq}/admin/support`);
    const list = page.getByRole("navigation", {
      name: "Support conversations",
    });
    await expect(list.getByRole("link").first()).toBeVisible();
    await expect(
      page
        .getByRole("list", { name: "Messages" })
        .getByRole("listitem")
        .first(),
    ).toBeVisible();
    const send = page.getByRole("button", { name: "Send reply" });
    await expect(send).toBeDisabled();
    await page
      .getByLabel("Support reply")
      .fill("Thanks for asking. Your booking is confirmed for Saturday.");
    await send.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(/Send this reply to/);
    await dialog.getByRole("button", { name: "Send reply" }).click();
    await expect(page.getByText(/^Reply sent to/)).toBeVisible();
  });
});

test("search opens with Cmd K or Ctrl K in the admin frame and in the shell", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "One width is enough.");
  await asStaff(page);
  for (const [path, keys] of [
    ["/admin/audit", "Control+K"],
    ["/admin/audit", "Meta+K"],
    ["/", "Control+K"],
    ["/", "Meta+K"],
  ] as const) {
    await page.goto(`${hq}${path}`);
    const search = page.getByRole("dialog", { name: "Search Duna HQ" });
    // The shortcut is wired when the shell hydrates; a key pressed before
    // that is lost, so press until the dialog answers.
    await expect(async () => {
      await page.keyboard.press(keys);
      await expect(search, `${path} ${keys}`).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
  }
});

test.describe("Duna Admin refuses people who are not staff", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Access does not depend on the viewport.",
    );
  });

  const pages = [
    "/admin",
    "/admin/organizations",
    "/admin/trust",
    "/admin/messaging-safety",
    "/admin/support",
    "/admin/ratings",
    "/admin/payments",
    "/admin/audit",
    "/admin/health",
  ];

  for (const persona of [undefined, "club-owner"]) {
    test(`${persona ?? "the demo manager"} gets "You need access" and no data`, async ({
      page,
      request,
    }) => {
      for (const path of pages) {
        // The server's own answer carries none of the staff data.
        const response = await request.get(`${hq}${path}`, {
          headers: persona
            ? { cookie: `duna-demo-persona=${persona}` }
            : undefined,
        });
        expect(response.status(), path).toBeLessThan(400);
        const html = await response.text();
        expect(html, path).toContain(
          "Platform administration access required.",
        );
        for (const secret of [
          "Golden Hour Open",
          "Jordan Rivera",
          "Minor-safety report",
          "payout.reconciled",
          "Payment webhooks",
        ]) {
          expect(html, `${path} leaks ${secret}`).not.toContain(secret);
        }
      }
      if (persona) {
        await page
          .context()
          .addCookies([{ name: "duna-demo-persona", value: persona, url: hq }]);
      }
      await page.goto(`${hq}/admin/messaging-safety`);
      await expect(
        page.getByRole("heading", {
          name: "Platform administration access required.",
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("navigation", { name: "Duna administration" }),
      ).toHaveCount(0);
    });
  }
});
