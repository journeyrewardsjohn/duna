/**
 * One tournament in each lifecycle state, each driven there through the real
 * transitions (event studio, event operations and Duna Live procedures),
 * every step at a moment before the next, so the history reads true:
 *
 * draft · registration open · registration closed with a waitlist · seeded
 * with the draw published · live (results in, points being scored) ·
 * finished awaiting confirmation · results confirmed with prizes marked ·
 * cancelled with (simulated) refunds.
 */
import { divisions, getDatabase, livePrizeAwards, matches } from "@duna/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { startEventCheckout } from "../checkout";
import { createApiContext } from "../context";
import { createCaller } from "../router";
import { DEMO_TIMEZONE, type DemoMoment } from "./clock";
import {
  count,
  type DemoSeedContext,
  demoUrls,
  personActor,
  personId,
  seedRequest,
} from "./context";

type Caller = ReturnType<typeof createCaller>;
type Sets = [number, number][];

export function api(context: DemoSeedContext, at: Date): Caller {
  return createCaller(
    createApiContext({
      actor: context.owner,
      requestId: seedRequest("tournament"),
      now: at,
      useDemoActor: false,
    }),
  );
}

export const key = () => crypto.randomUUID();
export const minutes = (at: Date, by: number) =>
  new Date(at.getTime() + by * 60_000);
export const days = (at: Date, by: number) => minutes(at, by * 1_440);

export interface TournamentPlan {
  readonly title: string;
  readonly summary: string;
  readonly start: DemoMoment;
  readonly hours: number;
  readonly division: string;
  readonly gender: "mens" | "womens" | "coed" | "open";
  readonly maximumTeams: number;
  readonly priceMinor: number;
  /** Pairs of roster keys entered by the club. */
  readonly teams: readonly (readonly [string, string])[];
  /** A league: its weekly schedule. */
  readonly recurrence?: {
    readonly day: "monday" | "tuesday" | "wednesday" | "thursday";
    readonly startsAt: string;
    readonly endsAt: string;
  };
  /** Pools of this size play each other (league pools, tournament pools). */
  readonly poolSize?: number;
}

function addHours(local: string, hours: number): string {
  const [date, time] = local.split("T") as [string, string];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const total = Math.min(23 * 60 + 30, hour * 60 + minute + hours * 60);
  return `${date}T${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export async function createTournament(
  context: DemoSeedContext,
  plan: TournamentPlan,
  createdAt: Date,
) {
  const created = await api(context, createdAt).operator.createEventDraft({
    title: plan.title,
    shortSummary: plan.summary,
    kind: plan.recurrence ? "league" : "tournament",
    media: [],
    location: {
      mode: "venue",
      venueId: context.venueId!,
      venueName: "Harbor Sands Courts",
      courtIds: context.courtIds.slice(0, 4),
      courtNames: ["Court 1", "Court 2", "Court 3", "Court 4"],
    },
    timezone: DEMO_TIMEZONE,
    localStartsAt: plan.start.local,
    localEndsAt: addHours(plan.start.local, plan.hours),
    divisions: [
      {
        name: plan.division,
        minimumTeams: 2,
        maximumTeams: plan.maximumTeams,
        teamFormat: "doubles",
        surface: "sand",
        gender: plan.gender,
        priceBasis: "per-team",
        priceMinor: plan.priceMinor,
        ratingEnabled: false,
        ageEnabled: false,
        tournamentFormat: "single-elimination",
        poolPlay: {
          enabled: Boolean(plan.poolSize),
          teamsPerPool: plan.poolSize ?? 4,
          format: "full",
          teamsAdvancing: 2,
        },
        seeding: "manual",
      },
    ],
    tickets: [],
    features: [],
    policies: [],
    smartRules: {
      waitlistEnabled: true,
      refundPolicyMode: "refundable",
      allowLateCancellation: false,
      freeCancellationHours: 48,
      bookingOpensDays: 60,
      bookingClosesMinutes: 120,
      autoCancelLowAttendance: false,
      minimumAttendance: 2,
      approvalRequired: false,
    },
    ...(plan.recurrence
      ? {
          recurrence: {
            interval: "weekly" as const,
            days: [plan.recurrence],
            substitutesAllowed: true,
            substituteApprovalRequired: false,
            teamAssignment: "signup" as const,
          },
        }
      : {}),
    confirmedPrice: true,
    idempotencyKey: key(),
  });
  const [division] = await getDatabase()
    .select({ id: divisions.id })
    .from(divisions)
    .where(eq(divisions.sessionId, created.id))
    .limit(1);
  count(context, "tournaments");
  return {
    sessionId: created.id,
    divisionId: division!.id,
    startsAt: plan.start.at,
  };
}

export async function publish(
  context: DemoSeedContext,
  sessionId: string,
  at: Date,
) {
  await api(context, at).operator.publishSession({
    sessionId,
    confirmed: true,
    idempotencyKey: key(),
  });
}

export async function enter(
  context: DemoSeedContext,
  divisionId: string,
  teams: TournamentPlan["teams"],
  at: Date,
) {
  for (const [index, [first, second]] of teams.entries()) {
    await api(context, minutes(at, index * 37)).operator.addManualDivisionEntry(
      {
        divisionId,
        playerIds: [personId(context, first), personId(context, second)],
        payment: "cash",
        cashAmountMinor: 6_000,
        cashReference: `Front desk, receipt ${1040 + index}`,
        reason: "Entered at the front desk",
        confirmed: true,
        idempotencyKey: key(),
      },
    );
    count(context, "tournamentTeams");
  }
}

/** A team entering online and paying (simulated) through checkout. */
async function checkoutTeam(
  context: DemoSeedContext,
  sessionId: string,
  divisionId: string,
  [first, second]: readonly [string, string],
  at: Date,
) {
  const result = await startEventCheckout({
    // A junior's entry is made by their guardian.
    actor: personActor(context, guardianOf(context, first) ?? first),
    subjectPersonId: personId(context, first),
    sessionId,
    divisionId,
    teamPaymentMode: "team",
    teamRoster: [{ personId: personId(context, second), status: "selected" }],
    isDunaPlus: false,
    paymentSurface: "hosted",
    successUrl: demoUrls.success,
    cancelUrl: demoUrls.cancel,
    idempotencyKey: key(),
    requestId: seedRequest("tournament-checkout"),
    now: at,
  });
  count(context, "tournamentTeams");
  return result;
}

function guardianOf(context: DemoSeedContext, key: string) {
  return context.roster.find((entry) => entry.key === key)?.guardianKey;
}

export async function closeAndDraw(
  context: DemoSeedContext,
  ids: { sessionId: string; divisionId: string; startsAt: Date },
  at: Date,
  draw: {
    readonly poolCount?: number;
    /** Minutes between rounds (a league plays a round a week). */
    readonly roundMinutes?: number;
  } = {},
) {
  const caller = api(context, at);
  await caller.operator.closeEventRegistration({
    sessionId: ids.sessionId,
    reason: "Registration closed for the draw",
    confirmed: true,
    idempotencyKey: key(),
  });
  const later = api(context, minutes(at, 5)).operator;
  await later.finalizeDivisionSeeding({
    divisionId: ids.divisionId,
    reason: "Seeds set by the tournament director",
    confirmed: true,
    idempotencyKey: key(),
  });
  await api(context, minutes(at, 10)).operator.persistDivisionBracket({
    divisionId: ids.divisionId,
    format: draw.poolCount ? "pool-play" : "single-elimination",
    ...(draw.poolCount ? { poolCount: draw.poolCount } : {}),
    reason: "Draw generated from the final seeds",
    confirmed: true,
    idempotencyKey: key(),
  });
  await api(context, minutes(at, 15)).operator.finalizeDivisionDraw({
    divisionId: ids.divisionId,
    reason: "Draw checked and published",
    confirmed: true,
    idempotencyKey: key(),
  });
  // Every match on a court and a time: round by round, 45 minutes apart.
  const rows = await getDatabase()
    .select({ id: matches.id, format: matches.format })
    .from(matches)
    .where(eq(matches.divisionId, ids.divisionId));
  const perRound = new Map<number, number>();
  for (const row of rows) {
    const round = (row.format as { round?: number }).round ?? 1;
    const slot = perRound.get(round) ?? 0;
    perRound.set(round, slot + 1);
    await api(context, minutes(at, 20)).operator.updateDivisionMatchSchedule({
      matchId: row.id,
      courtId: context.courtIds[slot % 4],
      scheduledAt: minutes(
        ids.startsAt,
        (round - 1) * (draw.roundMinutes ?? 45) + Math.floor(slot / 4) * 45,
      ).toISOString(),
      reason: "Court schedule for the day",
      confirmed: true,
      idempotencyKey: key(),
    });
  }
}

export async function goLive(
  context: DemoSeedContext,
  sessionId: string,
  at: Date,
) {
  await api(context, at).operator.publishTournamentLive({
    sessionId,
    participantMessage:
      "Pools and the match schedule are live. Check your first court before warm-ups.",
    reason: "Tournament day started",
    confirmed: true,
    idempotencyKey: key(),
  });
}

export async function divisionMatches(divisionId: string) {
  return getDatabase()
    .select({
      id: matches.id,
      status: matches.status,
      seated: sql<boolean>`${matches.teamAId} IS NOT NULL AND ${matches.teamBId} IS NOT NULL`,
    })
    .from(matches)
    .where(eq(matches.divisionId, divisionId))
    .orderBy(
      asc(matches.scheduledAt),
      asc(sql`(${matches.format}->>'round')::int`),
      asc(sql`(${matches.format}->>'position')::int`),
    );
}

export const SCORES: readonly Sets[] = [
  [
    [21, 17],
    [21, 19],
  ],
  [
    [18, 21],
    [21, 16],
    [15, 11],
  ],
  [
    [21, 14],
    [23, 21],
  ],
  [
    [19, 21],
    [21, 18],
    [15, 13],
  ],
];

export async function recordResult(
  context: DemoSeedContext,
  matchId: string,
  sets: Sets,
  at: Date,
) {
  const live = api(context, at).operator.live;
  const result = { kind: "score" as const, sets };
  const preview = await live.recordMatchResultPreview({ matchId, result });
  await live.recordMatchResult({
    matchId,
    result,
    previewHash: preview.previewHash,
    reason: "Score sheet from the court",
    confirmed: true,
    idempotencyKey: key(),
  });
  count(context, "matchesRecorded");
}

/** Plays every match in round order (a later round seats from the earlier). */
async function playOut(
  context: DemoSeedContext,
  divisionId: string,
  start: Date,
) {
  const rows = await divisionMatches(divisionId);
  for (const [index, row] of rows.entries()) {
    await recordResult(
      context,
      row.id,
      SCORES[index % SCORES.length]!,
      minutes(start, 50 * (index + 1)),
    );
  }
}

/** Points scored on court, one rally at a time, by a staff scorekeeper. */
async function scorePoints(
  context: DemoSeedContext,
  matchId: string,
  winners: readonly ("A" | "B")[],
  at: Date,
) {
  const scoring = api(context, at).player.live.scoring;
  const deviceId = `demo-courtside-${matchId.slice(0, 8)}`;
  await scoring.claim({
    matchId,
    deviceId,
    surface: "hq",
    idempotencyKey: key(),
  });
  const sheet = await scoring.state({ matchId, deviceId });
  if (!sheet.changed) throw new Error("The score sheet did not load.");
  await api(
    context,
    minutes(at, winners.length),
  ).player.live.scoring.recordPoint({
    matchId,
    deviceId,
    surface: "hq",
    entries: winners.map((winner, index) => ({
      sequence: sheet.nextSequence + index,
      monotonicCounter: sheet.nextMonotonicCounter + index,
      event: {
        id: crypto.randomUUID(),
        type: "rally-won" as const,
        winner,
        occurredAt: minutes(at, index * 0.75).toISOString(),
      },
    })),
    idempotencyKey: key(),
  });
  count(context, "pointsRecorded", winners.length);
}

export async function seedTournaments(context: DemoSeedContext): Promise<void> {
  const { clock } = context;
  const pairs = {
    open: [
      ["kai", "nate"],
      ["luca", "theo"],
      ["sam", "diego"],
      ["jordan", "andre"],
      ["owen", "ben"],
      ["marcus", "felix"],
      ["chris", "erik"],
      ["jonah", "leo"],
    ],
    women: [
      ["grace", "camila"],
      ["hana", "sofia-g"],
      ["ivy", "noor"],
      ["mei", "tessa"],
      ["ada", "rosa"],
      ["ruth", "anjali"],
    ],
    juniors: [
      ["ella", "maya-k"],
      ["jonah", "leo"],
      ["dev", "nora"],
    ],
  } as const;

  // 1. Draft: being planned, not yet published.
  await createTournament(
    context,
    {
      title: "Spring Sand Open",
      summary: "Open doubles to start the season. Draft: not yet published.",
      start: clock.day(45, 8),
      hours: 9,
      division: "Open doubles",
      gender: "open",
      maximumTeams: 16,
      priceMinor: 8_000,
      teams: [],
    },
    clock.day(-1, 10).at,
  );

  // 2. Registration open, with teams already in (and a junior division).
  {
    const plan: TournamentPlan = {
      title: "Harbor Sands Winter Classic",
      summary: "Our winter doubles classic. Registration is open.",
      start: clock.day(12, 8),
      hours: 9,
      division: "Juniors U18",
      gender: "coed",
      maximumTeams: 12,
      priceMinor: 6_000,
      teams: [],
    };
    const created = clock.day(-20, 9).at;
    const ids = await createTournament(context, plan, created);
    await publish(context, ids.sessionId, minutes(created, 30));
    await checkoutTeam(
      context,
      ids.sessionId,
      ids.divisionId,
      pairs.juniors[0],
      days(created, 2),
    );
    await enter(
      context,
      ids.divisionId,
      pairs.juniors.slice(1),
      days(created, 3),
    );
  }

  // 3. Registration closed, field full, two teams on the waitlist.
  {
    const created = clock.day(-25, 9).at;
    const ids = await createTournament(
      context,
      {
        title: "Holiday Doubles",
        summary: "Women's doubles. The field is full; join the waitlist.",
        start: clock.day(5, 8),
        hours: 8,
        division: "Women's doubles",
        gender: "womens",
        maximumTeams: 4,
        priceMinor: 7_000,
        teams: [],
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(
      context,
      ids.divisionId,
      pairs.women.slice(0, 4),
      days(created, 1),
    );
    for (const [index, team] of pairs.women.slice(4).entries()) {
      await checkoutTeam(
        context,
        ids.sessionId,
        ids.divisionId,
        team,
        days(created, 4 + index),
      );
      count(context, "waitlistedTeams");
    }
    await api(context, clock.day(-1, 18).at).operator.closeEventRegistration({
      sessionId: ids.sessionId,
      reason: "Field full; closed with a waitlist",
      confirmed: true,
      idempotencyKey: key(),
    });
  }

  // 4. Seeded, draw published, two days out.
  {
    const created = clock.day(-21, 9).at;
    const ids = await createTournament(
      context,
      {
        title: "Sunday Coed Cup",
        summary: "Coed doubles. Seeds and the draw are published.",
        start: clock.day(2, 8),
        hours: 8,
        division: "Coed doubles",
        gender: "coed",
        maximumTeams: 8,
        priceMinor: 6_000,
        teams: [],
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(
      context,
      ids.divisionId,
      pairs.open.slice(0, 8),
      days(created, 2),
    );
    await closeAndDraw(context, ids, clock.day(-1, 20).at);
  }

  // 5. Live now: results in, two matches on court with points scored.
  {
    const start = clock.offset(-150);
    const created = days(start.at, -14);
    const ids = await createTournament(
      context,
      {
        title: "Pier Open",
        summary: "Men's doubles, live today on courts 1–4.",
        start,
        hours: 7,
        division: "Men's doubles",
        gender: "mens",
        maximumTeams: 8,
        priceMinor: 8_000,
        teams: [],
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(context, ids.divisionId, pairs.open, days(created, 2));
    await closeAndDraw(context, ids, days(start.at, -1));
    await goLive(context, ids.sessionId, minutes(start.at, -30));
    const [first, second, third, fourth] = await divisionMatches(
      ids.divisionId,
    );
    await recordResult(context, first!.id, SCORES[0]!, minutes(start.at, 45));
    await recordResult(context, second!.id, SCORES[1]!, minutes(start.at, 60));
    await scorePoints(
      context,
      third!.id,
      ["A", "A", "B", "A", "B", "B", "A", "A", "A", "B", "A", "A"],
      clock.offset(-20).at,
    );
    await scorePoints(
      context,
      fourth!.id,
      ["B", "A", "B", "B", "A", "B", "B"],
      clock.offset(-12).at,
    );
  }

  // 6. Finished yesterday; results await the director's confirmation.
  {
    const start = clock.day(-1, 9);
    const created = days(start.at, -18);
    const ids = await createTournament(
      context,
      {
        title: "Sunset Shootout",
        summary: "Coed doubles. Finished; results being confirmed.",
        start,
        hours: 6,
        division: "Coed doubles",
        gender: "coed",
        maximumTeams: 4,
        priceMinor: 5_000,
        teams: [],
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(
      context,
      ids.divisionId,
      pairs.open.slice(2, 6),
      days(created, 2),
    );
    await closeAndDraw(context, ids, days(start.at, -1));
    await goLive(context, ids.sessionId, minutes(start.at, -30));
    await playOut(context, ids.divisionId, start.at);
    await finish(context, ids.sessionId, minutes(start.at, 300));
  }

  // 7. Last week: results confirmed, prizes set and the winners marked paid.
  {
    const start = clock.day(-8, 8);
    const created = days(start.at, -21);
    const ids = await createTournament(
      context,
      {
        title: "Harbor Sands King of the Beach",
        summary: "Open doubles with prize money. Results are final.",
        start,
        hours: 8,
        division: "Open doubles",
        gender: "open",
        maximumTeams: 4,
        priceMinor: 10_000,
        teams: [],
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(
      context,
      ids.divisionId,
      pairs.open.slice(0, 4),
      days(created, 2),
    );
    await api(context, days(start.at, -3)).operator.live.setDivisionPrizes({
      divisionId: ids.divisionId,
      prize: {
        mode: "fixed",
        places: [
          { from: 1, to: 1, amountMinor: 40_000 },
          { from: 2, to: 2, amountMinor: 20_000 },
        ],
      },
      confirmed: true,
      idempotencyKey: key(),
    });
    await closeAndDraw(context, ids, days(start.at, -1));
    await goLive(context, ids.sessionId, minutes(start.at, -30));
    await playOut(context, ids.divisionId, start.at);
    await finish(context, ids.sessionId, minutes(start.at, 300));
    const confirmedAt = minutes(start.at, 330);
    const live = api(context, confirmedAt).operator.live;
    const preview = await live.confirmResultsPreview({
      sessionId: ids.sessionId,
    });
    await live.confirmResults({
      sessionId: ids.sessionId,
      previewHash: preview.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    const awards = await getDatabase()
      .select({ id: livePrizeAwards.id })
      .from(livePrizeAwards)
      .where(and(eq(livePrizeAwards.divisionId, ids.divisionId)))
      .orderBy(asc(livePrizeAwards.place));
    for (const award of awards) {
      await api(context, minutes(confirmedAt, 20)).operator.live.markPrizeAward(
        {
          awardId: award.id,
          paid: true,
          how: "Cash at the event",
          confirmed: true,
          idempotencyKey: key(),
        },
      );
      count(context, "prizesMarkedPaid");
    }
  }

  // 8. Cancelled for a storm forecast; every paid team refunded (simulated).
  {
    const created = clock.day(-16, 9).at;
    const ids = await createTournament(
      context,
      {
        title: "Storm Watch Doubles",
        summary: "Cancelled: high surf and lightning forecast. Fully refunded.",
        start: clock.day(9, 8),
        hours: 8,
        division: "Open doubles",
        gender: "open",
        maximumTeams: 8,
        priceMinor: 6_000,
        teams: [],
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    for (const [index, team] of pairs.women.slice(0, 3).entries()) {
      await checkoutTeam(
        context,
        ids.sessionId,
        ids.divisionId,
        team,
        days(created, 1 + index),
      );
    }
    await api(context, clock.day(-1, 11).at).operator.cancelCalendarSession({
      sessionId: ids.sessionId,
      reason: "High surf and lightning forecast for the weekend",
      confirmed: true,
      idempotencyKey: key(),
    });
  }
}

async function finish(context: DemoSeedContext, sessionId: string, at: Date) {
  const live = api(context, at).operator.live;
  const preview = await live.finishEventPreview({ sessionId });
  await live.finishEvent({
    sessionId,
    previewHash: preview.previewHash,
    leaveUndecided: true,
    confirmed: true,
    idempotencyKey: key(),
  });
}
