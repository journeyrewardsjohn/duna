/**
 * Duna Live (LIVE-API-2): finishing an event and confirming its results.
 *
 * | From                    | Action             | To                      |
 * | ----------------------- | ------------------ | ----------------------- |
 * | Published, no entries   | `unpublishEvent`   | Draft                   |
 * | Live (or weather hold)  | `finishEvent`      | Finished                |
 * | Finished                | `confirmResults`   | Confirmed               |
 * | Confirmed               | `reopenResults`    | Finished (results open) |
 * | Confirmed               | `reopenResults` with `resumePlay` | Live     |
 *
 * Finished: the session is `completed`; nobody can claim scoring and
 * nobody is called to a court. Results can still be recorded and corrected.
 * Confirmed: results are locked (a correction needs `reopenResults`
 * first), final placings are stored per division under a version, and each
 * entrant is sent one notice with their placing.
 */
import {
  brackets,
  divisions,
  getDatabase,
  getTransactionalDatabase,
  liveEventState,
  liveFinalResults,
  liveScorekeepers,
  matchHistoryDisputes,
  programs,
  registrations,
  sessions,
  teamEntries,
} from "@duna/db";
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { loadLiveEvent, type LiveReader } from "./load";
import {
  cardContext,
  eventPhase,
  matchCard,
  resolveEvent,
  teamRefOf,
  type LiveAudience,
  type ResolvedDivision,
} from "./model";
import { deliverQuietly, queueLiveNotices, type NoticeSummary } from "./notify";
import { writePrizeAwards } from "./prizes";
import {
  audit,
  bumpRevision,
  ownedEvent,
  reader,
  type LiveTx,
  type LiveWriteContext,
} from "./store";
import { LiveError, type LiveEvent } from "./types";

export type EventPhase = "upcoming" | "live" | "finished" | "confirmed";

export const phaseOf = (event: LiveEvent): EventPhase => eventPhase(event);

// --- Final placings ------------------------------------------------------------

export interface Placing {
  readonly teamId: string;
  readonly place: number;
  /** Shared with other teams. */
  readonly tied: boolean;
}

/**
 * The final placings of a division, best first. Pure.
 *
 * A bracket team's place is the engine's (`paths`): the champion, the
 * runner-up, then each round's losers sharing a place unless a placement
 * match separated them. A team that went out in pool play comes after every
 * team that advanced; teams with the same pool rank in different pools
 * share a place. A team whose place is not settled yet (a match was never
 * played) has none and is left out.
 */
export function finalPlacings(rd: ResolvedDivision): Placing[] {
  const placings: Placing[] = [];
  const pools = rd.resolved.pools.filter(
    (pool) => pool.key !== "all" || rd.division.format === "round-robin",
  );
  const advance = rd.division.advancePerPool;
  const advancing = pools.reduce(
    (total, pool) => total + Math.min(advance, pool.teamIds.length),
    0,
  );
  for (const team of rd.division.teams) {
    const path = rd.resolved.paths[team.id];
    if (!path) continue;
    if (path.place !== undefined) {
      placings.push({
        teamId: team.id,
        place: path.place,
        tied: path.placeTied === true,
      });
      continue;
    }
    // Out in pool play, with a bracket after it.
    if (
      path.pool?.complete &&
      advance > 0 &&
      path.pool.rank > advance &&
      path.status === "eliminated"
    ) {
      placings.push({
        teamId: team.id,
        place: advancing + (path.pool.rank - advance - 1) * pools.length + 1,
        tied: pools.length > 1,
      });
    }
  }
  // A place is shared exactly when more than one team holds it.
  const count = new Map<number, number>();
  for (const placing of placings)
    count.set(placing.place, (count.get(placing.place) ?? 0) + 1);
  const seedOf = new Map(rd.division.teams.map((team) => [team.id, team.seed]));
  return placings
    .map((placing) => ({
      ...placing,
      tied: (count.get(placing.place) ?? 1) > 1,
    }))
    .sort(
      (left, right) =>
        left.place - right.place ||
        (seedOf.get(left.teamId) ?? 0) - (seedOf.get(right.teamId) ?? 0),
    );
}

// --- What stands in the way ----------------------------------------------------

export interface Blockers {
  readonly event: LiveEvent;
  readonly resolved: readonly ResolvedDivision[];
  readonly inPlay: string[];
  readonly undecided: string[];
  readonly needsDecision: string[];
  readonly flagged: string[];
}

/** What stands in the way, from a loaded event and its flagged matches. Pure. */
export function collectBlockers(
  event: LiveEvent,
  flagged: readonly string[],
): Blockers {
  const resolved = resolveEvent(event);
  const context = cardContext(event, "staff");
  const inPlay: string[] = [];
  const undecided: string[] = [];
  const needsDecision: string[] = [];
  const known = new Set<string>();
  for (const rd of resolved) {
    for (const match of rd.division.matches) {
      const card = matchCard(context, rd, match);
      known.add(match.id);
      if (card.state === "live") inPlay.push(match.id);
      else if (
        card.state === "result-pending" ||
        card.state === "disputed" ||
        card.state === "stopped"
      )
        needsDecision.push(match.id);
      else if (
        card.state === "ready" ||
        card.state === "called" ||
        card.state === "waiting"
      )
        undecided.push(match.id);
    }
  }
  return {
    event,
    resolved,
    inPlay,
    undecided,
    needsDecision,
    flagged: flagged.filter((id) => known.has(id)),
  };
}

async function blockersOf(
  sessionId: string,
  database: LiveReader = getDatabase(),
): Promise<Blockers> {
  const event = await loadLiveEvent({ sessionId }, "operator", database);
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  const all = event.divisions.flatMap((division) =>
    division.matches.map((match) => match.id),
  );
  const flags = all.length
    ? await database
        .selectDistinct({ matchId: matchHistoryDisputes.matchId })
        .from(matchHistoryDisputes)
        .where(
          and(
            inArray(matchHistoryDisputes.matchId, all),
            eq(matchHistoryDisputes.status, "pending"),
          ),
        )
    : [];
  return collectBlockers(
    event,
    flags.map((row) => row.matchId),
  );
}

function cardsOf(blockers: Blockers, ids: readonly string[]) {
  const context = cardContext(blockers.event, "staff");
  return ids.flatMap((id) => {
    const rd = blockers.resolved.find((candidate) =>
      candidate.division.matches.some((match) => match.id === id),
    );
    const match = rd?.division.matches.find((m) => m.id === id);
    return rd && match ? [matchCard(context, rd, match)] : [];
  });
}

function finishHash(blockers: Blockers): string {
  return stableHash({
    session: blockers.event.session.id,
    status: blockers.event.session.status,
    inPlay: [...blockers.inPlay].sort(),
    undecided: [...blockers.undecided].sort(),
    needsDecision: [...blockers.needsDecision].sort(),
    flagged: [...blockers.flagged].sort(),
  });
}

/**
 * What blocks finishing or needs a decision first. Reading changes nothing.
 *
 * - `inPlay` blocks finishing: end or stop those matches.
 * - `undecided` (never played) needs a decision: finishing leaves them
 *   unplayed, and the teams in them get no final place.
 * - `needsDecision` (reported but unconfirmed, disputed, stopped) and
 *   `flagged` (a player flagged the result as wrong) do not block
 *   finishing; they block confirming the results.
 */
export async function previewFinishEvent(input: {
  readonly organizationId: string;
  readonly sessionId: string;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  return describeFinish(await blockersOf(input.sessionId));
}

/** The finish preview of a loaded event. Pure. */
export function describeFinish(blockers: Blockers) {
  const phase = phaseOf(blockers.event);
  return {
    phase,
    inPlay: cardsOf(blockers, blockers.inPlay),
    undecided: cardsOf(blockers, blockers.undecided),
    needsDecision: cardsOf(blockers, blockers.needsDecision),
    flagged: cardsOf(blockers, blockers.flagged),
    canFinish: phase === "live" && blockers.inPlay.length === 0,
    canConfirm:
      phase === "finished" &&
      blockers.inPlay.length === 0 &&
      blockers.needsDecision.length === 0 &&
      blockers.flagged.length === 0,
    previewHash: finishHash(blockers),
  };
}

async function setFinished(
  transaction: LiveTx,
  context: LiveWriteContext,
  sessionId: string,
  values: Partial<typeof liveEventState.$inferInsert>,
) {
  await transaction
    .insert(liveEventState)
    .values({
      sessionId,
      ...values,
      updatedByPersonId: context.actorPersonId,
      createdAt: context.now,
      updatedAt: context.now,
    })
    .onConflictDoUpdate({
      target: liveEventState.sessionId,
      set: {
        ...values,
        updatedByPersonId: context.actorPersonId,
        updatedAt: context.now,
      },
    });
}

/**
 * Live to Finished: scoring claims and court calls stop. Refused while a
 * match is in play, and while matches are undecided unless the director
 * says to leave them unplayed.
 */
export async function finishEvent(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly previewHash: string;
    readonly leaveUndecided: boolean;
  },
) {
  await ownedEvent(input.organizationId, input.sessionId);
  return getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.execute(
      sql`select id from sessions where id = ${input.sessionId}::uuid for update`,
    );
    const blockers = await blockersOf(input.sessionId, reader(transaction));
    const phase = phaseOf(blockers.event);
    if (phase === "finished" || phase === "confirmed") {
      // Already done: the same answer, nothing written.
      return {
        phase,
        finishedAt: blockers.event.finishedAt ?? input.now.toISOString(),
        leftUndecided: blockers.undecided.length,
        scorekeepersEnded: 0,
      };
    }
    if (phase !== "live") {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "Only an event that is live can be marked finished.",
      );
    }
    if (finishHash(blockers) !== input.previewHash) {
      throw new LiveError(
        "CONFLICT",
        "The event changed since you reviewed it. Review it again.",
      );
    }
    if (blockers.inPlay.length > 0) {
      const first = cardsOf(blockers, blockers.inPlay)[0]!;
      throw new LiveError(
        "PRECONDITION_FAILED",
        `${blockers.inPlay.length === 1 ? `${first.label} is` : `${blockers.inPlay.length} matches are`} still in play. End or stop ${blockers.inPlay.length === 1 ? "it" : "them"} before finishing the event.`,
      );
    }
    if (blockers.undecided.length > 0 && !input.leaveUndecided) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        `${blockers.undecided.length} ${blockers.undecided.length === 1 ? "match has" : "matches have"} not been played. Finish them, or confirm that they are left unplayed.`,
      );
    }
    await transaction
      .update(sessions)
      .set({ status: "completed", updatedAt: input.now })
      .where(eq(sessions.id, input.sessionId));
    await setFinished(transaction, input, input.sessionId, {
      finishedAt: input.now,
      finishedByPersonId: input.actorPersonId,
    });
    const ended = await transaction
      .update(liveScorekeepers)
      .set({
        endedAt: input.now,
        endedReason: "event_finished",
        endedByPersonId: input.actorPersonId ?? null,
      })
      .where(
        and(
          eq(liveScorekeepers.sessionId, input.sessionId),
          isNull(liveScorekeepers.endedAt),
        ),
      )
      .returning({ id: liveScorekeepers.id });
    await audit(transaction, input, {
      action: "event.finished",
      entityType: "session",
      entityId: input.sessionId,
      before: { status: blockers.event.session.status },
      after: { status: "completed", leftUndecided: blockers.undecided.length },
      reason:
        blockers.undecided.length > 0
          ? "A person marked the event finished and left the unplayed matches unplayed."
          : "A person marked the event finished.",
    });
    await bumpRevision(transaction, input.sessionId, input.now);
    return {
      phase: "finished" as const,
      finishedAt: input.now.toISOString(),
      leftUndecided: blockers.undecided.length,
      scorekeepersEnded: ended.length,
    };
  });
}

export function placingsOf(
  blockers: Pick<Blockers, "event" | "resolved">,
  audience: LiveAudience,
) {
  return blockers.resolved.map((rd) => ({
    id: rd.division.id,
    name: rd.division.name,
    placings: finalPlacings(rd).map((placing) => ({
      place: placing.place,
      tied: placing.tied,
      team: teamRefOf(blockers.event, rd.teams.get(placing.teamId)!, audience),
    })),
    /** Teams with no final place: a match of theirs was never played. */
    unplaced: rd.division.teams.length - finalPlacings(rd).length,
  }));
}

function confirmHash(blockers: Blockers): string {
  return stableHash({
    finish: finishHash(blockers),
    placings: blockers.resolved.map((rd) => [
      rd.division.id,
      finalPlacings(rd).map((placing) => [placing.teamId, placing.place]),
    ]),
    version: blockers.event.resultsVersion,
  });
}

/** The placings that confirming would fix, and what stands in the way. */
export async function previewConfirmResults(input: {
  readonly organizationId: string;
  readonly sessionId: string;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  return describeConfirm(await blockersOf(input.sessionId));
}

/** The confirm preview of a loaded event. Pure. */
export function describeConfirm(blockers: Blockers) {
  const phase = phaseOf(blockers.event);
  return {
    phase,
    divisions: placingsOf(blockers, "staff"),
    needsDecision: cardsOf(blockers, blockers.needsDecision),
    flagged: cardsOf(blockers, blockers.flagged),
    canConfirm:
      phase === "finished" &&
      blockers.inPlay.length === 0 &&
      blockers.needsDecision.length === 0 &&
      blockers.flagged.length === 0,
    previewHash: confirmHash(blockers),
  };
}

/**
 * Finished to Confirmed: results are locked, final placings are stored per
 * division under a new version, prize awards are worked out from them, and
 * each entrant with a place is sent one notice.
 */
export async function confirmResults(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly previewHash: string;
  },
) {
  await ownedEvent(input.organizationId, input.sessionId);
  const outcome = await getTransactionalDatabase().transaction(
    async (transaction) => {
      await transaction.execute(
        sql`select id from sessions where id = ${input.sessionId}::uuid for update`,
      );
      const blockers = await blockersOf(input.sessionId, reader(transaction));
      const phase = phaseOf(blockers.event);
      if (phase === "confirmed") {
        return {
          version: blockers.event.resultsVersion,
          confirmedAt: blockers.event.resultsConfirmedAt!,
          teams: 0,
          already: true as const,
          notify: [],
        };
      }
      if (phase !== "finished") {
        throw new LiveError(
          "PRECONDITION_FAILED",
          "Mark the event finished before confirming its results.",
        );
      }
      // F17: a scoring claim that raced "finish" can leave a match in play
      // inside a finished event. Its result is not known, so nothing is fixed.
      if (blockers.inPlay.length > 0) {
        const first = cardsOf(blockers, blockers.inPlay)[0]!;
        throw new LiveError(
          "PRECONDITION_FAILED",
          `${blockers.inPlay.length === 1 ? `${first.label} is` : `${blockers.inPlay.length} matches are`} still in play. End or stop ${blockers.inPlay.length === 1 ? "it" : "them"} before confirming the results.`,
        );
      }
      if (blockers.needsDecision.length > 0 || blockers.flagged.length > 0) {
        const count = blockers.needsDecision.length + blockers.flagged.length;
        throw new LiveError(
          "PRECONDITION_FAILED",
          `${count} ${count === 1 ? "match needs" : "matches need"} a decision first: a reported score nobody confirmed, a dispute, a stopped match or a result a player flagged.`,
        );
      }
      if (confirmHash(blockers) !== input.previewHash) {
        throw new LiveError(
          "CONFLICT",
          "The results changed since you reviewed them. Review them again.",
        );
      }
      const version = blockers.event.resultsVersion + 1;
      const rows = blockers.resolved.flatMap((rd) =>
        finalPlacings(rd).map((placing) => ({
          organizationId: input.organizationId,
          sessionId: input.sessionId,
          divisionId: rd.division.id,
          version,
          teamId: placing.teamId,
          place: placing.place,
          tied: placing.tied,
          createdAt: input.now,
        })),
      );
      if (rows.length > 0)
        await transaction.insert(liveFinalResults).values(rows);
      await setFinished(transaction, input, input.sessionId, {
        resultsConfirmedAt: input.now,
        resultsConfirmedByPersonId: input.actorPersonId,
        resultsVersion: version,
      });
      // Prize money: records of what is owed. No money moves.
      const awards = await writePrizeAwards(transaction, input, {
        sessionId: input.sessionId,
        version,
        divisions: blockers.resolved.map((rd) => ({
          rd,
          placings: finalPlacings(rd),
        })),
      });
      await audit(transaction, input, {
        action: "event.results_confirmed",
        entityType: "session",
        entityId: input.sessionId,
        after: { version, teams: rows.length, awards: awards.written },
        reason: "A person confirmed the event's results.",
      });
      await bumpRevision(transaction, input.sessionId, input.now);
      return {
        version,
        confirmedAt: input.now.toISOString(),
        teams: rows.length,
        already: false as const,
        awards,
        notify: blockers.resolved.map((rd) => ({
          divisionId: rd.division.id,
          playerIds: finalPlacings(rd).flatMap(
            (placing) => rd.teams.get(placing.teamId)?.memberIds ?? [],
          ),
        })),
      };
    },
  );
  let notices: NoticeSummary = { sent: 0, notConfigured: 0, skipped: 0 };
  if (!outcome.already) {
    // One notice to each entrant with their placing.
    const keys: string[] = [];
    for (const division of outcome.notify) {
      if (division.playerIds.length === 0) continue;
      const key = `final-placing:${outcome.version}:${division.divisionId}`;
      keys.push(key);
      await queueLiveNotices({
        organizationId: input.organizationId,
        sessionId: input.sessionId,
        trigger: "final-placing",
        dedupeKey: key,
        playerIds: division.playerIds,
        now: input.now,
      });
    }
    const delivered = await deliverQuietly(input.sessionId, input.now);
    notices = keys.reduce((sum, key) => {
      const part = delivered.byKey.get(key);
      return part
        ? {
            sent: sum.sent + part.sent,
            notConfigured: sum.notConfigured + part.notConfigured,
            skipped: sum.skipped + part.skipped,
          }
        : sum;
    }, notices);
  }
  return {
    phase: "confirmed" as const,
    version: outcome.version,
    confirmedAt: outcome.confirmedAt,
    teamsPlaced: outcome.teams,
    prizeAwards: outcome.already ? 0 : (outcome.awards?.written ?? 0),
    /** Awards already marked paid that this confirmation changed or removed. */
    prizeAwardsToReview: outcome.already ? 0 : (outcome.awards?.flagged ?? 0),
    notices,
  };
}

/** Owner only: the role that may unlock confirmed results. */
export function mayReopenResults(actor: ApiActor): boolean {
  return actor.scopes.includes("*");
}

/**
 * Confirmed back to Finished (results open for correction), or with
 * `resumePlay` back to Live so a replayed match can be scored. The stored
 * placings stay as history; the next confirmation writes a new version.
 */
export async function reopenResults(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly reason: string;
    readonly resumePlay: boolean;
  },
) {
  await ownedEvent(input.organizationId, input.sessionId);
  return getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.execute(
      sql`select id from sessions where id = ${input.sessionId}::uuid for update`,
    );
    const [state] = await transaction
      .select()
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, input.sessionId))
      .limit(1);
    const [session] = await transaction
      .select({ status: sessions.status })
      .from(sessions)
      .where(eq(sessions.id, input.sessionId))
      .limit(1);
    const confirmed = Boolean(state?.resultsConfirmedAt);
    const finished =
      Boolean(state?.finishedAt) || session?.status === "completed";
    if (!confirmed) {
      if (!finished) {
        // Already playing again: the same answer, nothing written.
        if (session?.status === "live" || session?.status === "weather-hold")
          return {
            phase: "live" as const,
            version: state?.resultsVersion ?? 0,
          };
        throw new LiveError(
          "PRECONDITION_FAILED",
          "This event's results are not confirmed, so there is nothing to reopen.",
        );
      }
      if (!input.resumePlay)
        return {
          phase: "finished" as const,
          version: state?.resultsVersion ?? 0,
        };
    }
    await setFinished(transaction, input, input.sessionId, {
      resultsConfirmedAt: null,
      resultsConfirmedByPersonId: null,
      ...(input.resumePlay
        ? { finishedAt: null, finishedByPersonId: null }
        : {}),
    });
    if (input.resumePlay) {
      await transaction
        .update(sessions)
        .set({ status: "live", updatedAt: input.now })
        .where(eq(sessions.id, input.sessionId));
    }
    await audit(transaction, input, {
      action: "event.results_reopened",
      entityType: "session",
      entityId: input.sessionId,
      before: { confirmed },
      after: { resumePlay: input.resumePlay },
      reason: input.reason,
    });
    await bumpRevision(transaction, input.sessionId, input.now);
    return {
      phase: input.resumePlay ? ("live" as const) : ("finished" as const),
      version: state?.resultsVersion ?? 0,
    };
  });
}

/**
 * A published event nobody has entered goes back to draft. Refused once it
 * has an entry, a team, or a draw that went live.
 */
export async function unpublishEvent(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly reason: string;
  },
) {
  const session = await ownedEvent(input.organizationId, input.sessionId);
  if (session.status === "draft") {
    return { sessionId: input.sessionId, status: "draft" as const };
  }
  if (
    session.status !== "published" &&
    session.status !== "registration-open"
  ) {
    throw new LiveError(
      "PRECONDITION_FAILED",
      "Only an event that is published and has not started can be unpublished.",
    );
  }
  return getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.execute(
      sql`select id from sessions where id = ${input.sessionId}::uuid for update`,
    );
    const [entries, teams, draws] = await Promise.all([
      transaction
        .select({ id: registrations.id })
        .from(registrations)
        .where(
          and(
            eq(registrations.sessionId, input.sessionId),
            notInArray(registrations.status, ["cancelled", "refunded"]),
          ),
        )
        .limit(1),
      transaction
        .select({ id: teamEntries.id })
        .from(teamEntries)
        .innerJoin(
          registrations,
          eq(teamEntries.registrationId, registrations.id),
        )
        .where(
          and(
            eq(registrations.sessionId, input.sessionId),
            ne(teamEntries.status, "cancelled"),
          ),
        )
        .limit(1),
      transaction
        .select({ id: brackets.id })
        .from(brackets)
        .innerJoin(divisions, eq(brackets.divisionId, divisions.id))
        .where(
          and(
            eq(divisions.sessionId, input.sessionId),
            isNotNull(brackets.liveAt),
          ),
        )
        .limit(1),
    ]);
    if (entries.length > 0 || teams.length > 0) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "This event has entries, so it cannot be unpublished. Cancel it instead, which tells the people entered.",
      );
    }
    if (draws.length > 0) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "This event's draw is live, so it cannot be unpublished.",
      );
    }
    await transaction
      .update(sessions)
      .set({ status: "draft", publishedAt: null, updatedAt: input.now })
      .where(eq(sessions.id, input.sessionId));
    if (session.programId) {
      // The programme goes back to draft only when no session of it is public.
      const others = await transaction
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.programId, session.programId),
            ne(sessions.id, input.sessionId),
            ne(sessions.status, "draft"),
            ne(sessions.status, "cancelled"),
          ),
        )
        .limit(1);
      if (others.length === 0) {
        await transaction
          .update(programs)
          .set({ status: "draft", updatedAt: input.now })
          .where(eq(programs.id, session.programId));
      }
    }
    await audit(transaction, input, {
      action: "session.unpublished",
      entityType: "session",
      entityId: input.sessionId,
      before: { status: session.status },
      after: { status: "draft" },
      reason: input.reason,
    });
    return { sessionId: input.sessionId, status: "draft" as const };
  });
}

// --- The stored read -----------------------------------------------------------

const PUBLIC_STATUSES = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);

/** One query: the version of an event's final results. */
async function resultsVersion(where: { slug: string } | { sessionId: string }) {
  const condition =
    "sessionId" in where
      ? sql`s.id = ${where.sessionId}::uuid`
      : sql`s.slug = ${where.slug}`;
  const result = await getDatabase().execute(sql`
    select s.id as id, s.status as status,
           coalesce(e.results_version, 0) as version,
           e.results_confirmed_at as confirmed_at,
           e.finished_at as finished_at
      from sessions s left join live_event_state e on e.session_id = s.id
     where ${condition}
     limit 1`);
  const rows = (
    Array.isArray(result) ? result : (result as { rows: unknown[] }).rows
  ) as {
    id: string;
    status: string;
    version: number | string;
    confirmed_at: Date | string | null;
    finished_at: Date | string | null;
  }[];
  const row = rows[0];
  if (!row) return undefined;
  const confirmedAt = row.confirmed_at
    ? new Date(row.confirmed_at).toISOString()
    : undefined;
  const phase: EventPhase = confirmedAt
    ? "confirmed"
    : row.finished_at || row.status === "completed"
      ? "finished"
      : row.status === "live" || row.status === "weather-hold"
        ? "live"
        : "upcoming";
  return {
    sessionId: row.id,
    status: row.status,
    number: Number(row.version),
    phase,
    confirmedAt,
    /** Moves with every confirmation and every reopening. */
    version: `${Number(row.version)}.${phase}`,
  };
}

/**
 * Final placings as stored by the last confirmation. Used by the web, the
 * apps and prize money. Before confirmation (and while results are
 * reopened) there are no final placings: `divisions` is empty and `phase`
 * says why. Pollable: an unchanged version costs one query.
 */
export async function loadFinalResults(input: {
  readonly slug: string;
  readonly version?: string;
  readonly audience?: LiveAudience;
}) {
  const head = await resultsVersion({ slug: input.slug });
  if (!head || !PUBLIC_STATUSES.has(head.status)) {
    throw new LiveError("NOT_FOUND", "This event was not found.");
  }
  if (input.version && input.version === head.version) {
    return { changed: false as const, version: head.version };
  }
  const base = {
    changed: true as const,
    version: head.version,
    phase: head.phase,
    resultsVersion: head.number,
    ...(head.confirmedAt ? { confirmedAt: head.confirmedAt } : {}),
  };
  if (head.phase !== "confirmed") return { ...base, divisions: [] };
  const database = getDatabase();
  const [rows, event] = await Promise.all([
    database
      .select()
      .from(liveFinalResults)
      .where(
        and(
          eq(liveFinalResults.sessionId, head.sessionId),
          eq(liveFinalResults.version, head.number),
        ),
      ),
    loadLiveEvent({ sessionId: head.sessionId }, "published"),
  ]);
  if (!event) return { ...base, divisions: [] };
  const audience = input.audience ?? "public";
  return {
    ...base,
    divisions: event.divisions.map((division) => {
      const teams = new Map(division.teams.map((team) => [team.id, team]));
      const seedOf = (teamId: string) => teams.get(teamId)?.seed ?? 0;
      return {
        id: division.id,
        name: division.name,
        placings: rows
          .filter(
            (row) => row.divisionId === division.id && teams.has(row.teamId),
          )
          .sort(
            (left, right) =>
              left.place - right.place ||
              seedOf(left.teamId) - seedOf(right.teamId),
          )
          .map((row) => ({
            place: row.place,
            tied: row.tied,
            team: teamRefOf(event, teams.get(row.teamId)!, audience),
          })),
      };
    }),
  };
}
