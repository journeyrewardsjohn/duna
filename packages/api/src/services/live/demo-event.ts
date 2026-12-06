/**
 * Duna Live in demo mode, second package (LIVE-API-2): every new procedure
 * answers from the demo events through the same pure model. A change
 * returns what it would have done and saves nothing.
 */
import {
  allocateLargestRemainder,
  fixedPrizePoolMinor,
  foldScore,
  percentPrizePoolMinor,
  prizeAwards,
  prizeTable,
  prizeTableProblems,
  standardBeachFormat,
  type PrizeMode,
  type PrizePlace,
  type ScoreEvent,
} from "@duna/league-engine";
import type { ApiActor } from "../../context";
import { moneyVisibilityFor } from "../../money-visibility";
import { demoOrganization } from "@duna/core/demo";
import { demoId } from "@duna/core/demo/ids";
import type { LiveResultInput } from "../../contracts/live";
import { previewCorrectionOf, type CorrectionChoice } from "./corrections";
import { demoCard, demoEvents } from "./demo";
import { liveStreamsDemo } from "./demo-streams";
import { liveDemoClassicIds } from "./demo-classic";
import { liveDemoDayIds } from "./demo-day";
import {
  collectBlockers,
  describeConfirm,
  describeFinish,
  finalPlacings,
  placingsOf,
} from "./finish";
import {
  eventPhase,
  resolveDivision,
  resolveEvent,
  scorekeeperRef,
  teamRefOf,
} from "./model";
import { PRIZE_PAYOUT_SEAM } from "./prizes";
import { SCORING_HEARTBEAT_SECONDS } from "./scoring";
import { LIVE_POLICY, LiveError, type LiveEvent } from "./types";

const VERSION = "demo.2";
const DEMO_CORRECTION = demoId("live", 3001);

/** A point log that folds to the demo match's score. */
function demoLog(matchId: string): ScoreEvent[] {
  const { match } = demoCard(matchId);
  const at = match.startedAt ?? new Date(0).toISOString();
  const events: ScoreEvent[] = [
    {
      id: `${matchId.slice(0, 24)}000000000000`,
      type: "match-started",
      initialServer: "A",
      occurredAt: at,
    },
  ];
  let n = 0;
  const next = () => {
    n += 1;
    return `${matchId.slice(0, 24)}${String(n).padStart(12, "0")}`;
  };
  for (const [a, b] of match.scoredSets ?? []) {
    // Alternate the points so the running score reads naturally.
    let left = a;
    let right = b;
    const order: ("A" | "B")[] = [];
    while (left > 0 || right > 0) {
      if (left >= right && left > 0) {
        order.push("A");
        left -= 1;
      } else {
        order.push("B");
        right -= 1;
      }
    }
    // The set's last point goes to its winner.
    const last = a > b ? "A" : "B";
    const index = order.lastIndexOf(last);
    if (index >= 0) order.push(...order.splice(index, 1));
    for (const winner of order)
      events.push({ id: next(), type: "rally-won", winner, occurredAt: at });
  }
  return events;
}

function demoScore(matchId: string) {
  const events = demoLog(matchId);
  return { events, score: foldScore(events, standardBeachFormat) };
}

function requirePlayable(matchId: string) {
  const found = demoCard(matchId);
  if (found.event.finishedAt) {
    throw new LiveError(
      "PRECONDITION_FAILED",
      "This event is finished, so scoring is closed.",
    );
  }
  if (found.match.status !== "live" && found.match.status !== "scheduled") {
    throw new LiveError(
      "CONFLICT",
      "This match cannot be scored now: the event must be live, and the match needs both teams and no result yet.",
    );
  }
  return found;
}

/**
 * Members-only entry in the demo: on the demo day the Men's Open is for
 * members; everything else is open. The membership names are illustrative.
 */
const DEMO_MEMBERSHIPS = [
  { id: demoId("live", 3101), name: "Club membership" },
  { id: demoId("live", 3102), name: "Founders" },
];
const DEMO_CLUB = {
  name: demoOrganization.name,
  joinPath: `/clubs/${demoOrganization.slug}`,
};
const demoMembersOnly = (divisionId: string) =>
  divisionId === liveDemoDayIds.men;

function demoEntryRules(event: LiveEvent) {
  const open = {
    access: "everyone" as const,
    narrowed: false,
    memberships: [] as string[],
    teamRule: "every_player" as const,
  };
  return {
    club: DEMO_CLUB,
    event: open,
    divisions: event.divisions.map((division) => ({
      divisionId: division.id,
      name: division.name,
      ...(demoMembersOnly(division.id)
        ? {
            access: "members_only" as const,
            narrowed: false,
            memberships: DEMO_MEMBERSHIPS.map((tier) => tier.name),
            teamRule: "every_player" as const,
            inherited: false,
          }
        : { ...open, inherited: true }),
    })),
  };
}

// --- Prize money in the demo -------------------------------------------------
// Illustrative amounts. On the demo day the Men's Open pays out 60% of its
// entry fees; the finished Classic paid fixed amounts.

const DEMO_ENTRY_FEE_MINOR = 12_000;

interface DemoPrize {
  readonly divisionId: string;
  readonly mode: PrizeMode;
  readonly poolShareBps?: number;
  readonly places: readonly PrizePlace[];
  readonly entries: number;
}

const DEMO_PRIZES: readonly DemoPrize[] = [
  {
    divisionId: liveDemoDayIds.men,
    mode: "percent_of_fees",
    poolShareBps: 6_000,
    places: [
      { from: 1, to: 1, shareBps: 5_000 },
      { from: 2, to: 2, shareBps: 3_000 },
      { from: 3, to: 4, shareBps: 2_000 },
    ],
    entries: 4,
  },
  {
    divisionId: liveDemoClassicIds.division,
    mode: "fixed",
    places: [
      { from: 1, to: 1, amountMinor: 50_000 },
      { from: 2, to: 2, amountMinor: 25_000 },
      { from: 3, to: 4, amountMinor: 10_000 },
    ],
    entries: 4,
  },
];

function demoPrizeOf(
  event: LiveEvent,
  division: LiveEvent["divisions"][number],
) {
  const prize = DEMO_PRIZES.find((entry) => entry.divisionId === division.id);
  if (!prize) return undefined;
  const collectedMinor = prize.entries * DEMO_ENTRY_FEE_MINOR;
  const poolMinor =
    prize.mode === "fixed"
      ? fixedPrizePoolMinor(prize.places)
      : percentPrizePoolMinor(collectedMinor, prize.poolShareBps ?? 0);
  const rows = prizeTable({
    mode: prize.mode,
    places: prize.places,
    poolMinor,
  });
  return {
    prize,
    rows,
    collectedMinor,
    shape: {
      divisionId: division.id,
      name: division.name,
      mode: prize.mode,
      currency: "USD",
      poolMinor,
      ...(prize.mode === "percent_of_fees"
        ? {
            poolShareBps: prize.poolShareBps ?? 0,
            // The demo events are under way or over: registration is closed.
            basis: "fixed" as const,
            entries: prize.entries,
            fixedAt: event.session.startsAt,
          }
        : {}),
      table: rows.map((row, index) => ({
        from: row.from,
        to: row.to,
        amountMinor: row.perTeamMinor,
        ...(prize.mode === "percent_of_fees"
          ? { shareBps: prize.places[index]?.shareBps ?? 0 }
          : {}),
      })),
    },
  };
}

function demoPrizes(event: LiveEvent) {
  const divisions = event.divisions.flatMap((division) => {
    const prize = demoPrizeOf(event, division);
    return prize ? [prize.shape] : [];
  });
  return {
    divisions,
    ...(divisions.length
      ? {
          total: {
            poolMinor: divisions.reduce(
              (sum, entry) => sum + entry.poolMinor,
              0,
            ),
            currency: "USD",
            projected: false,
          },
        }
      : {}),
  };
}

function demoResults(event: LiveEvent, audience: "public" | "staff") {
  return placingsOf({ event, resolved: resolveEvent(event) }, audience);
}

function demoEvent(where: { sessionId?: string; slug?: string }): LiveEvent {
  const event = demoEvents().find(
    (candidate) =>
      candidate.session.id === where.sessionId ||
      candidate.session.slug === where.slug,
  );
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  return event;
}

export const liveEventDemo = {
  finishPreview(input: { sessionId: string }) {
    return describeFinish(collectBlockers(demoEvent(input), []));
  },
  finish(input: { sessionId: string; leaveUndecided: boolean }, now: Date) {
    const preview = liveEventDemo.finishPreview(input);
    if (preview.phase === "finished" || preview.phase === "confirmed") {
      return {
        phase: preview.phase,
        finishedAt: demoEvent(input).finishedAt ?? now.toISOString(),
        leftUndecided: preview.undecided.length,
        scorekeepersEnded: 0,
      };
    }
    if (preview.inPlay.length > 0) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        `${preview.inPlay.length} matches are still in play. End or stop them before finishing the event.`,
      );
    }
    if (preview.undecided.length > 0 && !input.leaveUndecided) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        `${preview.undecided.length} matches have not been played. Finish them, or confirm that they are left unplayed.`,
      );
    }
    return {
      phase: "finished" as const,
      finishedAt: now.toISOString(),
      leftUndecided: preview.undecided.length,
      scorekeepersEnded: 0,
    };
  },
  confirmPreview(input: { sessionId: string }) {
    return describeConfirm(collectBlockers(demoEvent(input), []));
  },
  confirm(input: { sessionId: string }, now: Date) {
    const event = demoEvent(input);
    const preview = liveEventDemo.confirmPreview(input);
    if (preview.phase !== "finished" && preview.phase !== "confirmed") {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "Mark the event finished before confirming its results.",
      );
    }
    return {
      phase: "confirmed" as const,
      version: Math.max(1, event.resultsVersion),
      confirmedAt: event.resultsConfirmedAt ?? now.toISOString(),
      teamsPlaced: preview.divisions.reduce(
        (sum, division) => sum + division.placings.length,
        0,
      ),
      prizeAwards: 0,
      prizeAwardsToReview: 0,
      // The demo club never sends.
      notices: { sent: 0, notConfigured: 0, skipped: 0 },
    };
  },
  reopen(input: { sessionId: string; resumePlay: boolean }) {
    const event = demoEvent(input);
    return {
      phase: input.resumePlay ? ("live" as const) : ("finished" as const),
      version: event.resultsVersion,
    };
  },
  unpublish(input: { sessionId: string }) {
    demoEvent(input);
    throw new LiveError(
      "PRECONDITION_FAILED",
      "Only an event that is published and has not started can be unpublished.",
    );
  },
  finalResults(input: { slug: string; version?: string }) {
    const event = demoEvent(input);
    const phase = eventPhase(event);
    const version = `${event.resultsVersion}.${phase}`;
    if (input.version === version) return { changed: false as const, version };
    return {
      changed: true as const,
      version,
      phase,
      resultsVersion: event.resultsVersion,
      ...(event.resultsConfirmedAt
        ? { confirmedAt: event.resultsConfirmedAt }
        : {}),
      divisions:
        phase === "confirmed"
          ? demoResults(event, "public").map((division) => ({
              id: division.id,
              name: division.name,
              placings: division.placings,
            }))
          : [],
    };
  },
  publicPrizes(input: { slug: string }) {
    return demoPrizes(demoEvent(input));
  },
  operatorPrizes(input: { sessionId: string; actor: ApiActor }) {
    const event = demoEvent(input);
    const money = moneyVisibilityFor(input.actor).amounts;
    const prizes = demoPrizes(event);
    const confirmed = eventPhase(event) === "confirmed";
    const awards = confirmed
      ? event.divisions.flatMap((division) => {
          const prize = demoPrizeOf(event, division);
          if (!prize) return [];
          const rd = resolveDivision(division);
          const placings = finalPlacings(rd);
          return prizeAwards({ table: prize.rows, placings }).map(
            (award, index) => {
              const team = rd.teams.get(award.teamId)!;
              const members = [...team.memberIds].sort();
              const shares = allocateLargestRemainder(
                award.amountMinor,
                members.map(() => 1),
              );
              return {
                id: demoId("live", 3200 + team.seed),
                divisionId: division.id,
                resultsVersion: event.resultsVersion,
                team: teamRefOf(event, team, "staff"),
                place: award.place,
                amountMinor: award.amountMinor,
                currency: "USD",
                split: members.map((personId, member) => ({
                  personId,
                  name: event.people[personId]?.displayName ?? "Player",
                  amountMinor: shares[member] ?? 0,
                })),
                splitEdited: false,
                // The winners were paid at the event; the rest are owed.
                status:
                  index === 0 ? ("marked_paid" as const) : ("owed" as const),
                ...(index === 0
                  ? {
                      markedPaid: {
                        at: event.resultsConfirmedAt!,
                        by: "Dana Okafor",
                        how: "Cash at the event",
                      },
                    }
                  : {}),
                paidBeforeCorrection: false,
              };
            },
          );
        })
      : [];
    return {
      divisions: event.divisions.map((division) => {
        const prize = demoPrizeOf(event, division);
        const refusal = division.junior
          ? "Prize money is for adult divisions only: a junior is entered in this division."
          : undefined;
        return {
          ...(prize?.shape ?? {
            divisionId: division.id,
            name: division.name,
            mode: "none" as const,
            currency: "USD",
            poolMinor: 0,
            table: [],
          }),
          allowed: !refusal,
          ...(refusal ? { refusal } : {}),
          ...(money && prize?.prize.mode === "percent_of_fees"
            ? {
                fees: {
                  entries: prize.prize.entries,
                  collectedMinor: prize.collectedMinor,
                  refundedMinor: 0,
                  basisMinor: prize.collectedMinor,
                },
              }
            : {}),
        };
      }),
      ...(prizes.total ? { total: prizes.total } : {}),
      resultsVersion: event.resultsVersion,
      resultsConfirmed: confirmed,
      ...(money ? { awards } : {}),
      payout: PRIZE_PAYOUT_SEAM,
    };
  },
  setPrizes(input: {
    divisionId: string;
    prize:
      | { mode: "none" }
      | { mode: "fixed"; places: readonly PrizePlace[] }
      | {
          mode: "percent_of_fees";
          poolShareBps: number;
          places: readonly PrizePlace[];
        };
  }) {
    const event = demoEvents().find((candidate) =>
      candidate.divisions.some((division) => division.id === input.divisionId),
    );
    const division = event?.divisions.find(
      (candidate) => candidate.id === input.divisionId,
    );
    if (!event || !division)
      throw new LiveError("NOT_FOUND", "This division was not found.");
    if (input.prize.mode !== "none" && division.junior) {
      throw new LiveError(
        "FORBIDDEN",
        "Prize money is for adult divisions only: a junior is entered in this division.",
      );
    }
    if (input.prize.mode === "none") {
      return {
        divisionId: division.id,
        name: division.name,
        mode: "none" as const,
        currency: "USD",
        poolMinor: 0,
        table: [],
      };
    }
    const problems = prizeTableProblems({
      mode: input.prize.mode,
      places: input.prize.places,
      ...(input.prize.mode === "percent_of_fees"
        ? { poolShareBps: input.prize.poolShareBps }
        : {}),
    });
    if (problems.length > 0)
      throw new LiveError("BAD_REQUEST", problems.join(" "));
    const collected = division.teams.length * DEMO_ENTRY_FEE_MINOR;
    const poolMinor =
      input.prize.mode === "fixed"
        ? fixedPrizePoolMinor(input.prize.places)
        : percentPrizePoolMinor(collected, input.prize.poolShareBps);
    const places = input.prize.places;
    return {
      divisionId: division.id,
      name: division.name,
      mode: input.prize.mode,
      currency: "USD",
      poolMinor,
      ...(input.prize.mode === "percent_of_fees"
        ? {
            poolShareBps: input.prize.poolShareBps,
            basis: "fixed" as const,
            entries: division.teams.length,
          }
        : {}),
      table: prizeTable({ mode: input.prize.mode, places, poolMinor }).map(
        (row, index) => ({
          from: row.from,
          to: row.to,
          amountMinor: row.perTeamMinor,
          ...(input.prize.mode === "percent_of_fees"
            ? { shareBps: places[index]?.shareBps ?? 0 }
            : {}),
        }),
      ),
    };
  },
  publicEntryAccess(input: { slug: string }) {
    return demoEntryRules(demoEvent(input));
  },
  myEntryAccess(input: { sessionId: string; divisionId?: string }) {
    demoEvent(input);
    const membersOnly = input.divisionId
      ? demoMembersOnly(input.divisionId)
      : false;
    return {
      access: membersOnly ? ("members_only" as const) : ("everyone" as const),
      // The demo player is not a member of the demo club.
      allowed: !membersOnly,
      teamRule: "every_player" as const,
      ...(membersOnly
        ? {
            message: `This division is for members of ${DEMO_CLUB.name}: every player needs a membership. Any ${DEMO_CLUB.name} membership qualifies (${DEMO_MEMBERSHIPS.map((tier) => tier.name).join(", ")}). Join on the club's page.`,
            memberships: DEMO_MEMBERSHIPS.map((tier) => tier.name),
            joinPath: DEMO_CLUB.joinPath,
          }
        : {}),
    };
  },
  operatorEntryAccess(input: { sessionId: string }) {
    const rules = demoEntryRules(demoEvent(input));
    return {
      club: rules.club,
      event: { ...rules.event, tierIds: [] },
      divisions: rules.divisions.map((division) => ({
        ...division,
        tierIds: [],
      })),
      memberships: DEMO_MEMBERSHIPS,
      exceptions: [],
    };
  },
  correctionPreview(input: {
    matchId: string;
    result: LiveResultInput;
    choices: readonly CorrectionChoice[];
    now: Date;
  }) {
    const { event } = demoCard(input.matchId);
    return previewCorrectionOf(
      event,
      input.matchId,
      input.result,
      input.choices,
      input.now,
    );
  },
  correct(input: {
    matchId: string;
    result: LiveResultInput;
    choices: readonly CorrectionChoice[];
    now: Date;
  }) {
    const preview = liveEventDemo.correctionPreview(input);
    if (preview.needsChoice.length > 0) {
      throw new LiveError(
        "CONFLICT",
        `${preview.needsChoice[0]!.match.label} has been played with teams this correction changes. Choose for each such match: replay it with the right teams, or let it stand.`,
      );
    }
    return {
      correctionId: DEMO_CORRECTION,
      match: preview.match,
      revision: (demoCard(input.matchId).match.official?.revision ?? 0) + 1,
      downstream: preview.downstream,
      replays: [],
      ratingRecomputed: false,
      predictionsResettled: 0,
      // The demo club never sends.
      notices: { sent: 0, notConfigured: 0, skipped: 0 },
    };
  },
  corrections(input: { sessionId: string }) {
    const event = demoEvents().find(
      (candidate) => candidate.session.id === input.sessionId,
    );
    if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
    const corrected = event.divisions
      .flatMap((division) => division.matches)
      .filter((match) => match.correctedAt && match.official);
    return {
      corrections: corrected.map((match) => ({
        id: DEMO_CORRECTION,
        matchId: match.id,
        match: demoCard(match.id).card,
        // Illustrative: the winner was entered the wrong way round.
        before: {
          sets: match.official!.sets.map(
            ([a, b]) => [b, a] as [number, number],
          ),
          winnerTeamId:
            match.official!.winnerTeamId === match.teamAId
              ? match.teamBId!
              : match.teamAId!,
        },
        after: {
          sets: match.official!.sets.map(
            ([a, b]) => [a, b] as [number, number],
          ),
          winnerTeamId: match.official!.winnerTeamId,
        },
        reason: "The score sheet had the teams the wrong way round",
        choices: [],
        teamsAffected: 2,
        ratingRecomputed: false,
        predictionsResettled: 0,
        correctedBy: "Dana Okafor",
        at: match.correctedAt!,
      })),
    };
  },
  scoreAccess(input: { sessionId: string }) {
    return { scoreAccess: demoEvent(input).scoreAccess };
  },
  scoringState(input: { matchId: string; version?: string }) {
    if (input.version === VERSION)
      return { changed: false as const, version: VERSION };
    const found = demoCard(input.matchId, "player");
    const { events, score } = demoScore(input.matchId);
    const keeper = found.match.scorekeeper;
    const playable = found.match.status === "live" && !found.event.finishedAt;
    const refusal = found.event.finishedAt
      ? ("event_finished" as const)
      : !playable
        ? ("match_not_playable" as const)
        : keeper
          ? ("taken" as const)
          : undefined;
    return {
      changed: true as const,
      version: VERSION,
      match: found.card,
      format: standardBeachFormat,
      events,
      score,
      nextSequence: events.length + 1,
      nextMonotonicCounter: events.length + 1,
      scoreAccess: found.event.scoreAccess,
      lockedToStaff: found.match.scoringLockedToStaff === true,
      you: { capacity: "member" as const, scorekeeper: false },
      claim: {
        allowed: !refusal,
        ...(refusal ? { refusal } : {}),
        ...(keeper
          ? { heldBy: scorekeeperRef(found.event, keeper, "player") }
          : {}),
      },
      staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
      heartbeatSeconds: SCORING_HEARTBEAT_SECONDS,
    };
  },
  claim(
    input: { matchId: string; surface: "player" | "pro" | "hq" | "web" },
    takeover = false,
  ) {
    const found = requirePlayable(input.matchId);
    return {
      matchId: input.matchId,
      version: VERSION,
      scorekeeper: true as const,
      capacity: takeover ? ("staff" as const) : ("member" as const),
      surface: input.surface,
      started: found.match.status === "scheduled",
      replaced: takeover && Boolean(found.match.scorekeeper),
      staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
      heartbeatSeconds: SCORING_HEARTBEAT_SECONDS,
    };
  },
  heartbeat() {
    return {
      scorekeeper: true,
      staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
    };
  },
  write(matchId: string) {
    requirePlayable(matchId);
    const { events, score } = demoScore(matchId);
    return {
      accepted: 1,
      version: VERSION,
      score,
      nextSequence: events.length + 2,
      nextMonotonicCounter: events.length + 2,
      ended: false,
      matchStatus: "live",
    };
  },
  endMatchPreview(matchId: string) {
    requirePlayable(matchId);
    return {
      endsMatch: false,
      score: demoScore(matchId).score,
      standsAtOnce: false,
    };
  },
  override(input: {
    matchId: string;
    target: { kind: "current-set" } | { kind: "result" };
  }) {
    const found = demoCard(input.matchId);
    if (input.target.kind === "result") {
      return {
        kind: "result" as const,
        match: found.card,
        revision: (found.match.official?.revision ?? 0) + 1,
        downstream: [],
        autoAssigned: [],
      };
    }
    return {
      kind: "current-set" as const,
      ...liveEventDemo.write(input.matchId),
    };
  },
  async matchScoring(input: { matchId: string; version?: string }) {
    if (input.version === VERSION)
      return { changed: false as const, version: VERSION };
    const found = demoCard(input.matchId, "public");
    const streams = await liveStreamsDemo.matchStreams(input.matchId);
    const { events, score } = demoScore(input.matchId);
    return {
      changed: true as const,
      version: VERSION,
      match: found.card,
      score,
      points: events
        .flatMap((event) =>
          event.type === "rally-won"
            ? [{ winner: event.winner, at: event.occurredAt }]
            : [],
        )
        .slice(-40),
      streams,
    };
  },
};
