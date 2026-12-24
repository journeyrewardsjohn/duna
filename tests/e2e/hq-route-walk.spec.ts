import { expect, test, type Page } from "@playwright/test";
import {
  hqLeaguesPath,
  hqRoutes,
  isHqDevOnlyRoute,
} from "../../packages/core/src/hq-routes";
import { knownIssues } from "./personas/support/known-issues";
import { formatIssues, QualityMonitor } from "./personas/support/quality";

/**
 * Walks HQ in demo mode (work package S2): every sidebar item, and every page
 * template in `@duna/core/hq-routes`, must answer with HTTP success, render
 * exactly one `main` landmark, show no error boundary and log no console
 * error. The old-to-new address table is docs/plan/s2-route-map.md.
 *
 * Pages that fail on `main` today are listed in `knownFailures` with the work
 * package that fixes them. They still run, as expected failures: when the fix
 * lands the test reports an unexpected pass, and the entry must be removed.
 */

const hqBaseUrl =
  process.env.PLAYWRIGHT_HQ_BASE_URL ??
  `http://127.0.0.1:${process.env.PLAYWRIGHT_HQ_PORT ?? "3001"}`;

/** The owner's navigation, in order (docs/design/tideline-4.1.1/ia-hq.md). */
const sidebar = [
  ["Today", "/"],
  ["Schedule", "/schedule"],
  ["Inbox", "/inbox"],
  ["People", "/people"],
  ["Team", "/team"],
  ["Training", "/training"],
  ["Events", "/events"],
  ["Recruiting", "/recruiting"],
  ["Offerings", "/offerings"],
  ["Money", "/money"],
  ["Club setup", "/setup"],
  ["Website", "/website"],
  ["Marketing", "/marketing"],
  ["Reports", "/reports"],
] as const;

// Fixed demo-adapter identifiers (not secrets; they exist in no connected
// environment).
const venue = "10000000-0000-4000-8000-000000000101";
const court = "10000000-0000-4000-8000-000000000103";
const clinic = "10000000-0000-4000-8000-000000000301";
const tournament = "10000000-0000-4000-8000-000000000303";
const member = "10000000-0000-4000-8000-000000000201";
const junior = "10000000-0000-4000-8000-000000000203";
const audience = "00000000-0000-4000-8000-000000000091";
// The demo audience on a payment fact (hidden from a coach).
const paymentAudience = "00000000-0000-4000-8000-000000000095";
const transaction = "00000000-0000-4000-8000-000000000093";
// Training demo fixtures (@duna/core/demo/training-programs, training-drills).
const practicePlan = "d0060000-0000-4000-8000-000000000300";
const practice = "d0060000-0000-4000-8000-000000000101";
const program = "d0060000-0000-4000-8000-000000000001";
const drill = "d0070000-0000-4000-8000-000000000001";
const missing = "00000000-0000-4000-8000-000000000001";
// Duna Pay demo fixtures (@duna/core/demo/pay) and the demo payout.
const sale = "d0020000-0000-4000-8000-000000000103";
const dispute = "d0020000-0000-4000-8000-000000000800";
const payout = "93000000-0000-4000-8000-000000000001";
// The demo coach Theo (@duna/core/demo) and the demo pay run awaiting
// approval (@duna/core/demo/team-pay).
const coach = "10000000-0000-4000-8000-000000000011";
const payRun = "d0040000-0000-4000-8000-000000000201";
// The demo club's live tournament (apps/hq/components/events/events-demo.ts).
const liveEvent = "7e000000-0000-4000-8000-000000000001";
// Its Open doubles division, and the demo club's player-hosted match.
const liveDivision = "7e000000-0000-4000-8000-000000000101";
const playerMatch = "7e000000-0000-4000-8000-000000000004";
// The demo club's weekly clinic (apps/hq/components/offerings/offerings-demo.ts).
const offering = "d0130000-0000-4000-8000-000000000102";

/** Concrete paths for every dynamic template (static ones walk as written). */
const recruitPath = "/recruiting/players/d0290000-0000-4000-8000-000000000101";
const dynamicPaths: Readonly<Record<string, readonly string[]>> = {
  [hqRoutes.ask]: ["/ask", "/ask/history"],
  // League seasons: the demo season (in memory, week 4 of 8).
  [hqRoutes.league]: ["/events/leagues/7f000000-0000-4000-8000-000000000001"],
  // Recruiting: a player on the demo college's screens.
  [hqRoutes.recruitingPlayer]: [recruitPath],
  // Marketing (H-MARKETING): a missing campaign, a campaign started from an
  // audience, the demo audiences (one on payment facts), a new promo code.
  [hqRoutes.marketingCampaign]: [`/marketing/campaigns/${missing}`],
  [hqRoutes.marketingCreate]: [
    "/marketing/create",
    `/marketing/create?audience=${audience}`,
  ],
  [hqRoutes.marketingAudience]: [
    `/marketing/audiences/${audience}`,
    `/marketing/audiences/${paymentAudience}`,
  ],
  [hqRoutes.marketingPromoCodeCreate]: [
    "/marketing/promo-codes/create",
    `/marketing/promo-codes/create?revise=${missing}`,
  ],
  // Settings (H-SETTINGS): back from the payment page, and a new version of
  // a waiver that isn't in the library.
  [hqRoutes.settingsPlan]: [
    "/settings/plan",
    "/settings/plan?billing=success",
    "/settings/plan?billing=cancelled",
  ],
  [hqRoutes.settingsWaiverNew]: [
    "/settings/waivers/new",
    "/settings/waivers/new?revise=00000000-0000-4000-8000-000000000000",
  ],
  // Reports (H-REPORTS): the rows behind each number, and an unknown report.
  [hqRoutes.reportsDetail]: [
    "/reports/activity",
    "/reports/filling",
    "/reports/new-people",
    "/reports/slipping",
    "/reports/earnings?period=last-month",
  ],
  // People (H-PEOPLE): Maya (adult, shares health) and Ava (a junior).
  [hqRoutes.member]: [`/people/${member}`, `/people/${junior}`],
  [hqRoutes.memberMemberships]: [`/people/${member}/memberships`],
  [hqRoutes.memberBookings]: [`/people/${member}/bookings`],
  [hqRoutes.memberPayments]: [`/people/${member}/payments`],
  [hqRoutes.memberFamily]: [
    `/people/${member}/family`,
    `/people/${junior}/family`,
  ],
  [hqRoutes.memberDocuments]: [`/people/${member}/documents`],
  [hqRoutes.memberNotes]: [`/people/${member}/notes`],
  [hqRoutes.memberClubProfile]: [
    `/people/${member}/club-profile`,
    `/people/${junior}/club-profile`,
  ],
  [hqRoutes.memberHealth]: [
    `/people/${member}/health`,
    `/people/${junior}/health`,
  ],
  [hqRoutes.teamMember]: [`/team/${coach}`],
  [hqRoutes.teamMemberAvailability]: [`/team/${coach}/availability`],
  [hqRoutes.teamMemberSessions]: [`/team/${coach}/sessions`],
  [hqRoutes.teamMemberPay]: [`/team/${coach}/pay`],
  [hqRoutes.teamMemberAccess]: [`/team/${coach}/access`],
  [hqRoutes.teamPayRun]: [`/team/pay/${payRun}`],
  [hqRoutes.trainingPracticePlan]: [`/training/practice-plans/${practicePlan}`],
  [hqRoutes.trainingPracticePlanPrint]: [
    `/training/practice-plans/${practicePlan}/print`,
  ],
  [hqRoutes.trainingPractice]: [`/training/practices/${practice}`],
  [hqRoutes.trainingProgram]: [`/training/programs/${program}`],
  [hqRoutes.trainingProgramCalendar]: [
    `/training/programs/${program}/calendar`,
  ],
  [hqRoutes.trainingProgramAthletes]: [
    `/training/programs/${program}/athletes`,
  ],
  // Tryouts and teams' demo sits on the same program.
  [hqRoutes.trainingProgramTryouts]: [`/training/programs/${program}/tryouts`],
  [hqRoutes.trainingProgramTeams]: [`/training/programs/${program}/teams`],
  [hqRoutes.trainingProgramPlans]: [`/training/programs/${program}/plans`],
  [hqRoutes.trainingProgramSettings]: [
    `/training/programs/${program}/settings`,
  ],
  // Club teams: the demo's first team.
  [hqRoutes.clubTeam]: ["/training/teams/d0280000-0000-4000-8000-000000000021"],
  [hqRoutes.trainingDrill]: [`/training/drills/${drill}`],
  [hqRoutes.trainingDrillEdit]: [`/training/drills/${drill}/edit`],
  [hqRoutes.trainingDrillPrint]: [`/training/drills/${drill}/print`],
  [hqRoutes.event]: [
    `/events/${clinic}`,
    `/events/${tournament}`,
    `/events/${liveEvent}`,
  ],
  [hqRoutes.eventEntries]: [
    `/events/${clinic}/entries`,
    `/events/${liveEvent}/entries`,
  ],
  [hqRoutes.eventDesk]: [`/events/${liveEvent}/desk`],
  [hqRoutes.eventSchedule]: [`/events/${liveEvent}/schedule`],
  [hqRoutes.eventBrackets]: [`/events/${liveEvent}/brackets`],
  [hqRoutes.eventMoney]: [`/events/${liveEvent}/money`],
  [hqRoutes.eventNotes]: [`/events/${clinic}/notes`],
  [hqRoutes.eventSettings]: [
    `/events/${clinic}/settings`,
    `/events/${liveEvent}/settings`,
  ],
  [hqRoutes.eventDivision]: [`/events/${liveEvent}/divisions/${liveDivision}`],
  [hqRoutes.eventCourtBooking]: [`/events/court-bookings/${missing}`],
  [hqRoutes.eventMatch]: [`/events/matches/${playerMatch}`],
  [hqRoutes.eventType]: [
    "/events/types/tournaments",
    "/events/types/clinics",
    "/events/types/open-play",
    "/events/types/pickup",
  ],
  [hqRoutes.offering]: [`/offerings/${offering}`],
  [hqRoutes.offeringSchedule]: [`/offerings/${offering}/schedule`],
  [hqRoutes.offeringPrice]: [`/offerings/${offering}/price`],
  [hqRoutes.offeringGroupSize]: [`/offerings/${offering}/group-size`],
  [hqRoutes.offeringPeople]: [`/offerings/${offering}/people`],
  [hqRoutes.offeringSettings]: [`/offerings/${offering}/settings`],
  [hqRoutes.offeringBuilder]: [`/offerings/${offering}/builder`],
  [hqRoutes.offeringDraftReady]: [`/offerings/${offering}/draft-ready`],
  [hqRoutes.offeringType]: [
    "/offerings/types/services",
    "/offerings/types/plans",
    "/offerings/types/goods",
  ],
  [hqRoutes.moneyTransaction]: [
    `/money/transactions/${transaction}`,
    `/money/transactions/${sale}`,
  ],
  [hqRoutes.moneyPayout]: [`/money/payouts/${payout}`],
  [hqRoutes.moneyDispute]: [`/money/disputes/${dispute}`],
  [hqRoutes.place]: [`/setup/places/${venue}`],
  [hqRoutes.placeLayout]: [`/setup/places/${venue}/layout`],
  [hqRoutes.placeDetails]: [`/setup/places/${venue}/details`],
  [hqRoutes.placeCourtCreate]: [`/setup/places/${venue}/courts/create`],
  [hqRoutes.placeCourt]: [`/setup/places/${venue}/courts/${court}`],
  // The on-site editor: any code opens the demo club's reviewed change.
  [hqRoutes.siteEditor]: ["/site-editor/k7m2q9x4t6b8n3w5p1ra"],
  [hqRoutes.adminOrganization]: [`/admin/organizations/${missing}`],
};

/**
 * Pages that fail one of the checks in demo mode on `main` before S2, each
 * with the package that fixes it. Keyed by the concrete path walked.
 */
// None today: message safety and Duna Support used to throw for anyone
// without the Super Admin role; they now show the access-denied state.
const knownFailures: Readonly<Record<string, string>> = {};

/** One or more concrete paths per page template, plus the league filter. */
function walkPaths(): string[] {
  const templates = [...new Set(Object.values(hqRoutes) as string[])].filter(
    (template) => !isHqDevOnlyRoute(template),
  );
  const paths = templates.flatMap((template) => {
    if (template in dynamicPaths) return [...dynamicPaths[template]!];
    if (template.includes("[")) throw new Error(`No walk path for ${template}`);
    return [template];
  });
  return [...new Set([...paths, hqLeaguesPath])];
}

async function expectHealthyPage(page: Page, path: string) {
  const monitor = new QualityMonitor([hqBaseUrl]);
  monitor.watch(page);
  const response = await page.goto(new URL(path, hqBaseUrl).toString(), {
    waitUntil: "domcontentloaded",
  });
  expect(response, `${path}: no response`).not.toBeNull();
  expect(response!.status(), `${path}: HTTP status`).toBeLessThan(400);
  await page.waitForLoadState("load");
  // Streamed sections (and their error or not-found states) arrive after the
  // load event; the negative checks below are only meaningful once they have.
  // Live-update streams keep a connection open, so idle is best effort.
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => undefined);
  await expect(
    page.getByText(
      /This page didn.t load|This page couldn.t load|Application error/,
    ),
    `${path}: error boundary`,
  ).toHaveCount(0);
  await expect(page.getByText("We can’t find that page")).toHaveCount(0);
  await expect(page.getByRole("main"), `${path}: main landmark`).toHaveCount(1);
  const unexpected = monitor
    .unexpected(knownIssues)
    .filter((issue) => issue.kind !== "duplicate-mutation");
  expect(unexpected, formatIssues(unexpected)).toEqual([]);
}

test.describe("HQ route walk (demo mode)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Route health does not depend on the viewport; one width is enough here.",
    );
  });

  test("the sidebar lists the owner's navigation in order", async ({
    page,
  }) => {
    await page.goto(hqBaseUrl);
    const links = page
      .getByRole("navigation", { name: "Duna HQ" })
      .locator("a[data-nav-id]");
    await expect(links).toHaveCount(sidebar.length);
    for (const [index, [label, path]] of sidebar.entries()) {
      // A count badge (Inbox's unread threads) names itself: "Inbox, 3 new".
      await expect(links.nth(index)).toHaveAccessibleName(
        new RegExp(`^${label}(?:, \\d+ new)?$`),
      );
      await expect(links.nth(index)).toHaveAttribute("href", path);
    }
    await expect(page.getByText("More tools", { exact: true })).toHaveCount(0);
  });

  for (const [index, [label, path]] of sidebar.entries()) {
    test(`sidebar: ${label} opens ${path}`, async ({ page }) => {
      await page.goto(hqBaseUrl);
      await page
        .getByRole("navigation", { name: "Duna HQ" })
        .locator("a[data-nav-id]")
        .nth(index)
        .click();
      await expect(page).toHaveURL(new URL(path, hqBaseUrl).toString());
      await expectHealthyPage(page, path);
    });
  }

  for (const path of walkPaths()) {
    test(`route ${path}`, async ({ page }) => {
      const owner = knownFailures[path];
      test.fail(Boolean(owner), owner);
      await expectHealthyPage(page, path);
    });
  }
});

/**
 * Duna Admin's pages on the new shell, walked as a Duna staff member (the
 * test-only `duna-staff` persona), so each renders its data, not only the
 * access-denied state the walk above sees (H-LAST).
 */
test.describe("HQ route walk as Duna staff (demo mode)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Route health does not depend on the viewport; one width is enough here.",
    );
  });

  for (const path of [
    "/admin",
    "/admin/organizations",
    "/admin/trust",
    "/admin/messaging-safety",
    "/admin/support",
    "/admin/ratings",
    "/admin/payments",
    "/admin/audit",
    "/admin/health",
    "/admin/recruiting",
    "/admin/stream-services",
    "/admin/video-service",
    "/admin/people",
    "/admin/sand-data",
    "/admin/pro-tour",
    "/admin/player-intelligence",
    "/admin/player-mapping",
    "/admin/ratings-lab",
    "/admin/predictions",
    "/admin/video",
    "/admin/vision",
  ]) {
    test(`staff route ${path}`, async ({ page }) => {
      await page
        .context()
        .addCookies([
          { name: "duna-demo-persona", value: "duna-staff", url: hqBaseUrl },
        ]);
      await expectHealthyPage(page, path);
      await expect(
        page.getByText("Platform administration access required."),
      ).toHaveCount(0);
      await expect(
        page.getByRole("navigation", { name: "Duna administration" }),
      ).toBeVisible();
    });
  }
});

/** Recruiting as a college account sees it (the demo college). */
test.describe("HQ route walk as a college (demo mode)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Route health does not depend on the viewport; one width is enough here.",
    );
  });

  for (const path of [
    "/recruiting",
    recruitPath,
    "/recruiting/trips",
    "/recruiting/rules",
    "/recruiting/account",
  ]) {
    test(`college route ${path}`, async ({ page }) => {
      await page
        .context()
        .addCookies([
          { name: "duna-demo-club", value: "college", url: hqBaseUrl },
        ]);
      await expectHealthyPage(page, path);
      await expect(
        page.getByRole("main").getByRole("link", {
          name: path === recruitPath ? "Players" : "Trips",
          exact: true,
        }),
      ).toBeVisible();
    });
  }

  test("a trip the rules allow comes before one they don't", async ({
    page,
  }) => {
    await page
      .context()
      .addCookies([
        { name: "duna-demo-club", value: "college", url: hqBaseUrl },
      ]);
    await page.goto(new URL("/recruiting/trips", hqBaseUrl).toString());
    const main = page.getByRole("main");
    await expect(main.getByText("Worth the trip")).toBeVisible();
    const words = (await main.innerText()).match(
      /You may watch|No watching then/g,
    );
    expect(words).toEqual([...words!].sort().reverse());
  });
});
