/**
 * League seasons against every real migration in in-memory Postgres: one
 * season through its whole lifecycle (paid sign-up in a demo club, schedule,
 * player and operator results, a rainout, playoffs, champions), a cancelled
 * season refunded through the refund path, and the demo seeder's states.
 */
import * as schema from "@duna/db/schema";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import type { ApiActor } from "../../context";
import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import { clearDemoWorkspaceCache } from "../../demo-workspaces";
import {
  createSeason,
  enterLeagueResult,
  joinSeason,
  playerLeagueResult,
  publicSeason,
  rainOutWeek,
  seasonDetail,
  seedDemoLeagueSeasons,
  transitionSeason,
  updateSeason,
  type LeagueContext,
} from "./index";

void drizzle;
void schema;
const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, owner, players } = academy;
const extra = Array.from(
  { length: 8 },
  (_, index) => `31000000-0000-4000-8000-00000000000${index + 1}`,
);
const fetchSpy = vi.fn<typeof fetch>();

const ownerActor: ApiActor = {
  ...testActor(owner, org),
  roles: ["owner"],
  scopes: ["*"],
};
let clock = new Date("2027-01-04T20:00:00.000Z");
let step = 0;
const hq = (): LeagueContext => {
  step += 1;
  return {
    actor: ownerActor,
    organizationId: org,
    requestId: `test:${step}`,
    now: clock,
  };
};
const urls = {
  successUrl: "https://duna.coach/ok",
  cancelUrl: "https://duna.coach/cancel",
};

const baseSeason = {
  format: "fixed-teams" as const,
  teamSize: 2,
  weeks: 3,
  // Tuesday 5 January 2027.
  startsOn: "2027-01-05",
  timezone: "America/Los_Angeles",
  nights: [{ weekday: 2, startsAt: "18:00", endsAt: "21:00" }],
  courts: [{ label: "Court 1" }, { label: "Court 2" }],
  matchMinutes: 45,
  roundsPerWeek: 1,
  matchFormat: { sets: 1 as const, pointsTo: 21 },
  priceMinor: 8_000,
  currency: "USD",
  priceBasis: "team" as const,
  rosterMin: 2,
  rosterMax: 3,
  subsAllowed: true,
  subApprovalRequired: true,
  tiebreakers: [],
  playoff: { teams: 2, thirdPlace: false },
  divisions: [{ name: "Coed", maxTeams: 4 }],
};

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  await seedAcademy(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, email, demo_organization_id)
    VALUES ${extra.map((id, index) => `('${id}', 'Sample ${index + 1}', 'sample-${index + 1}', 'sample-${index + 1}@demo.duna.invalid', '${org}')`).join(", ")};
    UPDATE organizations SET demo_kind = 'instance', demo_owner_person_id = '${owner}' WHERE id = '${org}';
  `);
  clearDemoWorkspaceCache();
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
  clock = new Date("2027-01-04T20:00:00.000Z");
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await pg.close();
});

describe("a league season, start to finish", () => {
  it("runs registration, weekly play, a rainout, playoffs and champions", async () => {
    const created = await createSeason(hq(), {
      ...baseSeason,
      name: "Tuesday Coed",
    });
    const divisionId = created.divisionIds[0]!;
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "open-registration",
    });

    // Four captains enter paid teams; a demo club's checkout is simulated.
    const teamIds: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const joined = await joinSeason({
        actor: testActor(players[index * 2]!),
        seasonId: created.id,
        divisionId,
        mode: "team",
        teamName: `Team ${index + 1}`,
        ...urls,
        idempotencyKey: `join-${index}-key`,
        requestId: `join-${index}`,
        now: clock,
      });
      expect(joined.status).toBe("confirmed");
      expect(joined.checkout?.demoPaymentSimulated).toBe(true);
      teamIds.push(joined.teamId!);
      const mate = await joinSeason({
        actor: testActor(players[index * 2 + 1]!),
        seasonId: created.id,
        divisionId,
        mode: "join-team",
        joinCode: joined.joinCode!,
        ...urls,
        idempotencyKey: `mate-${index}-key`,
        requestId: `mate-${index}`,
        now: clock,
      });
      // Priced per team: the teammate owes nothing.
      expect(mate).toMatchObject({ status: "confirmed", checkout: null });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    const paidOrders = await pg.query<{ count: string }>(
      `SELECT count(*) FROM orders WHERE organization_id = '${org}' AND status = 'paid'`,
    );
    expect(Number(paidOrders.rows[0]!.count)).toBe(4);

    // The guard names what is missing.
    await expect(
      transitionSeason(hq(), {
        seasonId: created.id,
        action: "publish-schedule",
      }),
    ).rejects.toThrow(/Close registration/);
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "close-registration",
    });
    const published = await transitionSeason(hq(), {
      seasonId: created.id,
      action: "publish-schedule",
    });
    // A demo club notifies no one.
    expect(published.notified).toBe(0);
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "start-season",
    });

    let season = await seasonDetail(hq(), created.id);
    expect(season.status).toBe("in-season");
    expect(season.currentWeek).toBe(1);
    expect(
      season.schedule.filter((week) => week.phase === "regular"),
    ).toHaveLength(3);
    const week1 = season.schedule[0]!;
    expect(week1.fixtures).toHaveLength(2);
    // 18:00 in Los Angeles on Tuesday 5 January is 02:00 UTC on the 6th.
    expect(week1.fixtures.map((fixture) => fixture.startsAt)).toContain(
      "2027-01-06T02:00:00.000Z",
    );

    // Week 1: one result reported and confirmed by the players, one disputed
    // and settled by the club.
    const [first, second] = week1.fixtures;
    const captainOf = (teamId: string) => players[teamIds.indexOf(teamId) * 2]!;
    await playerLeagueResult({
      actor: testActor(captainOf(first!.teamAId!)),
      fixtureId: first!.id,
      command: { kind: "report", sets: [{ a: 21, b: 15 }] },
      requestId: "r1",
      now: clock,
    });
    await expect(
      playerLeagueResult({
        actor: testActor(captainOf(first!.teamAId!)),
        fixtureId: first!.id,
        command: { kind: "confirm" },
        requestId: "r2",
        now: clock,
      }),
    ).rejects.toThrow(/other team/);
    const confirmed = await playerLeagueResult({
      actor: testActor(players[teamIds.indexOf(first!.teamBId!) * 2 + 1]!),
      fixtureId: first!.id,
      command: { kind: "confirm" },
      requestId: "r3",
      now: clock,
    });
    expect(confirmed).toMatchObject({
      status: "final",
      winnerTeamId: first!.teamAId,
    });

    await playerLeagueResult({
      actor: testActor(captainOf(second!.teamBId!)),
      fixtureId: second!.id,
      // Entered from the reporter's side: team B won 21-19.
      command: { kind: "report", sets: [{ a: 21, b: 19 }] },
      requestId: "r4",
      now: clock,
    });
    await playerLeagueResult({
      actor: testActor(captainOf(second!.teamAId!)),
      fixtureId: second!.id,
      command: { kind: "dispute", reason: "We won the last point" },
      requestId: "r5",
      now: clock,
    });
    await expect(
      transitionSeason(hq(), { seasonId: created.id, action: "advance-week" }),
    ).rejects.toThrow(/Enter or confirm 1 result/);
    await enterLeagueResult(hq(), {
      fixtureId: second!.id,
      sets: [{ a: 21, b: 19 }],
    });
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "advance-week",
    });

    // Week 2 rains out: it and week 3 move back a week.
    season = await seasonDetail(hq(), created.id);
    const week2 = season.schedule.find(
      (week) => week.phase === "regular" && week.weekNumber === 2,
    )!;
    const moved = await rainOutWeek(hq(), {
      seasonId: created.id,
      weekId: week2.id,
      note: "Lightning at the beach",
    });
    expect(moved.weeksMoved).toBe(2);
    season = await seasonDetail(hq(), created.id);
    const rained = season.schedule.find((week) => week.id === week2.id)!;
    expect(rained).toMatchObject({
      playOn: "2027-01-19",
      originalPlayOn: "2027-01-12",
    });

    // Weeks 2 and 3 by the club, an undisputed report accepted after 30 minutes.
    for (const weekNumber of [2, 3]) {
      season = await seasonDetail(hq(), created.id);
      const week = season.schedule.find(
        (row) => row.phase === "regular" && row.weekNumber === weekNumber,
      )!;
      const [a, b] = week.fixtures;
      await enterLeagueResult(hq(), {
        fixtureId: a!.id,
        sets: [{ a: 21, b: 10 + weekNumber }],
      });
      await playerLeagueResult({
        actor: testActor(captainOf(b!.teamAId!)),
        fixtureId: b!.id,
        command: { kind: "report", sets: [{ a: 15, b: 21 }] },
        requestId: `w${weekNumber}`,
        now: clock,
      });
      clock = new Date(clock.getTime() + 31 * 60_000);
      if (weekNumber === 2) {
        await transitionSeason(hq(), {
          seasonId: created.id,
          action: "advance-week",
        });
      }
    }
    await expect(
      transitionSeason(hq(), { seasonId: created.id, action: "complete" }),
    ).rejects.toThrow(/playoffs/);
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "start-playoffs",
    });

    season = await seasonDetail(hq(), created.id);
    const standings = season.standings[0]!.rows;
    expect(standings).toHaveLength(4);
    expect(standings.reduce((sum, row) => sum + row.played, 0)).toBe(12);
    const playoff = season.playoffs[0]!;
    expect(playoff.fixtures).toHaveLength(1);
    const final = playoff.fixtures[0]!;
    expect([final.teamAId, final.teamBId].sort()).toEqual(
      [standings[0]!.teamId, standings[1]!.teamId].sort(),
    );
    // Regular-season results are fixed once the playoffs start.
    await expect(
      enterLeagueResult(hq(), {
        fixtureId: first!.id,
        sets: [{ a: 1, b: 21 }],
      }),
    ).rejects.toThrow(/closed/);
    await enterLeagueResult(hq(), {
      fixtureId: final.id,
      sets: [{ a: 19, b: 21 }],
    });
    await transitionSeason(hq(), { seasonId: created.id, action: "complete" });

    season = await seasonDetail(hq(), created.id);
    expect(season.status).toBe("completed");
    expect(season.divisions[0]!.championTeamName).toBe(
      season.teams.find((team) => team.id === final.teamBId)!.name,
    );
    expect(season.history.map((event) => event.action)).toEqual([
      "open-registration",
      "close-registration",
      "publish-schedule",
      "start-season",
      "advance-week",
      "advance-week",
      "start-playoffs",
      "complete",
    ]);
    const page = await publicSeason({
      organizationSlug: "beach-test",
      seasonSlug: season.slug,
      now: clock,
    });
    expect(page.demo).toBe(true);
    expect(JSON.stringify(page)).not.toContain("Player 1");
  });

  it("takes places until the registration deadline, then waitlists", async () => {
    const created = await createSeason(hq(), {
      ...baseSeason,
      name: "Deadline Doubles",
      registrationClosesAt: "2027-01-04T23:00:00.000Z",
    });
    const divisionId = created.divisionIds[0]!;
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "open-registration",
    });
    const enter = (index: number) =>
      joinSeason({
        actor: testActor(players[index]!),
        seasonId: created.id,
        divisionId,
        mode: "team",
        teamName: `Deadline ${index}`,
        ...urls,
        idempotencyKey: `deadline-${index}-key`,
        requestId: `deadline-${index}`,
        now: clock,
      });

    // Before the deadline: a place, and the page counts down to it.
    const before = await enter(0);
    expect(before.status).toBe("confirmed");
    let page = await publicSeason({
      organizationSlug: "beach-test",
      seasonSlug: created.slug,
      now: clock,
    });
    expect(page.registration).toMatchObject({
      open: true,
      waitlist: false,
      closesAt: "2027-01-04T23:00:00.000Z",
    });
    expect(page.play).toMatchObject({ matchMinutes: 45, subsAllowed: true });

    // After it: the status is unchanged, but new teams wait.
    clock = new Date("2027-01-04T23:00:00.000Z");
    const after = await enter(2);
    expect(after.status).toBe("waitlisted");
    const detail = await seasonDetail(hq(), created.id);
    expect(detail.status).toBe("registration-open");
    page = await publicSeason({
      organizationSlug: "beach-test",
      seasonSlug: created.slug,
      now: clock,
    });
    expect(page.registration).toMatchObject({ open: false, waitlist: true });

    // Clearing the deadline reopens places.
    await updateSeason(hq(), {
      seasonId: created.id,
      version: detail.version,
      settings: { registrationClosesAt: null },
    });
    const cleared = await enter(4);
    expect(cleared.status).toBe("confirmed");
  });

  it("refunds paid registrations when a season is cancelled", async () => {
    const created = await createSeason(hq(), {
      ...baseSeason,
      name: "Rained Off",
    });
    await transitionSeason(hq(), {
      seasonId: created.id,
      action: "open-registration",
    });
    await joinSeason({
      actor: testActor(players[0]!),
      seasonId: created.id,
      divisionId: created.divisionIds[0]!,
      mode: "team",
      teamName: "Only Team",
      ...urls,
      idempotencyKey: "cancel-join-key",
      requestId: "cancel-join",
      now: clock,
    });
    await expect(
      transitionSeason(hq(), { seasonId: created.id, action: "cancel" }),
    ).rejects.toThrow(/Say why/);
    const result = await transitionSeason(hq(), {
      seasonId: created.id,
      action: "cancel",
      reason: "Not enough teams signed up.",
    });
    expect(result.refunds).toEqual({ requested: 1, failed: 0 });
    const refunds = await pg.query<{ count: string }>(
      `SELECT count(*) FROM refund_records WHERE organization_id = '${org}'`,
    );
    expect(Number(refunds.rows[0]!.count)).toBe(1);
    const season = await seasonDetail(hq(), created.id);
    expect(season.status).toBe("cancelled");
    expect(season.teams[0]!.roster[0]).toBeUndefined();
  });
});

describe("seedDemoLeagueSeasons", () => {
  it("builds a season in each demo state through the real transitions", async () => {
    const seeded = await seedDemoLeagueSeasons(
      { owner: ownerActor, now: new Date("2027-02-10T20:00:00.000Z") },
      org,
      [...players, ...extra],
    );
    clock = new Date("2027-02-10T20:00:00.000Z");
    const open = await seasonDetail(hq(), seeded.registrationOpen);
    expect(open.status).toBe("registration-open");
    expect(open.divisions[0]!.teams).toBe(3);
    const running = await seasonDetail(hq(), seeded.inSeason);
    expect(running).toMatchObject({
      status: "in-season",
      currentWeek: 4,
      weeks: 8,
    });
    expect(running.standings[0]!.rows.every((row) => row.played === 3)).toBe(
      true,
    );
    const playoffs = await seasonDetail(hq(), seeded.playoffs);
    expect(playoffs.status).toBe("playoffs");
    expect(playoffs.playoffs[0]!.fixtures.length).toBeGreaterThan(0);
    const completed = await seasonDetail(hq(), seeded.completed);
    expect(completed.status).toBe("completed");
    expect(completed.divisions[0]!.championTeamName).toBeTruthy();
  }, 120_000);
});
