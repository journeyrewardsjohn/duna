/**
 * Duna Live against every real migration in in-memory Postgres, through the
 * procedures, on a seeded tournament day: 16 courts, three divisions (16
 * teams in 4 pools into a bracket; true double elimination; a junior single
 * elimination).
 *
 * - results advance the bracket in one transaction, idempotently; a
 *   correction re-resolves what follows and is refused, with the match
 *   named, once a later match has started;
 * - an official scorer's final score advances at once, a score the players
 *   reported only when the other team confirms it;
 * - courts and teams are never double-booked; the next free court is a
 *   proposal unless the event allows auto-assign; a call records who was
 *   called and who opened it;
 * - notices send through the push path by the Concierge rules, once per
 *   person, and say "not configured" when push has no production values;
 * - the reads answer by role and by privacy rule, and an unchanged poll is
 *   one query.
 */
import {
  afterAll,
  afterEach,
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
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import type { PersonRole } from "@duna/core";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { directorExtraScopes, scopesForRoles } from "../../role-scopes";
import { createCaller } from "../../router";
import { onMatchScoreSubmitted, onMatchVerified } from "./hooks";
import {
  live,
  playerName,
  seedOpenPayments,
  seedTournament,
} from "./live.test-support";
import { sendEventLiveNotices } from "./notify";

// Each test plays several matches against in-memory Postgres: roomy limits
// for a busy CI runner.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const key = () => crypto.randomUUID();
/** The bracket after pool play is named after the draw it belongs to. */
const playoff = (suffix: string) => `${live.openBracket}-playoff-${suffix}`;

function staff(personId: string, role: PersonRole | "director"): ApiActor {
  const roles: PersonRole[] = [role === "director" ? "manager" : role];
  return {
    ...testActor(personId, live.org),
    roles,
    scopes:
      role === "director"
        ? [...scopesForRoles(["manager"]), ...directorExtraScopes]
        : [...scopesForRoles(roles)],
  };
}
const person = (personId: string, minor = false): ApiActor => ({
  ...testActor(personId, undefined, minor ? "teen" : "adult"),
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
});
const api = (actor?: ApiActor, at = now) =>
  createCaller(
    createApiContext({ actor, now: at, useDemoActor: actor !== undefined }),
  );
const director = () => api(staff(live.director, "director")).operator.live;
const owner = () => api(staff(live.owner, "owner")).operator.live;

/** The field names of a JSON value, however deep, that look like money. */
function moneyKeys(value: unknown, found = new Set<string>()): string[] {
  if (Array.isArray(value)) for (const item of value) moneyKeys(item, found);
  else if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      if (
        /minor|amount|price|fee|paid|refund|balance|payout|currency|cost/i.test(
          name,
        )
      )
        found.add(name);
      moneyKeys(inner, found);
    }
  }
  return [...found];
}

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await pg.query<T>(sql, params)).rows;
}

interface MatchRow {
  id: string;
  logical: string;
  status: string;
  team_a_id: string | null;
  team_b_id: string | null;
  winner_team_id: string | null;
  court_id: string | null;
  scheduled_at: Date | null;
}
async function match(bracketId: string, logicalId: string): Promise<MatchRow> {
  const [row] = await rows<MatchRow>(
    `select id, format->>'logicalId' as logical, status, team_a_id, team_b_id,
            winner_team_id, court_id, scheduled_at
       from matches where bracket_id = $1 and format->>'logicalId' = $2`,
    [bracketId, logicalId],
  );
  if (!row) throw new Error(`No match ${logicalId}`);
  return row;
}
async function poolMatch(a: number, b: number): Promise<MatchRow> {
  const teamA = live.team("open", a);
  const teamB = live.team("open", b);
  const [row] = await rows<MatchRow>(
    `select id, format->>'logicalId' as logical, status, team_a_id, team_b_id,
            winner_team_id, court_id, scheduled_at
       from matches where bracket_id = $1
        and ((team_a_id = $2 and team_b_id = $3) or (team_a_id = $3 and team_b_id = $2))
        and format->>'bracket' = 'pool'`,
    [live.openBracket, teamA, teamB],
  );
  if (!row) throw new Error(`No pool match ${a} v ${b}`);
  return row;
}

/** A director enters a result: review, then confirm that review. */
async function record(
  matchId: string,
  winner: "a" | "b",
  options: { reason?: string; sets?: [number, number][] } = {},
) {
  const sets =
    options.sets ??
    (winner === "a"
      ? ([
          [21, 15],
          [21, 17],
        ] as [number, number][])
      : ([
          [15, 21],
          [17, 21],
        ] as [number, number][]));
  const result = { kind: "score" as const, sets };
  const preview = await director().recordMatchResultPreview({
    matchId,
    result,
  });
  const saved = await director().recordMatchResult({
    matchId,
    result,
    previewHash: preview.previewHash,
    reason: options.reason ?? "Score sheet from the court",
    confirmed: true,
    idempotencyKey: key(),
  });
  return { preview, saved };
}

/** Pool A (seeds 1, 8, 9, 16): the better seed wins every match. */
async function playPoolA() {
  for (const [a, b] of [
    [1, 8],
    [1, 9],
    [1, 16],
    [8, 9],
    [8, 16],
    [9, 16],
  ] as const) {
    const row = await poolMatch(a, b);
    await record(row.id, row.team_a_id === live.team("open", a) ? "a" : "b");
  }
}

function stubPush(configured: boolean) {
  vi.stubEnv("EXPO_ACCESS_TOKEN", configured ? "test-token" : "");
  vi.stubEnv("EXPO_PLAYER_ACCESS_TOKEN", "");
  vi.stubEnv("EXPO_PRO_ACCESS_TOKEN", "");
  const sent: {
    to: string;
    title: string;
    body: string;
    data: Record<string, unknown>;
  }[] = [];
  const fetchMock = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
    const batch = JSON.parse(String(init?.body ?? "[]")) as typeof sent;
    sent.push(...batch);
    return new Response(
      JSON.stringify({
        data: batch.map((_, index) => ({
          status: "ok",
          id: `ticket-${sent.length}-${index}`,
        })),
      }),
      { status: 200 },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return { sent, fetchMock };
}

async function device(personId: string) {
  await pg.query(
    `insert into messaging_push_devices (person_id, app, platform, expo_push_token)
     values ($1, 'player', 'ios', $2)`,
    [personId, `ExponentPushToken[${personId}]`],
  );
  return `ExponentPushToken[${personId}]`;
}

async function notices(trigger?: string) {
  return rows<{
    person_id: string;
    guardian_of_person_id: string | null;
    trigger: string;
    status: string;
    skip_reason: string | null;
    dedupe_key: string;
  }>(
    `select person_id, guardian_of_person_id, trigger, status, skip_reason, dedupe_key
       from live_notifications ${trigger ? "where trigger = $1" : ""}
      order by created_at, person_id`,
    trigger ? [trigger] : [],
  );
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  stubPush(false);
  await seedTournament(pg, db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("B. results advance the bracket", () => {
  it("adds the bracket after pool play once, and resolving again writes nothing", async () => {
    const before = await rows(`select id from matches where bracket_id = $1`, [
      live.openBracket,
    ]);
    expect(before).toHaveLength(24);
    const first = await director().resolveDivision({
      divisionId: live.open,
      idempotencyKey: key(),
    });
    expect(first).toEqual({
      divisionId: live.open,
      written: 0,
      playoffAdded: 7,
      blocked: 0,
    });
    const again = await director().resolveDivision({
      divisionId: live.open,
      idempotencyKey: key(),
    });
    expect(again).toMatchObject({ written: 0, playoffAdded: 0 });
    const after = await rows(`select id from matches where bracket_id = $1`, [
      live.openBracket,
    ]);
    expect(after).toHaveLength(31);
    const quarter = await match(live.openBracket, playoff("w-r1-m1"));
    expect([quarter.team_a_id, quarter.team_b_id]).toEqual([null, null]);
  });

  it("writes the pool's finishers into the bracket when the pool is complete", async () => {
    await playPoolA();
    const [first, third] = await Promise.all([
      match(live.openBracket, playoff("w-r1-m1")),
      match(live.openBracket, playoff("w-r1-m3")),
    ]);
    // A1 opens against B2; A2 is in the other half against B1.
    expect(first.team_a_id).toBe(live.team("open", 1));
    expect(first.team_b_id).toBeNull();
    expect(third.team_b_id).toBe(live.team("open", 8));
    // The public draw's pool table is the same ranking (computeStandings).
    const draw = await api().public.tournamentCompetition({ slug: live.slug });
    const poolA = draw.divisions
      .find((division) => division.id === live.open)!
      .pools.find((pool) => pool.key === "A")!;
    expect(
      poolA.standings.map((row) => [row.team.seed, row.wins, row.losses]),
    ).toEqual([
      [1, 3, 0],
      [8, 2, 1],
      [9, 1, 2],
      [16, 0, 3],
    ]);
    expect(poolA.standings[0]).toMatchObject({
      setDifferential: 6,
      pointDifferential: 30,
    });
    const audits = await rows<{ action: string }>(
      `select action from audit_log where action like 'tournament.%' or action like 'match.result%' order by created_at`,
    );
    expect(audits.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        "tournament.playoff_added",
        "match.result_recorded",
        "tournament.bracket_advanced",
      ]),
    );
  });

  it("previews a correction, re-resolves what follows it, and replays without writing twice", async () => {
    await playPoolA();
    const decider = await poolMatch(1, 8);
    const eightWins = decider.team_a_id === live.team("open", 8) ? "a" : "b";
    const result = {
      kind: "score" as const,
      sets: (eightWins === "a"
        ? [
            [21, 19],
            [21, 19],
          ]
        : [
            [19, 21],
            [19, 21],
          ]) as [number, number][],
    };
    const preview = await director().recordMatchResultPreview({
      matchId: decider.id,
      result,
    });
    expect(preview.canConfirm).toBe(true);
    expect(preview.replaces?.winnerTeamId).toBe(live.team("open", 1));
    expect(preview.winner.id).toBe(live.team("open", 8));
    expect(
      preview.downstream.map((change) => [change.match.label, change.change]),
    ).toEqual([
      ["Quarter-final 1", "teams-changed"],
      ["Quarter-final 3", "teams-changed"],
    ]);
    // Nothing is written by a preview.
    expect((await match(live.openBracket, playoff("w-r1-m1"))).team_a_id).toBe(
      live.team("open", 1),
    );
    const idempotencyKey = key();
    const input = {
      matchId: decider.id,
      result,
      previewHash: preview.previewHash,
      reason: "The score sheet had the teams the wrong way round",
      confirmed: true as const,
      idempotencyKey,
    };
    const saved = await director().recordMatchResult(input);
    expect(saved.revision).toBe(2);
    expect(saved.downstream).toHaveLength(2);
    expect((await match(live.openBracket, playoff("w-r1-m1"))).team_a_id).toBe(
      live.team("open", 8),
    );
    expect((await match(live.openBracket, playoff("w-r1-m3"))).team_b_id).toBe(
      live.team("open", 1),
    );
    const replay = await director().recordMatchResult(input);
    expect(replay).toEqual(saved);
    const stored = await rows<{ revision: number; kind: string }>(
      `select revision, kind from live_match_results where match_id = $1 order by revision`,
      [decider.id],
    );
    expect(stored).toEqual([
      { revision: 1, kind: "score" },
      { revision: 2, kind: "score" },
    ]);
    const corrected = await rows(
      `select 1 from audit_log where action = 'match.result_corrected' and entity_id = $1`,
      [decider.id],
    );
    expect(corrected).toHaveLength(1);
  });

  it("refuses a correction once a later match has started, and says which", async () => {
    await playPoolA();
    const quarter = await match(live.openBracket, playoff("w-r1-m1"));
    // Pool B finishes too, so Quarter-final 1 has both teams and starts.
    for (const [a, b] of [
      [2, 7],
      [2, 10],
      [2, 15],
      [7, 10],
      [7, 15],
      [10, 15],
    ] as const) {
      const row = await poolMatch(a, b);
      await record(row.id, row.team_a_id === live.team("open", a) ? "a" : "b");
    }
    await pg.query(`update matches set status = 'live' where id = $1`, [
      quarter.id,
    ]);
    const decider = await poolMatch(1, 8);
    const result = {
      kind: "score" as const,
      sets: (decider.team_a_id === live.team("open", 8)
        ? [
            [21, 19],
            [21, 19],
          ]
        : [
            [19, 21],
            [19, 21],
          ]) as [number, number][],
    };
    const preview = await director().recordMatchResultPreview({
      matchId: decider.id,
      result,
    });
    expect(preview.canConfirm).toBe(false);
    expect(preview.blocked).toEqual([
      expect.objectContaining({
        reason: "started",
        match: expect.objectContaining({ label: "Quarter-final 1" }),
      }),
    ]);
    await expect(
      director().recordMatchResult({
        matchId: decider.id,
        result,
        previewHash: preview.previewHash,
        reason: "The score sheet had the teams the wrong way round",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("Quarter-final 1 has already started"),
    });
    // Nothing moved.
    expect((await poolMatch(1, 8)).winner_team_id).toBe(live.team("open", 1));
    expect(
      await rows(`select 1 from live_match_results where match_id = $1`, [
        decider.id,
      ]),
    ).toHaveLength(1);
  });

  it("refuses a stale review and a match of an earlier draw", async () => {
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    const result = {
      kind: "score" as const,
      sets: [
        [21, 10],
        [21, 12],
      ] as [number, number][],
    };
    const preview = await director().recordMatchResultPreview({
      matchId: semi.id,
      result,
    });
    // Someone records the other semi-final after the review.
    const other = await match(live.juniorsBracket, "juniors-w-r1-m2");
    await record(other.id, "a");
    await expect(
      director().recordMatchResult({
        matchId: semi.id,
        result,
        previewHash: preview.previewHash,
        reason: "Score sheet from the court",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("Review it again"),
    });
    // A new draw replaces this one: the old match no longer advances anything.
    await pg.query(
      `insert into brackets (id, division_id, version, format, structure, live_at)
       select gen_random_uuid(), division_id, 2, format, structure, now() from brackets where id = $1`,
      [live.juniorsBracket],
    );
    await expect(
      director().recordMatchResult({
        matchId: semi.id,
        result,
        previewHash: preview.previewHash,
        reason: "Score sheet from the court",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("earlier draw"),
    });
  });

  it("drops a double-elimination loser to the contenders' side, and a forfeit advances the other team", async () => {
    const first = await match(live.womenBracket, "women-w-r1-m1");
    await record(first.id, "a");
    const winnersNext = await match(live.womenBracket, "women-w-r2-m1");
    const losersNext = await match(live.womenBracket, "women-l-r1-m1");
    expect(winnersNext.team_a_id).toBe(live.team("women", 1));
    expect(losersNext.team_a_id).toBe(live.team("women", 8));
    const second = await match(live.womenBracket, "women-w-r1-m2");
    const forfeit = {
      kind: "forfeit" as const,
      forfeitTeamId: second.team_a_id!,
    };
    const preview = await director().recordMatchResultPreview({
      matchId: second.id,
      result: forfeit,
    });
    const saved = await director().forfeitMatch({
      matchId: second.id,
      forfeitTeamId: second.team_a_id!,
      previewHash: preview.previewHash,
      reason: "Team did not arrive",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(saved.match).toMatchObject({
      state: "decided",
      score: { sets: [], forfeit: true, winnerTeamId: second.team_b_id },
    });
    expect((await match(live.womenBracket, "women-w-r1-m2")).status).toBe(
      "forfeit",
    );
    expect((await match(live.womenBracket, "women-w-r2-m1")).team_b_id).toBe(
      second.team_b_id,
    );
    expect((await match(live.womenBracket, "women-l-r1-m1")).team_b_id).toBe(
      second.team_a_id,
    );
  });

  it("advances at once on an official scorer's final score, through the scoring procedures", async () => {
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    await pg.query(
      `update matches set assigned_scorekeeper_person_id = $1 where id = $2`,
      [live.scorer, semi.id],
    );
    const scorer = api(staff(live.scorer, "scorekeeper")).operator;
    await scorer.startMatchScoring({
      matchId: semi.id,
      deviceId: "court-11-phone",
      initialServer: "A",
      confirmed: true,
      idempotencyKey: key(),
    });
    const events = Array.from({ length: 42 }, (_, index) => ({
      sequence: index + 2,
      monotonicCounter: index + 2,
      event: {
        id: crypto.randomUUID(),
        type: "rally-won" as const,
        winner: "A" as const,
        occurredAt: now.toISOString(),
      },
    }));
    const done = await scorer.appendMatchEvents({
      matchId: semi.id,
      deviceId: "court-11-phone",
      events,
      idempotencyKey: key(),
    });
    expect(done.scoring.status).toBe("pending-verification");
    // The scoring events and the match's own status are untouched...
    expect((await match(live.juniorsBracket, "juniors-w-r1-m1")).status).toBe(
      "pending-verification",
    );
    // ...and the final already has its first team.
    expect(
      await rows(
        `select kind, sets from live_match_results where match_id = $1`,
        [semi.id],
      ),
    ).toEqual([
      {
        kind: "scorer",
        sets: [
          [21, 0],
          [21, 0],
        ],
      },
    ]);
    expect(
      (await match(live.juniorsBracket, "juniors-w-r2-m1")).team_a_id,
    ).toBe(semi.team_a_id);
  });

  it("waits for the other team when the players reported the score themselves", async () => {
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m2");
    await pg.query(
      `update matches set status = 'pending-verification', winner_team_id = team_a_id,
              verification = 'self-reported' where id = $1`,
      [semi.id],
    );
    await onMatchScoreSubmitted({
      actor: person(live.player("juniors", 2, 0), true),
      matchId: semi.id,
      requestId: "self-report",
      now,
    });
    expect(
      (await match(live.juniorsBracket, "juniors-w-r2-m1")).team_b_id,
    ).toBeNull();
    const desk = await director().eventDesk({ sessionId: live.session });
    expect(desk.needsDecision.map((card) => [card.id, card.state])).toEqual([
      [semi.id, "result-pending"],
    ]);
    await pg.query(`update matches set status = 'verified' where id = $1`, [
      semi.id,
    ]);
    await onMatchVerified({ matchId: semi.id, requestId: "confirmed", now });
    expect(
      (await match(live.juniorsBracket, "juniors-w-r2-m1")).team_b_id,
    ).toBe(semi.team_a_id);
  });

  it("delays a match and, when asked, the matches after it on that court", async () => {
    const first = await poolMatch(1, 16);
    const onCourt = await rows<{ id: string; scheduled_at: Date }>(
      `select id, scheduled_at from matches where court_id = $1 order by scheduled_at`,
      [first.court_id],
    );
    expect(onCourt).toHaveLength(3);
    const target = onCourt[1]!;
    const delayed = await director().delayMatch({
      matchId: target.id,
      minutes: 20,
      cascade: true,
      reason: "Wind delay on the centre courts",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(delayed.changed.map((change) => change.matchId)).toEqual([
      onCourt[1]!.id,
      onCourt[2]!.id,
    ]);
    const after = await rows<{ scheduled_at: Date }>(
      `select scheduled_at from matches where court_id = $1 order by scheduled_at`,
      [first.court_id],
    );
    expect(
      after.map((row) => row.scheduled_at.getTime() - now.getTime()),
    ).toEqual([0, 65 * 60_000, 110 * 60_000]);
    const desk = await director().eventDesk({ sessionId: live.session });
    expect(desk.delays.map((entry) => [entry.match.id, entry.minutes])).toEqual(
      expect.arrayContaining([
        [onCourt[1]!.id, 20],
        [onCourt[2]!.id, 20],
      ]),
    );
    await pg.query(`update matches set status = 'live' where id = $1`, [
      onCourt[0]!.id,
    ]);
    await expect(
      director().delayMatch({
        matchId: onCourt[0]!.id,
        minutes: 10,
        cascade: false,
        reason: "Wind delay on the centre courts",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("C. courts and the queue", () => {
  it("shows a director sixteen courts, the queue in plan order and proposals, with no money", async () => {
    const desk = await director().eventDesk({ sessionId: live.session });
    expect(desk.scope).toBe("all");
    expect(desk.courts.map((court) => court.court.name)).toEqual(
      Array.from({ length: 16 }, (_, index) => `Court ${index + 1}`),
    );
    expect(desk.counts).toMatchObject({
      courtsInUse: 0,
      courtsFree: 16,
      live: 0,
    });
    // 24 pool matches, 4 + 2 first-round matches with both teams.
    expect(desk.counts.ready).toBe(30);
    expect(desk.queue).toHaveLength(30);
    // The first round is free; a team's later pool match waits behind it.
    expect(desk.queue.filter((entry) => entry.free)).toHaveLength(14);
    expect(desk.queue.find((entry) => !entry.free)?.waitingOn?.reason).toBe(
      "team-ahead-in-queue",
    );
    expect(desk.proposals).toHaveLength(14);
    expect(
      desk.proposals.every((proposal) => proposal.reason === "planned"),
    ).toBe(true);
    expect(moneyKeys(desk)).toEqual([]);
    // Reading proposals applies nothing.
    await director().courtProposals({ sessionId: live.session });
    expect(await rows(`select 1 from live_schedule_changes`)).toHaveLength(0);
  });

  it("shows a scorer only the court of the match assigned to them", async () => {
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    await pg.query(
      `update matches set assigned_scorekeeper_person_id = $1 where id = $2`,
      [live.scorer, semi.id],
    );
    const desk = await api(
      staff(live.scorer, "scorekeeper"),
    ).operator.live.eventDesk({
      sessionId: live.session,
    });
    expect(desk.scope).toBe("assigned");
    expect(desk.courts.map((court) => court.court.name)).toEqual(["Court 11"]);
    expect(desk.courts[0]?.next?.id).toBe(semi.id);
    expect(desk.queue).toEqual([]);
    expect(desk.counts.matches).toBe(1);
    await expect(
      api(staff(live.scorer, "scorekeeper")).operator.live.assignMatchToCourt({
        matchId: semi.id,
        courtId: live.courts[15]!,
        reason: "Court 11 is wet",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("answers another club's ids as not found", async () => {
    const stranger = api({
      ...staff(live.owner, "owner"),
      organizationId: live.otherOrg,
    }).operator.live;
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    await expect(
      stranger.eventDesk({ sessionId: live.session }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      stranger.callTeamsToCourt({
        matchId: semi.id,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      stranger.recordMatchResultPreview({
        matchId: semi.id,
        result: { kind: "score", sets: [[21, 10]] },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      stranger.changeDivisionFeePreview({
        divisionId: live.open,
        entryFeeMinor: 1,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("moves a match to a court and refuses to double-book a court or a team", async () => {
    const one = await poolMatch(1, 16);
    const two = await poolMatch(8, 9);
    // Same court, same time as another match.
    await expect(
      director().assignMatchToCourt({
        matchId: one.id,
        courtId: two.court_id!,
        reason: "Court 1 is wet",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("already has"),
    });
    // The same team in two matches at one time.
    const later = await poolMatch(1, 9);
    await expect(
      director().assignMatchToCourt({
        matchId: later.id,
        courtId: live.courts[15]!,
        scheduledAt: now.toISOString(),
        reason: "Bring it forward",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "One of these teams has another match at that time.",
    });
    // A court at another club's venue.
    await expect(
      director().assignMatchToCourt({
        matchId: one.id,
        courtId: crypto.randomUUID(),
        reason: "Court 1 is wet",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const moved = await director().assignMatchToCourt({
      matchId: one.id,
      courtId: live.courts[15]!,
      reason: "Court 1 is wet",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(moved.changed).toEqual([
      {
        matchId: one.id,
        court: { id: live.courts[15], name: "Court 16" },
        scheduledAt: now.toISOString(),
      },
    ]);
    expect(
      await rows(
        `select kind, source, reason from live_schedule_changes where match_id = $1`,
        [one.id],
      ),
    ).toEqual([
      { kind: "court", source: "director", reason: "Court 1 is wet" },
    ]);
    const day = await api(
      person(live.player("open", 1, 0)),
    ).player.live.eventDay({
      sessionId: live.session,
    });
    expect(day.next?.courtChange).toMatchObject({
      from: { name: "Court 1" },
      to: { name: "Court 16" },
    });
  });

  it("proposes the next free court and applies it only for a person, or when the event allows it", async () => {
    // Un-plan one women's first-round match: it has no court.
    const loose = await match(live.womenBracket, "women-w-r1-m4");
    await pg.query(`update matches set court_id = null where id = $1`, [
      loose.id,
    ]);
    const proposals = await director().courtProposals({
      sessionId: live.session,
    });
    expect(proposals.autoAssignCourts).toBe(false);
    const next = proposals.proposals.find(
      (proposal) => proposal.match.id === loose.id,
    );
    expect(next).toMatchObject({ reason: "next-in-queue" });
    // A result with auto-assign off assigns nothing.
    const first = await match(live.womenBracket, "women-w-r1-m1");
    const { saved } = await record(first.id, "a");
    expect(saved.autoAssigned).toEqual([]);
    expect(
      (await match(live.womenBracket, "women-w-r1-m4")).court_id,
    ).toBeNull();
    // The director turns it on; the next result sends the match to a court.
    await expect(
      director().setAutoAssignCourts({
        sessionId: live.session,
        enabled: true,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).resolves.toEqual({ autoAssignCourts: true });
    const second = await match(live.womenBracket, "women-w-r1-m2");
    const after = await record(second.id, "a");
    expect(after.saved.autoAssigned.map((entry) => entry.matchId)).toContain(
      loose.id,
    );
    const assigned = await match(live.womenBracket, "women-w-r1-m4");
    expect(assigned.court_id).not.toBeNull();
    expect(
      await rows(
        `select source from live_schedule_changes where match_id = $1`,
        [loose.id],
      ),
    ).toEqual([{ source: "auto-assign" }]);
    // No court holds two matches at one time, and no team is in two.
    const clash = await rows(
      `select court_id, scheduled_at, count(*) from matches
        where court_id is not null and scheduled_at is not null and status = 'scheduled'
        group by 1, 2 having count(*) > 1`,
    );
    expect(clash).toEqual([]);
  });

  it("a person applies a proposal they picked", async () => {
    const loose = await match(live.womenBracket, "women-w-r1-m4");
    await pg.query(`update matches set court_id = null where id = $1`, [
      loose.id,
    ]);
    const proposals = await director().courtProposals({
      sessionId: live.session,
    });
    const pick = proposals.proposals.find((p) => p.match.id === loose.id)!;
    const applied = await api(
      staff(live.desk, "front-desk"),
    ).operator.live.applyCourtProposals({
      sessionId: live.session,
      proposals: [{ matchId: pick.match.id, courtId: pick.court.id }],
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(applied.changed).toHaveLength(1);
    expect((await match(live.womenBracket, "women-w-r1-m4")).court_id).toBe(
      pick.court.id,
    );
  });

  it("calls both teams, records who was called (a junior's guardian too) and who opened it", async () => {
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    const call = await director().callTeamsToCourt({
      matchId: semi.id,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(call.court.name).toBe("Court 11");
    // Four juniors and the one verified guardian.
    expect(call.called).toBe(5);
    expect(call.notices).toEqual({ sent: 0, notConfigured: 5, skipped: 0 });
    const recipients = await rows<{
      person_id: string;
      guardian_of_person_id: string | null;
    }>(
      `select person_id, guardian_of_person_id from live_court_call_recipients where call_id = $1`,
      [call.callId],
    );
    expect(recipients).toContainEqual({
      person_id: live.guardian,
      guardian_of_person_id: live.player("juniors", 1, 0),
    });
    expect(recipients.map((row) => row.person_id)).not.toContain(
      live.spectator,
    );
    const junior = live.player("juniors", 1, 0);
    const day = await api(person(junior, true)).player.live.eventDay({
      sessionId: live.session,
    });
    expect(day.next?.state).toBe("called");
    expect(day.call).toMatchObject({
      id: call.callId,
      court: { name: "Court 11" },
    });
    expect(day.call?.openedAt).toBeUndefined();
    await api(person(junior, true)).player.live.openCourtCall({
      callId: call.callId,
    });
    await expect(
      api(person(live.spectator)).player.live.openCourtCall({
        callId: call.callId,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const desk = await director().eventDesk({ sessionId: live.session });
    expect(desk.calls).toEqual([
      expect.objectContaining({ matchId: semi.id, called: 5, opened: 1 }),
    ]);
    expect(desk.courts[10]?.now).toMatchObject({
      id: semi.id,
      state: "called",
    });
    const found = await director().eventPlayers({
      sessionId: live.session,
      query: playerName("juniors", 1, 0).family.slice(0, 4),
    });
    expect(
      found.results.find((hit) => hit.personId === junior)?.call?.openedAt,
    ).toBeDefined();
    // The court is taken: another match cannot be called onto it.
    const final = await match(live.juniorsBracket, "juniors-w-r2-m1");
    await expect(
      director().callTeamsToCourt({
        matchId: final.id,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("D. notices that actually send", () => {
  it("records 'not configured' and calls no provider when push has no production values", async () => {
    const { fetchMock } = stubPush(false);
    await device(live.player("juniors", 1, 0));
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    await director().callTeamsToCourt({
      matchId: semi.id,
      confirmed: true,
      idempotencyKey: key(),
    });
    const stored = await notices("called-to-court");
    expect(stored).toHaveLength(5);
    expect(stored.every((row) => row.status === "not-configured")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends a call by the Concierge rules: guardian copy, no junior without one, blocks", async () => {
    const { sent } = stubPush(true);
    const [guarded, unguarded] = [
      live.player("juniors", 1, 0),
      live.player("juniors", 1, 1),
    ];
    const opponent = live.player("juniors", 4, 0);
    const blocker = live.player("juniors", 4, 1);
    for (const id of [guarded, unguarded, opponent, blocker, live.guardian])
      await device(id);
    await pg.query(
      `insert into messaging_blocks (blocker_person_id, blocked_principal_type, blocked_principal_id)
       values ($1, 'organization', $2)`,
      [blocker, live.org],
    );
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    const call = await director().callTeamsToCourt({
      matchId: semi.id,
      confirmed: true,
      idempotencyKey: key(),
    });
    const stored = await notices("called-to-court");
    const outcome = Object.fromEntries(
      stored.map((row) => [row.person_id, row.skip_reason ?? row.status]),
    );
    expect(outcome).toEqual({
      [guarded]: "sent",
      [live.guardian]: "sent",
      // A junior is reached only with a verified guardian.
      [unguarded]: "no-guardian",
      [opponent]: "no-guardian",
      [blocker]: "blocked",
    });
    expect(call.notices).toEqual({ sent: 2, notConfigured: 0, skipped: 3 });
    expect(sent.map((message) => message.to).sort()).toEqual(
      [
        `ExponentPushToken[${guarded}]`,
        `ExponentPushToken[${live.guardian}]`,
      ].sort(),
    );
    const mine = sent.find((message) => message.to.includes(guarded))!;
    expect(mine.title).toBe("Go to Court 11 now");
    // Team names are the juniors' short names; the label is the round.
    expect(mine.body).toMatch(/ vs .* · Semi-final 1$/);
    expect(mine.body).not.toContain(playerName("juniors", 1, 0).family);
    expect(mine.data).toMatchObject({
      type: "duna.live",
      trigger: "called-to-court",
      sessionId: live.session,
      matchId: semi.id,
      callId: call.callId,
      deepLink: `duna://events/${live.slug}/my-day`,
    });
    const guardianCopy = sent.find((message) =>
      message.to.includes(live.guardian),
    )!;
    expect(guardianCopy.title).toBe(mine.title);
    expect(guardianCopy.body).toBe(
      `${playerName("juniors", 1, 0).given}: ${mine.body}`,
    );
  });

  it("holds a result notice in quiet hours but not a court change, and never sends twice", async () => {
    const { sent, fetchMock } = stubPush(true);
    const quiet = live.player("women", 1, 0);
    const awake = live.player("women", 1, 1);
    const follower = live.spectator;
    for (const id of [quiet, awake, follower]) await device(id);
    await pg.query(
      `insert into person_channel_preferences (person_id, quiet_hours_start, quiet_hours_end, timezone)
       values ($1, '00:00', '23:59', 'UTC')`,
      [quiet],
    );
    await api(person(follower)).player.live.followTeam({
      sessionId: live.session,
      teamId: live.team("women", 1),
    });
    const first = await match(live.womenBracket, "women-w-r1-m1");
    await record(first.id, "a");
    const result = Object.fromEntries(
      (await notices("result-next")).map((row) => [
        row.person_id,
        row.skip_reason ?? row.status,
      ]),
    );
    expect(result[quiet]).toBe("quiet-hours");
    expect(result[awake]).toBe("sent");
    expect(result[follower]).toBe("sent");
    const won = sent.find((message) => message.to.includes(awake))!;
    expect(won.title).toBe("You won · Quarter-final 1");
    expect(won.body).toBe("Next: Semi-final 1");
    const followed = sent.find((message) => message.to.includes(follower))!;
    expect(followed.title).toMatch(/ won · Quarter-final 1$/);
    // A court change is operational: it reaches the person in quiet hours.
    const next = await match(live.womenBracket, "women-w-r1-m3");
    sent.length = 0;
    await pg.query(
      `insert into person_channel_preferences (person_id, quiet_hours_start, quiet_hours_end, timezone)
       values ($1, '00:00', '23:59', 'UTC')`,
      [live.player("women", 2, 0)],
    );
    await device(live.player("women", 2, 0));
    await director().assignMatchToCourt({
      matchId: next.id,
      courtId: live.courts[15]!,
      reason: "Court 7 is wet",
      confirmed: true,
      idempotencyKey: key(),
    });
    const moved = sent.find((message) =>
      message.to.includes(live.player("women", 2, 0)),
    )!;
    expect(moved.title).toBe("Court changed: Court 7 to Court 16");
    // Delivering again finds nothing queued, and the same notice is not queued twice.
    const calls = fetchMock.mock.calls.length;
    const { deliverLiveNotices, queueMatchNotice } = await import("./notify");
    await queueMatchNotice({
      organizationId: live.org,
      sessionId: live.session,
      matchId: first.id,
      trigger: "result-next",
      dedupeKey: `result-next:${first.id}:${live.team("women", 1)}`,
      followers: true,
      now,
    });
    await deliverLiveNotices({ sessionId: live.session, now });
    expect(fetchMock.mock.calls.length).toBe(calls);
    const unique = await rows(
      `select person_id, dedupe_key, count(*) from live_notifications group by 1, 2 having count(*) > 1`,
    );
    expect(unique).toEqual([]);
  });

  it("tells a team it is up soon once play has started on its court", async () => {
    const { sent } = stubPush(true);
    // Court 1 holds three Pool A matches in a row.
    const court = await rows<{
      id: string;
      team_a_id: string;
      team_b_id: string;
    }>(
      `select id, team_a_id, team_b_id from matches where court_id = $1 order by scheduled_at`,
      [live.courts[0]],
    );
    const third = court[2]!;
    const members = await rows<{ person_id: string }>(
      `select person_id from team_members where team_id in ($1, $2)`,
      [third.team_a_id, third.team_b_id],
    );
    for (const member of members) await device(member.person_id);
    expect(await notices("up-soon")).toHaveLength(0);
    await record(court[0]!.id, "a");
    const soon = await notices("up-soon");
    expect(
      soon.filter((row) => row.dedupe_key === `up-soon:${third.id}`),
    ).toHaveLength(4);
    const message = sent.find(
      (entry) =>
        entry.title.startsWith("You're up soon") &&
        entry.to.includes(members[0]!.person_id),
    )!;
    expect(message.title).toBe("You're up soon on Court 1");
    // The next result does not tell them again.
    const before = soon.length;
    await record(court[1]!.id, "a");
    expect(
      (await notices("up-soon")).filter(
        (row) => row.dedupe_key === `up-soon:${third.id}`,
      ),
    ).toHaveLength(4);
    expect((await notices("up-soon")).length).toBeGreaterThanOrEqual(before);
  });

  it("is the sender for the pushes queued when the event goes live", async () => {
    const { sent } = stubPush(true);
    const withDevice = live.player("open", 1, 0);
    const noDevice = live.player("open", 1, 1);
    await device(withDevice);
    for (const personId of [withDevice, noDevice]) {
      await pg.query(
        `insert into messages (organization_id, recipient_person_id, channel, kind, subject, body, status, scheduled_at)
         values ($1, $2, 'push', 'tournament-live', 'Live', 'Body', 'queued', $3),
                ($1, $2, 'in-app', 'tournament-live', 'Live', 'Body', 'queued', $3)`,
        [live.org, personId, now],
      );
    }
    // An older publish's row for the same person is not this one's to settle.
    await pg.query(
      `insert into messages (organization_id, recipient_person_id, channel, kind, subject, body, status, scheduled_at)
       values ($1, $2, 'push', 'tournament-live', 'Earlier', 'Body', 'queued', $3)`,
      [live.org, withDevice, new Date(now.getTime() - 86_400_000)],
    );
    const summary = await sendEventLiveNotices({
      organizationId: live.org,
      sessionId: live.session,
      personIds: [withDevice, noDevice],
      queuedAt: now,
      now,
    });
    expect(summary).toEqual({ sent: 1, notConfigured: 0, skipped: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      title: "Golden Hour Open",
      body: "Pools and match times are live. Open your day for your matches.",
    });
    expect(
      await rows(
        `select recipient_person_id, status from messages where channel = 'push' order by status`,
      ),
    ).toEqual([
      { recipient_person_id: withDevice, status: "queued" },
      { recipient_person_id: withDevice, status: "sent" },
      { recipient_person_id: noDevice, status: "skipped" },
    ]);
    // Again: nothing is sent a second time.
    await sendEventLiveNotices({
      organizationId: live.org,
      sessionId: live.session,
      personIds: [withDevice, noDevice],
      now,
    });
    expect(sent).toHaveLength(1);
  });
});

describe("E. reads", () => {
  it("gives a pool player their day in order and what each finishing place leads to", async () => {
    await director().resolveDivision({
      divisionId: live.open,
      idempotencyKey: key(),
    });
    const captain = person(live.player("open", 1, 0));
    const day = await api(captain).player.live.eventDay({
      sessionId: live.session,
    });
    expect(day.person.name).toBe("Mara Lewis");
    const entry = day.entries[0]!;
    expect(entry.division.name).toBe("Open");
    expect(entry.matches.map((card) => [card.court?.name, card.state])).toEqual(
      [
        ["Court 1", "ready"],
        ["Court 1", "ready"],
        ["Court 1", "ready"],
      ],
    );
    expect(day.next).toMatchObject({
      state: "ready",
      court: { name: "Court 1" },
      scheduledAt: now.toISOString(),
      pool: "A",
    });
    expect(entry.path?.pool).toMatchObject({
      key: "A",
      standing: "open",
      bestRank: 1,
      worstRank: 4,
      advanceCount: 2,
      remainingMatches: 3,
    });
    expect(
      entry.path?.pool?.byRank.map((rank) => rank.outcome.outcome),
    ).toEqual([
      expect.objectContaining({
        kind: "match",
        match: expect.objectContaining({
          label: "Quarter-final 1",
          opponent: { awaiting: "2nd in Pool B" },
        }),
      }),
      expect.objectContaining({
        kind: "match",
        match: expect.objectContaining({ label: "Quarter-final 3" }),
      }),
      { kind: "pool-out", pool: "A", rank: 3 },
      { kind: "pool-out", pool: "A", rank: 4 },
    ]);
    await playPoolA();
    const after = await api(captain).player.live.eventDay({
      sessionId: live.session,
    });
    expect(after.entries[0]!.path).toMatchObject({
      status: "playing",
      pool: { rank: 1, complete: true, standing: "advances" },
      next: {
        ifWin: { outcome: { kind: "match", match: { label: "Semi-final 1" } } },
        ifLose: { outcome: { kind: "place", place: 5, tied: true } },
      },
    });
    expect(after.next).toMatchObject({
      label: "Quarter-final 1",
      state: "waiting",
      sideB: { awaiting: "2nd in Pool B" },
    });
    const out = await api(
      person(live.player("open", 16, 0)),
    ).player.live.eventDay({
      sessionId: live.session,
    });
    expect(out.entries[0]!.path).toMatchObject({
      status: "eliminated",
      pool: { rank: 4, standing: "out" },
    });
    expect(out.next).toBeUndefined();
  });

  it("opens a junior's day for their verified guardian only", async () => {
    const junior = live.player("juniors", 1, 0);
    const day = await api(person(live.guardian)).player.live.eventDay({
      sessionId: live.session,
      personId: junior,
    });
    const short = `${playerName("juniors", 1, 0).given} ${playerName("juniors", 1, 0).family[0]}.`;
    expect(day.person.name).toBe(short);
    expect(day.next).toMatchObject({
      label: "Semi-final 1",
      court: { name: "Court 11" },
    });
    expect(day.entries[0]!.path?.next).toMatchObject({
      ifWin: { outcome: { kind: "match", match: { label: "Championship" } } },
      ifLose: { outcome: { kind: "place", place: 3, tied: true } },
    });
    // Not verified, and a stranger: refused.
    await expect(
      api(person(live.spectator)).player.live.eventDay({
        sessionId: live.session,
        personId: live.player("juniors", 1, 1),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api(person(live.player("open", 2, 0))).player.live.eventDay({
        sessionId: live.session,
        personId: junior,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api().player.live.eventDay({ sessionId: live.session }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("searches by prefix with team and court, hides juniors' surnames and photos, and honours 'hide me'", async () => {
    const ofTeamOne = (found: { results: { team: { id: string } }[] }) =>
      found.results.filter((hit) => hit.team.id === live.team("open", 1));
    const open = await api().public.live.eventPlayers({
      slug: live.slug,
      query: "mar",
    });
    const mine = ofTeamOne(open)[0] as (typeof open.results)[number];
    expect(mine).toMatchObject({
      kind: "player",
      name: "Mara Lewis",
      avatarUrl: expect.stringContaining("open-1-0"),
      division: { name: "Open" },
      team: { name: "Mara Lewis / Theo Ortega" },
      status: { kind: "next", court: { name: "Court 1" } },
    });
    const junior = playerName("juniors", 1, 0);
    const byFirst = await api().public.live.eventPlayers({
      slug: live.slug,
      query: junior.given.slice(0, 3),
    });
    const hit = byFirst.results.find(
      (result) => result.division.name === "Juniors",
    )!;
    expect(hit.name).toBe(`${junior.given} ${junior.family[0]}.`);
    expect(hit).not.toHaveProperty("avatarUrl");
    expect(hit.team.name).not.toContain(junior.family);
    expect(JSON.stringify(byFirst)).not.toContain(live.player("juniors", 1, 0));
    const bySurname = await api().public.live.eventPlayers({
      slug: live.slug,
      query: junior.family,
    });
    expect(
      bySurname.results.filter((result) => result.division.name === "Juniors"),
    ).toEqual([]);
    // "Hide me from event search", set by the player and by a guardian.
    const mara = person(live.player("open", 1, 0));
    await api(mara).player.live.setHideFromEventSearch({ hidden: true });
    expect(await api(mara).player.live.settings({})).toEqual({
      hideFromEventSearch: true,
    });
    const hidden = await api().public.live.eventPlayers({
      slug: live.slug,
      query: "mar",
    });
    expect(
      (ofTeamOne(hidden) as typeof hidden.results).map((result) => result.kind),
    ).toEqual(["team"]);
    await expect(
      api().public.live.eventPlayerDay({
        slug: live.slug,
        subject: { kind: "player", playerKey: mine.playerKey! },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const team = await api().public.live.eventPlayerDay({
      slug: live.slug,
      subject: { kind: "team", teamId: live.team("open", 1) },
    });
    expect(team.entries[0]!.matches).toHaveLength(3);
    await api(person(live.guardian)).player.live.setHideFromEventSearch({
      hidden: true,
      personId: live.player("juniors", 1, 0),
    });
    await expect(
      api(person(live.spectator)).player.live.setHideFromEventSearch({
        hidden: true,
        personId: live.player("juniors", 2, 0),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const gone = await api().public.live.eventPlayers({
      slug: live.slug,
      query: junior.given.slice(0, 3),
    });
    expect(
      gone.results.filter(
        (result) =>
          result.kind === "player" && result.division.name === "Juniors",
      ),
    ).toEqual([]);
    // Staff still find both.
    const staffHits = await api(
      staff(live.desk, "front-desk"),
    ).operator.live.eventPlayers({
      sessionId: live.session,
      query: "mar",
    });
    expect(
      staffHits.results.find(
        (hit) => hit.personId === live.player("open", 1, 0),
      ),
    ).toMatchObject({ name: "Mara Lewis", junior: false });
    // Another event's slug is another event.
    await expect(
      api().public.live.eventPlayers({ slug: "no-such-event", query: "mar" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("answers an unchanged poll with one query, and a changed one with the snapshot", async () => {
    const first = await api().public.live.snapshot({ slug: live.slug });
    if (!first.changed) throw new Error("expected a snapshot");
    expect(first.divisions.map((division) => division.name).sort()).toEqual([
      "Juniors",
      "Open",
      "Women",
    ]);
    expect(first.courts).toHaveLength(16);
    expect(
      first.divisions
        .find((d) => d.name === "Open")!
        .pools.map((pool) => pool.key),
    ).toEqual(["A", "B", "C", "D"]);
    expect(moneyKeys(first)).toEqual([]);
    const spy = vi.spyOn(pg, "query");
    const before = spy.mock.calls.length;
    const same = await api().public.live.snapshot({
      slug: live.slug,
      version: first.version,
    });
    const queries = spy.mock.calls
      .slice(before)
      .map((call) => String(call[0]))
      .filter((sql) => !/rate_limit|feature_flags/.test(sql));
    spy.mockRestore();
    expect(same).toEqual({ changed: false, version: first.version });
    expect(queries).toHaveLength(1);
    const semi = await match(live.juniorsBracket, "juniors-w-r1-m1");
    await record(semi.id, "a");
    const next = await api().public.live.snapshot({
      slug: live.slug,
      version: first.version,
    });
    if (!next.changed) throw new Error("expected a change");
    expect(next.version).not.toBe(first.version);
    const juniors = next.divisions.find(
      (division) => division.name === "Juniors",
    )!;
    const card = juniors.matches.find((entry) => entry.id === semi.id)!;
    expect(card).toMatchObject({
      state: "decided",
      score: {
        sets: [
          [21, 15],
          [21, 17],
        ],
      },
    });
    expect(
      juniors.matches.find((entry) => entry.label === "Championship")?.sideA
        .team,
    ).toBeDefined();
    // A draw that is not live is not public.
    await pg.query(`update brackets set live_at = null where id = $1`, [
      live.womenBracket,
    ]);
    const hiddenDraw = await api().public.live.snapshot({ slug: live.slug });
    if (!hiddenDraw.changed) throw new Error("expected a snapshot");
    expect(hiddenDraw.divisions.map((d) => d.name)).not.toContain("Women");
  });

  it("names the venue on the snapshot and finds a match's public event, never a draft's", async () => {
    const snapshot = await api().public.live.snapshot({ slug: live.slug });
    if (!snapshot.changed) throw new Error("expected a snapshot");
    expect(snapshot.event.venueId).toBe(live.venue);
    const match = snapshot.divisions[0]!.matches[0]!;
    await expect(
      api().public.live.matchEvent({ matchId: match.id }),
    ).resolves.toEqual({ slug: live.slug, divisionId: match.divisionId });
    await expect(
      api().public.live.matchEvent({ matchId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // An event the public cannot see yet does not give its address away.
    await pg.query(`update sessions set status = 'draft' where id = $1`, [
      live.session,
    ]);
    await expect(
      api().public.live.matchEvent({ matchId: match.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("stores a signed-in person's follows and sends them nothing they did not ask for", async () => {
    const fan = api(person(live.spectator)).player.live;
    await expect(
      fan.followTeam({
        sessionId: live.session,
        teamId: live.team("women", 2),
      }),
    ).resolves.toEqual({ teamIds: [live.team("women", 2)] });
    await expect(
      fan.followTeam({ sessionId: live.session, teamId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await fan.follows({ sessionId: live.session })).toEqual({
      teamIds: [live.team("women", 2)],
    });
    const day = await fan.eventDay({ sessionId: live.session });
    expect(day.entries).toEqual([]);
    expect(day.followedTeamIds).toEqual([live.team("women", 2)]);
    await expect(
      fan.unfollowTeam({
        sessionId: live.session,
        teamId: live.team("women", 2),
      }),
    ).resolves.toEqual({ teamIds: [] });
    await expect(
      api().player.live.followTeam({
        sessionId: live.session,
        teamId: live.team("women", 2),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("F. the three HQ procedures", () => {
  it("messageEntrants returns a Concierge review and sends nothing", async () => {
    const review = await owner().messageEntrants({
      sessionId: live.session,
      divisionId: live.women,
      text: "Women: check in at the pier tent by 9.",
    });
    expect(review.sent).toBe(false);
    expect(review.review).toBeDefined();
    expect(review.review!.status).not.toBe("sent");
    expect(
      await rows(
        `select 1 from conversation_messages where conversation_id = $1`,
        [review.conversationId],
      ),
    ).toHaveLength(0);
    expect(review.review!.recipients.length).toBe(16);
    // Youth-safe: a division with a junior who has no verified guardian is
    // refused by Concierge, in its own words.
    await expect(
      owner().messageEntrants({
        sessionId: live.session,
        divisionId: live.juniors,
        text: "Juniors: check in at the pier tent by 9.",
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("verified parent or guardian"),
    });
    await expect(
      api(staff(live.scorer, "scorekeeper")).operator.live.messageEntrants({
        sessionId: live.session,
        text: "Hello",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      owner().messageEntrants({
        sessionId: live.otherSession,
        text: "Hello",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("changeDivisionFee shows who paid what, to money roles only, and moves no money", async () => {
    await seedOpenPayments(db);
    for (const role of [
      "manager",
      "coach",
      "front-desk",
      "scorekeeper",
      "accountant",
    ] as const) {
      await expect(
        api(staff(live.coach, role)).operator.live.changeDivisionFeePreview({
          divisionId: live.open,
          entryFeeMinor: 6000,
        }),
        role,
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    const preview = await director().changeDivisionFeePreview({
      divisionId: live.open,
      entryFeeMinor: 6000,
    });
    expect(preview).toMatchObject({
      currency: "USD",
      currentFeeMinor: 8000,
      newFeeMinor: 6000,
      totals: { paidEntrants: 14, overpaidMinor: 28_000, underpaidMinor: 0 },
    });
    const states = preview.entrants.map((entry) => entry.state);
    expect(states.filter((value) => value === "paid")).toHaveLength(14);
    expect(states.filter((value) => value === "complimentary")).toHaveLength(1);
    // The 16 partners and the unpaid captain.
    expect(states.filter((value) => value === "unpaid")).toHaveLength(17);
    await expect(
      director().changeDivisionFee({
        divisionId: live.open,
        entryFeeMinor: 6000,
        previewHash: "not-the-reviewed-hash",
        reason: "A sponsor covered part of the fee",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const changed = await director().changeDivisionFee({
      divisionId: live.open,
      entryFeeMinor: 6000,
      previewHash: preview.previewHash,
      reason: "A sponsor covered part of the fee",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(changed).toEqual({
      divisionId: live.open,
      entryFeeMinor: 6000,
      currency: "USD",
      moneyMoved: false,
      toSettle: {
        overpaidEntrants: 14,
        overpaidMinor: 28_000,
        underpaidEntrants: 0,
        underpaidMinor: 0,
      },
    });
    expect(
      await rows(`select entry_fee_minor from divisions where id = $1`, [
        live.open,
      ]),
    ).toEqual([{ entry_fee_minor: 6000 }]);
    expect(await rows(`select 1 from refund_records`)).toHaveLength(0);
    expect(
      await rows(
        `select reason from audit_log where action = 'division.entry_fee_changed'`,
      ),
    ).toEqual([{ reason: "A sponsor covered part of the fee" }]);
  });
});
