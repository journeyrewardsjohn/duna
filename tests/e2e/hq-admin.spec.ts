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

test.describe("Duna Admin: stream services (staff)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name === "tablet",
      "Desktop and phone cover the admin layouts.",
    );
  });

  test("lists the accepted hosts, refuses a hostile link in the tester, and adds a host only after a confirmation", async ({
    page,
  }, testInfo) => {
    await asStaff(page);
    await page.goto(`${hq}/admin/stream-services`);
    await expect(
      page.getByRole("navigation", { name: "Duna administration" }),
    ).toBeVisible();

    // The list: service, host, how it plays, who added it, on or off.
    const table = page.getByRole("table", { name: "Stream services" });
    const row = (host: string) =>
      table.locator("tbody tr").filter({
        has: page.getByText(host, { exact: true }),
      });
    await expect(row("youtu.be")).toContainText("YouTube");
    await expect(row("youtu.be")).toContainText("Plays in the page");
    await expect(row("youtu.be")).toContainText("Duna's first list");
    await expect(row("youtu.be")).toContainText("On");
    await expect(row("*.cloudflarestream.com")).toContainText(
      "Cloudflare Stream",
    );
    await expect(row("tv.volleyballworld.com")).toContainText("Opens outside");
    await expect(row("www.avp.com")).toContainText("AVP");
    // No change without a reason.
    await expect(
      page.getByRole("button", { name: "Remove youtu.be" }),
    ).toBeDisabled();

    // The tester runs the same check a pasted link gets. The field answers
    // once the page has hydrated, so type until the verdict appears.
    const link = page.getByLabel("Stream link");
    const verdict = page.getByRole("status", { name: "Verdict" });
    await expect(async () => {
      await link.fill("");
      await link.fill("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ");
      await expect(verdict).toContainText("Refused", { timeout: 1500 });
    }).toPass({ timeout: 20_000 });
    await expect(verdict).toContainText(
      "Links from that site aren't accepted.",
    );
    await expect(verdict).toContainText("host-not-allowed");
    await link.fill("https://youtube.com@evil.example/watch?v=dQw4w9WgXcQ");
    await expect(verdict).toContainText("credentials");
    await link.fill("javascript:alert(1)//https://youtube.com/");
    await expect(verdict).toContainText("not-https");
    await link.fill("https://youtu.be/dQw4w9WgXcQ?t=5");
    await expect(verdict).toContainText("Accepted");
    await expect(verdict).toContainText("YouTube");
    await expect(verdict).toContainText(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );

    // Add a host: refused shapes are said in the form; a real one asks first.
    // A new host each run, so a retry never meets its own leftover.
    const host = `e2e-${testInfo.project.name}-${Date.now().toString(36)}.example.org`;
    const add = page.getByRole("button", { name: "Add host" });
    await expect(add).toBeDisabled();
    await expect(
      page.getByText(
        "Links from this host will be shown to players and to juniors' guardians.",
      ),
    ).toBeVisible();
    await page
      .getByLabel("Host", { exact: true })
      .fill("https://evil.example/x");
    await expect(page.getByText(/Enter the host only/)).toBeVisible();
    await page.getByLabel("Host", { exact: true }).fill(host);
    await page.getByLabel("Service name").fill("Example Streams");
    await page
      .getByLabel("Reason for adding")
      .fill("The league streams its finals on this service.");
    await add.click();
    // Each part of the page asks in its own dialog: find it by its question.
    const dialog = page.getByRole("alertdialog", {
      name: `Allow stream links from ${host}?`,
    });
    await expect(dialog).toContainText(
      "Links from this host will be shown to players and to juniors' guardians.",
    );
    await dialog.getByRole("button", { name: "Not yet" }).click();
    await expect(dialog).toBeHidden();
    await expect(row(host)).toHaveCount(0);
    await add.click();
    await dialog.getByRole("button", { name: "Allow this host" }).click();
    await expect(page.getByText(`${host} added`)).toBeVisible();
    await expect(row(host)).toContainText("Example Streams");
    await expect(row(host)).toContainText("Opens outside");
    // One question at a time: the next waits until this one has closed.
    await expect(dialog).toBeHidden();

    // Removing says what stops, and asks first.
    await page
      .getByLabel("Reason for a change")
      .fill("Added by the browser test; taking it off again.");
    await page.getByRole("button", { name: `Remove ${host}` }).click();
    const removal = page.getByRole("alertdialog", {
      name: `Remove ${host} from the list?`,
    });
    await expect(removal).toContainText(
      "existing streams from it stop showing",
    );
    await removal.getByRole("button", { name: "Remove this host" }).click();
    await expect(page.getByText(`${host} removed`)).toBeVisible();
    await expect(row(host)).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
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

test.describe("Feature flags (Super Admin)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name === "tablet",
      "Desktop and phone cover the admin layouts.",
    );
  });

  test("a flag is created only with a reason, after a question that names the audit log", async ({
    page,
  }) => {
    await asStaff(page);
    await page.goto(`${hq}/admin/flags`);
    await expect(
      page.getByRole("heading", { name: "Feature flags", level: 1 }),
    ).toBeVisible();
    // On the new shell, with the demo dataset's state said in words.
    await expect(page.locator(".adm")).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Demo data" })).toBeVisible();

    await page.getByRole("button", { name: "Create a flag" }).click();
    const dialog = page.getByRole("dialog").last();
    await dialog.getByLabel("Flag key").fill("website.workspace");
    await dialog.getByRole("button", { name: "Review" }).click();
    await expect(dialog).toContainText(
      "Give a reason of at least 10 characters.",
    );
    await dialog
      .getByLabel("Reason")
      .fill("Pausing the website workspace for a fix.");
    // It holds typed input now: Escape asks before it closes.
    await page.keyboard.press("Escape");
    await expect(dialog).toContainText("Close this?");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await dialog.getByRole("button", { name: "Review" }).click();
    const question = page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .last();
    await expect(question).toContainText("Create website.workspace, off?");
    await expect(question).toContainText("Everywhere");
    await expect(question).toContainText("go to the audit log");
    await question.getByRole("button", { name: "Go back" }).click();
    await expect(dialog.getByLabel("Reason")).toHaveValue(
      "Pausing the website workspace for a fix.",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  });
});

/** The tool consoles: each page's one title, then its data or the plain "didn't load". */
const consolePages = [
  ["/admin/people", "People"],
  ["/admin/sand-data", "Sand data"],
  ["/admin/pro-tour", "Pro tour"],
  ["/admin/player-intelligence", "Player profiles"],
  ["/admin/player-mapping", "Player mapping"],
  ["/admin/ratings-lab", "Ratings lab"],
  ["/admin/predictions", "Predictions"],
  ["/admin/video", "Video and Premium"],
  ["/admin/vision", "Vision models"],
  ["/admin/ask-duna", "Ask Duna"],
] as const;

test.describe("Duna Admin tool consoles (staff)", () => {
  for (const [path, title] of consolePages) {
    test(`${path} opens on the new Duna Admin and fits the screen`, async ({
      page,
    }) => {
      await asStaff(page);
      await page.goto(`${hq}${path}`);
      await expect(
        page.getByRole("navigation", { name: "Duna administration" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      // Not the old design: no old shell, no floating Ask Duna surface.
      await expect(page.locator(".hq-page, .ask-duna-floating")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    });
  }

  test("profile merge is now a section of player mapping", async ({ page }) => {
    await asStaff(page);
    await page.goto(`${hq}/admin/profile-merge`);
    await expect(page).toHaveURL(/\/admin\/player-mapping#profile-merge$/);
  });
});

/**
 * Video service (VAULT): paste to connect, in demo mode. Values are sealed
 * in memory and the connection test is the fake (no network). The token and
 * workspace id below are made up for this test.
 */
test.describe("Duna Admin: video service (staff)", () => {
  const fakeToken = "fake-token-NOT-REAL-e2e-0000000000-7c1d";
  const fakeWorkspace = "fake-workspace-NOT-REAL-e2e-42aa";

  test("a platform admin who is not a Super Admin sees connected or not, and nothing else", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "One width is enough.");
    await page
      .context()
      .addCookies([
        { name: "duna-demo-persona", value: "duna-admin", url: hq },
      ]);
    await page.goto(`${hq}/admin/video-service`);
    await expect(
      page.getByRole("heading", { name: "Video service", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByText(/^(Connected|Not connected)$/).first(),
    ).toBeVisible();
    await expect(
      page.getByText("A Duna super administrator manages this connection."),
    ).toBeVisible();
    for (const hidden of [
      "Source in use",
      "Token",
      "Workspace id",
      "Test connection",
      "Disconnect",
      "Ending in",
    ]) {
      await expect(page.getByText(hidden, { exact: true })).toHaveCount(0);
    }
    await expect(page.locator("input, textarea")).toHaveCount(0);
  });

  test("fits a phone", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "The phone layout only.");
    await asStaff(page);
    await page.goto(`${hq}/admin/video-service`);
    await expect(
      page.getByRole("heading", { name: "Video service", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Test connection" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  });

  test("saves pasted values after a confirmation, shows only their endings, tests and disconnects", async ({
    page,
  }, testInfo) => {
    // One connection for the whole server: one project changes it.
    test.skip(testInfo.project.name !== "desktop", "The connection is shared.");
    await asStaff(page);
    await page.goto(`${hq}/admin/video-service`);
    const facts = page.locator("dl[aria-label='Connection']");
    await expect(facts).toBeVisible();

    // A retry may find the last run's connection: start from none.
    const disconnectButton = page
      .getByRole("region", { name: "Disconnect" })
      .getByRole("button", { name: "Disconnect" });
    const disconnect = async () => {
      await page
        .getByLabel("Reason for disconnecting")
        .fill("Taking the browser test's connection off again.");
      await disconnectButton.click();
      const question = page.getByRole("alertdialog", {
        name: "Disconnect the video service?",
      });
      await expect(question).toContainText("deleted from Duna Database");
      return question;
    };
    if (await disconnectButton.isVisible()) {
      // The field answers once the page has hydrated.
      await expect(async () => {
        await (
          await disconnect()
        )
          .getByRole("button", { name: "Disconnect" })
          .click({ timeout: 4000 });
      }).toPass({ timeout: 30_000 });
      await expect(facts).toContainText("Not connected");
    }
    await expect(facts).toContainText("Not connected");
    await expect(facts).toContainText("Not saved here");
    await expect(
      page.getByRole("heading", { name: "Paste to connect" }),
    ).toBeVisible();

    // The fields are password fields and start empty.
    const token = page.getByLabel("Token", { exact: true });
    const workspace = page.getByLabel("Workspace id", { exact: true });
    await expect(token).toHaveAttribute("type", "password");
    await expect(workspace).toHaveAttribute("type", "password");
    await expect(token).toHaveValue("");
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();

    // Test before saving. The field answers once the page has hydrated.
    const result = page.getByRole("status", { name: "Connection test" });
    await expect(async () => {
      await token.fill(fakeToken);
      await workspace.fill(fakeWorkspace);
      await page.getByRole("button", { name: "Test connection" }).click();
      await expect(result).toContainText("Not refused", { timeout: 4000 });
    }).toPass({ timeout: 30_000 });
    await expect(result).toContainText("the values pasted here");
    await expect(result).toContainText(
      "The first real generation is the final proof.",
    );
    await expect(facts).toContainText("Not connected");

    // Save asks first, with the reason, and says which values change.
    await page
      .getByLabel("Reason for saving")
      .fill("Connecting the video service from the browser test.");
    await save.click();
    const question = page.getByRole("alertdialog", {
      name: "Connect the video service with these values?",
    });
    await expect(question).toContainText("Changes: token, workspace id.");
    await expect(question).not.toContainText(fakeToken);
    await question.getByRole("button", { name: "Not yet" }).click();
    await expect(question).toBeHidden();
    await expect(facts).toContainText("Not connected");
    // The pasted values are still there after backing out.
    await expect(token).toHaveValue(fakeToken);
    await save.click();
    await question.getByRole("button", { name: "Save and connect" }).click();
    await expect(page.getByText("Video service connected")).toBeVisible();

    // Connected, from here, with only the endings shown; the fields are empty.
    await expect(facts).toContainText("Connected");
    await expect(facts).toContainText("Saved here");
    await expect(facts).toContainText("Ending in 7c1d");
    await expect(facts).toContainText("Ending in 42aa");
    await expect(token).toHaveValue("");
    await expect(workspace).toHaveValue("");
    await expect(
      page.getByRole("heading", { name: "Replace the saved values" }),
    ).toBeVisible();
    // The save tried the saved values once.
    await expect(result).toContainText("the values saved here");
    await expect(facts).not.toContainText("Not checked yet");

    // Nothing the server sends holds a saved value, on the page or reloaded.
    const html = async () => (await page.content()).replaceAll("&amp;", "&");
    expect(await html()).not.toContain(fakeToken);
    expect(await html()).not.toContain(fakeWorkspace);
    await page.reload();
    await expect(facts).toContainText("Ending in 7c1d");
    expect(await html()).not.toContain(fakeToken);
    expect(await html()).not.toContain(fakeWorkspace);
    const served = await page.request.get(`${hq}/admin/video-service`);
    const body = await served.text();
    expect(body).not.toContain(fakeToken);
    expect(body).not.toContain(fakeWorkspace);
    expect(body).toContain("7c1d");
    await expect(token).toHaveValue("");

    // Test the saved values.
    await expect(async () => {
      await page.getByRole("button", { name: "Test connection" }).click();
      await expect(result).toContainText("the values saved here", {
        timeout: 4000,
      });
    }).toPass({ timeout: 30_000 });

    // Disconnect asks first and says what happens next.
    const asked = await disconnect();
    await expect(asked).toContainText("No server settings exist");
    await asked.getByRole("button", { name: "Not yet" }).click();
    await expect(asked).toBeHidden();
    await expect(facts).toContainText("Saved here");
    await disconnectButton.click();
    await asked.getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByText("Disconnected", { exact: true })).toBeVisible();
    await expect(facts).toContainText("Not connected");
    await expect(facts).toContainText("Not saved here");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  });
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
    "/admin/stream-services",
    "/admin/video-service",
    "/admin/flags",
    // The tool consoles (H-ADMIN).
    "/admin/people",
    "/admin/sand-data",
    "/admin/pro-tour",
    "/admin/player-intelligence",
    "/admin/player-mapping",
    "/admin/ratings-lab",
    "/admin/predictions",
    "/admin/video",
    "/admin/vision",
    "/admin/ask-duna",
    "/admin/organizations/10000000-0000-4000-8000-000000000001",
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
          "youtube-nocookie.com",
          "cloudflarestream.com",
          "Source in use",
          "Paste to connect",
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
