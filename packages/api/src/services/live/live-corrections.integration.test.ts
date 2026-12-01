/**
 * LIVE-API-2, item 2: correcting a past match with results flowing on,
 * against every real migration in in-memory Postgres.
 *
 * The rules, each tested in order:
 * (a) nothing after it is affected: applied;
 * (b) later matches not started: re-seated, courts and times kept;
 * (c) a later match in play or decided with a team that no longer belongs
 *     there is never set aside silently: the director chooses per match to
 *     replay it or let it stand, and the apply is refused if the division
 *     moved since the preview.
 * Sand Rating is reversed and re-applied (correcting twice equals
 * correcting once to the final value), predictions are settled again, and
 * each person hears once per correction.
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
  isDatabaseConfigured: () => true,
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { rebuildSandRatingProjection } from "../../match-service";
import {
  callerFor,
  key,
  kit,
  personActor,
  staffActor,
  stubPush,
} from "./live-event.test-support";
import { live, playerName, seedTournament } from "./live.test-support";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const api = (actor?: ApiActor, at = now) => callerFor(actor, at);
const director = (at = now) =>
  api(staffActor(live.director, "director"), at).operator.live;

type Sets = [number, number][];
const WIN_A: Sets = [
  [21, 15],
  [21, 17],
];
const WIN_B: Sets = [
  [15, 21],
  [17, 21],
];

/** A director enters a first result. */
async function record(matchId: string, sets: Sets, at = now) {
  const result = { kind: "score" as const, sets };
  const preview = await director(at).recordMatchResultPreview({
    matchId,
    result,
  });
  return director(at).recordMatchResult({
    matchId,
    result,
    previewHash: preview.previewHash,
    reason: "Score sheet from the court",
    confirmed: true,
    idempotencyKey: key(),
  });
}

async function correct(
  matchId: string,
  sets: Sets,
  options: {
    choices?: { matchId: string; choice: "replay" | "stand" }[];
    reason?: string;
    at?: Date;
  } = {},
) {
  const at = options.at ?? later(30);
  const result = { kind: "score" as const, sets };
  const choices = options.choices ?? [];
  const preview = await director(at).correctMatchResultPreview({
    matchId,
    result,
    choices,
  });
  const applied = await director(at).correctMatchResult({
    matchId,
    result,
    choices,
    previewHash: preview.previewHash,
    reason:
      options.reason ?? "The score sheet had the teams the wrong way round",
    confirmed: true,
    idempotencyKey: key(),
  });
  return { preview, applied };
}

const women = (logical: string) => t.match(live.womenBracket, logical);
const juniors = (logical: string) => t.match(live.juniorsBracket, logical);
const teamName = (division: "women" | "juniors", seed: number) =>
  `${playerName(division, seed, 0).display} / ${playerName(division, seed, 1).display}`;

async function publicCard(matchId: string) {
  const snapshot = await api().public.live.snapshot({ slug: live.slug });
  if (!snapshot.changed) throw new Error("expected a snapshot");
  return {
    card: snapshot.divisions
      .flatMap((division) => division.matches)
      .find((entry) => entry.id === matchId),
    text: JSON.stringify(snapshot),
  };
}

/** Women: the first two matches and the semi-final they feed are played. */
async function playWomenToSemi() {
  const one = await women("women-w-r1-m1");
  const two = await women("women-w-r1-m2");
  await record(one.id, WIN_A);
  await record(two.id, WIN_A);
  const semi = await women("women-w-r2-m1");
  await record(semi.id, WIN_A, later(10));
  return { one, two, semi: await women("women-w-r2-m1") };
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  stubPush(vi, false);
  await seedTournament(pg, db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("2a. nothing after it is affected", () => {
  it("applies a corrected score, marks it publicly without the reason, and tells each person once", async () => {
    const { sent } = stubPush(vi, true);
    const one = await women("women-w-r1-m1");
    await record(one.id, WIN_A);
    const seedOf = (teamId: string | null) =>
      [1, 2, 3, 4, 5, 6, 7, 8].find(
        (seed) => live.team("women", seed) === teamId,
      )!;
    const [a, b] = [seedOf(one.team_a_id), seedOf(one.team_b_id)];
    const players = [
      live.player("women", a, 0),
      live.player("women", a, 1),
      live.player("women", b, 0),
      live.player("women", b, 1),
    ];
    for (const personId of [...players, live.spectator])
      await t.device(personId);
    // A signed-in fan follows team A.
    await api(personActor(live.spectator)).player.live.followTeam({
      sessionId: live.session,
      teamId: one.team_a_id!,
    });
    const before = await women("women-w-r2-m1");
    sent.length = 0;
    await pg.query(`delete from live_notifications`);

    const sets: Sets = [
      [21, 18],
      [21, 19],
    ];
    const result = { kind: "score" as const, sets };
    const preview = await director(later(30)).correctMatchResultPreview({
      matchId: one.id,
      result,
    });
    expect(preview).toMatchObject({
      winnerChanged: false,
      replaces: { sets: WIN_A, winnerTeamId: one.team_a_id },
      standings: [],
      downstream: [],
      needsChoice: [],
      ratingWillBeRecomputed: false,
      resultsConfirmed: false,
      canApply: true,
    });
    const request = {
      matchId: one.id,
      result,
      choices: [],
      previewHash: preview.previewHash,
      reason: "  Set two was  21-19,\n not 21-17 ",
      confirmed: true as const,
      idempotencyKey: key(),
    };
    const applied = await director(later(30)).correctMatchResult(request);
    expect(applied).toMatchObject({
      revision: 2,
      downstream: [],
      replays: [],
      ratingRecomputed: false,
      predictionsResettled: 0,
      notices: { sent: 5, notConfigured: 0, skipped: 0 },
    });
    // The same request again: the same answer, nothing written twice.
    expect(await director(later(30)).correctMatchResult(request)).toEqual(
      applied,
    );
    expect(
      await t.rows(
        `select revision, kind, sets from live_match_results where match_id = $1 order by revision`,
        [one.id],
      ),
    ).toEqual([
      { revision: 1, kind: "score", sets: WIN_A },
      { revision: 2, kind: "score", sets },
    ]);
    // What follows is untouched.
    expect(await women("women-w-r2-m1")).toEqual(before);
    // Public: a small "corrected" mark with the time. Never the reason.
    const shown = await publicCard(one.id);
    expect(shown.card).toMatchObject({
      score: { sets, winnerTeamId: one.team_a_id },
      corrected: { at: later(30).toISOString(), afterPlay: false },
      activity: { kind: "result-corrected" },
    });
    expect(shown.text).not.toContain("not 21-17");
    // Staff: the correction log, with the reason as plain text.
    const log = await director().corrections({ sessionId: live.session });
    expect(log.corrections).toMatchObject([
      {
        matchId: one.id,
        before: { sets: WIN_A },
        after: { sets },
        reason: "Set two was 21-19, not 21-17",
        choices: [],
        teamsAffected: 2,
        at: later(30).toISOString(),
      },
    ]);
    expect(await t.audits("match.result_corrected")).toMatchObject([
      { entity_id: one.id, reason: "Set two was 21-19, not 21-17" },
    ]);
    // One notice per person per correction: the four players and the follower.
    const rows = await t.notices("result-corrected");
    expect(rows.map((row) => row.person_id).sort()).toEqual(
      [...players, live.spectator].sort(),
    );
    expect(new Set(rows.map((row) => row.dedupe_key)).size).toBe(1);
    expect(sent).toHaveLength(5);
    const toTeamA = sent.find(
      (push) => push.to === `ExponentPushToken[${players[0]}]`,
    )!;
    expect(toTeamA.body).toBe(
      `Your result against ${teamName("women", b)} was corrected to 21-18, 21-19 by the club. Reason: Set two was 21-19, not 21-17`,
    );
    const toTeamB = sent.find(
      (push) => push.to === `ExponentPushToken[${players[2]}]`,
    )!;
    expect(toTeamB.body).toContain(
      `against ${teamName("women", a)} was corrected to 18-21, 19-21 by the club.`,
    );
  });

  it("keeps a reason short and plain, and corrects only a decided match", async () => {
    const one = await women("women-w-r1-m1");
    const result = { kind: "score" as const, sets: WIN_B };
    await expect(
      director().correctMatchResultPreview({ matchId: one.id, result }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "This match has no result yet. Record its result instead of correcting it.",
    });
    await record(one.id, WIN_A);
    const preview = await director().correctMatchResultPreview({
      matchId: one.id,
      result,
    });
    await expect(
      director().correctMatchResult({
        matchId: one.id,
        result,
        choices: [],
        previewHash: preview.previewHash,
        reason: "x".repeat(281),
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // A coach, the front desk and a scorer cannot correct a result.
    for (const [personId, role] of [
      [live.coach, "coach"],
      [live.desk, "front-desk"],
      [live.scorer, "scorekeeper"],
    ] as const) {
      const caller = api(staffActor(personId, role)).operator.live;
      await expect(
        caller.correctMatchResultPreview({ matchId: one.id, result }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    // The log is for the people who run the day: not a scorer.
    await expect(
      api(staffActor(live.scorer, "scorekeeper")).operator.live.corrections({
        sessionId: live.session,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // A forfeit can be corrected to a played result.
    const two = await women("women-w-r1-m2");
    const forfeit = { kind: "forfeit" as const, forfeitTeamId: two.team_a_id! };
    const forfeitPreview = await director().recordMatchResultPreview({
      matchId: two.id,
      result: forfeit,
    });
    await director().forfeitMatch({
      matchId: two.id,
      forfeitTeamId: two.team_a_id!,
      previewHash: forfeitPreview.previewHash,
      reason: "No show",
      confirmed: true,
      idempotencyKey: key(),
    });
    const { applied } = await correct(two.id, WIN_A);
    expect(applied.revision).toBe(2);
    expect((await women("women-w-r1-m2")).status).toBe("complete");
  });
});

describe("2b. later matches that have not started are re-seated", () => {
  it("changes the teams and keeps the court and the time", async () => {
    const semi = await juniors("juniors-w-r1-m1");
    await record(semi.id, WIN_A);
    const final = await juniors("juniors-w-r2-m1");
    expect(final.team_a_id).toBe(semi.team_a_id);
    const { preview, applied } = await correct(semi.id, WIN_B);
    expect(preview).toMatchObject({ winnerChanged: true, needsChoice: [] });
    expect(
      preview.downstream.map((entry) => [
        entry.match.id,
        entry.change,
        entry.played,
        entry.before.teamA?.id,
        entry.after.teamA?.id,
      ]),
    ).toEqual([
      [
        final.id,
        "teams-changed",
        "not-started",
        semi.team_a_id,
        semi.team_b_id,
      ],
    ]);
    expect(applied.replays).toEqual([]);
    const reseated = await juniors("juniors-w-r2-m1");
    expect(reseated).toMatchObject({
      id: final.id,
      team_a_id: semi.team_b_id,
      court_id: final.court_id,
      scheduled_at: final.scheduled_at,
      status: "scheduled",
    });
    // One notice per person: the four juniors and the one verified guardian.
    const rows = await t.notices("result-corrected");
    expect(rows).toHaveLength(5);
    expect(
      rows
        .filter((row) => row.guardian_of_person_id)
        .map((row) => [row.person_id, row.guardian_of_person_id]),
    ).toEqual([[live.guardian, live.player("juniors", 1, 0)]]);
    expect(new Set(rows.map((row) => row.person_id)).size).toBe(5);
  });

  it("moves a pool table and the bracket seats it feeds, and says who it changes", async () => {
    // Pool A (seeds 1, 8, 9, 16): the better seed wins every match.
    for (const [a, b] of [
      [1, 8],
      [1, 9],
      [1, 16],
      [8, 9],
      [8, 16],
      [9, 16],
    ] as const) {
      const row = await t.poolMatch(a, b);
      await record(
        row.id,
        row.team_a_id === live.team("open", a) ? WIN_A : WIN_B,
      );
    }
    const deciding = await t.poolMatch(1, 8);
    // Seed 8 beat seed 1 after all: they swap first and second.
    const flipped = deciding.team_a_id === live.team("open", 8) ? WIN_A : WIN_B;
    const { preview, applied } = await correct(deciding.id, flipped);
    expect(preview.standings).toHaveLength(1);
    expect(preview.standings[0]!.pool).toBe("A");
    expect(
      preview.standings[0]!.rows.map((row) => [
        row.team.id,
        row.before.rank,
        row.after.rank,
      ]).sort(),
    ).toEqual(
      [
        [live.team("open", 1), 1, 2],
        [live.team("open", 8), 2, 1],
      ].sort(),
    );
    // Two bracket matches change a team each; none had started.
    expect(preview.downstream.map((entry) => entry.played)).toEqual([
      "not-started",
      "not-started",
    ]);
    expect(applied.downstream).toHaveLength(2);
    const seats = await t.rows<{
      team_a_id: string | null;
      team_b_id: string | null;
    }>(
      `select team_a_id, team_b_id from matches
        where bracket_id = $1 and format->>'bracket' <> 'pool'`,
      [live.openBracket],
    );
    const seated = seats.flatMap((row) => [row.team_a_id, row.team_b_id]);
    expect(seated).toContain(live.team("open", 1));
    expect(seated).toContain(live.team("open", 8));
    const log = await director().corrections({ sessionId: live.session });
    expect(log.corrections[0]).toMatchObject({ teamsAffected: 2 });
  });

  it("is refused when the division moved since the preview", async () => {
    const semi = await juniors("juniors-w-r1-m1");
    await record(semi.id, WIN_A);
    const result = { kind: "score" as const, sets: WIN_B };
    const preview = await director().correctMatchResultPreview({
      matchId: semi.id,
      result,
    });
    // Meanwhile the other semi-final is decided.
    await record((await juniors("juniors-w-r1-m2")).id, WIN_A);
    await expect(
      director().correctMatchResult({
        matchId: semi.id,
        result,
        choices: [],
        previewHash: preview.previewHash,
        reason: "Wrong winner entered",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "The division changed since you reviewed this correction. Review it again.",
    });
    expect((await juniors("juniors-w-r1-m1")).winner_team_id).toBe(
      semi.team_a_id,
    );
  });
});

describe("2c. a later match already played or in play", () => {
  it("is never set aside silently: the preview lists it and the apply needs a choice", async () => {
    const { one, semi } = await playWomenToSemi();
    const result = { kind: "score" as const, sets: WIN_B };
    const preview = await director(later(30)).correctMatchResultPreview({
      matchId: one.id,
      result,
    });
    expect(preview.canApply).toBe(false);
    expect(
      preview.needsChoice.map((entry) => [
        entry.match.id,
        entry.played,
        entry.expected.teamA?.id,
      ]),
    ).toEqual([[semi.id, "played", one.team_b_id]]);
    await expect(
      director(later(30)).correctMatchResult({
        matchId: one.id,
        result,
        choices: [],
        previewHash: preview.previewHash,
        reason: "Wrong winner entered",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining(
        "has been played with teams this correction changes. Choose for each such match",
      ),
    });
    // Nothing changed.
    expect((await women("women-w-r1-m1")).winner_team_id).toBe(one.team_a_id);
    expect((await women("women-w-r2-m1")).status).toBe("complete");
    // A choice for a match the correction does not touch is refused.
    await expect(
      director(later(30)).correctMatchResultPreview({
        matchId: one.id,
        result,
        choices: [
          { matchId: semi.id, choice: "replay" },
          {
            matchId: (await women("women-w-r1-m4")).id,
            choice: "stand",
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("replays it with the right teams: the played result is set aside and it goes back in the queue", async () => {
    const { sent } = stubPush(vi, true);
    const { one, two, semi } = await playWomenToSemi();
    const newcomers = [0, 1].map((index) => {
      const seed = [1, 2, 3, 4, 5, 6, 7, 8].find(
        (candidate) => live.team("women", candidate) === one.team_b_id,
      )!;
      return live.player("women", seed, index as 0 | 1);
    });
    for (const personId of newcomers) await t.device(personId);
    const winnersFinal = await women("women-w-r3-m1");
    expect(winnersFinal.team_a_id).toBe(one.team_a_id);
    sent.length = 0;
    const { preview, applied } = await correct(one.id, WIN_B, {
      choices: [{ matchId: semi.id, choice: "replay" }],
    });
    expect(preview).toMatchObject({ canApply: true, needsChoice: [] });
    const replayEntry = preview.downstream.find(
      (entry) => entry.match.id === semi.id,
    )!;
    expect(replayEntry).toMatchObject({
      change: "teams-changed",
      played: "played",
      choice: "replay",
      before: { teamA: { id: one.team_a_id } },
      after: { teamA: { id: one.team_b_id }, teamB: { id: two.team_a_id } },
    });
    expect(applied.replays).toHaveLength(1);
    const { voidedMatchId, replayMatchId } = applied.replays[0]!;
    expect(voidedMatchId).toBe(semi.id);
    // The played match is kept, set aside; its result is void.
    expect(
      await t.rows(
        `select status, format->'voided'->>'replayMatchId' as replay from matches where id = $1`,
        [semi.id],
      ),
    ).toEqual([{ status: "cancelled", replay: replayMatchId }]);
    expect(
      await t.rows(
        `select revision, kind, winner_team_id from live_match_results
          where match_id = $1 order by revision`,
        [semi.id],
      ),
    ).toMatchObject([
      { revision: 1, kind: "score" },
      { revision: 2, kind: "void", winner_team_id: null },
    ]);
    // The replay: the right teams, not started, no court: back in the queue.
    const replay = await women("women-w-r2-m1");
    expect(replay).toMatchObject({
      id: replayMatchId,
      status: "scheduled",
      team_a_id: one.team_b_id,
      team_b_id: two.team_a_id,
      court_id: null,
      winner_team_id: null,
    });
    const desk = await director(later(31)).eventDesk({
      sessionId: live.session,
    });
    expect(desk.queue.map((entry) => entry.match.id)).toContain(replayMatchId);
    // What the set-aside result had decided is undone.
    expect((await women("women-w-r3-m1")).team_a_id).toBeNull();
    // The team that now plays the semi-final is told where it stands.
    const told = sent.filter((push) =>
      newcomers.some(
        (personId) => push.to === `ExponentPushToken[${personId}]`,
      ),
    );
    expect(told).toHaveLength(2);
    expect(told[0]!.body).toContain(
      "was corrected to 21-15, 21-17 by the club.",
    );
    expect(told[0]!.body).toContain("Now in Semi-final 1 against");
    // One row per person, whatever changed for them.
    const rows = await t.notices("result-corrected");
    expect(new Set(rows.map((row) => row.person_id)).size).toBe(rows.length);
    expect(
      (await director().corrections({ sessionId: live.session }))
        .corrections[0]!.choices,
    ).toEqual([{ matchId: semi.id, choice: "replay" }]);
  });

  it("stops a match in play that is chosen for replay, and ends its scorekeeper's turn", async () => {
    const one = await women("women-w-r1-m1");
    const two = await women("women-w-r1-m2");
    await record(one.id, WIN_A);
    await record(two.id, WIN_A);
    const semi = await women("women-w-r2-m1");
    await api(personActor(live.spectator), later(5)).player.live.scoring.claim({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    const result = { kind: "score" as const, sets: WIN_B };
    const preview = await director(later(30)).correctMatchResultPreview({
      matchId: one.id,
      result,
    });
    expect(preview.needsChoice.map((entry) => entry.played)).toEqual([
      "in-play",
    ]);
    await correct(one.id, WIN_B, {
      choices: [{ matchId: semi.id, choice: "replay" }],
    });
    expect(await t.rows(`select ended_reason from live_scorekeepers`)).toEqual([
      { ended_reason: "match_ended" },
    ]);
    expect((await women("women-w-r2-m1")).status).toBe("scheduled");
  });

  it("lets it stand: the bracket keeps the played result and the match is marked corrected after play", async () => {
    const { one, semi } = await playWomenToSemi();
    const contenders = await t.rows<{
      id: string;
      team_a_id: string | null;
      team_b_id: string | null;
    }>(
      `select id, team_a_id, team_b_id from matches
        where bracket_id = $1 and format->>'bracket' = 'losers'
          and (team_a_id = $2 or team_b_id = $2)`,
      [live.womenBracket, one.team_b_id],
    );
    expect(contenders).toHaveLength(1);
    const { preview, applied } = await correct(one.id, WIN_B, {
      choices: [{ matchId: semi.id, choice: "stand" }],
    });
    expect(preview.canApply).toBe(true);
    expect(
      preview.downstream.map((entry) => [
        entry.match.id,
        entry.change,
        entry.choice,
      ]),
    ).toEqual([[semi.id, "stands", "stand"]]);
    expect(applied.replays).toEqual([]);
    // The corrected match shows the corrected result...
    expect((await women("women-w-r1-m1")).winner_team_id).toBe(one.team_b_id);
    // ...the played semi-final keeps its teams and its result...
    expect(await women("women-w-r2-m1")).toMatchObject({
      id: semi.id,
      status: "complete",
      team_a_id: one.team_a_id,
      winner_team_id: semi.winner_team_id,
    });
    // ...and the bracket goes on from it: a score correction only. The team
    // that dropped to the contenders' side keeps its seat there, and the
    // team that played on is not sent there as well.
    expect((await women("women-w-r3-m1")).team_a_id).toBe(one.team_a_id);
    expect(
      await t.rows(
        `select id, team_a_id, team_b_id from matches where id = $1`,
        [contenders[0]!.id],
      ),
    ).toEqual(contenders);
    // Public: flagged "result corrected after play", with a time.
    const shown = await publicCard(semi.id);
    expect(shown.card?.corrected).toEqual({
      at: later(30).toISOString(),
      afterPlay: true,
    });
    expect((await publicCard(one.id)).card?.corrected).toMatchObject({
      afterPlay: false,
    });
    // Resolving the division again writes nothing.
    expect(
      await director().resolveDivision({
        divisionId: live.women,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ written: 0, blocked: 0 });
  });
});

describe("2d. Sand Rating and predictions follow the corrected result", () => {
  const ratingsOf = (teamIds: (string | null)[]) =>
    t.rows<{
      person_id: string;
      display: number;
      mu: number;
      rated_matches: number;
    }>(
      `select r.person_id, r.display, r.mu, r.rated_matches
         from ratings r join team_members tm on tm.person_id = r.person_id
        where tm.team_id = any($1::uuid[]) order by r.person_id`,
      [teamIds],
    );

  /** Women's first match, verified by both teams and rated: team A won. */
  async function ratedMatch() {
    const one = await women("women-w-r1-m1");
    await pg.query(
      `update matches set status = 'verified', winner_team_id = team_a_id,
              verification = 'both-confirmed', verification_weight_bps = 10000,
              rating_eligible = true, rating_applied_at = $2, completed_at = $2,
              rating_evidence = $3::jsonb
        where id = $1`,
      [
        one.id,
        now,
        JSON.stringify({
          setScores: WIN_A.map(([a, b]) => ({ a, b })),
          actualTeamA: 1,
          pointShareTeamA: 0.5,
          marginMultiplier: 1,
        }),
      ],
    );
    await rebuildSandRatingProjection({
      actor: staffActor(live.owner, "owner"),
      reason: "Test baseline",
      requestId: "baseline",
      now,
    });
    return one;
  }

  it("reverses the old rated result and applies the new one; correcting twice equals correcting once", async () => {
    const one = await ratedMatch();
    const teams = [one.team_a_id, one.team_b_id];
    const baseline = await ratingsOf(teams);
    expect(baseline).toHaveLength(4);
    const displayOf = (
      rows: Awaited<ReturnType<typeof ratingsOf>>,
      teamId: string | null,
    ) =>
      rows.filter((row) =>
        [0, 1].some((index) =>
          [1, 2, 3, 4, 5, 6, 7, 8].some(
            (seed) =>
              live.team("women", seed) === teamId &&
              live.player("women", seed, index as 0 | 1) === row.person_id,
          ),
        ),
      )[0]!.display;
    // Team A won: rated above team B.
    expect(displayOf(baseline, one.team_a_id)).toBeGreaterThan(
      displayOf(baseline, one.team_b_id),
    );
    const preview = await director(later(30)).correctMatchResultPreview({
      matchId: one.id,
      result: { kind: "score", sets: WIN_B },
    });
    expect(preview.ratingWillBeRecomputed).toBe(true);
    // First a wrong correction, then the right one.
    const first = await correct(one.id, [
      [21, 19],
      [19, 21],
      [15, 13],
    ]);
    expect(first.applied.ratingRecomputed).toBe(true);
    const second = await correct(one.id, WIN_B, { at: later(40) });
    expect(second.applied.ratingRecomputed).toBe(true);
    const twice = await ratingsOf(teams);
    expect(displayOf(twice, one.team_b_id)).toBeGreaterThan(
      displayOf(twice, one.team_a_id),
    );
    expect(twice.every((row) => row.rated_matches === 1)).toBe(true);
    // The same correction again changes no rating.
    const again = await correct(
      one.id,
      [
        [15, 21],
        [17, 21],
      ],
      { at: later(50) },
    );
    expect(again.applied.ratingRecomputed).toBe(false);
    expect(await ratingsOf(teams)).toEqual(twice);

    // A fresh day, corrected once straight to the final value.
    await seedTournament(pg, db);
    const fresh = await ratedMatch();
    await correct(fresh.id, WIN_B);
    const once = await ratingsOf([fresh.team_a_id, fresh.team_b_id]);
    expect(
      once.map((row) => [
        row.person_id,
        row.display,
        row.mu,
        row.rated_matches,
      ]),
    ).toEqual(
      twice.map((row) => [
        row.person_id,
        row.display,
        row.mu,
        row.rated_matches,
      ]),
    );
    expect(
      (await director().corrections({ sessionId: live.session }))
        .corrections[0],
    ).toMatchObject({ ratingRecomputed: true });
  });

  it("takes a rated match out of the rating when it becomes a forfeit, and leaves an unrated one alone", async () => {
    const one = await ratedMatch();
    const result = { kind: "forfeit" as const, forfeitTeamId: one.team_a_id! };
    const preview = await director(later(30)).correctMatchResultPreview({
      matchId: one.id,
      result,
    });
    const applied = await director(later(30)).correctMatchResult({
      matchId: one.id,
      result,
      choices: [],
      previewHash: preview.previewHash,
      reason: "The team had left: entered as a forfeit",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(applied.ratingRecomputed).toBe(true);
    expect(await ratingsOf([one.team_a_id, one.team_b_id])).toEqual([]);
    // A result entered at the desk never moved a rating: nothing to reverse.
    const two = await women("women-w-r1-m2");
    await record(two.id, WIN_A);
    const unrated = await correct(two.id, WIN_B, { at: later(40) });
    expect(unrated.applied.ratingRecomputed).toBe(false);
    expect(unrated.preview.ratingWillBeRecomputed).toBe(false);
  });

  it("settles a credits-only prediction market again, once, and returns credits when a result is set aside", async () => {
    const { one, semi } = await playWomenToSemi();
    const backerA = live.spectator;
    const backerB = live.guardian;
    async function market(matchId: string, title: string) {
      const [row] = await t.rows<{ id: string }>(
        `insert into prediction_markets (subject_type, subject_id, title, yes_label, no_label,
                                         status, resolved_side, settled_at)
         values ('match', $1, $2, 'Team A', 'Team B', 'settled', 'yes', now())
         returning id`,
        [matchId, title],
      );
      return row!.id;
    }
    async function account(personId: string, available: number) {
      const [row] = await t.rows<{ id: string }>(
        `insert into prediction_credit_accounts (person_id, cached_available_micros, lifetime_granted_micros)
         values ($1, $2, 10000000)
         on conflict (person_id) do update set cached_available_micros = $2
         returning id`,
        [personId, available],
      );
      return row!.id;
    }
    async function position(
      marketId: string,
      accountId: string,
      personId: string,
      side: "yes" | "no",
      won: boolean,
    ) {
      await pg.query(
        `insert into prediction_positions (market_id, account_id, person_id, side,
                                           shares_micros, cost_micros, payout_micros, status)
         values ($1, $2, $3, $4, 2000000, 1200000, $5, $6)`,
        [
          marketId,
          accountId,
          personId,
          side,
          won ? 2_000_000 : 0,
          won ? "won" : "lost",
        ],
      );
    }
    const balances = async () =>
      Object.fromEntries(
        (
          await t.rows<{ person_id: string; cached_available_micros: string }>(
            `select person_id, cached_available_micros from prediction_credit_accounts`,
          )
        ).map((row) => [row.person_id, Number(row.cached_available_micros)]),
      );
    // Team A "won": the backer of A was paid 2.0 credits, and has spent some.
    const firstMarket = await market(one.id, "First match");
    const semiMarket = await market(semi.id, "Semi-final");
    const accountA = await account(backerA, 500_000);
    const accountB = await account(backerB, 300_000);
    await position(firstMarket, accountA, backerA, "yes", true);
    await position(firstMarket, accountB, backerB, "no", false);
    await position(semiMarket, accountA, backerA, "yes", true);

    const { applied } = await correct(one.id, WIN_B, {
      choices: [{ matchId: semi.id, choice: "replay" }],
    });
    // Both markets: the corrected match and the one set aside.
    expect(applied.predictionsResettled).toBe(2);
    expect(
      await t.rows(
        `select subject_id, status, resolved_side from prediction_markets order by title`,
      ),
    ).toEqual([
      { subject_id: one.id, status: "settled", resolved_side: "no" },
      { subject_id: semi.id, status: "void", resolved_side: null },
    ]);
    // Backer B is paid their 2.0. Backer A's 2.0 is taken back as far as the
    // balance goes (never below zero), and the voided market returns the
    // 1.2 it cost in place of the 2.0 it had paid.
    expect(await balances()).toEqual({
      [backerA]: 0,
      [backerB]: 2_300_000,
    });
    expect(
      await t.rows(
        `select side, status, payout_micros::int as payout from prediction_positions
          where market_id = $1 order by side`,
        [firstMarket],
      ),
    ).toEqual([
      { side: "no", status: "won", payout: 2_000_000 },
      { side: "yes", status: "lost", payout: 0 },
    ]);
    expect(
      await t.rows(
        `select status, payout_micros::int as payout from prediction_positions where market_id = $1`,
        [semiMarket],
      ),
    ).toEqual([{ status: "void", payout: 1_200_000 }]);
    const ledger = await t.rows<{ delta: number; shortfall: string | null }>(
      `select delta_micros::int as delta, metadata->>'shortfallMicros' as shortfall
         from prediction_credit_ledger where kind = 'admin-adjustment' order by delta_micros`,
    );
    expect(ledger.map((row) => row.delta)).toEqual([-500_000, 2_000_000]);
    expect(ledger[0]!.shortfall).toBe("1500000");

    // The same correction again settles nothing again.
    const again = await correct(
      one.id,
      [
        [15, 21],
        [17, 21],
      ],
      { at: later(45) },
    );
    expect(again.applied.predictionsResettled).toBe(0);
    expect(await balances()).toEqual({ [backerA]: 0, [backerB]: 2_300_000 });
  });
});
