/**
 * Duna Live: what happens when a result is in.
 *
 * - `advanceDivision` resolves the division with the pure engine and writes
 *   the teams of every match whose sources are now decided, in one
 *   transaction. Run again, it writes nothing.
 * - `previewMatchResult` / `recordMatchResult`: a director enters or corrects
 *   a result, sees what changes after it, and confirms that exact review. A
 *   correction that would change a match already started or finished is
 *   refused with the match named.
 * - `delayMatch`: a director moves a match (and, if asked, the matches after
 *   it on that court) later.
 *
 * Only the latest draw of a division advances; a match of an earlier draw is
 * refused. Scoring events are never written here.
 */
import {
  brackets,
  getTransactionalDatabase,
  liveMatchResults,
  liveScheduleChanges,
  matches,
} from "@duna/db";
import { applyAssignments } from "@duna/league-engine";
import { and, eq, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { LiveMatchCard, LiveResultInput } from "../../contracts/live";
import { loadLiveEvent } from "./load";
import {
  cardContext,
  competitionInput,
  matchCard,
  matchLabel,
  resolveDivision,
  standingResult,
  type LiveAudience,
  type ResolvedDivision,
} from "./model";
import { matchRowFormat, playoffMatchesFor } from "./playoff";
import { endScorekeeper } from "./scorekeeper";
import {
  audit,
  bumpRevision,
  latestBracket,
  ownedDivision,
  ownedMatch,
  reader,
  type LiveTx,
  type LiveWriteContext,
} from "./store";
import {
  LIVE_POLICY,
  LiveError,
  type LiveDivision,
  type LiveEvent,
  type LiveMatch,
} from "./types";

export interface DownstreamWrite {
  readonly matchId: string;
  readonly before: { readonly teamAId?: string; readonly teamBId?: string };
  readonly after: { readonly teamAId?: string; readonly teamBId?: string };
}

export interface AdvanceResult {
  readonly written: readonly DownstreamWrite[];
  readonly playoffAdded: number;
  readonly blocked: readonly {
    readonly matchId: string;
    readonly reason: "started" | "decided";
  }[];
}

export function downstreamOf(rd: ResolvedDivision): {
  writes: DownstreamWrite[];
  blocked: { matchId: string; reason: "started" | "decided" }[];
} {
  const idOf = (logicalId: string) => rd.byLogical.get(logicalId)!;
  return {
    writes: rd.resolved.assignments.map((assignment) => {
      const match = idOf(assignment.matchId);
      return {
        matchId: match.id,
        before: {
          ...(match.teamAId ? { teamAId: match.teamAId } : {}),
          ...(match.teamBId ? { teamBId: match.teamBId } : {}),
        },
        after: {
          ...(assignment.teamAId ? { teamAId: assignment.teamAId } : {}),
          ...(assignment.teamBId ? { teamBId: assignment.teamBId } : {}),
        },
      };
    }),
    blocked: rd.resolved.conflicts.map((conflict) => ({
      matchId: idOf(conflict.matchId).id,
      reason: conflict.reason,
    })),
  };
}

/** Adds the bracket after pool play to a draw that was made without one. */
async function ensurePlayoff(
  transaction: LiveTx,
  context: LiveWriteContext,
  division: LiveDivision,
  settings: Record<string, unknown>,
  venueId: string | undefined,
): Promise<number> {
  if (division.format !== "pool-play") return 0;
  if (division.matches.some((match) => match.bracket !== "pool")) return 0;
  const poolKeys = Object.keys(division.pools);
  const playoff = playoffMatchesFor({
    bracketId: division.bracketId,
    poolKeys,
    settings,
  });
  if (playoff.length === 0) return 0;
  const [bracket] = await transaction
    .select({ structure: brackets.structure })
    .from(brackets)
    .where(eq(brackets.id, division.bracketId))
    .limit(1);
  if (!bracket) return 0;
  const structure = bracket.structure as Record<string, unknown>;
  await transaction
    .update(brackets)
    .set({
      structure: {
        ...structure,
        matches: [
          ...(Array.isArray(structure.matches) ? structure.matches : []),
          ...playoff,
        ],
        playoff: {
          addedAt: context.now.toISOString(),
          matchCount: playoff.length,
        },
      },
    })
    .where(eq(brackets.id, division.bracketId));
  await transaction.insert(matches).values(
    playoff.map((match) => ({
      id: crypto.randomUUID(),
      divisionId: division.id,
      bracketId: division.bracketId,
      venueId,
      createdByPersonId: context.actorPersonId,
      status: "scheduled" as const,
      format: matchRowFormat(match),
      createdAt: context.now,
      updatedAt: context.now,
    })),
  );
  await audit(transaction, context, {
    action: "tournament.playoff_added",
    entityType: "bracket",
    entityId: division.bracketId,
    after: { matches: playoff.map((match) => match.id) },
    reason:
      "Pool play ends in a bracket: its matches were added so the teams that advance have somewhere to go.",
  });
  return playoff.length;
}

/** Writes what the engine resolved. The caller holds the transaction. */
export async function writeResolution(
  transaction: LiveTx,
  context: LiveWriteContext,
  sessionId: string,
  rd: ResolvedDivision,
  reason: string,
): Promise<Pick<AdvanceResult, "written" | "blocked">> {
  const { writes, blocked } = downstreamOf(rd);
  const applied: DownstreamWrite[] = [];
  for (const write of writes) {
    const updated = await transaction
      .update(matches)
      .set({
        teamAId: write.after.teamAId ?? null,
        teamBId: write.after.teamBId ?? null,
        updatedAt: context.now,
      })
      // Never under a match that started in the meantime.
      .where(
        and(eq(matches.id, write.matchId), eq(matches.status, "scheduled")),
      )
      .returning({ id: matches.id });
    if (updated[0]) applied.push(write);
  }
  if (applied.length > 0) {
    await audit(transaction, context, {
      action: "tournament.bracket_advanced",
      entityType: "bracket",
      entityId: rd.division.bracketId,
      after: applied,
      reason,
    });
    await bumpRevision(transaction, sessionId, context.now);
  }
  return { written: applied, blocked };
}

export async function lockDivision(transaction: LiveTx, divisionId: string) {
  await transaction.execute(
    sql`select id from divisions where id = ${divisionId}::uuid for update`,
  );
}

/**
 * Resolve one division and write the result. Idempotent; safe to call after
 * every result and as a repair.
 */
export async function advanceDivision(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly divisionId: string;
    readonly reason: string;
  },
): Promise<AdvanceResult> {
  const owned = await ownedDivision(input.organizationId, input.divisionId);
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockDivision(transaction, input.divisionId);
    let event = await loadLiveEvent(
      { sessionId: input.sessionId },
      "operator",
      reader(transaction),
    );
    let division = event?.divisions.find((d) => d.id === input.divisionId);
    if (!event || !division)
      return { written: [], playoffAdded: 0, blocked: [] };
    const playoffAdded = await ensurePlayoff(
      transaction,
      input,
      division,
      owned.division.settings,
      owned.session.venueId ?? undefined,
    );
    if (playoffAdded > 0) {
      event = (await loadLiveEvent(
        { sessionId: input.sessionId },
        "operator",
        reader(transaction),
      ))!;
      division = event.divisions.find((d) => d.id === input.divisionId)!;
      await bumpRevision(transaction, input.sessionId, input.now);
    }
    const outcome = await writeResolution(
      transaction,
      input,
      input.sessionId,
      resolveDivision(division),
      input.reason,
    );
    return { ...outcome, playoffAdded };
  });
}

// --- A director's result ----------------------------------------------------

export interface NormalizedResult {
  readonly kind: "score" | "forfeit";
  readonly winnerTeamId: string;
  readonly forfeitTeamId?: string;
  readonly sets: readonly (readonly [number, number])[];
}

export function normalizeResult(
  match: LiveMatch,
  input: LiveResultInput,
): NormalizedResult {
  if (!match.teamAId || !match.teamBId) {
    throw new LiveError(
      "BAD_REQUEST",
      "This match does not have both teams yet, so it cannot have a result.",
    );
  }
  if (input.kind === "forfeit") {
    if (
      input.forfeitTeamId !== match.teamAId &&
      input.forfeitTeamId !== match.teamBId
    ) {
      throw new LiveError("BAD_REQUEST", "Choose one of the two teams.");
    }
    return {
      kind: "forfeit",
      forfeitTeamId: input.forfeitTeamId,
      winnerTeamId:
        input.forfeitTeamId === match.teamAId ? match.teamBId : match.teamAId,
      sets: [],
    };
  }
  let a = 0;
  let b = 0;
  for (const [left, right] of input.sets) {
    if (left === right) {
      throw new LiveError(
        "BAD_REQUEST",
        "A set cannot end level. Check the score.",
      );
    }
    if (left > right) a += 1;
    else b += 1;
  }
  if (a === b) {
    throw new LiveError(
      "BAD_REQUEST",
      "This score has no winner: each team won the same number of sets.",
    );
  }
  return {
    kind: "score",
    winnerTeamId: a > b ? match.teamAId : match.teamBId,
    sets: input.sets,
  };
}

interface Simulation {
  readonly event: LiveEvent;
  readonly before: ResolvedDivision;
  readonly after: ResolvedDivision;
  /** The event as it would be once everything is written. */
  readonly afterEvent: LiveEvent;
  readonly match: LiveMatch;
  readonly result: NormalizedResult;
  readonly writes: readonly DownstreamWrite[];
  readonly blocked: readonly {
    readonly matchId: string;
    readonly reason: "started" | "decided";
  }[];
  readonly previewHash: string;
}

function simulate(
  event: LiveEvent,
  matchId: string,
  input: LiveResultInput,
  now: Date,
): Simulation {
  const division = event.divisions.find((candidate) =>
    candidate.matches.some((match) => match.id === matchId),
  );
  const match = division?.matches.find((candidate) => candidate.id === matchId);
  if (!division || !match) {
    throw new LiveError(
      "CONFLICT",
      "This match belongs to an earlier draw. Open the current draw to record its result.",
    );
  }
  if (match.heat) {
    throw new LiveError(
      "BAD_REQUEST",
      "A heat is closed from its own score sheet, not with a match result.",
    );
  }
  if (match.status === "cancelled") {
    throw new LiveError("BAD_REQUEST", "A cancelled match has no result.");
  }
  const result = normalizeResult(match, input);
  const revision = (match.official?.revision ?? 0) + 1;
  const hypothetical: LiveDivision = {
    ...division,
    matches: division.matches.map((candidate) =>
      candidate.id === matchId
        ? {
            ...candidate,
            winnerTeamId: result.winnerTeamId,
            official: {
              revision,
              kind: result.kind,
              winnerTeamId: result.winnerTeamId,
              ...(result.forfeitTeamId
                ? { forfeitTeamId: result.forfeitTeamId }
                : {}),
              sets: result.sets,
              recordedAt: now.toISOString(),
            },
          }
        : candidate,
    ),
  };
  const before = resolveDivision(division);
  const after = resolveDivision(hypothetical);
  const { writes, blocked } = downstreamOf(after);
  const logicalOf = new Map(
    hypothetical.matches.map((candidate) => [candidate.logicalId, candidate]),
  );
  const applied = applyAssignments(
    competitionInput(hypothetical).matches,
    after.resolved.assignments,
  );
  const written: LiveDivision = {
    ...hypothetical,
    matches: applied.map((entry) => ({
      ...logicalOf.get(entry.id)!,
      teamAId: entry.teamAId,
      teamBId: entry.teamBId,
    })),
  };
  return {
    event,
    before,
    after,
    afterEvent: {
      ...event,
      divisions: event.divisions.map((candidate) =>
        candidate.id === division.id ? written : candidate,
      ),
    },
    match,
    result,
    writes,
    blocked,
    previewHash: stableHash({
      matchId,
      result,
      revision,
      writes,
      blocked,
    }),
  };
}

function describe(simulation: Simulation, audience: LiveAudience = "staff") {
  const staff = cardContext(simulation.afterEvent, audience);
  const afterDivision = simulation.afterEvent.divisions.find(
    (division) => division.id === simulation.after.division.id,
  )!;
  const rd = resolveDivision(afterDivision);
  const teams = rd.teams;
  const ref = (teamId: string | undefined) => {
    const team = teamId ? teams.get(teamId) : undefined;
    return team ? { id: team.id, name: team.name, seed: team.seed } : undefined;
  };
  const cardOf = (matchId: string): LiveMatchCard =>
    matchCard(
      staff,
      rd,
      afterDivision.matches.find((match) => match.id === matchId)!,
    );
  const pair = (side: DownstreamWrite["before"]) => ({
    ...(ref(side.teamAId) ? { teamA: ref(side.teamAId)! } : {}),
    ...(ref(side.teamBId) ? { teamB: ref(side.teamBId)! } : {}),
  });
  return {
    match: cardOf(simulation.match.id),
    winner: ref(simulation.result.winnerTeamId)!,
    downstream: simulation.writes.map((write) => ({
      match: cardOf(write.matchId),
      change:
        !write.after.teamAId && !write.after.teamBId
          ? ("teams-cleared" as const)
          : !write.before.teamAId && !write.before.teamBId
            ? ("teams-set" as const)
            : ("teams-changed" as const),
      before: pair(write.before),
      after: pair(write.after),
    })),
    blocked: simulation.blocked.map((entry) => ({
      match: cardOf(entry.matchId),
      reason: entry.reason,
    })),
  };
}

/** What recording this result would change, from a loaded event. Pure. */
export function previewResultOf(
  event: LiveEvent,
  matchId: string,
  result: LiveResultInput,
  now: Date,
  audience: LiveAudience = "staff",
) {
  const simulation = simulate(event, matchId, result, now);
  const current = standingResult(simulation.match);
  const described = describe(simulation, audience);
  return {
    ...described,
    ...(current
      ? {
          replaces: {
            sets: current.sets.map((set) => [set.a, set.b] as [number, number]),
            winnerTeamId: current.winnerTeamId,
            ...(current.forfeitBy ? { forfeit: true } : {}),
          },
        }
      : {}),
    ratingAlreadyApplied: simulation.match.ratingApplied === true,
    canConfirm: simulation.blocked.length === 0,
    previewHash: simulation.previewHash,
  };
}

/** What recording this result would change. Writes nothing. */
export async function previewMatchResult(input: {
  readonly organizationId: string;
  readonly matchId: string;
  readonly result: LiveResultInput;
  readonly now: Date;
}) {
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const event = await loadLiveEvent(
    { sessionId: owned.session.id },
    "operator",
  );
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  return previewResultOf(event, input.matchId, input.result, input.now);
}

export interface RecordedResult {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly matchId: string;
  readonly revision: number;
  readonly winnerTeamId: string;
  readonly match: LiveMatchCard;
  readonly downstream: ReturnType<typeof describe>["downstream"];
}

/**
 * Record or correct a result and advance the bracket, in one transaction.
 * `previewHash` must be the one the person reviewed: if anything changed
 * since, nothing is written and they review again.
 */
export async function recordMatchResult(
  input: LiveWriteContext & {
    readonly matchId: string;
    readonly result: LiveResultInput;
    readonly previewHash: string;
    readonly reason: string;
  },
): Promise<RecordedResult> {
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const sessionId = owned.session.id;
  const divisionId = owned.division.id;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockDivision(transaction, divisionId);
    const bracket = await latestBracket(reader(transaction), divisionId);
    if (!bracket || bracket.id !== owned.match.bracketId) {
      throw new LiveError(
        "CONFLICT",
        `This match belongs to an earlier draw. The current draw is version ${bracket?.version ?? 1}.`,
      );
    }
    let event = await loadLiveEvent(
      { sessionId },
      "operator",
      reader(transaction),
    );
    if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
    if (event.resultsConfirmedAt) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "This event's results are confirmed. Reopen the results before changing a match.",
      );
    }
    // A pool draw made before the bracket existed gets it with its first result.
    const drawn = event.divisions.find(
      (division) => division.id === divisionId,
    );
    if (
      drawn &&
      (await ensurePlayoff(
        transaction,
        input,
        drawn,
        owned.division.settings,
        owned.session.venueId ?? undefined,
      )) > 0
    ) {
      event = (await loadLiveEvent(
        { sessionId },
        "operator",
        reader(transaction),
      ))!;
    }
    const simulation = simulate(event, input.matchId, input.result, input.now);
    if (simulation.blocked.length > 0) {
      const first = simulation.blocked[0]!;
      const label = matchLabel(
        simulation.after,
        simulation.after.division.matches.find(
          (match) => match.id === first.matchId,
        )!,
      );
      throw new LiveError(
        "CONFLICT",
        first.reason === "started"
          ? `${label} has already started with the teams from the earlier result. Stop or finish that match before correcting this one.`
          : `${label} has already been played with the teams from the earlier result. Correct that match first.`,
      );
    }
    if (simulation.previewHash !== input.previewHash) {
      throw new LiveError(
        "CONFLICT",
        "The bracket changed since you reviewed this result. Review it again.",
      );
    }
    const { match, result } = simulation;
    const revision = (match.official?.revision ?? 0) + 1;
    await transaction.insert(liveMatchResults).values({
      organizationId: input.organizationId,
      matchId: match.id,
      revision,
      kind: result.kind,
      winnerTeamId: result.winnerTeamId,
      forfeitTeamId: result.forfeitTeamId,
      sets: result.sets,
      reason: input.reason,
      recordedByPersonId: input.actorPersonId,
      createdAt: input.now,
    });
    await transaction
      .update(matches)
      .set({
        status: result.kind === "forfeit" ? "forfeit" : "complete",
        winnerTeamId: result.winnerTeamId,
        verification: "desk",
        startedAt: owned.match.startedAt ?? input.now,
        completedAt: owned.match.completedAt ?? input.now,
        // A result entered at the desk does not move Sand Rating.
        ...(owned.match.ratingAppliedAt ? {} : { ratingEligible: false }),
        updatedAt: input.now,
      })
      .where(eq(matches.id, match.id));
    // A result entered at the desk ends the turn of whoever kept score.
    await endScorekeeper(transaction, {
      matchId: match.id,
      reason: "match_ended",
      ...(input.actorPersonId ? { endedByPersonId: input.actorPersonId } : {}),
      now: input.now,
    });
    const current = standingResult(match);
    await audit(transaction, input, {
      action: current ? "match.result_corrected" : "match.result_recorded",
      entityType: "match",
      entityId: match.id,
      ...(current ? { before: current } : {}),
      after: { ...result, revision },
      reason: input.reason,
    });
    await bumpRevision(transaction, sessionId, input.now);
    await writeResolution(
      transaction,
      input,
      sessionId,
      simulation.after,
      current
        ? "A corrected result changed who plays the matches after it."
        : "A result decided who plays the matches after it.",
    );
    const described = describe(simulation);
    return {
      sessionId,
      divisionId,
      matchId: match.id,
      revision,
      winnerTeamId: result.winnerTeamId,
      match: described.match,
      downstream: described.downstream,
    };
  });
}

/**
 * The final score an official scorer sent: stored as the result that stands
 * (the bracket moves on without waiting for the players to confirm it).
 * Does nothing when that exact result is already recorded.
 */
export async function recordScorerResult(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly divisionId: string;
    readonly matchId: string;
    readonly winnerTeamId: string;
    readonly sets: readonly (readonly [number, number])[];
  },
): Promise<boolean> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockDivision(transaction, input.divisionId);
    const [latest] = await transaction
      .select()
      .from(liveMatchResults)
      .where(eq(liveMatchResults.matchId, input.matchId))
      .orderBy(sql`${liveMatchResults.revision} desc`)
      .limit(1);
    if (latest) return false;
    await transaction.insert(liveMatchResults).values({
      organizationId: input.organizationId,
      matchId: input.matchId,
      revision: 1,
      kind: "scorer",
      winnerTeamId: input.winnerTeamId,
      sets: input.sets,
      recordedByPersonId: input.actorPersonId,
      createdAt: input.now,
    });
    await bumpRevision(transaction, input.sessionId, input.now);
    return true;
  });
}

// --- Delay ------------------------------------------------------------------

export async function delayMatch(
  input: LiveWriteContext & {
    readonly matchId: string;
    readonly minutes: number;
    readonly cascade: boolean;
    readonly reason: string;
  },
): Promise<{
  readonly sessionId: string;
  readonly changed: readonly {
    readonly matchId: string;
    readonly changeId: string;
    readonly courtId?: string;
    readonly scheduledAt: string;
  }[];
}> {
  if (input.minutes < 1 || input.minutes > LIVE_POLICY.maximumDelayMinutes) {
    throw new LiveError(
      "BAD_REQUEST",
      `A delay is between 1 and ${LIVE_POLICY.maximumDelayMinutes} minutes.`,
    );
  }
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const sessionId = owned.session.id;
  if (owned.match.status !== "scheduled") {
    throw new LiveError(
      "CONFLICT",
      "Only a match that has not started can be delayed.",
    );
  }
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockDivision(transaction, owned.division.id);
    const event = await loadLiveEvent(
      { sessionId },
      "operator",
      reader(transaction),
    );
    const all = event?.divisions.flatMap((division) => division.matches) ?? [];
    const target = all.find((match) => match.id === input.matchId);
    if (!target) {
      throw new LiveError("CONFLICT", "This match belongs to an earlier draw.");
    }
    const base = target.scheduledAt ? new Date(target.scheduledAt) : input.now;
    const after =
      input.cascade && target.courtId && target.scheduledAt
        ? all.filter(
            (match) =>
              match.id !== target.id &&
              match.courtId === target.courtId &&
              match.status === "scheduled" &&
              match.scheduledAt !== undefined &&
              Date.parse(match.scheduledAt) >= base.getTime(),
          )
        : [];
    const changed: {
      matchId: string;
      changeId: string;
      courtId?: string;
      scheduledAt: string;
    }[] = [];
    for (const match of [target, ...after]) {
      const from = match.scheduledAt ? new Date(match.scheduledAt) : undefined;
      const to = new Date(
        (from ?? input.now).getTime() + input.minutes * 60_000,
      );
      const updated = await transaction
        .update(matches)
        .set({ scheduledAt: to, updatedAt: input.now })
        .where(and(eq(matches.id, match.id), eq(matches.status, "scheduled")))
        .returning({ id: matches.id });
      if (!updated[0]) continue;
      const changeId = crypto.randomUUID();
      await transaction.insert(liveScheduleChanges).values({
        id: changeId,
        organizationId: input.organizationId,
        sessionId,
        matchId: match.id,
        kind: "delay",
        source: "director",
        fromCourtId: match.courtId,
        toCourtId: match.courtId,
        fromScheduledAt: from,
        toScheduledAt: to,
        delayMinutes: input.minutes,
        reason: input.reason,
        actorPersonId: input.actorPersonId,
        createdAt: input.now,
      });
      changed.push({
        matchId: match.id,
        changeId,
        ...(match.courtId ? { courtId: match.courtId } : {}),
        scheduledAt: to.toISOString(),
      });
    }
    await audit(transaction, input, {
      action: "match.delayed",
      entityType: "match",
      entityId: input.matchId,
      after: { minutes: input.minutes, matches: changed.map((c) => c.matchId) },
      reason: input.reason,
    });
    await bumpRevision(transaction, sessionId, input.now);
    return { sessionId, changed };
  });
}
