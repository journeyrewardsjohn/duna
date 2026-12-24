/**
 * Tryouts and teams (TEAMS-A) against an in-memory Postgres with every
 * migration: the database constraints (one team per player per set, one
 * head coach per team), permissions and another club's ids, stale draft
 * writes, the publish checks, an idempotent scheduled publish that notifies
 * once, guardian access, score privacy, and the after-publish notices.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({
  db: null as unknown,
  sent: [] as { to: string; title: string; body: string }[],
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
vi.mock("../../messaging-notifications", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendExpoPushMessages: vi.fn(
    async (
      _app: string,
      messages: readonly { to: string; title: string; body: string }[],
    ) => {
      state.sent.push(...messages);
      return messages.map((_, index) => ({
        ok: true as const,
        ticketId: `ticket-${state.sent.length}-${index}`,
      }));
    },
  ),
}));

import { z } from "zod";
import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import {
  trainingTeamsMyResultsSchema,
  trainingTeamsNoticesSchema,
  trainingTeamsOpenTryoutSchema,
  trainingTeamsOpenTryoutsSchema,
  trainingTeamsRevealPreviewSchema,
  trainingTeamsRevealSchema,
  trainingTeamsTeamPageSchema,
} from "../../contracts/training-teams";
import {
  addAttendee,
  createTeam,
  createTryout,
  getDraft,
  listAttendees,
  listChanges,
  markAttendance,
  movePlayer,
  myNotices,
  myResults,
  myTeams,
  openResult,
  openTryouts,
  placePlayer,
  previewReveal,
  publishCheck,
  publishNow,
  removeCoach,
  renameTeam,
  runScheduledTeamPublishes,
  schedulePublish,
  scoreAttendee,
  setCoach,
  signUp,
  teamPage,
  unplacePlayer,
  withdraw,
  type DraftWrite,
} from "./index";
import type { TrainingContext } from "./shared";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const ids = {
  coachB: "20000000-0000-4000-8000-0000000000b1",
  guardian: "20000000-0000-4000-8000-0000000000e1",
  unverifiedGuardian: "20000000-0000-4000-8000-0000000000e2",
  stranger: "20000000-0000-4000-8000-0000000000e3",
  program: "60000000-0000-4000-8000-000000000a01",
  nextProgram: "60000000-0000-4000-8000-000000000a02",
  otherOrg: "10000000-0000-4000-8000-0000000000f1",
  otherProgram: "60000000-0000-4000-8000-0000000000f2",
};
const now = new Date("2026-12-01T12:00:00.000Z");
const players = academy.players;
/** players[7] is a junior with a verified guardian; players[6] a junior whose guardian is not verified. */
const junior = players[7]!;
const unguarded = players[6]!;
const SECRET_NOTE = "PRIVATE-COACH-NOTE-7f3a";
const REMOVAL_NOTE = "PRIVATE-REMOVAL-NOTE-91bc";

function staff(personId: string, scopes: string[], roles: string[]): ApiActor {
  return {
    personId,
    displayName: "Staff",
    roles: roles as ApiActor["roles"],
    organizationId: academy.org,
    scopes,
    ageBand: "adult",
    isDemo: false,
  };
}
function player(personId: string): ApiActor {
  return {
    personId,
    displayName: "Player",
    roles: ["player"],
    scopes: [],
    ageBand: "adult",
    isDemo: false,
  };
}
const as = (actor: ApiActor, at: Date = now): TrainingContext => ({
  actor,
  organizationId: academy.org,
  requestId: `req-${actor.personId.slice(-4)}`,
  now: at,
});
const owner = as(staff(academy.owner, ["*"], ["owner"]));
const lead = as(
  staff(academy.coach, ["training:read", "training:write"], ["coach"]),
);
const assistantCoach = as(
  staff(ids.coachB, ["training:read", "training:write"], ["coach"]),
);

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  state.sent.length = 0;
  process.env.EXPO_ACCESS_TOKEN = "test-token-for-the-mocked-sender";
  await seedAcademy(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle) VALUES
      ('${ids.coachB}', 'Bea Coach', 'bea'),
      ('${ids.guardian}', 'Parent', 'parent'),
      ('${ids.unverifiedGuardian}', 'Other Parent', 'other-parent'),
      ('${ids.stranger}', 'Stranger', 'stranger');
    UPDATE people SET is_minor = true, given_name = 'Ada', family_name = 'Lopez', display_name = 'Ada Lopez'
      WHERE id = '${junior}';
    UPDATE people SET is_minor = true WHERE id = '${unguarded}';
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${academy.org}', '${ids.coachB}', 'coach');
    INSERT INTO organization_staff_profiles (organization_id, person_id, staff_role)
      VALUES ('${academy.org}', '${ids.coachB}', 'coach');
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status)
      VALUES ('${ids.guardian}', '${junior}', 'parent', true, 'verified'),
             ('${ids.unverifiedGuardian}', '${unguarded}', 'parent', false, 'pending');
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${ids.otherOrg}', 'other-club', 'Other Club', 'USD', 'UTC');
    INSERT INTO training_programs (id, organization_id, slug, title, purpose, target_audience, approach, status, start_date, end_date, timezone) VALUES
      ('${ids.program}', '${academy.org}', 'sunset-16u', 'Sunset Juniors 16U', '', '', '', 'active', '2026-12-01', '2027-03-01', 'UTC'),
      ('${ids.nextProgram}', '${academy.org}', 'sunset-dev', 'Sunset Development', '', '', '', 'active', '2026-12-01', '2027-03-01', 'UTC'),
      ('${ids.otherProgram}', '${ids.otherOrg}', 'theirs', 'Theirs', '', '', '', 'active', '2026-12-01', '2027-03-01', 'UTC');
    INSERT INTO training_program_coaches (program_id, person_id, role)
      VALUES ('${ids.program}', '${academy.coach}', 'lead');
    INSERT INTO training_events (organization_id, program_id, kind, title, starts_at, ends_at, timezone, source)
      VALUES ('${academy.org}', '${ids.program}', 'practice', 'First practice', '2026-12-08T18:00:00Z', '2026-12-08T20:00:00Z', 'UTC', 'manual');
    INSERT INTO messaging_push_devices (person_id, app, platform, expo_push_token) VALUES
      ('${players[0]}', 'player', 'ios', 'ExponentPushToken[player-0]'),
      ('${ids.guardian}', 'player', 'ios', 'ExponentPushToken[guardian]');
  `);
});

async function count(from: string): Promise<number> {
  const result = await pg.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM ${from}`,
  );
  return result.rows[0]!.count;
}

function saved(write: DraftWrite): DraftWrite["draft"] {
  expect(write.outcome).toBe("saved");
  return write.draft;
}

/** A tryout where players 0–7 sign up; 0–6 and the junior attend, scored. */
async function runTryout() {
  const tryout = await createTryout(lead, {
    programId: ids.program,
    startsAt: "2026-12-05T17:00:00.000Z",
    endsAt: "2026-12-05T20:00:00.000Z",
    signupOpen: true,
  });
  for (const personId of players.slice(0, 6)) {
    await signUp(player(personId), { tryoutId: tryout.id }, now);
  }
  await signUp(
    player(ids.guardian),
    { tryoutId: tryout.id, personId: junior },
    now,
  );
  await addAttendee(lead, { tryoutId: tryout.id, personId: unguarded });
  for (const personId of [...players.slice(0, 6), junior]) {
    await markAttendance(lead, {
      tryoutId: tryout.id,
      personId,
      attendance: "attended",
    });
  }
  await markAttendance(lead, {
    tryoutId: tryout.id,
    personId: unguarded,
    attendance: "absent",
  });
  await scoreAttendee(lead, {
    tryoutId: tryout.id,
    personId: players[0]!,
    score: 4.5,
    note: SECRET_NOTE,
  });
  await scoreAttendee(lead, {
    tryoutId: tryout.id,
    personId: junior,
    score: 3.5,
    note: SECRET_NOTE,
  });
  return tryout;
}

/** Teams A (players 0–2 + junior) and B (players 3–4); player 5 attended and is unplaced. */
async function buildTeams() {
  let draft = saved(
    await createTeam(lead, {
      programId: ids.program,
      version: 0,
      name: "Tide",
      colourKey: "tide",
    }),
  );
  draft = saved(
    await createTeam(lead, {
      programId: ids.program,
      version: draft.version,
      name: "Swell",
      colourKey: "reef",
    }),
  );
  const [tide, swell] = draft.teams;
  const steps: ((version: number) => Promise<DraftWrite>)[] = [
    (version) =>
      setCoach(lead, {
        programId: ids.program,
        version,
        teamId: tide!.id,
        personId: academy.coach,
        role: "head",
      }),
    (version) =>
      setCoach(lead, {
        programId: ids.program,
        version,
        teamId: tide!.id,
        personId: academy.owner,
        role: "assistant",
      }),
    (version) =>
      setCoach(lead, {
        programId: ids.program,
        version,
        teamId: swell!.id,
        personId: ids.coachB,
        role: "head",
      }),
    ...[players[0]!, players[1]!, players[2]!, junior].map(
      (personId) => (version: number) =>
        placePlayer(lead, {
          programId: ids.program,
          version,
          teamId: tide!.id,
          personId,
        }),
    ),
    ...[players[3]!, players[4]!].map(
      (personId) => (version: number) =>
        placePlayer(lead, {
          programId: ids.program,
          version,
          teamId: swell!.id,
          personId,
        }),
    ),
  ];
  for (const step of steps) draft = saved(await step(draft.version));
  return { draft, tide: tide!.id, swell: swell!.id };
}

async function publish(version: number) {
  return publishNow(lead, {
    programId: ids.program,
    version,
    notPlaced: {
      mode: "note",
      note: "Thank you for trying out.",
      nextProgramId: ids.nextProgram,
    },
  });
}

describe("the club's own teams", () => {
  const rosters = async () =>
    (
      await pg.query<{ name: string; people: number }>(
        `SELECT team.name, count(member.id)::int AS people
           FROM club_teams AS team
           LEFT JOIN club_team_members AS member ON member.team_id = team.id AND member.ended_on IS NULL
          GROUP BY team.name ORDER BY team.name`,
      )
    ).rows.map((row) => [row.name, row.people]);

  it("follow a published list, and keep what staff changed", async () => {
    await runTryout();
    const { draft, tide, swell } = await buildTeams();
    expect(await rosters()).toEqual([]);
    const published = saved(await publish(draft.version));
    // Three players, a junior and two coaches; two players and a coach.
    expect(await rosters()).toEqual([
      ["Swell", 3],
      ["Tide", 6],
    ]);
    // Staff take someone off by hand: the next change does not undo it.
    await pg.query(
      `UPDATE club_team_members SET ended_on = started_on, end_reason = 'left-club' WHERE person_id = $1`,
      [players[4]],
    );
    saved(
      await movePlayer(lead, {
        programId: ids.program,
        version: published.version,
        toTeamId: swell,
        personId: players[0]!,
      }),
    );
    expect(await rosters()).toEqual([
      ["Swell", 3],
      ["Tide", 5],
    ]);
    expect(
      await count(
        `club_team_members WHERE person_id = '${players[0]}' AND end_reason = 'moved-team'`,
      ),
    ).toBe(1);
    // A list published before club teams existed is picked up later.
    await pg.query(`DELETE FROM club_teams WHERE training_team_id = $1`, [
      tide,
    ]);
    await runScheduledTeamPublishes({ now });
    expect((await rosters()).map(([name]) => name)).toEqual(["Swell", "Tide"]);
  });
});

describe("database constraints", () => {
  it("keeps a player on one team per set and one head coach per team", async () => {
    await runTryout();
    const { tide, swell } = await buildTeams();
    const setId = (await getDraft(lead, ids.program)).setId!;
    await expect(
      pg.query(
        `INSERT INTO training_team_players (team_id, set_id, person_id) VALUES ($1, $2, $3)`,
        [swell, setId, players[0]],
      ),
    ).rejects.toThrow(/training_team_player_one_team_per_set/);
    await expect(
      pg.query(
        `INSERT INTO training_team_coaches (team_id, person_id, role) VALUES ($1, $2, 'head')`,
        [tide, ids.coachB],
      ),
    ).rejects.toThrow(/training_team_one_head_coach/);
    await expect(
      pg.query(`UPDATE training_team_sets SET status = 'final' WHERE id = $1`, [
        setId,
      ]),
    ).rejects.toThrow(/training_team_set_status_valid/);
    await expect(
      pg.query(
        `UPDATE training_tryout_attendees SET score_half_points = 11 WHERE person_id = $1`,
        [players[0]],
      ),
    ).rejects.toThrow(/training_tryout_attendee_score_valid/);
  });

  it("refuses a second placement and keeps one head coach through the API", async () => {
    await runTryout();
    const { draft, tide, swell } = await buildTeams();
    await expect(
      placePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: swell,
        personId: players[0]!,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const after = saved(
      await setCoach(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: tide,
        personId: academy.owner,
        role: "head",
      }),
    );
    const coaches = after.teams.find((team) => team.id === tide)!.coaches;
    expect(coaches.filter((coach) => coach.role === "head")).toHaveLength(1);
    expect(
      coaches.find((coach) => coach.role === "head")!.person.personId,
    ).toBe(academy.owner);
    expect(
      coaches.find((coach) => coach.person.personId === academy.coach)!.role,
    ).toBe("assistant");
  });
});

describe("permissions", () => {
  it("lets the owner and the lead coach in, not another coach or another club", async () => {
    await expect(getDraft(owner, ids.program)).resolves.toMatchObject({
      version: 0,
      status: "draft",
    });
    await expect(getDraft(lead, ids.program)).resolves.toBeTruthy();
    await expect(getDraft(assistantCoach, ids.program)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getDraft(owner, ids.otherProgram)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      createTryout(assistantCoach, {
        programId: ids.program,
        startsAt: "2026-12-05T17:00:00.000Z",
        endsAt: "2026-12-05T20:00:00.000Z",
        signupOpen: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("only lets staff coach and only club people play", async () => {
    await runTryout();
    const draft = saved(
      await createTeam(lead, {
        programId: ids.program,
        version: 0,
        name: "Tide",
        colourKey: "tide",
      }),
    );
    await expect(
      setCoach(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: draft.teams[0]!.id,
        personId: players[0]!,
        role: "head",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      placePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: draft.teams[0]!.id,
        personId: ids.stranger,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("draft versioning", () => {
  it("refuses a stale write and returns the fresh draft", async () => {
    const first = saved(
      await createTeam(lead, {
        programId: ids.program,
        version: 0,
        name: "Tide",
        colourKey: "tide",
      }),
    );
    // A second coach still holding version 0 tries to create the set again.
    const staleCreate = await createTeam(owner, {
      programId: ids.program,
      version: 0,
      name: "Swell",
      colourKey: "reef",
    });
    expect(staleCreate.outcome).toBe("stale");
    expect(staleCreate.draft.version).toBe(first.version);
    expect(staleCreate.draft.teams.map((team) => team.name)).toEqual(["Tide"]);

    const renamed = saved(
      await renameTeam(lead, {
        programId: ids.program,
        version: first.version,
        teamId: first.teams[0]!.id,
        name: "Tide Blue",
      }),
    );
    const stale = await renameTeam(owner, {
      programId: ids.program,
      version: first.version,
      teamId: first.teams[0]!.id,
      name: "Overwritten",
    });
    expect(stale.outcome).toBe("stale");
    expect(stale.draft.teams[0]!.name).toBe("Tide Blue");
    expect(stale.draft.version).toBe(renamed.version);
  });
});

describe("publish checks", () => {
  it("names every problem and refuses to publish until they are fixed", async () => {
    await runTryout();
    let draft = saved(
      await createTeam(lead, {
        programId: ids.program,
        version: 0,
        name: "Tide",
        colourKey: "tide",
      }),
    );
    const check = await publishCheck(lead, ids.program);
    expect(check.ready).toBe(false);
    expect(check.problems.map((problem) => problem.code).sort()).toEqual([
      "not-placed-choice-required",
      "team-without-head-coach",
      "team-without-players",
    ]);
    expect(check.counts.attendedNotPlaced).toBe(7);
    await expect(
      publishNow(lead, { programId: ids.program, version: draft.version }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    ({ draft } = await buildTeamsOnExisting(draft));
    const remaining = await publishCheck(lead, ids.program);
    expect(remaining.problems.map((problem) => problem.code)).toEqual([
      "not-placed-choice-required",
    ]);
    // The absent junior is not "attended": only player 5 is left unplaced.
    expect(
      remaining.attendedNotPlaced.map((person) => person.personId),
    ).toEqual([players[5]]);
    await expect(
      publishNow(lead, { programId: ids.program, version: draft.version }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const published = saved(
      await publishNow(lead, {
        programId: ids.program,
        version: draft.version,
        notPlaced: { mode: "do-not-notify" },
      }),
    );
    expect(published.status).toBe("published");
    expect(published.teams.every((team) => team.status === "active")).toBe(
      true,
    );
  });
});

async function buildTeamsOnExisting(draft: DraftWrite["draft"]) {
  const tide = draft.teams[0]!.id;
  draft = saved(
    await setCoach(lead, {
      programId: ids.program,
      version: draft.version,
      teamId: tide,
      personId: academy.coach,
      role: "head",
    }),
  );
  for (const personId of [
    players[0]!,
    players[1]!,
    players[2]!,
    players[3]!,
    players[4]!,
    junior,
  ]) {
    draft = saved(
      await placePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: tide,
        personId,
      }),
    );
  }
  return { draft };
}

describe("publishing", () => {
  it("makes teams final and sends one neutral notice per person and guardian", async () => {
    await runTryout();
    const { draft } = await buildTeams();
    saved(await publish(draft.version));
    // Placed players are active participants; coaches are program coaches.
    expect(
      await count(
        `training_program_participants WHERE program_id = '${ids.program}' AND status = 'active'`,
      ),
    ).toBe(6);
    expect(
      await count(
        `training_program_coaches WHERE program_id = '${ids.program}'`,
      ),
    ).toBe(3);
    // 6 made + 1 not placed (told) = 7 results; the absent junior has none.
    expect(await count("training_team_results")).toBe(7);
    expect(
      await count(`training_team_results WHERE person_id = '${unguarded}'`),
    ).toBe(0);
    // 7 players + the junior's verified guardian.
    expect(await count("training_team_notices WHERE kind = 'results'")).toBe(8);
    // Two of them have a device; both got the neutral words, no team name.
    expect(state.sent).toHaveLength(2);
    for (const message of state.sent) {
      expect(message.title).toBe("Tryout results are in");
      expect(message.body).toBe("Sunset Juniors 16U");
      expect(JSON.stringify(message)).not.toMatch(/Tide|Swell/);
    }
    expect(
      await count("training_team_notices WHERE push_status = 'sent'"),
    ).toBe(2);
    expect(
      await count("training_team_notices WHERE push_status = 'skipped'"),
    ).toBe(6);
    expect(
      await count(`audit_log WHERE action = 'training-teams.publish'`),
    ).toBe(1);
  });

  it("counts the verified guardians publishing notifies", async () => {
    await runTryout();
    await buildTeams();
    const check = await publishCheck(lead, ids.program);
    // The junior on Tide has one verified guardian; the unguarded junior's
    // guardian is not verified and the absent junior is not told anyway.
    expect(check.guardians).toEqual({ placed: 1, withNotPlaced: 1 });
  });

  it("records 'not configured' and calls no provider without push credentials", async () => {
    delete process.env.EXPO_ACCESS_TOKEN;
    await runTryout();
    const { draft } = await buildTeams();
    saved(await publish(draft.version));
    expect(state.sent).toHaveLength(0);
    expect(
      await count("training_team_notices WHERE push_status = 'not-configured'"),
    ).toBe(8);
  });

  it("publishes a scheduled set once and notifies once, however often it runs", async () => {
    await runTryout();
    const { draft } = await buildTeams();
    const scheduled = saved(
      await schedulePublish(lead, {
        programId: ids.program,
        version: draft.version,
        publishAt: "2026-12-02T02:00:00.000Z",
        notPlaced: { mode: "note", note: "Thank you for trying out." },
      }),
    );
    expect(scheduled.status).toBe("scheduled");
    // Frozen while scheduled.
    await expect(
      renameTeam(lead, {
        programId: ids.program,
        version: scheduled.version,
        teamId: scheduled.teams[0]!.id,
        name: "Renamed",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const early = await runScheduledTeamPublishes({ now });
    expect(early.published).toBe(0);
    const due = new Date("2026-12-02T02:01:00.000Z");
    const [first, second] = [
      await runScheduledTeamPublishes({ now: due }),
      await runScheduledTeamPublishes({ now: due }),
    ];
    expect(first.published).toBe(1);
    expect(second.published).toBe(0);
    const third = await runScheduledTeamPublishes({
      now: new Date("2026-12-02T03:00:00.000Z"),
    });
    expect(third.published).toBe(0);
    expect(state.sent).toHaveLength(2);
    expect(await count("training_team_results")).toBe(7);
    expect(await count("training_team_notices")).toBe(8);
    const after = await getDraft(lead, ids.program);
    expect(after.status).toBe("published");
    expect(after.publishedBy?.personId).toBe(academy.coach);
  });

  it("returns a due set to draft when its checks fail at publish time", async () => {
    await runTryout();
    const { draft, swell } = await buildTeams();
    saved(
      await schedulePublish(lead, {
        programId: ids.program,
        version: draft.version,
        publishAt: "2026-12-02T02:00:00.000Z",
        notPlaced: { mode: "do-not-notify" },
      }),
    );
    // The team lost its head coach outside the builder.
    await pg.query(`DELETE FROM training_team_coaches WHERE team_id = $1`, [
      swell,
    ]);
    const run = await runScheduledTeamPublishes({
      now: new Date("2026-12-02T02:05:00.000Z"),
    });
    expect(run).toMatchObject({ published: 0, returnedToDraft: 1 });
    expect((await getDraft(lead, ids.program)).status).toBe("draft");
    expect(await count("training_team_notices")).toBe(0);
  });
});

describe("players, guardians and privacy", () => {
  async function published() {
    await runTryout();
    const built = await buildTeams();
    const write = await publish(built.draft.version);
    return { ...built, draft: saved(write) };
  }

  it("shows a sealed card, then the reveal; a guardian acts for the junior", async () => {
    const { tide } = await published();
    const mine = await myResults(player(players[0]!));
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({
      state: "sealed",
      actingAsGuardian: false,
    });
    expect(mine.items[0]).not.toHaveProperty("teamId");
    expect(mine.items[0]!.timezone).toBe("UTC");

    const reveal = await openResult(
      player(players[0]!),
      mine.items[0]!.resultId,
      now,
    );
    expect(reveal.outcome).toBe("made");
    if (reveal.outcome !== "made") throw new Error("expected made");
    expect(reveal.team.name).toBe("Tide");
    expect(reveal.team.headCoach?.personId).toBe(academy.coach);
    expect(reveal.team.assistants.map((coach) => coach.personId)).toEqual([
      academy.owner,
    ]);
    expect(reveal.firstPractice?.title).toBe("First practice");
    // Teammates see the junior as first name and last initial.
    expect(
      reveal.team.players.map((teammate) => teammate.displayName),
    ).toContain("Ada L.");
    const replay = await myResults(player(players[0]!));
    expect(replay.items[0]).toMatchObject({ state: "opened", teamId: tide });

    const guardianView = await myResults(player(ids.guardian));
    expect(guardianView.items).toHaveLength(1);
    expect(guardianView.items[0]).toMatchObject({
      actingAsGuardian: true,
      state: "sealed",
      person: { personId: junior },
    });
    const forJunior = await openResult(
      player(ids.guardian),
      guardianView.items[0]!.resultId,
      now,
    );
    expect(forJunior.outcome).toBe("made");
    await expect(
      teamPage(player(ids.guardian), { teamId: tide, personId: junior }, now),
    ).resolves.toMatchObject({
      name: "Tide",
      resultId: guardianView.items[0]!.resultId,
    });
    await expect(
      teamPage(player(players[0]!), { teamId: tide }, now),
    ).resolves.toMatchObject({ resultId: mine.items[0]!.resultId });

    // Not a guardian, an unverified guardian and a stranger see nothing.
    await expect(
      openResult(player(ids.stranger), mine.items[0]!.resultId, now),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await myResults(player(ids.unverifiedGuardian))).items).toEqual([]);
    await expect(
      teamPage(player(ids.stranger), { teamId: tide }, now),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      signUp(
        player(ids.unverifiedGuardian),
        { tryoutId: (await openTryoutsFor(players[0]!))!, personId: unguarded },
        now,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("shows the not-placed note and next step, with no team", async () => {
    await published();
    const results = await myResults(player(players[5]!));
    expect(results.items[0]!.state).toBe("not-placed");
    const reveal = await openResult(
      player(players[5]!),
      results.items[0]!.resultId,
      now,
    );
    expect(reveal).toMatchObject({
      outcome: "not-placed",
      note: "Thank you for trying out.",
      nextProgram: { programId: ids.nextProgram, title: "Sunset Development" },
    });
    // No public offering for the next program and no published contact
    // page for the club: no link and no way to message.
    if (reveal.outcome !== "not-placed") throw new Error("expected not placed");
    expect(reveal.nextProgram).not.toHaveProperty("href");
    expect(reveal).not.toHaveProperty("club");
    expect(JSON.stringify(reveal)).not.toMatch(/Tide|Swell/);
  });

  it("links the next step and offers the club's messages once they exist", async () => {
    await published();
    await pg.exec(`
      INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, visibility)
        VALUES ('70000000-0000-4000-8000-000000000a01', '${academy.org}', 'service', 'program', 'sunset-dev-winter', 'Sunset Development', 'active', 'public');
      UPDATE training_programs SET catalog_item_id = '70000000-0000-4000-8000-000000000a01'
        WHERE id = '${ids.nextProgram}';
      INSERT INTO organization_themes (organization_id, published_at)
        VALUES ('${academy.org}', now())
        ON CONFLICT (organization_id) DO UPDATE SET published_at = now();
    `);
    const results = await myResults(player(players[5]!));
    const reveal = await openResult(
      player(players[5]!),
      results.items[0]!.resultId,
      now,
    );
    if (reveal.outcome !== "not-placed") throw new Error("expected not placed");
    const slug = (
      await pg.query<{ slug: string }>(
        `SELECT slug FROM organizations WHERE id = $1`,
        [academy.org],
      )
    ).rows[0]!.slug;
    expect(reveal.nextProgram?.href).toBe(
      `/clubs/${slug}/products/sunset-dev-winter`,
    );
    // The club by its public slug and name: nothing about a staff member.
    expect(Object.keys(reveal.club ?? {}).sort()).toEqual(["name", "slug"]);
    expect(reveal.club?.slug).toBe(slug);
  });

  it("previews a placed player's reveal from the draft, for staff only", async () => {
    await runTryout();
    const { tide } = await buildTeams();
    const preview = await previewReveal(lead, {
      programId: ids.program,
      personId: players[0]!,
    });
    expect(preview.team).toMatchObject({ teamId: tide, name: "Tide" });
    expect(preview.team.headCoach?.personId).toBe(academy.coach);
    // As a teammate sees them: the junior is "Ada L.".
    expect(preview.team.players.map((mate) => mate.displayName)).toContain(
      "Ada L.",
    );
    expect(preview.firstPractice?.title).toBe("First practice");
    // Nothing recorded, nobody told.
    expect(await count("training_team_results")).toBe(0);
    expect(await count("training_team_notices")).toBe(0);
    await expect(
      previewReveal(lead, { programId: ids.program, personId: players[5]! }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      previewReveal(assistantCoach, {
        programId: ids.program,
        personId: players[0]!,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("never lets a coach score or note reach a player procedure", async () => {
    const { tide } = await published();
    const tryoutId = (await openTryoutsFor(players[0]!))!;
    const outputs: unknown[] = [];
    for (const actor of [player(players[0]!), player(ids.guardian)]) {
      outputs.push(await openTryouts(actor, {}, now));
      outputs.push(await openTryouts(actor, { programId: ids.program }, now));
      const results = await myResults(actor);
      outputs.push(results);
      for (const item of results.items) {
        outputs.push(await openResult(actor, item.resultId, now));
      }
      outputs.push(await teamPage(actor, { teamId: tide }, now));
      outputs.push(await myNotices(actor));
    }
    outputs.push(
      await withdraw(player(players[1]!), { tryoutId }, now).catch(
        (error) => error.message,
      ),
    );
    // The staff preview shows what a player would see, so it keeps their privacy.
    outputs.push(
      await previewReveal(lead, { programId: ids.program, personId: junior }),
    );
    // The not-placed result's club, next step and the card's timezone.
    const notPlaced = await myResults(player(players[5]!));
    outputs.push(notPlaced);
    outputs.push(
      await openResult(player(players[5]!), notPlaced.items[0]!.resultId, now),
    );
    const text = JSON.stringify(outputs);
    expect(text).not.toContain(SECRET_NOTE);
    expect(text).not.toMatch(/"score"|"averageScore"|scoreHalfPoints/);
    // The player schemas have no field that could carry them, and tRPC
    // parses every output with them.
    for (const schema of [
      trainingTeamsOpenTryoutsSchema,
      trainingTeamsOpenTryoutSchema,
      trainingTeamsMyResultsSchema,
      trainingTeamsRevealSchema,
      trainingTeamsRevealPreviewSchema,
      trainingTeamsTeamPageSchema,
      trainingTeamsNoticesSchema,
    ]) {
      const json = JSON.stringify(z.toJSONSchema(schema));
      expect(json).not.toMatch(/"score"|"averageScore"|"scoreHalfPoints"/);
    }
    // Staff still see them.
    const staffView = await listAttendees(lead, tryoutId);
    expect(JSON.stringify(staffView)).toContain(SECRET_NOTE);
  });

  it("lets a player withdraw before attendance is marked, not after", async () => {
    const tryout = await createTryout(lead, {
      programId: ids.program,
      startsAt: "2026-12-05T17:00:00.000Z",
      endsAt: "2026-12-05T20:00:00.000Z",
      signupOpen: true,
    });
    const signed = await signUp(
      player(players[0]!),
      { tryoutId: tryout.id },
      now,
    );
    expect(signed.people.find((person) => person.self)?.signedUp).toBe(true);
    const out = await withdraw(
      player(players[0]!),
      { tryoutId: tryout.id },
      now,
    );
    expect(out.people.find((person) => person.self)?.signedUp).toBe(false);
    await signUp(player(players[0]!), { tryoutId: tryout.id }, now);
    await markAttendance(lead, {
      tryoutId: tryout.id,
      personId: players[0]!,
      attendance: "attended",
    });
    await expect(
      withdraw(player(players[0]!), { tryoutId: tryout.id }, now),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

async function openTryoutsFor(personId: string) {
  const open = await openTryouts(
    player(personId),
    { programId: ids.program },
    now,
  );
  return open.items[0]?.id;
}

describe("after publishing", () => {
  it("adds with a reveal, moves quietly, removes with a note, and logs each change", async () => {
    await runTryout();
    const built = await buildTeams();
    let draft = saved(await publish(built.draft.version));
    state.sent.length = 0;

    // Open player 0's result first: a move must not reseal it.
    const before = await myResults(player(players[0]!));
    await openResult(player(players[0]!), before.items[0]!.resultId, now);

    // Add the not-placed player: they get a fresh, sealed result and a push.
    draft = saved(
      await placePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: built.swell,
        personId: players[5]!,
      }),
    );
    const added = await myResults(player(players[5]!));
    expect(added.items[0]).toMatchObject({ state: "sealed" });

    // Move player 0: a quiet in-app notice naming the new team, no push.
    draft = saved(
      await movePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        personId: players[0]!,
        toTeamId: built.swell,
      }),
    );
    const notices = await myNotices(player(players[0]!));
    expect(notices.items[0]).toMatchObject({
      kind: "moved",
      title: "You've moved to Swell",
    });
    expect(
      await count(
        `training_team_notices WHERE kind = 'moved' AND push_status = 'in-app'`,
      ),
    ).toBe(1);
    expect(state.sent).toHaveLength(0);
    const moved = await myResults(player(players[0]!));
    expect(moved.items[0]).toMatchObject({
      state: "opened",
      teamId: built.swell,
    });

    // Move the junior: their guardian gets the quiet notice too.
    draft = saved(
      await movePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        personId: junior,
        toTeamId: built.swell,
      }),
    );
    const guardianNotices = await myNotices(player(ids.guardian));
    expect(guardianNotices.items[0]!.title).toBe("Ada L. moved to Swell");

    // Removing needs a private note; the result is then withdrawn.
    await expect(
      unplacePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        personId: players[1]!,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    draft = saved(
      await unplacePlayer(lead, {
        programId: ids.program,
        version: draft.version,
        personId: players[1]!,
        note: REMOVAL_NOTE,
      }),
    );
    expect((await myResults(player(players[1]!))).items).toEqual([]);
    expect(JSON.stringify(await myNotices(player(players[1]!)))).not.toContain(
      REMOVAL_NOTE,
    );

    // A coach change: a quiet notice to each of the team's players.
    draft = saved(
      await removeCoach(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: built.tide,
        personId: academy.owner,
      }),
    );
    await expect(
      removeCoach(lead, {
        programId: ids.program,
        version: draft.version,
        teamId: built.tide,
        personId: academy.coach,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await myNotices(player(players[2]!))).items.some(
        (notice) => notice.kind === "coach-changed",
      ),
    ).toBe(true);

    // Teams cannot be created once published.
    await expect(
      createTeam(lead, {
        programId: ids.program,
        version: draft.version,
        name: "Third",
        colourKey: "kelp",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const changes = await listChanges(lead, ids.program);
    expect(changes.items.map((change) => change.kind)).toEqual([
      "coach-removed",
      "removed",
      "moved",
      "moved",
      "added",
    ]);
    expect(
      changes.items.find((change) => change.kind === "removed")?.note,
    ).toBe(REMOVAL_NOTE);
    expect(
      changes.items.every((change) => change.actor?.personId === academy.coach),
    ).toBe(true);
    expect(
      await count(`audit_log WHERE action LIKE 'training-teams.%'`),
    ).toBeGreaterThan(20);

    // Pro: the coach's teams, published only, with full names.
    const coaching = await myTeams(lead);
    expect(coaching.items.map((team) => team.name).sort()).toEqual(["Tide"]);
    const swellCoach = await myTeams(assistantCoach);
    expect(swellCoach.items[0]!.players.map((p) => p.displayName)).toContain(
      "Ada Lopez",
    );
  });
});
