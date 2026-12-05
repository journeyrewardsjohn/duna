/**
 * LIVE-API-2, item 4: finishing an event and confirming results, against
 * every real migration in in-memory Postgres.
 *
 * Live -> Finished (`finishEvent`: scoring claims and court calls stop)
 *      -> Confirmed (`confirmResults`: results lock, final placings are
 *         stored under a version, each entrant hears once)
 *      -> Finished or Live again (`reopenResults`, the owner, with a reason).
 * And `unpublishEvent` for a published event nobody has entered.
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

import {
  generatePoolPlay,
  generatePoolPlayoff,
  generateSingleElimination,
  type PlayoffMatch,
} from "@duna/league-engine";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { finalPlacings } from "./finish";
import {
  callerFor,
  key,
  kit,
  moneyKeys,
  personActor,
  staffActor,
  stubPush,
} from "./live-event.test-support";
import { live, playerName, seedTournament } from "./live.test-support";
import { resolveDivision } from "./model";
import type { LiveDivision, LiveMatch } from "./types";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const api = (actor?: ApiActor, at = now) => callerFor(actor, at);
const director = (at = now) =>
  api(staffActor(live.director, "director"), at).operator.live;
const owner = (at = now) =>
  api(staffActor(live.owner, "owner"), at).operator.live;

type Sets = [number, number][];
const WIN_A: Sets = [
  [21, 15],
  [21, 17],
];
const WIN_B: Sets = [
  [15, 21],
  [17, 21],
];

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

const juniors = (logical: string) => t.match(live.juniorsBracket, logical);

/** The junior division is played out: seed 1 beats seed 2 in the final. */
async function playJuniors() {
  await record((await juniors("juniors-w-r1-m1")).id, WIN_A);
  await record((await juniors("juniors-w-r1-m2")).id, WIN_A);
  await record((await juniors("juniors-w-r2-m1")).id, WIN_A, later(60));
}

async function finish(at = later(120), leaveUndecided = true) {
  const preview = await director(at).finishEventPreview({
    sessionId: live.session,
  });
  return director(at).finishEvent({
    sessionId: live.session,
    previewHash: preview.previewHash,
    leaveUndecided,
    confirmed: true,
    idempotencyKey: key(),
  });
}

async function confirm(at = later(130)) {
  const preview = await director(at).confirmResultsPreview({
    sessionId: live.session,
  });
  return director(at).confirmResults({
    sessionId: live.session,
    previewHash: preview.previewHash,
    confirmed: true,
    idempotencyKey: key(),
  });
}

const juniorTeam = (seed: number) =>
  `${playerName("juniors", seed, 0).given} ${playerName("juniors", seed, 0).family[0]}. / ${playerName("juniors", seed, 1).given} ${playerName("juniors", seed, 1).family[0]}.`;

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

describe("4a. final placings", () => {
  function play(
    division: LiveDivision,
    winnerOf: (match: LiveMatch) => "a" | "b",
  ) {
    let current = division;
    for (let round = 0; round < 12; round += 1) {
      const rd = resolveDivision(current);
      const byLogical = new Map(
        rd.resolved.assignments.map((entry) => [entry.matchId, entry]),
      );
      current = {
        ...current,
        matches: current.matches.map((match) => {
          const seat = byLogical.get(match.logicalId);
          const seated = seat
            ? {
                ...match,
                ...(seat.teamAId ? { teamAId: seat.teamAId } : {}),
                ...(seat.teamBId ? { teamBId: seat.teamBId } : {}),
              }
            : match;
          if (seated.official || !seated.teamAId || !seated.teamBId)
            return seated;
          const winnerTeamId =
            winnerOf(seated) === "a" ? seated.teamAId : seated.teamBId;
          return {
            ...seated,
            status: "complete",
            winnerTeamId,
            official: {
              revision: 1,
              kind: "score" as const,
              winnerTeamId,
              sets: [
                [21, 15],
                [21, 17],
              ],
              recordedAt: now.toISOString(),
            },
          };
        }),
      };
    }
    return current;
  }
  const teamsOf = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `t${String(index + 1).padStart(2, "0")}`,
      seed: index + 1,
      name: `Team ${index + 1}`,
      memberIds: [],
    }));
  const divisionOf = (
    teams: ReturnType<typeof teamsOf>,
    matches: readonly PlayoffMatch[],
    extra: Partial<LiveDivision> = {},
  ): LiveDivision => {
    const bySeed = new Map(teams.map((team) => [team.seed, team.id]));
    return {
      id: "d",
      name: "Open",
      bracketId: "b",
      version: 1,
      format: "single-elimination",
      advancePerPool: 0,
      junior: false,
      teams,
      pools: {},
      matches: matches.map((match) => ({
        id: match.id,
        logicalId: match.id,
        bracket: match.bracket,
        round: match.round,
        position: match.position,
        sideA: match.sideA,
        sideB: match.sideB,
        ...(match.label ? { label: match.label } : {}),
        status: "scheduled",
        ...(match.sideA.kind === "seed" && bySeed.get(match.sideA.seed)
          ? { teamAId: bySeed.get(match.sideA.seed)! }
          : {}),
        ...(match.sideB.kind === "seed" && bySeed.get(match.sideB.seed)
          ? { teamBId: bySeed.get(match.sideB.seed)! }
          : {}),
      })),
      ...extra,
    };
  };
  const better = (match: LiveMatch) =>
    match.teamAId! < match.teamBId! ? "a" : "b";

  it("places a finished bracket: ties are shared, as the engine says", () => {
    const teams = teamsOf(8);
    const bracket = generateSingleElimination({ id: "se", teams });
    const done = play(divisionOf(teams, bracket.matches), better);
    expect(
      finalPlacings(resolveDivision(done)).map((placing) => [
        placing.teamId,
        placing.place,
        placing.tied,
      ]),
    ).toEqual([
      ["t01", 1, false],
      ["t02", 2, false],
      ["t03", 3, true],
      ["t04", 3, true],
      ["t05", 5, true],
      ["t06", 5, true],
      ["t07", 5, true],
      ["t08", 5, true],
    ]);
  });

  it("places teams that went out in pool play after every team that advanced", () => {
    const teams = teamsOf(8);
    const pools = generatePoolPlay({ id: "pp", teams, poolCount: 2 });
    const playoff = generatePoolPlayoff({
      id: "pp",
      poolKeys: Object.keys(pools.pools).sort(),
      advancePerPool: 2,
      format: "single-elimination",
    });
    const done = play(
      divisionOf(teams, [...pools.matches, ...playoff.matches], {
        format: "pool-play",
        advancePerPool: 2,
        pools: pools.pools,
      }),
      better,
    );
    const placings = finalPlacings(resolveDivision(done));
    expect(placings.map((placing) => placing.place)).toEqual([
      1, 2, 3, 3, 5, 5, 7, 7,
    ]);
    // Third in each pool share 5th; fourth in each pool share 7th.
    expect(placings.slice(4).every((placing) => placing.tied)).toBe(true);
  });

  it("gives no place to a team whose match was never played", () => {
    const teams = teamsOf(4);
    const bracket = generateSingleElimination({ id: "se", teams });
    const division = divisionOf(teams, bracket.matches);
    // Only the first semi-final is played.
    const partly: LiveDivision = {
      ...division,
      matches: division.matches.map((match, index) =>
        index === 0
          ? {
              ...match,
              status: "complete",
              winnerTeamId: match.teamAId!,
              official: {
                revision: 1,
                kind: "score",
                winnerTeamId: match.teamAId!,
                sets: [
                  [21, 15],
                  [21, 17],
                ],
                recordedAt: now.toISOString(),
              },
            }
          : match,
      ),
    };
    expect(
      finalPlacings(resolveDivision(partly)).map((placing) => [
        placing.teamId,
        placing.place,
      ]),
    ).toEqual([[division.matches[0]!.teamBId, 3]]);
  });
});

describe("4b. finishing an event", () => {
  it("lists what blocks and what needs a decision, and finishes only when a person has decided", async () => {
    const semi = await juniors("juniors-w-r1-m1");
    await api(personActor(live.spectator)).player.live.scoring.claim({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    const preview = await director().finishEventPreview({
      sessionId: live.session,
    });
    expect(preview).toMatchObject({
      phase: "live",
      canFinish: false,
      canConfirm: false,
      needsDecision: [],
      flagged: [],
    });
    expect(preview.inPlay.map((card) => card.id)).toEqual([semi.id]);
    expect(preview.undecided.length).toBeGreaterThan(20);
    const request = {
      sessionId: live.session,
      previewHash: preview.previewHash,
      confirmed: true as const,
    };
    await expect(
      director().finishEvent({
        ...request,
        leaveUndecided: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message:
        "Semi-final 1 is still in play. End or stop it before finishing the event.",
    });
    // The match is decided: nothing is in play, but matches were never played.
    await record(semi.id, WIN_A, later(40));
    const next = await director(later(41)).finishEventPreview({
      sessionId: live.session,
    });
    expect(next).toMatchObject({ canFinish: true, inPlay: [] });
    // The first review no longer matches the event.
    await expect(
      director(later(41)).finishEvent({
        ...request,
        leaveUndecided: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "The event changed since you reviewed it. Review it again.",
    });
    await expect(
      director(later(41)).finishEvent({
        sessionId: live.session,
        previewHash: next.previewHash,
        leaveUndecided: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining(
        "have not been played. Finish them, or confirm that they are left unplayed.",
      ),
    });
    expect(
      await t.rows(`select status from sessions where id = $1`, [live.session]),
    ).toEqual([{ status: "live" }]);
  });

  it("moves Live to Finished: scoring claims and court calls stop, results can still be recorded", async () => {
    const other = await juniors("juniors-w-r1-m2");
    await api(personActor(live.spectator)).player.live.scoring.claim({
      matchId: other.id,
      deviceId: "fan-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    await record(other.id, WIN_A, later(30));
    const semi = await juniors("juniors-w-r1-m1");
    const women = await t.match(live.womenBracket, "women-w-r1-m1");
    await api(personActor(live.guardian), later(50)).player.live.scoring.claim({
      matchId: women.id,
      deviceId: "guardian-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    await record(women.id, WIN_A, later(55));
    const preview = await director(later(120)).finishEventPreview({
      sessionId: live.session,
    });
    const request = {
      sessionId: live.session,
      previewHash: preview.previewHash,
      leaveUndecided: true,
      confirmed: true as const,
      idempotencyKey: key(),
    };
    const finished = await director(later(120)).finishEvent(request);
    expect(finished).toMatchObject({
      phase: "finished",
      finishedAt: later(120).toISOString(),
      scorekeepersEnded: 0,
    });
    expect(finished.leftUndecided).toBe(preview.undecided.length);
    // The same request, and a new one, change nothing more.
    expect(await director(later(120)).finishEvent(request)).toEqual(finished);
    expect(
      await director(later(125)).finishEvent({
        ...request,
        idempotencyKey: key(),
      }),
    ).toMatchObject({
      phase: "finished",
      finishedAt: later(120).toISOString(),
    });
    expect(await t.audits("event.finished")).toHaveLength(1);
    expect(
      await t.rows(`select status from sessions where id = $1`, [live.session]),
    ).toEqual([{ status: "completed" }]);
    // No scoring claims...
    await expect(
      api(personActor(live.spectator), later(121)).player.live.scoring.claim({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "This event is finished, so scoring is closed.",
    });
    // ...and no court calls.
    await expect(
      director(later(121)).callTeamsToCourt({
        matchId: semi.id,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "This event is finished, so nobody is called to a court.",
    });
    // Every reader says where the event stands.
    const desk = await director(later(121)).eventDesk({
      sessionId: live.session,
    });
    expect(desk.event.phase).toBe("finished");
    const snapshot = await api(undefined, later(121)).public.live.snapshot({
      slug: live.slug,
    });
    if (!snapshot.changed) throw new Error("expected a snapshot");
    expect(snapshot.event).toMatchObject({
      status: "completed",
      phase: "finished",
    });
    // A late score sheet can still be entered at the desk.
    await record(semi.id, WIN_B, later(122));
    expect((await juniors("juniors-w-r1-m1")).status).toBe("complete");
  });

  it("ends the turn of a scorekeeper: with the desk's result, and with the event", async () => {
    // The desk decides a match someone is scoring: their turn ends with it.
    const semi = await juniors("juniors-w-r1-m1");
    const fan = api(personActor(live.spectator)).player.live.scoring;
    await fan.claim({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    await record(semi.id, WIN_A, later(10));
    expect(
      await api(
        personActor(live.spectator),
        later(11),
      ).player.live.scoring.heartbeat({
        matchId: semi.id,
        deviceId: "fan-phone",
      }),
    ).toMatchObject({ scorekeeper: false, ended: { reason: "match_ended" } });
    // A match stopped part-way still has its scorekeeper when the event ends.
    const other = await juniors("juniors-w-r1-m2");
    await fan.claim({
      matchId: other.id,
      deviceId: "fan-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    await pg.query(`update matches set status = 'not-finished' where id = $1`, [
      other.id,
    ]);
    const finished = await finish();
    expect(finished.scorekeepersEnded).toBe(1);
    expect(
      await api(
        personActor(live.spectator),
        later(125),
      ).player.live.scoring.heartbeat({
        matchId: other.id,
        deviceId: "fan-phone",
      }),
    ).toMatchObject({
      scorekeeper: false,
      ended: { reason: "event_finished" },
    });
    // The stopped match is listed for a decision before results are confirmed.
    const preview = await director(later(126)).finishEventPreview({
      sessionId: live.session,
    });
    expect(preview).toMatchObject({ phase: "finished", canConfirm: false });
    expect(preview.needsDecision.map((card) => card.id)).toEqual([other.id]);
  });

  it("keeps finishing and confirming to the people who record results", async () => {
    for (const [personId, role] of [
      [live.coach, "coach"],
      [live.scorer, "scorekeeper"],
      [live.accountant, "accountant"],
    ] as const) {
      const caller = api(staffActor(personId, role)).operator.live;
      await expect(
        caller.finishEventPreview({ sessionId: live.session }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.finishEvent({
          sessionId: live.session,
          previewHash: "0123456789abcdef",
          leaveUndecided: true,
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.confirmResults({
          sessionId: live.session,
          previewHash: "0123456789abcdef",
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    // The front desk reads the preview (it manages the day) but cannot finish.
    const desk = api(staffActor(live.desk, "front-desk")).operator.live;
    const preview = await desk.finishEventPreview({ sessionId: live.session });
    expect(moneyKeys(preview)).toEqual([]);
    await expect(
      desk.finishEvent({
        sessionId: live.session,
        previewHash: preview.previewHash,
        leaveUndecided: true,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api({
        ...staffActor(live.director, "director"),
        organizationId: live.otherOrg,
      }).operator.live.finishEventPreview({ sessionId: live.session }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("4c. confirming results", () => {
  it("is refused before the event is finished and while a match needs a decision", async () => {
    await playJuniors();
    const early = await director(later(70)).confirmResultsPreview({
      sessionId: live.session,
    });
    expect(early).toMatchObject({ phase: "live", canConfirm: false });
    await expect(
      director(later(70)).confirmResults({
        sessionId: live.session,
        previewHash: early.previewHash,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "Mark the event finished before confirming its results.",
    });
    // Players reported a score nobody confirmed; another result is flagged.
    const pending = await t.match(live.womenBracket, "women-w-r1-m1");
    await pg.query(
      `update matches set status = 'pending-verification', winner_team_id = team_a_id,
              verification = 'self-reported' where id = $1`,
      [pending.id],
    );
    const flagged = await juniors("juniors-w-r2-m1");
    await pg.query(
      `insert into match_history_disputes (match_id, person_id, reason_code)
       values ($1, $2, 'wrong-score')`,
      [flagged.id, live.player("juniors", 2, 0)],
    );
    await finish();
    const preview = await director(later(125)).confirmResultsPreview({
      sessionId: live.session,
    });
    expect(preview.canConfirm).toBe(false);
    expect(preview.needsDecision.map((card) => card.id)).toEqual([pending.id]);
    expect(preview.flagged.map((card) => card.id)).toEqual([flagged.id]);
    await expect(
      director(later(125)).confirmResults({
        sessionId: live.session,
        previewHash: preview.previewHash,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("2 matches need a decision first"),
    });
    expect(
      await t.rows(`select count(*)::int as n from live_final_results`),
    ).toEqual([{ n: 0 }]);
  });

  it("is refused while a match is still in play inside a finished event (F17)", async () => {
    await playJuniors();
    await finish();
    // A scoring claim that raced "finish" left this match live.
    const racing = await t.match(live.womenBracket, "women-w-r1-m1");
    await pg.query(
      `update matches set status = 'live', started_at = $2 where id = $1`,
      [racing.id, later(121)],
    );
    const preview = await director(later(125)).confirmResultsPreview({
      sessionId: live.session,
    });
    expect(preview.canConfirm).toBe(false);
    await expect(
      director(later(125)).confirmResults({
        sessionId: live.session,
        previewHash: preview.previewHash,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("still in play"),
    });
    expect(
      await t.rows(`select count(*)::int as n from live_final_results`),
    ).toEqual([{ n: 0 }]);
  });

  it("locks results, stores the final placings under a version and tells each entrant once", async () => {
    const { sent } = stubPush(vi, true);
    await playJuniors();
    // The champion's guardian and one runner-up's device.
    await t.device(live.guardian);
    await t.device(live.player("juniors", 1, 0));
    await finish();
    sent.length = 0;
    await pg.query(`delete from live_notifications`);
    const preview = await director(later(130)).confirmResultsPreview({
      sessionId: live.session,
    });
    expect(preview).toMatchObject({ phase: "finished", canConfirm: true });
    const juniorsPreview = preview.divisions.find(
      (division) => division.id === live.juniors,
    )!;
    expect(
      juniorsPreview.placings.map((placing) => [
        placing.place,
        placing.tied,
        placing.team.id,
      ]),
    ).toEqual([
      [1, false, live.team("juniors", 1)],
      [2, false, live.team("juniors", 2)],
      [3, true, live.team("juniors", 3)],
      [3, true, live.team("juniors", 4)],
    ]);
    // Nothing else was played: those teams have no final place.
    expect(
      preview.divisions.find((division) => division.id === live.women),
    ).toMatchObject({ placings: [], unplaced: 8 });
    const request = {
      sessionId: live.session,
      previewHash: preview.previewHash,
      confirmed: true as const,
      idempotencyKey: key(),
    };
    const confirmed = await director(later(130)).confirmResults(request);
    expect(confirmed).toMatchObject({
      phase: "confirmed",
      version: 1,
      confirmedAt: later(130).toISOString(),
      teamsPlaced: 4,
      prizeAwards: 0,
      prizeAwardsToReview: 0,
    });
    expect(await director(later(130)).confirmResults(request)).toEqual(
      confirmed,
    );
    // A second confirmation with a new key finds it confirmed already.
    expect(
      await director(later(131)).confirmResults({
        ...request,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ version: 1, teamsPlaced: 0 });
    expect(await t.audits("event.results_confirmed")).toHaveLength(1);
    expect(
      await t.rows(
        `select version, place, tied from live_final_results order by place, team_id`,
      ),
    ).toEqual([
      { version: 1, place: 1, tied: false },
      { version: 1, place: 2, tied: false },
      { version: 1, place: 3, tied: true },
      { version: 1, place: 3, tied: true },
    ]);
    // One notice per entrant with a place: eight juniors and one guardian.
    const rows = await t.notices("final-placing");
    expect(rows).toHaveLength(9);
    expect(new Set(rows.map((row) => row.person_id)).size).toBe(9);
    // A junior is reached only with a verified guardian, who gets the same.
    expect(
      rows
        .filter((row) => row.status === "sent")
        .map((row) => row.person_id)
        .sort(),
    ).toEqual([live.guardian, live.player("juniors", 1, 0)].sort());
    expect(
      rows.filter((row) => row.skip_reason === "no-guardian"),
    ).toHaveLength(7);
    const first = playerName("juniors", 1, 0).given;
    expect(sent.map((push) => push.body).sort()).toEqual(
      [
        "Results are confirmed. You finished 1st in Juniors.",
        `${first}: Results are confirmed. You finished 1st in Juniors.`,
      ].sort(),
    );
    // Locked: a correction and a new result both need a reopening first.
    const semi = await juniors("juniors-w-r1-m1");
    const result = { kind: "score" as const, sets: WIN_B };
    const correction = await director(later(140)).correctMatchResultPreview({
      matchId: semi.id,
      result,
    });
    expect(correction).toMatchObject({
      resultsConfirmed: true,
      canApply: false,
    });
    await expect(
      director(later(140)).correctMatchResult({
        matchId: semi.id,
        result,
        choices: [
          { matchId: (await juniors("juniors-w-r2-m1")).id, choice: "stand" },
        ],
        previewHash: "0123456789abcdef",
        reason: "Wrong winner entered",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message:
        "This event's results are confirmed. Reopen the results before correcting a match.",
    });
    const women = await t.match(live.womenBracket, "women-w-r1-m1");
    await expect(
      director(later(140)).recordMatchResult({
        matchId: women.id,
        result: { kind: "score", sets: WIN_A },
        previewHash: "0123456789abcdef",
        reason: "Late score sheet",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("serves the stored final placings publicly, by the naming rules, and an unchanged poll is one query", async () => {
    await playJuniors();
    await finish();
    const before = await api().public.live.finalResults({ slug: live.slug });
    expect(before).toMatchObject({
      changed: true,
      phase: "finished",
      resultsVersion: 0,
      divisions: [],
    });
    await confirm();
    const results = await api().public.live.finalResults({ slug: live.slug });
    if (!results.changed) throw new Error("expected results");
    expect(results).toMatchObject({
      phase: "confirmed",
      resultsVersion: 1,
      confirmedAt: later(130).toISOString(),
    });
    const junior = results.divisions.find(
      (division) => division.id === live.juniors,
    )!;
    // A junior is "First L." and their team is named so.
    expect(
      junior.placings.map((placing) => [placing.place, placing.team.name]),
    ).toEqual([
      [1, juniorTeam(1)],
      [2, juniorTeam(2)],
      [3, juniorTeam(3)],
      [3, juniorTeam(4)],
    ]);
    expect(moneyKeys(results)).toEqual([]);
    expect(JSON.stringify(results)).not.toContain(
      playerName("juniors", 1, 0).family,
    );
    const unchanged = await t.queriesOf(vi.spyOn, () =>
      api().public.live.finalResults({
        slug: live.slug,
        version: results.version,
      }),
    );
    expect(unchanged.result).toEqual({
      changed: false,
      version: results.version,
    });
    expect(unchanged.queries).toHaveLength(1);
    expect(before.version).not.toBe(results.version);
  });
});

describe("4d. reopening results", () => {
  it("is the owner's, with a reason: results unlock, and the next confirmation is a new version", async () => {
    await playJuniors();
    await finish();
    await confirm();
    const reopen = {
      sessionId: live.session,
      reason: "A semi-final was entered the wrong way round",
      resumePlay: false,
      confirmed: true as const,
      idempotencyKey: key(),
    };
    await expect(
      director(later(140)).reopenResults(reopen),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Only the club's owner can reopen confirmed results.",
    });
    expect(await owner(later(140)).reopenResults(reopen)).toEqual({
      phase: "finished",
      version: 1,
    });
    expect(await owner(later(140)).reopenResults(reopen)).toEqual({
      phase: "finished",
      version: 1,
    });
    expect(await t.audits("event.results_reopened")).toEqual([
      {
        action: "event.results_reopened",
        entity_id: live.session,
        reason: "A semi-final was entered the wrong way round",
        actor_person_id: live.owner,
      },
    ]);
    // While reopened there are no final placings to show.
    expect(
      await api().public.live.finalResults({ slug: live.slug }),
    ).toMatchObject({ phase: "finished", resultsVersion: 1, divisions: [] });
    // The correction is now allowed: the final was played, and it stands.
    const semi = await juniors("juniors-w-r1-m1");
    const final = await juniors("juniors-w-r2-m1");
    const result = { kind: "score" as const, sets: WIN_B };
    const choices = [{ matchId: final.id, choice: "stand" as const }];
    const preview = await director(later(145)).correctMatchResultPreview({
      matchId: semi.id,
      result,
      choices,
    });
    await director(later(145)).correctMatchResult({
      matchId: semi.id,
      result,
      choices,
      previewHash: preview.previewHash,
      reason: "A semi-final was entered the wrong way round",
      confirmed: true,
      idempotencyKey: key(),
    });
    const again = await confirm(later(150));
    expect(again).toMatchObject({ version: 2, teamsPlaced: 4 });
    const results = await api().public.live.finalResults({ slug: live.slug });
    if (!results.changed) throw new Error("expected results");
    expect(results.resultsVersion).toBe(2);
    // Both versions are kept; the event names the one that stands.
    expect(
      await t.rows(
        `select version, count(*)::int as teams from live_final_results group by version order by version`,
      ),
    ).toEqual([
      { version: 1, teams: 4 },
      { version: 2, teams: 4 },
    ]);
  });

  it("can go back to Live so a replayed match is scored", async () => {
    await playJuniors();
    await finish();
    await confirm();
    expect(
      await owner(later(140)).reopenResults({
        sessionId: live.session,
        reason: "The final is being replayed",
        resumePlay: true,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toEqual({ phase: "live", version: 1 });
    expect(
      await t.rows(`select status from sessions where id = $1`, [live.session]),
    ).toEqual([{ status: "live" }]);
    const women = await t.match(live.womenBracket, "women-w-r1-m1");
    await expect(
      api(personActor(live.spectator), later(141)).player.live.scoring.claim({
        matchId: women.id,
        deviceId: "fan-phone",
        surface: "player",
        idempotencyKey: key(),
      }),
    ).resolves.toMatchObject({ scorekeeper: true });
    // Nothing to reopen on an event that was never confirmed or finished.
    await pg.query(
      `update sessions set status = 'registration-open' where id = $1`,
      [live.session],
    );
    await pg.query(`delete from live_event_state where session_id = $1`, [
      live.session,
    ]);
    await expect(
      owner(later(150)).reopenResults({
        sessionId: live.session,
        reason: "Trying it on an event that is not finished",
        resumePlay: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});

describe("4e. unpublishing", () => {
  const DRAFT = "c0000000-0000-4000-8000-000000000099";
  async function publishedEvent(status = "registration-open") {
    await pg.query(
      `insert into sessions (id, venue_id, title, slug, starts_at, ends_at, timezone, status, capacity, published_at)
       values ($1, $2, 'Spring Open', 'spring-open', $3, $4, 'America/Los_Angeles', $5, 64, $6)`,
      [
        DRAFT,
        live.venue,
        new Date(now.getTime() + 30 * 86_400_000),
        new Date(now.getTime() + 30 * 86_400_000 + 3_600_000),
        status,
        now,
      ],
    );
  }
  const unpublish = (caller = director()) =>
    caller.unpublishEvent({
      sessionId: DRAFT,
      reason: "Published before the date was settled",
      confirmed: true,
      idempotencyKey: key(),
    });

  it("takes a published event with no entries back to draft", async () => {
    await publishedEvent();
    expect(await unpublish()).toEqual({ sessionId: DRAFT, status: "draft" });
    expect(
      await t.rows(`select status, published_at from sessions where id = $1`, [
        DRAFT,
      ]),
    ).toEqual([{ status: "draft", published_at: null }]);
    // Again: already a draft.
    expect(await unpublish()).toEqual({ sessionId: DRAFT, status: "draft" });
    expect(await t.audits("session.unpublished")).toMatchObject([
      {
        entity_id: DRAFT,
        reason: "Published before the date was settled",
        actor_person_id: live.director,
      },
    ]);
    // A draft is not a public event.
    await expect(
      api().public.live.finalResults({ slug: "spring-open" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("is refused once anyone has entered, or the event is under way, and to a coach", async () => {
    await publishedEvent();
    await pg.query(
      `insert into registrations (session_id, person_id, status, eligibility_decision)
       values ($1, $2, 'confirmed', '{}'::jsonb)`,
      [DRAFT, live.spectator],
    );
    await expect(unpublish()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message:
        "This event has entries, so it cannot be unpublished. Cancel it instead, which tells the people entered.",
    });
    // A cancelled entry is not an entry.
    await pg.query(
      `update registrations set status = 'cancelled' where session_id = $1`,
      [DRAFT],
    );
    await expect(
      unpublish(api(staffActor(live.coach, "coach")).operator.live),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await unpublish()).toEqual({ sessionId: DRAFT, status: "draft" });
    // The live tournament cannot be unpublished.
    await expect(
      director().unpublishEvent({
        sessionId: live.session,
        reason: "Trying to unpublish a live event",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message:
        "Only an event that is published and has not started can be unpublished.",
    });
  });
});
