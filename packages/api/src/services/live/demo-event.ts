/**
 * Duna Live in demo mode, second package (LIVE-API-2): every new procedure
 * answers from the demo events through the same pure model. A change
 * returns what it would have done and saves nothing.
 */
import {
  foldScore,
  standardBeachFormat,
  type ScoreEvent,
} from "@duna/league-engine";
import { demoOrganization } from "@duna/core/demo";
import { demoId } from "@duna/core/demo/ids";
import type { LiveResultInput } from "../../contracts/live";
import { previewCorrectionOf, type CorrectionChoice } from "./corrections";
import { demoCard, demoEvents } from "./demo";
import { liveDemoDayIds } from "./demo-day";
import { scorekeeperRef } from "./model";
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
  if (found.match.status !== "live" && found.match.status !== "scheduled") {
    throw new LiveError(
      "CONFLICT",
      "This match cannot be scored now: it needs both teams and must not be decided yet.",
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
  matchScoring(input: { matchId: string; version?: string }) {
    if (input.version === VERSION)
      return { changed: false as const, version: VERSION };
    const found = demoCard(input.matchId, "public");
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
    };
  },
};
