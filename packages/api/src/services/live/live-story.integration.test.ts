/**
 * A whole tournament day as one story (LIVE-FINISH), through the procedures
 * against every real migration in in-memory Postgres. The junior division of
 * the seeded day (four teams, single elimination) is played from "scheduled"
 * to "results confirmed":
 *
 *   schedule published -> live -> a player reads their court -> a semi-final
 *   scored point by point by the club's scorer (with a timeout) and followed
 *   on the public match read -> the other semi-final started by a player and
 *   taken over by the desk -> the final entered at the desk -> a semi-final
 *   corrected, the final replayed -> finished -> results confirmed -> final
 *   placings, public.
 *
 * Each step has its own detailed tests beside this file (entries, waitlist
 * and members-only in `live-entry`, prize awards in `live-prizes`, streams
 * in `live-streams`, check-in in `routers/check-in`); this one proves they
 * hold together in order, and that nothing on the way carries money.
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
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import {
  callerFor,
  key,
  kit,
  moneyKeys,
  personActor,
  staffActor,
  stubPush,
} from "./live-event.test-support";
import { live, seedTournament } from "./live.test-support";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const api = (actor?: ApiActor, at = now) => callerFor(actor, at);
const director = (at = now) =>
  api(staffActor(live.director, "director"), at).operator.live;
const scoring = (actor: ApiActor, at = now) =>
  api(actor, at).player.live.scoring;
const juniors = (logical: string) => t.match(live.juniorsBracket, logical);

const entry = (sequence: number, event: Record<string, unknown>, at: Date) => ({
  sequence,
  monotonicCounter: sequence,
  event: { id: crypto.randomUUID(), occurredAt: at.toISOString(), ...event },
});
const rally = (sequence: number, winner: "A" | "B", at: Date) =>
  entry(sequence, { type: "rally-won", winner }, at) as never;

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

describe("a tournament day, in order", () => {
  it("runs from a published schedule to confirmed results", async () => {
    // --- Scheduled, not live: nothing is public yet. -----------------------
    await pg.query(`update sessions set status = 'published' where id = $1`, [
      live.session,
    ]);
    await pg.query(
      `update brackets set live_at = null,
              structure = jsonb_set(structure, '{lifecycle}',
                '{"drawFinalizedAt":"2026-12-04T17:00:00.000Z"}'::jsonb)
        where division_id in (select id from divisions where session_id = $1)`,
      [live.session],
    );
    await pg.query(
      `update matches set scheduled_at = coalesce(scheduled_at, $2)
        where bracket_id in (select id from brackets where division_id in
          (select id from divisions where session_id = $1))`,
      [live.session, live.start],
    );
    const hidden = await api().public.live.snapshot({ slug: live.slug });
    if (!hidden.changed) throw new Error("expected a snapshot");
    expect(hidden.divisions.flatMap((d) => d.matches)).toEqual([]);

    // --- The schedule is published; a player reads their first court. ------
    const review = await director().publishSchedulePreview({
      sessionId: live.session,
    });
    expect(review.canPublish).toBe(true);
    await director().publishSchedule({
      sessionId: live.session,
      previewHash: review.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    const semiOne = await juniors("juniors-w-r1-m1");
    const semiTwo = await juniors("juniors-w-r1-m2");
    // A junior's day is opened by their verified guardian.
    const [minor] = await t.rows<{ minor_id: string }>(
      `select minor_id from guardianships where guardian_id = $1 limit 1`,
      [live.guardian],
    );
    const day = await api(personActor(live.guardian)).player.live.eventDay({
      sessionId: live.session,
      personId: minor!.minor_id,
    });
    expect(day.event.phase).toBe("upcoming");
    expect(day.event.schedulePublishedAt).toBeDefined();
    expect(JSON.stringify(day.entries)).toContain("Court");
    expect(moneyKeys(day)).toEqual([]);

    // --- Go live (HQ's own step, `publishTournamentLive`). ------------------
    await pg.query(`update sessions set status = 'live' where id = $1`, [
      live.session,
    ]);
    await pg.query(
      `update brackets set live_at = $2
        where division_id in (select id from divisions where session_id = $1)`,
      [live.session, now],
    );

    // --- Semi-final 1: the club's scorer, point by point, with a timeout. --
    const official = staffActor(live.scorer, "scorekeeper");
    const pro = {
      matchId: semiOne.id,
      deviceId: "pro-phone",
      surface: "pro" as const,
    };
    await scoring(official).claim({ ...pro, idempotencyKey: key() });
    await scoring(official).recordPoint({
      ...pro,
      entries: [
        rally(2, "A", now),
        rally(3, "A", now),
        entry(4, { type: "timeout", team: "B" }, now) as never,
        rally(5, "B", now),
      ],
      idempotencyKey: key(),
    });
    // Followed live by anyone: the set in play, never who sent a point.
    const watching = await api().public.live.matchScoring({
      matchId: semiOne.id,
    });
    if (!watching.changed) throw new Error("expected the match");
    expect(watching.score.sets[0]).toMatchObject({ a: 2, b: 1 });
    expect(watching.match.scorekeeper?.capacity).toBe("staff");
    expect(JSON.stringify(watching)).not.toContain(live.scorer);
    // A wins 21-1, 21-0: the last point stands at once and seats the final.
    const rest = Array.from({ length: 19 + 21 }, (_, index) =>
      rally(6 + index, "A", later(10)),
    );
    const done = await scoring(official, later(10)).recordPoint({
      ...pro,
      entries: rest,
      idempotencyKey: key(),
    });
    expect(done).toMatchObject({ ended: true });
    expect((await juniors("juniors-w-r2-m1")).team_a_id).toBe(
      semiOne.team_a_id,
    );

    // --- Semi-final 2: a player starts, the desk takes over and finishes. --
    const [playerRow] = await t.rows<{ person_id: string }>(
      `select person_id from team_members where team_id = $1 limit 1`,
      [semiTwo.team_a_id],
    );
    const player = personActor(playerRow!.person_id, true);
    await scoring(player, later(12)).claim({
      matchId: semiTwo.id,
      deviceId: "kid-phone",
      surface: "player",
      idempotencyKey: key(),
    });
    await scoring(player, later(12)).recordPoint({
      matchId: semiTwo.id,
      deviceId: "kid-phone",
      surface: "player",
      entries: [rally(2, "B", later(12))],
      idempotencyKey: key(),
    });
    await director(later(13)).takeOverScoring({
      matchId: semiTwo.id,
      deviceId: "hq-browser",
      surface: "hq",
      reason: "The players asked the desk to keep score",
      confirmed: true,
      idempotencyKey: key(),
    });
    // The displaced phone's next entry is refused in words.
    await expect(
      scoring(player, later(14)).recordPoint({
        matchId: semiTwo.id,
        deviceId: "kid-phone",
        surface: "player",
        entries: [rally(3, "B", later(14))],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("took over scoring"),
    });
    const hq = staffActor(live.director, "director");
    const sheet = await scoring(hq, later(14)).state({ matchId: semiTwo.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    const from = sheet.nextSequence;
    await scoring(hq, later(20)).recordPoint({
      matchId: semiTwo.id,
      deviceId: "hq-browser",
      surface: "hq",
      entries: Array.from({ length: 42 }, (_, index) =>
        rally(from + index, "A", later(20)),
      ),
      idempotencyKey: key(),
    });
    const final = await juniors("juniors-w-r2-m1");
    expect(final.team_b_id).toBe(semiTwo.team_a_id);

    // --- The final, entered at the desk. ------------------------------------
    const finalResult = {
      kind: "score" as const,
      sets: [
        [21, 18],
        [21, 19],
      ] as [number, number][],
    };
    const finalPreview = await director(later(60)).recordMatchResultPreview({
      matchId: final.id,
      result: finalResult,
    });
    await director(later(60)).recordMatchResult({
      matchId: final.id,
      result: finalResult,
      previewHash: finalPreview.previewHash,
      reason: "Score sheet from the court",
      confirmed: true,
      idempotencyKey: key(),
    });

    // --- Semi-final 1 is corrected: the other team had won. Replay the final.
    const corrected = {
      kind: "score" as const,
      sets: [
        [19, 21],
        [18, 21],
      ] as [number, number][],
    };
    const first = await director(later(70)).correctMatchResultPreview({
      matchId: semiOne.id,
      result: corrected,
      choices: [],
    });
    expect(first.canApply).toBe(false);
    expect(first.needsChoice.map((item) => item.match.id)).toEqual([final.id]);
    const choices = [{ matchId: final.id, choice: "replay" as const }];
    const second = await director(later(70)).correctMatchResultPreview({
      matchId: semiOne.id,
      result: corrected,
      choices,
    });
    expect(second.canApply).toBe(true);
    await director(later(70)).correctMatchResult({
      matchId: semiOne.id,
      result: corrected,
      choices,
      previewHash: second.previewHash,
      reason: "The score sheet had the teams the wrong way round",
      confirmed: true,
      idempotencyKey: key(),
    });
    const replay = await juniors("juniors-w-r2-m1");
    expect(replay.id).not.toBe(final.id);
    expect(replay.status).toBe("scheduled");
    expect(replay.team_a_id).toBe(semiOne.team_b_id);
    const replayPreview = await director(later(90)).recordMatchResultPreview({
      matchId: replay.id,
      result: finalResult,
    });
    await director(later(90)).recordMatchResult({
      matchId: replay.id,
      result: finalResult,
      previewHash: replayPreview.previewHash,
      reason: "Replayed final",
      confirmed: true,
      idempotencyKey: key(),
    });
    // The public page marks the correction and never says why.
    const marked = await api().public.live.snapshot({ slug: live.slug });
    if (!marked.changed) throw new Error("expected a snapshot");
    const card = marked.divisions
      .flatMap((d) => d.matches)
      .find((match) => match.id === semiOne.id);
    expect(card?.corrected).toBeDefined();
    expect(JSON.stringify(marked)).not.toContain("wrong way round");
    expect(moneyKeys(marked)).toEqual([]);

    // --- Finish (the other divisions are left unplayed) and confirm. -------
    const finishing = await director(later(120)).finishEventPreview({
      sessionId: live.session,
    });
    expect(finishing.inPlay).toEqual([]);
    await director(later(120)).finishEvent({
      sessionId: live.session,
      previewHash: finishing.previewHash,
      leaveUndecided: true,
      confirmed: true,
      idempotencyKey: key(),
    });
    // Scoring is closed once the event is finished.
    await expect(
      scoring(official, later(121)).claim({
        matchId: (await t.match(live.womenBracket, "women-w-r1-m1")).id,
        deviceId: "pro-phone",
        surface: "pro",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const confirming = await director(later(130)).confirmResultsPreview({
      sessionId: live.session,
    });
    expect(confirming.canConfirm).toBe(true);
    const confirmed = await director(later(130)).confirmResults({
      sessionId: live.session,
      previewHash: confirming.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(confirmed.teamsPlaced).toBe(4);
    // No prize money in a junior division, whatever is stored.
    expect(confirmed.prizeAwards).toBe(0);

    // --- Final results, public: champion, runner-up, two sharing 3rd. ------
    const results = await api().public.live.finalResults({ slug: live.slug });
    if (!results.changed) throw new Error("expected results");
    expect(results.phase).toBe("confirmed");
    const placed = results.divisions.find((d) => d.id === live.juniors)!;
    expect(
      placed.placings.map((placing) => [placing.place, placing.tied]),
    ).toEqual([
      [1, false],
      [2, false],
      [3, true],
      [3, true],
    ]);
    expect(placed.placings[0]!.team.id).toBe(semiOne.team_b_id);
    // Juniors are named "First L." in public.
    expect(placed.placings[0]!.team.name).toMatch(/^\S+ \S\. \/ \S+ \S\.$/);
    expect(moneyKeys(results)).toEqual([]);
    // Each junior's verified guardian hears the placing once.
    const told = await t.notices("final-placing");
    expect(told.length).toBeGreaterThan(0);
    expect(
      new Set(told.map((row) => `${row.person_id}:${row.dedupe_key}`)).size,
    ).toBe(told.length);
  });
});
