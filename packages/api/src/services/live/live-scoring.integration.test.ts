/**
 * LIVE-API-2, item 1: scorekeepers and point-by-point scoring, against
 * every real migration in in-memory Postgres, through the procedures.
 *
 * - one scorekeeper at a time, recorded with who, when, surface, capacity;
 * - "Who may keep score" on the event, the adult rule in a junior division;
 * - claim, release, heartbeat and staleness, point, undo, end set, end
 *   match, on the one point log and the one-device rule;
 * - the club takes over, removes, locks to staff and overrides, by role,
 *   audited and idempotent; only the displaced scorekeeper is told;
 * - readers carry the points and `scorekeeper` by the naming rules, and an
 *   unchanged poll is one query;
 * - the older scoring procedures arrive at the same rule.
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
  autoAcceptReportedResults,
  confirmMatchResult,
} from "../../match-service";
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
import { LIVE_POLICY } from "./types";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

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

/** Women's first round, match 1: seeds 1 and 8, on Court 3. */
const womenOne = () => t.match(live.womenBracket, "women-w-r1-m1");
const juniorSemi = () => t.match(live.juniorsBracket, "juniors-w-r1-m1");

const fan = personActor(live.spectator);
const guardian = personActor(live.guardian);

function point(sequence: number, winner: "A" | "B" = "A", at = now) {
  return {
    sequence,
    monotonicCounter: sequence,
    event: {
      id: crypto.randomUUID(),
      type: "rally-won" as const,
      winner,
      occurredAt: at.toISOString(),
    },
  };
}
const points = (from: number, count: number, winner: "A" | "B" = "A") =>
  Array.from({ length: count }, (_, index) => point(from + index, winner));

async function claim(
  actor: ApiActor,
  matchId: string,
  deviceId: string,
  at = now,
  surface: "player" | "pro" | "hq" | "web" = "player",
) {
  return scoring(actor, at).claim({
    matchId,
    deviceId,
    surface,
    idempotencyKey: key(),
  });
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

describe("1a. one scorekeeper at a time", () => {
  it("records who keeps score, from where and in what capacity, and starts the point log", async () => {
    const semi = await womenOne();
    const answer = await claim(fan, semi.id, "fan-phone");
    expect(answer).toMatchObject({
      scorekeeper: true,
      capacity: "member",
      surface: "player",
      started: true,
      replaced: false,
      staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
      heartbeatSeconds: 30,
    });
    expect(
      await t.rows(
        `select person_id, capacity, surface, device_id, ended_at from live_scorekeepers`,
      ),
    ).toEqual([
      {
        person_id: live.spectator,
        capacity: "member",
        surface: "player",
        device_id: "fan-phone",
        ended_at: null,
      },
    ]);
    // The same point log and the same one-device rule as before.
    expect(
      await t.rows(
        `select status, authoritative_device_id, assigned_scorekeeper_person_id
           from matches where id = $1`,
        [semi.id],
      ),
    ).toEqual([
      {
        status: "live",
        authoritative_device_id: "fan-phone",
        assigned_scorekeeper_person_id: live.spectator,
      },
    ]);
    expect(
      await t.rows(
        `select sequence, event_type, device_id from rally_events where match_id = $1`,
        [semi.id],
      ),
    ).toEqual([
      { sequence: 1, event_type: "match-started", device_id: "fan-phone" },
    ]);
    expect(await t.audits("match.scorekeeper_claimed")).toMatchObject([
      { entity_id: semi.id, actor_person_id: live.spectator },
    ]);
    // Claiming again from the same device changes nothing.
    const again = await claim(fan, semi.id, "fan-phone");
    expect(again).toMatchObject({ started: false, replaced: false });
    expect(await t.rows(`select id from live_scorekeepers`)).toHaveLength(1);
    expect(await t.audits("match.scorekeeper_claimed")).toHaveLength(1);
  });

  it("refuses a second person with the scorekeeper's name, and never an anonymous one", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await expect(claim(guardian, semi.id, "other-phone")).rejects.toMatchObject(
      {
        code: "CONFLICT",
        message: "Spencer Fan is keeping score of this match.",
      },
    );
    await expect(
      api().player.live.scoring.claim({
        matchId: semi.id,
        deviceId: "anonymous",
        surface: "web",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    // What the second person's score sheet says before they try.
    const sheet = await scoring(guardian).state({ matchId: semi.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.claim).toMatchObject({
      allowed: false,
      refusal: "taken",
      heldBy: { displayName: "Spencer Fan", capacity: "member" },
    });
    expect(sheet.you).toEqual({ capacity: "member", scorekeeper: false });
  });

  it("lets an eligible person replace a scorekeeper who has gone quiet, and tells only them", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    // A heartbeat keeps the turn alive.
    expect(
      await scoring(fan, later(2)).heartbeat({
        matchId: semi.id,
        deviceId: "fan-phone",
      }),
    ).toEqual({
      scorekeeper: true,
      staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
    });
    await expect(
      claim(guardian, semi.id, "other-phone", later(4)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // Silent for longer than the limit: replaced.
    const taken = await claim(guardian, semi.id, "other-phone", later(6));
    expect(taken).toMatchObject({ replaced: true, started: false });
    expect(
      await t.rows(
        `select person_id, ended_reason from live_scorekeepers order by claimed_at`,
      ),
    ).toEqual([
      { person_id: live.spectator, ended_reason: "replaced_stale" },
      { person_id: live.guardian, ended_reason: null },
    ]);
    // One notice, to the displaced scorekeeper. Neither team is told.
    expect(await t.notices()).toMatchObject([
      {
        person_id: live.spectator,
        trigger: "scorekeeper-displaced",
        match_id: semi.id,
      },
    ]);
    // Their device learns it on its next heartbeat, and its entries are refused.
    expect(
      await scoring(fan, later(7)).heartbeat({
        matchId: semi.id,
        deviceId: "fan-phone",
      }),
    ).toMatchObject({
      scorekeeper: false,
      ended: { reason: "replaced_stale" },
    });
    await expect(
      scoring(fan, later(7)).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries: [point(2)],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("can only be put aside"),
    });
    // The public activity line says the scorekeeper changed, with no name.
    const snapshot = await api().public.live.snapshot({ slug: live.slug });
    if (!snapshot.changed) throw new Error("expected a snapshot");
    const card = snapshot.divisions
      .flatMap((division) => division.matches)
      .find((entry) => entry.id === semi.id)!;
    expect(card.activity).toMatchObject({
      kind: "scorekeeper-changed",
      capacity: "member",
    });
  });

  it("releases the match without ending it, and the same person can move to another device", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await claim(fan, semi.id, "fan-tablet", later(1));
    expect(
      await t.rows(`select device_id, ended_at from live_scorekeepers`),
    ).toEqual([{ device_id: "fan-tablet", ended_at: null }]);
    // The old device is no longer the scoring device.
    await expect(
      scoring(fan, later(1)).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries: [point(2)],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await scoring(fan, later(2)).release({
        matchId: semi.id,
        idempotencyKey: key(),
      }),
    ).toEqual({ released: true });
    expect((await womenOne()).status).toBe("live");
    expect(
      await scoring(guardian, later(2)).release({
        matchId: semi.id,
        idempotencyKey: key(),
      }),
    ).toEqual({ released: false });
    // Free again: the next person claims it at once.
    expect(
      await claim(guardian, semi.id, "other-phone", later(2)),
    ).toMatchObject({ started: false, replaced: false });
  });
});

describe("1b. who may keep score", () => {
  const entrant = () => personActor(live.player("women", 1, 0));

  it("defaults to anyone signed in, and the club can tighten it", async () => {
    const semi = await womenOne();
    const sheet = await scoring(fan).state({ matchId: semi.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.scoreAccess).toBe("anyone_signed_in");
    expect(sheet.claim).toEqual({ allowed: true });

    await director().setScoreAccess({
      sessionId: live.session,
      access: "entrants_and_officials",
      confirmed: true,
      idempotencyKey: key(),
    });
    await expect(claim(fan, semi.id, "fan-phone")).rejects.toMatchObject({
      code: "FORBIDDEN",
      message:
        "At this event the score is kept by the players in the match, the officiating team or club staff.",
    });
    const tightened = await scoring(fan).state({ matchId: semi.id });
    if (!tightened.changed) throw new Error("expected the sheet");
    expect(tightened.claim).toMatchObject({
      allowed: false,
      refusal: "entrants_and_officials_only",
    });
    expect(await claim(entrant(), semi.id, "player-phone")).toMatchObject({
      capacity: "entrant",
    });
    await scoring(entrant()).release({
      matchId: semi.id,
      idempotencyKey: key(),
    });

    await director().setScoreAccess({
      sessionId: live.session,
      access: "staff_only",
      confirmed: true,
      idempotencyKey: key(),
    });
    await expect(
      claim(entrant(), semi.id, "player-phone"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "At this event only club staff keep score.",
    });
    // Club staff who may score always can: from Pro, or signed in to Player.
    expect(
      await claim(
        staffActor(live.scorer, "scorekeeper"),
        semi.id,
        "desk-phone",
        now,
        "pro",
      ),
    ).toMatchObject({ capacity: "staff", surface: "pro" });
    expect(await t.audits("event.score_access_changed")).toHaveLength(2);
  });

  it("names the officiating team's players as officials", async () => {
    const semi = await womenOne();
    // Seed 4's team officiates seeds 1 v 8.
    await director().assignOfficiatingTeam({
      matchId: semi.id,
      teamId: live.team("women", 4),
      idempotencyKey: key(),
    });
    await expect(
      director().assignOfficiatingTeam({
        matchId: semi.id,
        teamId: semi.team_a_id!,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      message: "A team cannot officiate its own match.",
    });
    await director().setScoreAccess({
      sessionId: live.session,
      access: "entrants_and_officials",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(
      await claim(
        personActor(live.player("women", 4, 1)),
        semi.id,
        "official-phone",
      ),
    ).toMatchObject({ capacity: "officiating_team" });
  });

  it("asks for an adult when a junior match is scored by someone not playing in it", async () => {
    const semi = await juniorSemi();
    // A junior from another match (not playing, not officiating, not staff).
    const otherJunior = personActor(live.player("juniors", 2, 0), true);
    await expect(
      claim(otherJunior, semi.id, "kid-phone"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message:
        "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult.",
    });
    const sheet = await scoring(otherJunior).state({ matchId: semi.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.claim.refusal).toBe("adult_required");
    // A junior playing in the match may keep its score.
    const playing = personActor(live.player("juniors", 1, 0), true);
    expect(await claim(playing, semi.id, "player-phone")).toMatchObject({
      capacity: "entrant",
    });
    await scoring(playing).release({ matchId: semi.id, idempotencyKey: key() });
    // An adult member may too.
    expect(await claim(fan, semi.id, "fan-phone")).toMatchObject({
      capacity: "member",
    });
  });

  it("names a scorekeeper by the event's rules: a junior is first name and initial, a hidden person not at all", async () => {
    const semi = await juniorSemi();
    const junior = live.player("juniors", 1, 0);
    await claim(personActor(junior, true), semi.id, "player-phone");
    const name = playerName("juniors", 1, 0);
    const cardOf = async (matchId: string) => {
      const snapshot = await api().public.live.snapshot({ slug: live.slug });
      if (!snapshot.changed) throw new Error("expected a snapshot");
      return snapshot.divisions
        .flatMap((division) => division.matches)
        .find((entry) => entry.id === matchId)!;
    };
    expect((await cardOf(semi.id)).scorekeeper).toEqual({
      displayName: `${name.given} ${name.family[0]}.`,
      capacity: "entrant",
    });
    // Staff read the full name, the surface and when they were last heard.
    const desk = await director().eventDesk({ sessionId: live.session });
    const staffCard = desk.courts
      .map((court) => court.now)
      .find((card) => card?.id === semi.id)!;
    expect(staffCard.scorekeeper).toMatchObject({
      displayName: name.display,
      capacity: "entrant",
      surface: "player",
      lastSeenAt: now.toISOString(),
    });
    // "Hide me from event search": capacity only, to everyone but staff.
    const women = await womenOne();
    const hidden = live.player("women", 1, 0);
    await api(personActor(hidden)).player.live.setHideFromEventSearch({
      hidden: true,
    });
    await claim(personActor(hidden), women.id, "hidden-phone");
    expect((await cardOf(women.id)).scorekeeper).toEqual({
      capacity: "entrant",
    });
    await expect(claim(fan, women.id, "fan-phone")).rejects.toMatchObject({
      message:
        "Someone else is keeping score of this match (a player in the match).",
    });
    const sheet = await scoring(fan).state({ matchId: women.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.claim.heldBy).toEqual({ capacity: "entrant" });
  });
});

describe("1c. points, undo, end of set, end of match", () => {
  it("takes points from the scoring device only, and an unchanged poll costs one query", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    const first = await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: [point(2, "A"), point(3, "B"), point(4, "A")],
      idempotencyKey: key(),
    });
    expect(first).toMatchObject({
      accepted: 3,
      ended: false,
      matchStatus: "live",
      nextSequence: 5,
    });
    expect(first.score.sets).toEqual([{ a: 2, b: 1 }]);
    // Sent again by a retry (the same entry, a new request): stored once.
    const fifth = point(5, "B");
    const send = (entries: ReturnType<typeof point>[]) =>
      scoring(fan).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries,
        idempotencyKey: key(),
      });
    expect((await send([fifth])).accepted).toBe(1);
    expect((await send([fifth])).accepted).toBe(0);
    // A different entry under a sequence already used is a conflict.
    await expect(send([point(5, "A")])).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // Only points, timeouts and undos travel this way.
    await expect(
      scoring(fan).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries: [
          {
            sequence: 6,
            monotonicCounter: 6,
            event: {
              id: crypto.randomUUID(),
              type: "match-forfeited",
              winner: "A",
              occurredAt: now.toISOString(),
            },
          },
        ],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Readers: the snapshot and the match read carry the points.
    const snapshot = await api().public.live.snapshot({ slug: live.slug });
    if (!snapshot.changed) throw new Error("expected a snapshot");
    const card = snapshot.divisions
      .flatMap((division) => division.matches)
      .find((entry) => entry.id === semi.id)!;
    expect(card).toMatchObject({
      state: "live",
      score: { sets: [[2, 2]] },
      points: { setIndex: 0, serving: "B", setsWon: [0, 0], entries: 5 },
      scorekeeper: { displayName: "Spencer Fan", capacity: "member" },
    });
    const watch = await api().public.live.matchScoring({ matchId: semi.id });
    if (!watch.changed) throw new Error("expected the match");
    expect(watch.points.map((entry) => entry.winner)).toEqual([
      "A",
      "B",
      "A",
      "B",
    ]);
    expect(watch.score.sets).toEqual([{ a: 2, b: 2 }]);
    expect(JSON.stringify(watch)).not.toContain(live.spectator);
    expect(moneyKeys(watch)).toEqual([]);
    // Nothing moved: one query, for a spectator and for the scorer.
    const unchanged = await t.queriesOf(vi.spyOn, () =>
      api().public.live.matchScoring({
        matchId: semi.id,
        version: watch.version,
      }),
    );
    expect(unchanged.result).toEqual({
      changed: false,
      version: watch.version,
    });
    expect(unchanged.queries).toHaveLength(1);
    const sheet = await scoring(fan).state({
      matchId: semi.id,
      deviceId: "fan-phone",
    });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.you).toEqual({
      capacity: "member",
      scorekeeper: true,
      thisDevice: true,
    });
    expect(sheet.events).toHaveLength(5);
    const sheetAgain = await t.queriesOf(vi.spyOn, () =>
      scoring(fan).state({ matchId: semi.id, version: sheet.version }),
    );
    expect(sheetAgain.result).toEqual({
      changed: false,
      version: sheet.version,
    });
    expect(sheetAgain.queries).toHaveLength(1);
    // A point moves both versions.
    await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: [point(6, "A")],
      idempotencyKey: key(),
    });
    expect(
      (
        await api().public.live.matchScoring({
          matchId: semi.id,
          version: watch.version,
        })
      ).changed,
    ).toBe(true);
    expect(
      (
        await api().public.live.snapshot({
          slug: live.slug,
          version: snapshot.version,
        })
      ).changed,
    ).toBe(true);
  });

  it("undoes the last point and closes a set at its score, once each", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: points(2, 3, "A"),
      idempotencyKey: key(),
    });
    const base = {
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player" as const,
      occurredAt: now.toISOString(),
    };
    const undoId = crypto.randomUUID();
    const undone = await scoring(fan).undo({
      ...base,
      eventId: undoId,
      idempotencyKey: key(),
    });
    expect(undone.score.sets).toEqual([{ a: 2, b: 0 }]);
    // The same undo again (a lost answer, a new request) takes nothing more.
    const again = await scoring(fan).undo({
      ...base,
      eventId: undoId,
      idempotencyKey: key(),
    });
    expect(again).toMatchObject({ accepted: 0 });
    expect(again.score.sets).toEqual([{ a: 2, b: 0 }]);
    // A time cap: the set ends 2-0 for the team ahead.
    const closed = await scoring(fan).endSet({
      ...base,
      eventId: crypto.randomUUID(),
      idempotencyKey: key(),
    });
    expect(closed.score).toMatchObject({
      setIndex: 1,
      setsWon: { A: 1, B: 0 },
      sets: [
        { a: 2, b: 0, winner: "A" },
        { a: 0, b: 0 },
      ],
    });
    // A level set cannot be closed.
    await expect(
      scoring(fan).endSet({
        ...base,
        eventId: crypto.randomUUID(),
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "A set cannot end level at 0-0. Record the next point first.",
    });
  });

  it("previews what the last point does, and a member's final score waits for the teams", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: points(2, 41, "A"),
      idempotencyKey: key(),
    });
    // 21-0, 20-0: the next point for A ends the match.
    const preview = await scoring(fan).endMatchPreview({
      matchId: semi.id,
      how: { kind: "point", winner: "A" },
    });
    expect(preview).toMatchObject({
      endsMatch: true,
      winnerTeamId: semi.team_a_id,
      standsAtOnce: false,
    });
    expect(preview.downstream?.map((entry) => entry.change)).toEqual([
      "teams-set",
      "teams-set",
    ]);
    expect(
      await scoring(fan).endMatchPreview({
        matchId: semi.id,
        how: { kind: "point", winner: "B" },
      }),
    ).toMatchObject({ endsMatch: false });
    const done = await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: [point(43, "A")],
      idempotencyKey: key(),
    });
    expect(done).toMatchObject({
      ended: true,
      matchStatus: "pending-verification",
    });
    // A member is not an official: the bracket has not moved, the desk decides.
    expect(
      await t.rows(`select id from live_match_results where match_id = $1`, [
        semi.id,
      ]),
    ).toEqual([]);
    expect(
      (await t.match(live.womenBracket, "women-w-r2-m1")).team_a_id,
    ).toBeNull();
    const desk = await director().eventDesk({ sessionId: live.session });
    expect(desk.needsDecision.map((card) => card.id)).toEqual([semi.id]);
    // The scorekeeper's turn ended with the match.
    expect(await t.rows(`select ended_reason from live_scorekeepers`)).toEqual([
      { ended_reason: "match_ended" },
    ]);
  });

  it("F4: a team finishes a player-scored match and leaves; the other team never taps confirm; the score stands after the set time and the bracket moves", async () => {
    const memberScored = async (logical: string, device: string) => {
      const match = await t.match(live.womenBracket, logical);
      await claim(fan, match.id, device);
      await scoring(fan).recordPoint({
        matchId: match.id,
        deviceId: device,
        surface: "player",
        entries: points(2, 41, "A"),
        idempotencyKey: key(),
      });
      await scoring(fan).recordPoint({
        matchId: match.id,
        deviceId: device,
        surface: "player",
        entries: [point(43, "A")],
        idempotencyKey: key(),
      });
      return match;
    };
    const semi = await memberScored("women-w-r1-m1", "fan-phone");
    // A second reported score is disputed by a player: never auto-accepted.
    const other = await memberScored("women-w-r1-m2", "fan-tablet");
    const [disputer] = await t.rows<{ person_id: string }>(
      `select person_id from team_members where team_id = $1 limit 1`,
      [other.team_b_id],
    );
    await confirmMatchResult({
      actor: personActor(disputer!.person_id),
      matchId: other.id,
      decision: "disputed",
      reason: "We won the second set",
      requestId: key(),
      now: later(1),
    });
    const minutes = LIVE_POLICY.reportedResultAcceptMinutes;
    // Before the set time nothing happens.
    expect(
      await autoAcceptReportedResults({ now: later(minutes - 1) }),
    ).toEqual({ accepted: 0, failedMatchIds: [] });
    expect((await womenOne()).status).toBe("pending-verification");
    // After it, the undisputed score stands, once, and the bracket moves.
    expect(
      await autoAcceptReportedResults({ now: later(minutes + 1) }),
    ).toEqual({ accepted: 1, failedMatchIds: [] });
    expect(
      await autoAcceptReportedResults({ now: later(minutes + 2) }),
    ).toEqual({ accepted: 0, failedMatchIds: [] });
    expect(
      await t.rows(
        `select status, verification, rating_eligible, rating_applied_at
           from matches where id = $1`,
        [semi.id],
      ),
    ).toEqual([
      {
        status: "verified",
        verification: "auto-accepted",
        rating_eligible: false,
        rating_applied_at: null,
      },
    ]);
    expect((await t.match(live.womenBracket, "women-w-r2-m1")).team_a_id).toBe(
      semi.team_a_id,
    );
    expect(await t.audits("match.result_auto_accepted")).toHaveLength(1);
    // The disputed score still waits for the desk.
    expect((await t.match(live.womenBracket, "women-w-r1-m2")).status).toBe(
      "disputed",
    );
    const desk = await director(later(minutes + 2)).eventDesk({
      sessionId: live.session,
    });
    expect(desk.needsDecision.map((card) => card.id)).toEqual([other.id]);
  });

  it("F4: a player takes back a dispute and both sides confirm; the match is verified, not left disputed", async () => {
    const match = await t.match(live.womenBracket, "women-w-r1-m1");
    await claim(fan, match.id, "fan-phone");
    await scoring(fan).recordPoint({
      matchId: match.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: points(2, 41, "A"),
      idempotencyKey: key(),
    });
    await scoring(fan).recordPoint({
      matchId: match.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: [point(43, "A")],
      idempotencyKey: key(),
    });
    const playerOf = async (teamId: string) =>
      (
        await t.rows<{ person_id: string }>(
          `select person_id from team_members where team_id = $1 limit 1`,
          [teamId],
        )
      )[0]!.person_id;
    const a = personActor(await playerOf(match.team_a_id!));
    const b = personActor(await playerOf(match.team_b_id!));
    const decide = (
      actor: ApiActor,
      decision: "confirmed" | "disputed",
      at: Date,
    ) =>
      confirmMatchResult({
        actor,
        matchId: match.id,
        decision,
        requestId: key(),
        now: at,
      });
    await decide(b, "disputed", later(1));
    await decide(a, "confirmed", later(2));
    const settled = await decide(b, "confirmed", later(3));
    expect(settled.status).toBe("verified");
    expect((await womenOne()).status).toBe("verified");
    // A repeat answers the same and changes nothing.
    expect((await decide(b, "confirmed", later(4))).status).toBe("verified");
    expect((await t.match(live.womenBracket, "women-w-r2-m1")).team_a_id).toBe(
      match.team_a_id,
    );
  });

  it("ends a match on a retirement, and an official's final score moves the bracket at once", async () => {
    const semi = await womenOne();
    const official = staffActor(live.scorer, "scorekeeper");
    await claim(official, semi.id, "desk-phone", now, "pro");
    await scoring(official).recordPoint({
      matchId: semi.id,
      deviceId: "desk-phone",
      surface: "pro",
      entries: points(2, 5, "B"),
      idempotencyKey: key(),
    });
    const base = {
      matchId: semi.id,
      deviceId: "desk-phone",
      surface: "pro" as const,
      occurredAt: now.toISOString(),
    };
    // Not final: nothing to end without saying how.
    await expect(
      scoring(official).endMatch({
        ...base,
        eventId: crypto.randomUUID(),
        how: { kind: "set" },
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining(
        "The score is not final yet (0-5 in set 1)",
      ),
    });
    const preview = await scoring(official).endMatchPreview({
      matchId: semi.id,
      how: { kind: "retirement", side: "A" },
    });
    expect(preview).toMatchObject({
      endsMatch: true,
      winnerTeamId: semi.team_b_id,
      standsAtOnce: true,
    });
    const ended = await scoring(official).endMatch({
      ...base,
      eventId: crypto.randomUUID(),
      how: { kind: "retirement", side: "A" },
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(ended).toMatchObject({ ended: true });
    expect(
      await t.rows(
        `select kind, winner_team_id from live_match_results where match_id = $1`,
        [semi.id],
      ),
    ).toEqual([{ kind: "scorer", winner_team_id: semi.team_b_id }]);
    // The winner is in the next round; the loser dropped to the contenders' side.
    expect((await t.match(live.womenBracket, "women-w-r2-m1")).team_a_id).toBe(
      semi.team_b_id,
    );
  });
});

describe("1d. the club takes over, removes, locks and overrides", () => {
  it("takes over from HQ or Pro: the earlier scorekeeper is told and their entries are put aside", async () => {
    const { sent } = stubPush(vi, true);
    await t.device(live.spectator);
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: points(2, 2, "A"),
      idempotencyKey: key(),
    });
    const takeoverKey = key();
    const request = {
      matchId: semi.id,
      deviceId: "hq-browser",
      surface: "hq" as const,
      reason: "The score on the board was wrong",
      confirmed: true as const,
      idempotencyKey: takeoverKey,
    };
    const taken = await director(later(1)).takeOverScoring(request);
    expect(taken).toMatchObject({
      capacity: "staff",
      surface: "hq",
      replaced: true,
      started: false,
    });
    // The same request again is the same answer and writes nothing more.
    expect(await director(later(1)).takeOverScoring(request)).toEqual(taken);
    expect(
      await t.rows(
        `select person_id, capacity, ended_reason, ended_by_person_id
           from live_scorekeepers order by claimed_at`,
      ),
    ).toEqual([
      {
        person_id: live.spectator,
        capacity: "member",
        ended_reason: "taken_over",
        ended_by_person_id: live.director,
      },
      {
        person_id: live.director,
        capacity: "staff",
        ended_reason: null,
        ended_by_person_id: null,
      },
    ]);
    expect(await t.audits("match.scoring_taken_over")).toEqual([
      {
        action: "match.scoring_taken_over",
        entity_id: semi.id,
        reason: "The score on the board was wrong",
        actor_person_id: live.director,
      },
    ]);
    // Only the displaced scorekeeper is told: no player of either team.
    expect(await t.notices()).toMatchObject([
      {
        person_id: live.spectator,
        trigger: "scorekeeper-displaced",
        status: "sent",
      },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      title: "You are no longer keeping score",
      body: expect.stringContaining("The club took over scoring of"),
    });
    // Their unsent entries can only be put aside.
    await expect(
      scoring(fan, later(1)).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries: [point(4)],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "The club took over scoring of this match. Entries not sent from this device can only be put aside.",
    });
    const sheet = await scoring(fan, later(1)).state({ matchId: semi.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.you.ended).toMatchObject({ reason: "taken_over" });
    // The log continues from what was sent, on the club's device.
    const next = await scoring(
      staffActor(live.director, "director"),
      later(1),
    ).recordPoint({
      matchId: semi.id,
      deviceId: "hq-browser",
      surface: "hq",
      entries: [point(4, "B", later(1))],
      idempotencyKey: key(),
    });
    expect(next.score.sets).toEqual([{ a: 2, b: 1 }]);
    const snapshot = await api().public.live.snapshot({ slug: live.slug });
    if (!snapshot.changed) throw new Error("expected a snapshot");
    expect(
      snapshot.divisions
        .flatMap((division) => division.matches)
        .find((entry) => entry.id === semi.id)!.activity,
    ).toMatchObject({ kind: "scoring-taken-over", capacity: "staff" });
  });

  it("removes a scorekeeper and locks a match to staff", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    expect(
      await director().removeScorekeeper({
        matchId: semi.id,
        reason: "Scoring the wrong court",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toEqual({ removed: true });
    // Nobody to remove: a no-op, not an error.
    expect(
      await director().removeScorekeeper({
        matchId: semi.id,
        reason: "Scoring the wrong court",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toEqual({ removed: false });
    await claim(guardian, semi.id, "other-phone");
    const lockKey = key();
    const lock = {
      matchId: semi.id,
      locked: true,
      reason: "Final: our referee scores it",
      confirmed: true as const,
      idempotencyKey: lockKey,
    };
    expect(await director().lockScoringToStaff(lock)).toEqual({
      lockedToStaff: true,
      scorekeeperRemoved: true,
    });
    expect(await director().lockScoringToStaff(lock)).toEqual({
      lockedToStaff: true,
      scorekeeperRemoved: true,
    });
    expect(
      await t.rows(
        `select person_id, ended_reason from live_scorekeepers order by claimed_at`,
      ),
    ).toEqual([
      { person_id: live.spectator, ended_reason: "removed" },
      { person_id: live.guardian, ended_reason: "locked_to_staff" },
    ]);
    expect(
      (await t.notices("scorekeeper-displaced")).map((n) => n.person_id),
    ).toEqual([live.guardian, live.spectator]);
    await expect(claim(fan, semi.id, "fan-phone")).rejects.toMatchObject({
      code: "FORBIDDEN",
      message:
        "The club has locked this match: only club staff keep its score.",
    });
    // Staff still can, and the desk shows the lock (the public does not).
    await claim(
      staffActor(live.scorer, "scorekeeper"),
      semi.id,
      "desk",
      now,
      "pro",
    );
    const desk = await director().eventDesk({ sessionId: live.session });
    expect(
      desk.courts.map((c) => c.now).find((card) => card?.id === semi.id),
    ).toMatchObject({ scoringLockedToStaff: true });
    const snapshot = await api().public.live.snapshot({ slug: live.slug });
    expect(JSON.stringify(snapshot)).not.toContain("scoringLockedToStaff");
    expect(await t.audits("match.scoring_locked_to_staff")).toHaveLength(1);
    expect(await t.audits("match.scorekeeper_removed")).toHaveLength(1);
  });

  it("F6: staff remove a scorer entering wrong points; that phone's queue flushes a second later and is refused", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: points(2, 1, "A"),
      idempotencyKey: key(),
    });
    await director().removeScorekeeper({
      matchId: semi.id,
      reason: "Entering wrong points",
      confirmed: true,
      idempotencyKey: key(),
    });
    const flush = () =>
      scoring(fan, later(1 / 60)).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries: points(3, 2, "A"),
        idempotencyKey: key(),
      });
    await expect(flush()).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "The club removed you as scorekeeper of this match. Entries not sent from this device can only be put aside.",
    });
    // A repeat of the same flush is refused the same way.
    await expect(flush()).rejects.toMatchObject({ code: "CONFLICT" });
    // Nobody was made scorekeeper by the send, and its points did not land.
    expect(
      await t.rows(
        `select person_id, ended_reason from live_scorekeepers order by claimed_at`,
      ),
    ).toEqual([{ person_id: live.spectator, ended_reason: "removed" }]);
    expect(
      await t.rows(
        `select count(*)::int as n from rally_events where match_id = $1`,
        [semi.id],
      ),
    ).toEqual([{ n: 2 }]);
    // Someone who never held the turn is told to claim it, not made scorer.
    await expect(
      scoring(guardian).recordPoint({
        matchId: semi.id,
        deviceId: "other-phone",
        surface: "player",
        entries: points(3, 1, "B"),
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "Nobody is keeping score of this match. Start keeping score to send points.",
    });
    // Only an explicit claim gives the turn back.
    await claim(fan, semi.id, "fan-phone", later(1));
    expect(
      await t.rows(
        `select count(*)::int as n from live_scorekeepers where ended_at is null`,
      ),
    ).toEqual([{ n: 1 }]);
  });

  it("overrides the set in play or the whole result, with a reason", async () => {
    const semi = await womenOne();
    await claim(fan, semi.id, "fan-phone");
    await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: points(2, 3, "A"),
      idempotencyKey: key(),
    });
    const set = await director().overrideScore({
      matchId: semi.id,
      target: { kind: "current-set", a: 10, b: 10 },
      reason: "The board showed 10 all",
      confirmed: true,
      idempotencyKey: key(),
    });
    if (set.kind !== "current-set") throw new Error("expected a set score");
    expect(set.score.sets).toEqual([{ a: 10, b: 10 }]);
    // The scorekeeper keeps their turn; their device reloads and goes on.
    const sheet = await scoring(fan).state({ matchId: semi.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.you.scorekeeper).toBe(true);
    const next = await scoring(fan).recordPoint({
      matchId: semi.id,
      deviceId: "fan-phone",
      surface: "player",
      entries: [point(sheet.nextSequence, "B")],
      idempotencyKey: key(),
    });
    expect(next.score.sets).toEqual([{ a: 10, b: 11 }]);
    expect(await t.audits("match.score_overridden")).toMatchObject([
      { reason: "The board showed 10 all", actor_person_id: live.director },
    ]);
    // The whole result: the director's reviewed result ends the match.
    const result = {
      kind: "score" as const,
      sets: [
        [21, 18],
        [21, 19],
      ] as [number, number][],
    };
    const preview = await director().recordMatchResultPreview({
      matchId: semi.id,
      result,
    });
    const whole = await director().overrideScore({
      matchId: semi.id,
      target: { kind: "result", result, previewHash: preview.previewHash },
      reason: "Paper score sheet signed by both teams",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(whole).toMatchObject({ kind: "result", revision: 1 });
    expect((await womenOne()).status).toBe("complete");
    expect((await t.match(live.womenBracket, "women-w-r2-m1")).team_a_id).toBe(
      semi.team_a_id,
    );
    expect(await t.rows(`select ended_reason from live_scorekeepers`)).toEqual([
      { ended_reason: "match_ended" },
    ]);
    await expect(
      scoring(fan).recordPoint({
        matchId: semi.id,
        deviceId: "fan-phone",
        surface: "player",
        entries: [point(99)],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("keeps the club's scoring controls to the roles that record results", async () => {
    const semi = await womenOne();
    const takeover = {
      matchId: semi.id,
      deviceId: "device-1",
      surface: "pro" as const,
      confirmed: true as const,
    };
    for (const [personId, role] of [
      [live.coach, "coach"],
      [live.desk, "front-desk"],
      [live.scorer, "scorekeeper"],
      [live.accountant, "accountant"],
    ] as const) {
      const caller = api(staffActor(personId, role)).operator.live;
      await expect(
        caller.takeOverScoring({ ...takeover, idempotencyKey: key() }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.overrideScore({
          matchId: semi.id,
          target: { kind: "current-set", a: 1, b: 0 },
          reason: "Trying",
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.lockScoringToStaff({
          matchId: semi.id,
          locked: true,
          reason: "Trying",
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    // The front desk manages the day (`sessions:write`) but does not score.
    await expect(
      api(staffActor(live.coach, "coach")).operator.live.setScoreAccess({
        sessionId: live.session,
        access: "staff_only",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    for (const role of ["owner", "director", "manager"] as const) {
      const personId = role === "owner" ? live.owner : live.director;
      const taken = await api(
        staffActor(personId, role),
      ).operator.live.takeOverScoring({ ...takeover, idempotencyKey: key() });
      expect(taken.capacity).toBe("staff");
    }
    // Another club's director sees no such match.
    const other = {
      ...staffActor(live.director, "director"),
      organizationId: live.otherOrg,
    };
    await expect(
      api(other).operator.live.takeOverScoring({
        ...takeover,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("1e. the older scoring procedures arrive at the same rule", () => {
  it("makes the first claimant the scorekeeper and refuses a second, through the old procedures", async () => {
    const semi = await womenOne();
    const scorer = api(staffActor(live.scorer, "scorekeeper")).operator;
    await scorer.startMatchScoring({
      matchId: semi.id,
      deviceId: "court-3-phone",
      initialServer: "B",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(
      await t.rows(
        `select person_id, capacity, surface from live_scorekeepers`,
      ),
    ).toEqual([{ person_id: live.scorer, capacity: "staff", surface: "pro" }]);
    // A coach with `matches:score` on another phone is refused: taken.
    const coach = api(staffActor(live.coach, "coach")).operator;
    await expect(
      coach.startMatchScoring({
        matchId: semi.id,
        deviceId: "coach-phone",
        initialServer: "A",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      coach.appendMatchEvents({
        matchId: semi.id,
        deviceId: "coach-phone",
        events: [point(2)],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const sent = await scorer.appendMatchEvents({
      matchId: semi.id,
      deviceId: "court-3-phone",
      events: [point(2, "B")],
      idempotencyKey: key(),
    });
    expect(sent.scoring.score.sets).toEqual([{ a: 0, b: 1 }]);
    // A finished event takes no more claims.
    await pg.query(
      `insert into live_event_state (session_id, finished_at) values ($1, now())
       on conflict (session_id) do update set finished_at = now()`,
      [live.session],
    );
    const other = await t.match(live.womenBracket, "women-w-r1-m2");
    await expect(claim(fan, other.id, "fan-phone")).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "This event is finished, so scoring is closed.",
    });
  });
});
