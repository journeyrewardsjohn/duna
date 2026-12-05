/**
 * Duna Live: where the rest of the API tells Live that something happened.
 *
 * - `settleAfterResult`: after any decided result: auto-assign (only when
 *   the event allows it), the "result and next match" notice, "you're up
 *   soon", then delivery.
 * - `onMatchScoreSubmitted` (match scoring): an official scorer finished a
 *   bracket match. The score becomes the result that stands and the bracket
 *   advances. A score reported by the players themselves waits for the other
 *   team to confirm it.
 * - `onMatchVerified` (match scoring): both teams confirmed.
 * - `onTournamentPublished` (event operations): the event went live.
 *
 * A hook never throws: scoring and publishing must not fail because a
 * bracket write or a notice did. Failures are reported.
 */
import {
  divisions,
  eventTypes,
  getDatabase,
  liveScorekeepers,
  matches,
  programs,
  sessions,
  teamMembers,
  venues,
} from "@duna/db";
import { report } from "@duna/observability";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { advanceDivision, recordScorerResult } from "./advance";
import { applyCourtProposals, type ScheduleChange } from "./courts";
import { loadLiveEvent } from "./load";
import {
  deliverQuietly,
  queueMatchNotice,
  queueUpSoon,
  sendEventLiveNotices,
  type NoticeSummary,
} from "./notify";
import { latestBracket, type LiveWriteContext } from "./store";
import { LIVE_POLICY } from "./types";

/** Queue the notices of court and time changes (not for a first court). */
export async function queueScheduleNotices(
  context: LiveWriteContext,
  sessionId: string,
  changes: readonly ScheduleChange[],
): Promise<void> {
  for (const change of changes) {
    for (const entry of change.changeIds) {
      await queueMatchNotice({
        organizationId: context.organizationId,
        sessionId,
        matchId: change.matchId,
        trigger: entry.kind === "court" ? "court-changed" : "time-changed",
        dedupeKey: `${entry.kind}-changed:${entry.id}`,
        followers: true,
        now: context.now,
      });
    }
  }
}

export async function settleAfterResult(
  context: LiveWriteContext,
  input: {
    readonly sessionId: string;
    readonly matchId: string;
    readonly winnerTeamId: string;
  },
): Promise<{
  autoAssigned: { matchId: string; courtId: string }[];
  notices: NoticeSummary;
}> {
  let autoAssigned: { matchId: string; courtId: string }[] = [];
  try {
    const applied = await applyCourtProposals({
      ...context,
      actorPersonId: undefined,
      sessionId: input.sessionId,
      source: "auto-assign",
    });
    autoAssigned = applied.changes.flatMap((change) =>
      change.courtId
        ? [{ matchId: change.matchId, courtId: change.courtId }]
        : [],
    );
    await queueScheduleNotices(context, input.sessionId, applied.changes);
    await queueMatchNotice({
      organizationId: context.organizationId,
      sessionId: input.sessionId,
      matchId: input.matchId,
      trigger: "result-next",
      dedupeKey: `result-next:${input.matchId}:${input.winnerTeamId}`,
      followers: true,
      now: context.now,
    });
    await queueUpSoon({
      organizationId: context.organizationId,
      sessionId: input.sessionId,
      now: context.now,
    });
  } catch (error) {
    report(error, {
      event: "live.hook.failed",
      tags: { operation: "settleAfterResult" },
    });
  }
  const notices = await deliverQuietly(input.sessionId, context.now);
  return { autoAssigned, notices };
}

async function bracketMatch(matchId: string) {
  const [row] = await getDatabase()
    .select({
      match: matches,
      sessionId: sessions.id,
      organizationId: sql<
        string | null
      >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
    })
    .from(matches)
    .innerJoin(divisions, eq(matches.divisionId, divisions.id))
    .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(matches.id, matchId))
    .limit(1);
  if (!row?.match.bracketId || !row.match.divisionId || !row.organizationId)
    return undefined;
  const bracket = await latestBracket(getDatabase(), row.match.divisionId);
  // Only the latest draw advances.
  if (!bracket || bracket.id !== row.match.bracketId) return undefined;
  return {
    match: row.match,
    sessionId: row.sessionId,
    divisionId: row.match.divisionId,
    organizationId: row.organizationId,
  };
}

export async function onMatchScoreSubmitted(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly requestId: string;
  readonly now: Date;
  /** Club staff set the score themselves (`overrideScore`). */
  readonly official?: boolean;
}): Promise<void> {
  try {
    const found = await bracketMatch(input.matchId);
    if (!found) return;
    const { match } = found;
    if (
      match.status !== "pending-verification" ||
      !match.winnerTeamId ||
      !match.teamAId ||
      !match.teamBId
    )
      return;
    const players = await getDatabase()
      .select({ personId: teamMembers.personId })
      .from(teamMembers)
      .where(inArray(teamMembers.teamId, [match.teamAId, match.teamBId]));
    const playing = players.some(
      (player) => player.personId === input.actor.personId,
    );
    // LIVE-API-2: the scorekeeper's capacity decides. A final score from
    // club staff or the officiating team stands at once; one from a player
    // in the match or another member waits for the other team or the desk.
    const [keeper] = await getDatabase()
      .select({ capacity: liveScorekeepers.capacity })
      .from(liveScorekeepers)
      .where(
        and(
          eq(liveScorekeepers.matchId, match.id),
          eq(liveScorekeepers.personId, input.actor.personId),
          isNull(liveScorekeepers.endedAt),
        ),
      )
      .limit(1);
    const official =
      input.official === true ||
      (keeper
        ? (LIVE_POLICY.officialCapacities as readonly string[]).includes(
            keeper.capacity,
          )
        : !playing &&
          (match.assignedScorekeeperPersonId === input.actor.personId ||
            (input.actor.organizationId === found.organizationId &&
              (input.actor.scopes.includes("*") ||
                input.actor.scopes.includes("matches:score")))));
    if (!official) return;
    const event = await loadLiveEvent(
      { sessionId: found.sessionId },
      "operator",
    );
    const sets =
      event?.divisions
        .flatMap((division) => division.matches)
        .find((candidate) => candidate.id === match.id)?.scoredSets ?? [];
    const context: LiveWriteContext = {
      organizationId: found.organizationId,
      actorPersonId: input.actor.personId,
      requestId: input.requestId,
      now: input.now,
    };
    const stored = await recordScorerResult({
      ...context,
      sessionId: found.sessionId,
      divisionId: found.divisionId,
      matchId: match.id,
      winnerTeamId: match.winnerTeamId,
      sets,
    });
    if (!stored) return;
    await advanceDivision({
      ...context,
      sessionId: found.sessionId,
      divisionId: found.divisionId,
      reason: "An official scorer's final score decided who plays next.",
    });
    await settleAfterResult(context, {
      sessionId: found.sessionId,
      matchId: match.id,
      winnerTeamId: match.winnerTeamId,
    });
  } catch (error) {
    report(error, {
      event: "live.hook.failed",
      tags: { operation: "onMatchScoreSubmitted" },
    });
  }
}

export async function onMatchVerified(input: {
  readonly matchId: string;
  readonly requestId: string;
  readonly now: Date;
  /** Why the result stands; by default both teams confirmed it. */
  readonly reason?: string;
}): Promise<void> {
  try {
    const found = await bracketMatch(input.matchId);
    if (
      !found ||
      found.match.status !== "verified" ||
      !found.match.winnerTeamId
    )
      return;
    const context: LiveWriteContext = {
      organizationId: found.organizationId,
      requestId: input.requestId,
      now: input.now,
    };
    await advanceDivision({
      ...context,
      sessionId: found.sessionId,
      divisionId: found.divisionId,
      reason:
        input.reason ??
        "Both teams confirmed the result, which decided who plays next.",
    });
    await settleAfterResult(context, {
      sessionId: found.sessionId,
      matchId: found.match.id,
      winnerTeamId: found.match.winnerTeamId,
    });
  } catch (error) {
    report(error, {
      event: "live.hook.failed",
      tags: { operation: "onMatchVerified" },
    });
  }
}

export async function onTournamentPublished(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly personIds: readonly string[];
  readonly actorPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<NoticeSummary | undefined> {
  try {
    // Every division is resolved once as it goes live: a seed's bye is
    // carried into the next round, and a pool draw gets its bracket.
    const divisionRows = await getDatabase()
      .select({ id: divisions.id })
      .from(divisions)
      .where(eq(divisions.sessionId, input.sessionId));
    for (const division of divisionRows) {
      await advanceDivision({
        organizationId: input.organizationId,
        ...(input.actorPersonId ? { actorPersonId: input.actorPersonId } : {}),
        requestId: input.requestId,
        now: input.now,
        sessionId: input.sessionId,
        divisionId: division.id,
        reason: "The event went live: its draw was resolved.",
      });
    }
  } catch (error) {
    report(error, {
      event: "live.hook.failed",
      tags: { operation: "onTournamentPublished.resolve" },
    });
  }
  try {
    return await sendEventLiveNotices({
      organizationId: input.organizationId,
      sessionId: input.sessionId,
      personIds: input.personIds,
      queuedAt: input.now,
      now: input.now,
    });
  } catch (error) {
    report(error, {
      event: "live.hook.failed",
      tags: { operation: "onTournamentPublished" },
    });
    return undefined;
  }
}
