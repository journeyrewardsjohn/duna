/**
 * Duna Live (LIVE-API-2): correcting a past match, with results flowing on.
 *
 * Staff may correct the result of any decided match (a forfeit too) until
 * the event's results are confirmed. `previewCorrection` says exactly what
 * changes: the pool tables, who advances, which later matches change teams,
 * and which of those are already played or in play. The rules, in order:
 *
 * (a) Nothing after it is affected: the correction is applied.
 * (b) Later matches that have not started are re-seated; their courts and
 *     times are kept.
 * (c) A later match in play or decided with a team that no longer belongs
 *     there is never set aside silently. The director chooses, per match:
 *     `replay` (its result is set aside and it goes back in the queue with
 *     the right teams) or `stand` (it keeps its teams and result, the
 *     bracket goes on from it, and it is marked "result corrected after
 *     play").
 *
 * `applyCorrection` carries those choices and the hash of the reviewed
 * preview; it is refused if the division moved since. Duna Rating and
 * predictions follow the corrected result. Everyone affected gets one
 * notice per correction.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  liveMatchResults,
  liveMatchState,
  liveResultCorrections,
  matches,
  people,
} from "@duna/db";
import { applyAssignments } from "@duna/league-engine";
import { report } from "@duna/observability";
import { desc, eq, inArray } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { LiveMatchCard, LiveResultInput } from "../../contracts/live";
import { reapplyCorrectedMatchRating } from "../../match-service";
import { resettleMatchPredictionMarket } from "../../prediction-market";
import {
  lockDivision,
  normalizeResult,
  writeResolution,
  type DownstreamWrite,
  type NormalizedResult,
} from "./advance";
import { applyCourtProposals } from "./courts";
import { loadLiveEvent } from "./load";
import {
  cardContext,
  competitionInput,
  matchCard,
  resolveDivision,
  standingResult,
  type ResolvedDivision,
} from "./model";
import {
  deliverQuietly,
  queueLiveNotices,
  queueUpSoon,
  type NoticeSummary,
} from "./notify";
import { endScorekeeper, markMatchActivity } from "./scorekeeper";
import {
  audit,
  bumpRevision,
  latestBracket,
  ownedEvent,
  ownedMatch,
  reader,
  type LiveWriteContext,
} from "./store";
import {
  LiveError,
  type LiveCorrectionChange,
  type LiveCorrectionEffect,
  type LiveDivision,
  type LiveEvent,
  type LiveMatch,
} from "./types";

export interface CorrectionChoice {
  readonly matchId: string;
  readonly choice: "replay" | "stand";
}

type Played = "not-started" | "in-play" | "played";

interface Plan {
  readonly event: LiveEvent;
  readonly division: LiveDivision;
  readonly before: ResolvedDivision;
  /** The division once the correction and the choices are written. */
  readonly after: LiveDivision;
  readonly resolvedAfter: ResolvedDivision;
  readonly match: LiveMatch;
  readonly result: NormalizedResult;
  readonly revision: number;
  readonly choices: ReadonlyMap<string, "replay" | "stand">;
  /** What each chosen match would have held, had it not been played. */
  readonly expected: ReadonlyMap<
    string,
    { readonly teamAId?: string; readonly teamBId?: string }
  >;
  readonly needsChoice: readonly {
    readonly matchId: string;
    readonly reason: "started" | "decided";
    readonly expectedTeamAId?: string;
    readonly expectedTeamBId?: string;
  }[];
  readonly writes: readonly DownstreamWrite[];
  readonly previewHash: string;
}

function playedOf(match: LiveMatch): Played {
  if (standingResult(match)) return "played";
  return match.status === "scheduled" ? "not-started" : "in-play";
}

/** A match as it is once its result is set aside for a replay. */
function replayed(match: LiveMatch): LiveMatch {
  return {
    id: match.id,
    logicalId: match.logicalId,
    bracket: match.bracket,
    round: match.round,
    position: match.position,
    sideA: match.sideA,
    sideB: match.sideB,
    ...(match.ifNecessary ? { ifNecessary: true } : {}),
    ...(match.label ? { label: match.label } : {}),
    status: "scheduled",
    ...(match.teamAId ? { teamAId: match.teamAId } : {}),
    ...(match.teamBId ? { teamBId: match.teamBId } : {}),
    replayOfMatchId: match.id,
  };
}

/** What stands in a division: enough to tell that it moved. */
function basisOf(division: LiveDivision) {
  return division.matches.map((match) => [
    match.id,
    match.status,
    match.teamAId ?? null,
    match.teamBId ?? null,
    match.official?.revision ?? 0,
    match.winnerTeamId ?? null,
    match.correctedAfterPlay === true,
  ]);
}

/** The correction worked out from a loaded event. Pure. */
export function planCorrection(
  event: LiveEvent,
  matchId: string,
  input: LiveResultInput,
  choices: readonly CorrectionChoice[],
  now: Date,
): Plan {
  const division = event.divisions.find((candidate) =>
    candidate.matches.some((match) => match.id === matchId),
  );
  const match = division?.matches.find((candidate) => candidate.id === matchId);
  if (!division || !match) {
    throw new LiveError(
      "CONFLICT",
      "This match belongs to an earlier draw. Open the current draw to correct its result.",
    );
  }
  if (match.heat) {
    throw new LiveError(
      "BAD_REQUEST",
      "A heat is corrected from its own score sheet, not with a match result.",
    );
  }
  if (!standingResult(match)) {
    throw new LiveError(
      "BAD_REQUEST",
      "This match has no result yet. Record its result instead of correcting it.",
    );
  }
  const result = normalizeResult(match, input);
  const revision = (match.official?.revision ?? 0) + 1;
  const wanted = new Map(choices.map((entry) => [entry.matchId, entry.choice]));
  if (wanted.size !== choices.length || wanted.has(matchId)) {
    throw new LiveError(
      "BAD_REQUEST",
      "Send one choice for each later match, and none for the match being corrected.",
    );
  }
  const corrected: LiveMatch = {
    ...match,
    status: result.kind === "forfeit" ? "forfeit" : "complete",
    winnerTeamId: result.winnerTeamId,
    official: {
      revision,
      kind: result.kind,
      winnerTeamId: result.winnerTeamId,
      ...(result.forfeitTeamId ? { forfeitTeamId: result.forfeitTeamId } : {}),
      sets: result.sets,
      recordedAt: now.toISOString(),
    },
    correctedAt: now.toISOString(),
  };
  const applied = new Map<string, "replay" | "stand">();
  const expected = new Map<string, { teamAId?: string; teamBId?: string }>();
  const build = (): LiveDivision => ({
    ...division,
    matches: division.matches.map((candidate) => {
      if (candidate.id === matchId) return corrected;
      const choice = applied.get(candidate.id);
      if (choice === "replay") return replayed(candidate);
      if (choice === "stand")
        return {
          ...candidate,
          correctedAfterPlay: true,
          correctedAt: candidate.correctedAt ?? now.toISOString(),
        };
      return candidate;
    }),
  });
  let hypothetical = build();
  let resolved = resolveDivision(hypothetical);
  // A replay can leave a still later match with the wrong teams: each round
  // applies the choices for the matches now in question.
  for (let round = 0; round < division.matches.length + 1; round += 1) {
    const conflicts = resolved.resolved.conflicts.map((conflict) => ({
      conflict,
      match: resolved.byLogical.get(conflict.matchId)!,
    }));
    const next = conflicts.filter(
      (entry) => wanted.has(entry.match.id) && !applied.has(entry.match.id),
    );
    if (next.length === 0) break;
    for (const entry of next) {
      applied.set(entry.match.id, wanted.get(entry.match.id)!);
      expected.set(entry.match.id, {
        ...(entry.conflict.expectedTeamAId
          ? { teamAId: entry.conflict.expectedTeamAId }
          : {}),
        ...(entry.conflict.expectedTeamBId
          ? { teamBId: entry.conflict.expectedTeamBId }
          : {}),
      });
    }
    hypothetical = build();
    resolved = resolveDivision(hypothetical);
  }
  const unused = [...wanted.keys()].filter((id) => !applied.has(id));
  if (unused.length > 0) {
    throw new LiveError(
      "BAD_REQUEST",
      "A choice was sent for a match this correction does not change. Review the correction again.",
    );
  }
  const needsChoice = resolved.resolved.conflicts.map((conflict) => ({
    matchId: resolved.byLogical.get(conflict.matchId)!.id,
    reason: conflict.reason,
    ...(conflict.expectedTeamAId
      ? { expectedTeamAId: conflict.expectedTeamAId }
      : {}),
    ...(conflict.expectedTeamBId
      ? { expectedTeamBId: conflict.expectedTeamBId }
      : {}),
  }));
  const idOf = (logicalId: string) => resolved.byLogical.get(logicalId)!;
  const writes: DownstreamWrite[] = resolved.resolved.assignments.map(
    (assignment) => {
      const target = idOf(assignment.matchId);
      return {
        matchId: target.id,
        before: {
          ...(target.teamAId ? { teamAId: target.teamAId } : {}),
          ...(target.teamBId ? { teamBId: target.teamBId } : {}),
        },
        after: {
          ...(assignment.teamAId ? { teamAId: assignment.teamAId } : {}),
          ...(assignment.teamBId ? { teamBId: assignment.teamBId } : {}),
        },
      };
    },
  );
  const logicalOf = new Map(
    hypothetical.matches.map((candidate) => [candidate.logicalId, candidate]),
  );
  const after: LiveDivision = {
    ...hypothetical,
    matches: applyAssignments(
      competitionInput(hypothetical).matches,
      resolved.resolved.assignments,
    ).map((entry) => {
      const rest: Record<string, unknown> = { ...logicalOf.get(entry.id)! };
      delete rest.teamAId;
      delete rest.teamBId;
      return {
        ...(rest as Omit<LiveMatch, "teamAId" | "teamBId">),
        ...(entry.teamAId ? { teamAId: entry.teamAId } : {}),
        ...(entry.teamBId ? { teamBId: entry.teamBId } : {}),
      };
    }),
  };
  return {
    event,
    division,
    before: resolveDivision(division),
    after,
    resolvedAfter: resolveDivision(after),
    match,
    result,
    revision,
    choices: applied,
    expected,
    needsChoice,
    writes,
    previewHash: stableHash({
      matchId,
      result,
      revision,
      choices: [...applied].sort(([left], [right]) =>
        left.localeCompare(right),
      ),
      writes,
      needsChoice,
      basis: basisOf(division),
      confirmed: event.resultsConfirmedAt ?? null,
    }),
  };
}

function describePlan(plan: Plan) {
  const before = cardContext(plan.event, "staff");
  const afterEvent: LiveEvent = {
    ...plan.event,
    divisions: plan.event.divisions.map((candidate) =>
      candidate.id === plan.division.id ? plan.after : candidate,
    ),
  };
  const after = cardContext(afterEvent, "staff");
  const teams = plan.before.teams;
  const ref = (teamId: string | undefined) => {
    const team = teamId ? teams.get(teamId) : undefined;
    return team ? { id: team.id, name: team.name, seed: team.seed } : undefined;
  };
  const pair = (side: { teamAId?: string; teamBId?: string }) => ({
    ...(ref(side.teamAId) ? { teamA: ref(side.teamAId)! } : {}),
    ...(ref(side.teamBId) ? { teamB: ref(side.teamBId)! } : {}),
  });
  const beforeMatch = (matchId: string) =>
    plan.division.matches.find((candidate) => candidate.id === matchId)!;
  const cardBefore = (matchId: string): LiveMatchCard =>
    matchCard(before, plan.before, beforeMatch(matchId));
  const cardAfter = (matchId: string): LiveMatchCard =>
    matchCard(
      after,
      plan.resolvedAfter,
      plan.after.matches.find((candidate) => candidate.id === matchId)!,
    );
  const current = standingResult(plan.match)!;
  const standings = plan.resolvedAfter.resolved.pools.flatMap((pool) => {
    const was = plan.before.resolved.pools.find(
      (candidate) => candidate.key === pool.key,
    );
    const rows = pool.standings.flatMap((row) => {
      const team = ref(row.teamId);
      const old = was?.standings.find(
        (candidate) => candidate.teamId === row.teamId,
      );
      const oldStanding = was?.outlook[row.teamId]?.standing ?? "open";
      const newStanding = pool.outlook[row.teamId]?.standing ?? "open";
      return team &&
        old &&
        (old.rank !== row.rank || oldStanding !== newStanding)
        ? [
            {
              team,
              before: { rank: old.rank, standing: oldStanding },
              after: { rank: row.rank, standing: newStanding },
            },
          ]
        : [];
    });
    return rows.length ? [{ pool: pool.key, rows }] : [];
  });
  const downstream = [
    ...plan.writes.map((write) => ({
      match: cardAfter(write.matchId),
      change:
        !write.after.teamAId && !write.after.teamBId
          ? ("teams-cleared" as const)
          : !write.before.teamAId && !write.before.teamBId
            ? ("teams-set" as const)
            : ("teams-changed" as const),
      before: pair(write.before),
      after: pair(write.after),
      played: playedOf(beforeMatch(write.matchId)),
      ...(plan.choices.get(write.matchId) === "replay"
        ? { choice: "replay" as const }
        : {}),
    })),
    ...[...plan.choices]
      .filter(
        ([matchId, choice]) =>
          choice === "stand" ||
          !plan.writes.some((write) => write.matchId === matchId),
      )
      .map(([matchId, choice]) => {
        const played = beforeMatch(matchId);
        const teamsOf = {
          ...(played.teamAId ? { teamAId: played.teamAId } : {}),
          ...(played.teamBId ? { teamBId: played.teamBId } : {}),
        };
        return {
          match: cardAfter(matchId),
          change:
            choice === "stand" ? ("stands" as const) : ("replayed" as const),
          before: pair(teamsOf),
          after: pair(
            choice === "stand" ? teamsOf : (plan.expected.get(matchId) ?? {}),
          ),
          played: playedOf(played),
          choice,
        };
      }),
  ];
  return {
    match: cardAfter(plan.match.id),
    winner: ref(plan.result.winnerTeamId)!,
    winnerChanged: current.winnerTeamId !== plan.result.winnerTeamId,
    replaces: {
      sets: current.sets.map((set) => [set.a, set.b] as [number, number]),
      winnerTeamId: current.winnerTeamId,
      ...(current.forfeitBy ? { forfeit: true } : {}),
    },
    standings,
    downstream,
    needsChoice: plan.needsChoice.map((entry) => ({
      match: cardBefore(entry.matchId),
      played:
        entry.reason === "started" ? ("in-play" as const) : ("played" as const),
      expected: pair({
        ...(entry.expectedTeamAId ? { teamAId: entry.expectedTeamAId } : {}),
        ...(entry.expectedTeamBId ? { teamBId: entry.expectedTeamBId } : {}),
      }),
    })),
    /** Duna Rating moved on the earlier result: it is reversed and re-applied. */
    ratingWillBeRecomputed: plan.match.ratingApplied === true,
    resultsConfirmed: Boolean(plan.event.resultsConfirmedAt),
    canApply: plan.needsChoice.length === 0 && !plan.event.resultsConfirmedAt,
    previewHash: plan.previewHash,
  };
}

/** What correcting this result would change, from a loaded event. Pure. */
export function previewCorrectionOf(
  event: LiveEvent,
  matchId: string,
  result: LiveResultInput,
  choices: readonly CorrectionChoice[],
  now: Date,
) {
  return describePlan(planCorrection(event, matchId, result, choices, now));
}

export async function previewCorrection(input: {
  readonly organizationId: string;
  readonly matchId: string;
  readonly result: LiveResultInput;
  readonly choices: readonly CorrectionChoice[];
  readonly now: Date;
}) {
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const event = await loadLiveEvent(
    { sessionId: owned.session.id },
    "operator",
  );
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  return previewCorrectionOf(
    event,
    input.matchId,
    input.result,
    input.choices,
    input.now,
  );
}

/** What changed for each team, in ids that are valid once it is written. */
function effectsOf(
  plan: Plan,
  replayIds: ReadonlyMap<string, string>,
): LiveCorrectionEffect[] {
  const idNow = (matchId: string) => replayIds.get(matchId) ?? matchId;
  const beforeOf = new Map(plan.division.matches.map((m) => [m.id, m]));
  const afterOf = new Map(plan.after.matches.map((m) => [m.id, m]));
  const open = (match: LiveMatch) =>
    !standingResult(match) && match.status !== "cancelled";
  const rankOf = (rd: ResolvedDivision, teamId: string) => {
    for (const pool of rd.resolved.pools) {
      const row = pool.standings.find((entry) => entry.teamId === teamId);
      if (row) return { pool: pool.key, rank: row.rank };
    }
    return undefined;
  };
  const effects: LiveCorrectionEffect[] = [];
  for (const team of plan.division.teams) {
    const changes: LiveCorrectionChange[] = [];
    const inMatch = (match: LiveMatch | undefined) =>
      match?.teamAId === team.id || match?.teamBId === team.id;
    const other = (match: LiveMatch) =>
      match.teamAId === team.id ? match.teamBId : match.teamAId;
    for (const [matchId, afterMatch] of afterOf) {
      if (matchId === plan.match.id) continue;
      const beforeMatch = beforeOf.get(matchId)!;
      const was = inMatch(beforeMatch);
      const is = inMatch(afterMatch);
      const choice = plan.choices.get(matchId);
      if (choice === "replay") {
        if (was && is)
          changes.push({ kind: "replay", matchId: idNow(matchId) });
        else if (was)
          changes.push({ kind: "removed-from", matchId: idNow(matchId) });
        else if (is)
          changes.push({ kind: "next-match", matchId: idNow(matchId) });
        continue;
      }
      if (choice === "stand") {
        const would = plan.expected.get(matchId);
        if (!was && (would?.teamAId === team.id || would?.teamBId === team.id))
          changes.push({ kind: "stands", matchId });
        continue;
      }
      if (was && !is && open(beforeMatch))
        changes.push({ kind: "removed-from", matchId });
      else if (!was && is && open(afterMatch))
        changes.push({ kind: "next-match", matchId });
      else if (
        was &&
        is &&
        open(afterMatch) &&
        other(beforeMatch) !== other(afterMatch)
      )
        changes.push({ kind: "next-match", matchId });
    }
    const oldRank = rankOf(plan.before, team.id);
    const newRank = rankOf(plan.resolvedAfter, team.id);
    if (oldRank && newRank && oldRank.rank !== newRank.rank) {
      changes.push({
        kind: "standing",
        pool: newRank.pool,
        from: oldRank.rank,
        to: newRank.rank,
      });
    }
    const corrected =
      plan.match.teamAId === team.id || plan.match.teamBId === team.id;
    if (corrected || changes.length > 0) {
      effects.push({
        teamId: team.id,
        role: corrected ? "corrected" : "affected",
        changes,
      });
    }
  }
  return effects;
}

export interface AppliedCorrection {
  readonly correctionId: string;
  readonly sessionId: string;
  readonly divisionId: string;
  readonly match: LiveMatchCard;
  readonly revision: number;
  readonly downstream: ReturnType<typeof describePlan>["downstream"];
  readonly replays: readonly {
    readonly voidedMatchId: string;
    readonly replayMatchId: string;
  }[];
  readonly ratingRecomputed: boolean;
  readonly predictionsResettled: number;
  readonly notices: NoticeSummary;
}

/**
 * Apply the reviewed correction: the result, the choices, the re-seating,
 * Duna Rating, predictions and one notice per person. Refused if the
 * division moved since the preview, if a later match still needs a choice,
 * or once the results are confirmed (reopen them first).
 */
export async function applyCorrection(
  input: LiveWriteContext & {
    readonly matchId: string;
    readonly result: LiveResultInput;
    readonly choices: readonly CorrectionChoice[];
    readonly previewHash: string;
    readonly reason: string;
  },
): Promise<AppliedCorrection> {
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const sessionId = owned.session.id;
  const divisionId = owned.division.id;
  const correctionId = crypto.randomUUID();
  const written = await getTransactionalDatabase().transaction(
    async (transaction) => {
      await lockDivision(transaction, divisionId);
      const bracket = await latestBracket(reader(transaction), divisionId);
      if (!bracket || bracket.id !== owned.match.bracketId) {
        throw new LiveError(
          "CONFLICT",
          `This match belongs to an earlier draw. The current draw is version ${bracket?.version ?? 1}.`,
        );
      }
      const event = await loadLiveEvent(
        { sessionId },
        "operator",
        reader(transaction),
      );
      if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
      if (event.resultsConfirmedAt) {
        throw new LiveError(
          "PRECONDITION_FAILED",
          "This event's results are confirmed. Reopen the results before correcting a match.",
        );
      }
      const plan = planCorrection(
        event,
        input.matchId,
        input.result,
        input.choices,
        input.now,
      );
      if (plan.needsChoice.length > 0) {
        const first = matchCard(
          cardContext(event, "staff"),
          plan.before,
          plan.division.matches.find(
            (candidate) => candidate.id === plan.needsChoice[0]!.matchId,
          )!,
        );
        throw new LiveError(
          "CONFLICT",
          `${first.label} ${plan.needsChoice[0]!.reason === "started" ? "is in play" : "has been played"} with teams this correction changes. Choose for each such match: replay it with the right teams, or let it stand.`,
        );
      }
      if (plan.previewHash !== input.previewHash) {
        throw new LiveError(
          "CONFLICT",
          "The division changed since you reviewed this correction. Review it again.",
        );
      }
      const { match, result, revision } = plan;
      const current = standingResult(match)!;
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
          updatedAt: input.now,
        })
        .where(eq(matches.id, match.id));
      await transaction
        .insert(liveMatchState)
        .values({
          matchId: match.id,
          organizationId: input.organizationId,
          sessionId,
          correctedAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoUpdate({
          target: liveMatchState.matchId,
          set: { correctedAt: input.now, updatedAt: input.now },
        });
      await markMatchActivity(transaction, {
        matchId: match.id,
        organizationId: input.organizationId,
        sessionId,
        kind: "result-corrected",
        now: input.now,
      });
      const replayIds = new Map<string, string>();
      const voidedRated: string[] = [];
      for (const [chosenId, choice] of plan.choices) {
        if (choice === "stand") {
          await transaction
            .insert(liveMatchState)
            .values({
              matchId: chosenId,
              organizationId: input.organizationId,
              sessionId,
              correctedAfterPlay: true,
              correctedAt: input.now,
              updatedAt: input.now,
            })
            .onConflictDoUpdate({
              target: liveMatchState.matchId,
              set: {
                correctedAfterPlay: true,
                correctedAt: input.now,
                updatedAt: input.now,
              },
            });
          continue;
        }
        // Replay: the played match is kept, set aside; a new one is queued.
        const [old] = await transaction
          .select()
          .from(matches)
          .where(eq(matches.id, chosenId))
          .limit(1);
        if (!old) continue;
        const replayId = crypto.randomUUID();
        replayIds.set(chosenId, replayId);
        const [latest] = await transaction
          .select({ revision: liveMatchResults.revision })
          .from(liveMatchResults)
          .where(eq(liveMatchResults.matchId, chosenId))
          .orderBy(desc(liveMatchResults.revision))
          .limit(1);
        await transaction.insert(liveMatchResults).values({
          organizationId: input.organizationId,
          matchId: chosenId,
          revision: (latest?.revision ?? 0) + 1,
          kind: "void",
          winnerTeamId: null,
          sets: [],
          reason: input.reason,
          recordedByPersonId: input.actorPersonId,
          createdAt: input.now,
        });
        await endScorekeeper(transaction, {
          matchId: chosenId,
          reason: "match_ended",
          ...(input.actorPersonId
            ? { endedByPersonId: input.actorPersonId }
            : {}),
          now: input.now,
        });
        if (old.ratingAppliedAt) voidedRated.push(chosenId);
        const format: Record<string, unknown> = { ...old.format };
        delete format.voided;
        await transaction
          .update(matches)
          .set({
            status: "cancelled",
            authoritativeDeviceId: null,
            assignedScorekeeperPersonId: null,
            format: {
              ...old.format,
              voided: {
                at: input.now.toISOString(),
                correctionId,
                replayMatchId: replayId,
              },
            },
            updatedAt: input.now,
          })
          .where(eq(matches.id, chosenId));
        await transaction.insert(matches).values({
          id: replayId,
          divisionId: old.divisionId,
          bracketId: old.bracketId,
          venueId: old.venueId,
          createdByPersonId: input.actorPersonId,
          status: "scheduled",
          format,
          createdAt: input.now,
          updatedAt: input.now,
        });
        await transaction.insert(liveMatchState).values({
          matchId: replayId,
          organizationId: input.organizationId,
          sessionId,
          replayOfMatchId: chosenId,
          updatedAt: input.now,
        });
      }
      const effects = effectsOf(plan, replayIds);
      await transaction.insert(liveResultCorrections).values({
        id: correctionId,
        organizationId: input.organizationId,
        sessionId,
        divisionId,
        matchId: match.id,
        fromRevision: match.official?.revision ?? 0,
        toRevision: revision,
        reason: input.reason,
        before: {
          sets: current.sets.map((set) => [set.a, set.b]),
          winnerTeamId: current.winnerTeamId,
          ...(current.forfeitBy ? { forfeitTeamId: current.forfeitBy } : {}),
        },
        after: {
          sets: result.sets,
          winnerTeamId: result.winnerTeamId,
          ...(result.forfeitTeamId
            ? { forfeitTeamId: result.forfeitTeamId }
            : {}),
        },
        choices: [...plan.choices].map(([matchId, choice]) => ({
          matchId,
          choice,
        })),
        effects: effects as unknown as Record<string, unknown>[],
        createdByPersonId: input.actorPersonId,
        createdAt: input.now,
      });
      await audit(transaction, input, {
        action: "match.result_corrected",
        entityType: "match",
        entityId: match.id,
        before: current,
        after: { ...result, revision, choices: [...plan.choices] },
        reason: input.reason,
      });
      await bumpRevision(transaction, sessionId, input.now);
      // Re-seat what follows from the division as it now stands.
      const reloaded = await loadLiveEvent(
        { sessionId },
        "operator",
        reader(transaction),
      );
      const division = reloaded?.divisions.find((d) => d.id === divisionId);
      if (division) {
        await writeResolution(
          transaction,
          input,
          sessionId,
          resolveDivision(division),
          "A corrected result changed who plays the matches after it.",
        );
      }
      return {
        plan,
        described: describePlan(plan),
        effects,
        replayIds,
        voidedRated,
        autoAssign: event.autoAssignCourts,
      };
    },
  );
  const { plan, effects, replayIds } = written;
  // After the result is safely stored: rating, predictions, courts, notices.
  // None of them can undo the correction; a failure is reported.
  let ratingRecomputed = false;
  let predictionsResettled = 0;
  try {
    const rated = await reapplyCorrectedMatchRating({
      actor: { personId: input.actorPersonId ?? plan.match.id },
      corrections: [
        {
          matchId: plan.match.id,
          ...(plan.result.kind === "score"
            ? { setScores: plan.result.sets.map(([a, b]) => ({ a, b })) }
            : {}),
        },
        ...written.voidedRated.map((matchId) => ({ matchId })),
      ],
      reason:
        "A club corrected a match result, so the earlier rated result was reversed and the corrected one applied.",
      requestId: input.requestId,
      ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
      now: input.now,
    });
    ratingRecomputed = rated.recomputed;
  } catch (error) {
    report(error, {
      event: "live.correction.failed",
      tags: { operation: "rating" },
    });
  }
  try {
    const targets = [
      {
        matchId: plan.match.id,
        outcome: {
          kind: "winner" as const,
          side:
            plan.result.winnerTeamId === plan.match.teamAId
              ? ("yes" as const)
              : ("no" as const),
        },
      },
      ...[...replayIds.keys()].map((matchId) => ({
        matchId,
        outcome: { kind: "void" as const },
      })),
    ];
    for (const target of targets) {
      const settled = await resettleMatchPredictionMarket({
        ...target,
        ...(input.actorPersonId ? { actorPersonId: input.actorPersonId } : {}),
        reason:
          "A club corrected a match result, so its credits-only prediction market was settled again.",
        requestId: input.requestId,
        ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
        now: input.now,
      });
      if (settled.resettled) predictionsResettled += 1;
    }
  } catch (error) {
    report(error, {
      event: "live.correction.failed",
      tags: { operation: "predictions" },
    });
  }
  if (ratingRecomputed || predictionsResettled > 0) {
    await getDatabase()
      .update(liveResultCorrections)
      .set({ ratingRecomputed, predictionsResettled })
      .where(eq(liveResultCorrections.id, correctionId));
  }
  let notices: NoticeSummary = { sent: 0, notConfigured: 0, skipped: 0 };
  const key = `result-corrected:${correctionId}`;
  try {
    if (written.autoAssign) {
      // The notice names the court a replay was sent to: assign first.
      await applyCourtProposals({
        ...input,
        actorPersonId: undefined,
        sessionId,
        source: "auto-assign",
      });
    }
    // One notice per person per correction, never a burst: the two teams,
    // every team whose next match or standing changed, the verified
    // guardians of their juniors, and the people following those teams.
    const teamIds = effects.map((effect) => effect.teamId);
    const playerIds = plan.division.teams
      .filter((team) => teamIds.includes(team.id))
      .flatMap((team) => team.memberIds);
    await queueLiveNotices({
      organizationId: input.organizationId,
      sessionId,
      trigger: "result-corrected",
      matchId: plan.match.id,
      dedupeKey: key,
      playerIds,
      followersOfTeamIds: teamIds,
      now: input.now,
    });
    await queueUpSoon({
      organizationId: input.organizationId,
      sessionId,
      now: input.now,
    });
  } catch (error) {
    report(error, {
      event: "live.correction.failed",
      tags: { operation: "notices" },
    });
  }
  const delivered = await deliverQuietly(sessionId, input.now);
  notices = delivered.byKey.get(key) ?? notices;
  return {
    correctionId,
    sessionId,
    divisionId,
    match: written.described.match,
    revision: plan.revision,
    downstream: written.described.downstream,
    replays: [...replayIds].map(([voidedMatchId, replayMatchId]) => ({
      voidedMatchId,
      replayMatchId,
    })),
    ratingRecomputed,
    predictionsResettled,
    notices,
  };
}

/** The correction log, newest first. Staff only: it carries the reasons. */
export async function loadCorrectionLog(input: {
  readonly organizationId: string;
  readonly sessionId: string;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  const database = getDatabase();
  const rows = await database
    .select()
    .from(liveResultCorrections)
    .where(eq(liveResultCorrections.sessionId, input.sessionId))
    .orderBy(desc(liveResultCorrections.createdAt))
    .limit(200);
  if (rows.length === 0) return { corrections: [] };
  const event = await loadLiveEvent({ sessionId: input.sessionId }, "operator");
  const context = event ? cardContext(event, "staff") : undefined;
  const resolved = event?.divisions.map(resolveDivision) ?? [];
  const authorIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.createdByPersonId ? [row.createdByPersonId] : [],
      ),
    ),
  ];
  const authors = authorIds.length
    ? await database
        .select({ id: people.id, displayName: people.displayName })
        .from(people)
        .where(inArray(people.id, authorIds))
    : [];
  const nameOf = new Map(authors.map((row) => [row.id, row.displayName]));
  const score = (value: Record<string, unknown>) => ({
    sets: (Array.isArray(value.sets) ? value.sets : []) as [number, number][],
    ...(typeof value.winnerTeamId === "string"
      ? { winnerTeamId: value.winnerTeamId }
      : {}),
    ...(typeof value.forfeitTeamId === "string" ? { forfeit: true } : {}),
  });
  return {
    corrections: rows.map((row) => {
      const rd = resolved.find((candidate) =>
        candidate.division.matches.some((match) => match.id === row.matchId),
      );
      const match = rd?.division.matches.find((m) => m.id === row.matchId);
      return {
        id: row.id,
        matchId: row.matchId,
        ...(rd && match && context
          ? { match: matchCard(context, rd, match) }
          : {}),
        before: score(row.before),
        after: score(row.after),
        reason: row.reason,
        choices: [...row.choices],
        teamsAffected: row.effects.length,
        ratingRecomputed: row.ratingRecomputed,
        predictionsResettled: row.predictionsResettled,
        ...(row.createdByPersonId && nameOf.get(row.createdByPersonId)
          ? { correctedBy: nameOf.get(row.createdByPersonId)! }
          : {}),
        at: row.createdAt.toISOString(),
      };
    }),
  };
}
