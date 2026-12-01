/**
 * Duna Live (LIVE-API-2): point-by-point scoring by the match's scorekeeper.
 *
 * Every entry goes to the one point log (`rally_events`) through the match
 * service's `appendMatchEvents`, behind the scorekeeper gate in
 * ./scorekeeper.ts. Nothing here keeps a second score: a point, an undo,
 * the end of a set and the end of a match are entries in that log, and a
 * final score reaches the bracket through the same hook as before.
 *
 * The reads are cheap to poll: the match's version is one query, and an
 * unchanged version answers `{ changed: false }`.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  matches,
  rallyEvents,
} from "@duna/db";
import {
  createUndoEvent,
  foldScore,
  standardBeachFormat,
  type MatchFormat,
  type ScoreEvent,
  type ScoreState,
} from "@duna/league-engine";
import { asc, eq, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import type { LiveResultInput } from "../../contracts/live";
import {
  MatchServiceError,
  appendMatchEvents,
  storeMatchStartWeather,
  type ScoreEventEnvelope,
} from "../../match-service";
import { previewResultOf, recordMatchResult } from "./advance";
import { settleAfterResult } from "./hooks";
import { loadLiveEvent } from "./load";
import {
  cardContext,
  matchCard,
  resolveDivision,
  scorekeeperRef,
} from "./model";
import { deliverQuietly, queueLiveNotices } from "./notify";
import {
  SCORING_REFUSALS,
  capacityOf,
  claimRefusal,
  claimScoring,
  endScorekeeperForMatch,
  isStale,
  loadScoringContext,
  lockScoringToStaff,
  markMatchActivity,
  releaseScoring,
  removeScorekeeper,
  scoringHeartbeat,
  type Displaced,
  type ScoringContext,
  type ScoringRefusal,
  type WriteMeta,
} from "./scorekeeper";
import { audit, bumpRevision, type LiveWriteContext } from "./store";
import { loadMatchStreams, streamsStampOf, streamsStampSql } from "./streams";
import {
  LIVE_POLICY,
  LiveError,
  type LiveScorekeeperCapacity,
  type LiveScorekeeperSurface,
} from "./types";

/** The apps send a heartbeat this often while the score sheet is open. */
export const SCORING_HEARTBEAT_SECONDS = 30;

function formatOf(match: typeof matches.$inferSelect): MatchFormat {
  const stored = (match.format ?? {}) as Partial<MatchFormat>;
  return {
    ...standardBeachFormat,
    ...stored,
    scoringSystem: stored.scoringSystem === "sideout" ? "sideout" : "rally",
  };
}

/** The match service's refusals, in Duna Live's error. */
async function throughPointLog<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (!(error instanceof MatchServiceError)) throw error;
    throw new LiveError(
      error.code === "MATCH_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "PARTICIPANT_REQUIRED"
          ? "FORBIDDEN"
          : error.code === "DEVICE_MISMATCH" ||
              error.code === "EVENT_SEQUENCE_CONFLICT"
            ? "CONFLICT"
            : "PRECONDITION_FAILED",
      error.message,
    );
  }
}

interface PointLog {
  readonly events: readonly ScoreEvent[];
  readonly format: MatchFormat;
  readonly score: ScoreState;
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
  /** Rally entries with when they were received, oldest first. */
  readonly rows: readonly (typeof rallyEvents.$inferSelect)[];
}

async function loadPointLog(
  match: typeof matches.$inferSelect,
): Promise<PointLog> {
  const rows = await getDatabase()
    .select()
    .from(rallyEvents)
    .where(eq(rallyEvents.matchId, match.id))
    .orderBy(asc(rallyEvents.sequence));
  const events = rows.flatMap((row) => {
    const payload = row.payload as Partial<ScoreEvent>;
    return typeof payload?.id === "string" &&
      typeof payload.type === "string" &&
      typeof payload.occurredAt === "string"
      ? [payload as ScoreEvent]
      : [];
  });
  const format = formatOf(match);
  return {
    events,
    format,
    score: foldScore(events, format),
    nextSequence: (rows.at(-1)?.sequence ?? 0) + 1,
    nextMonotonicCounter: (rows.at(-1)?.monotonicCounter ?? 0) + 1,
    rows,
  };
}

/**
 * A match's scoring version, in one query. It moves with the match row,
 * every entry in the point log, every scorekeeper change and the staff lock.
 */
export async function loadScoringVersion(
  matchId: string,
  now: Date = new Date(),
): Promise<string | undefined> {
  const result = await getDatabase().execute(sql`
    select
      m.status as status,
      (extract(epoch from m.updated_at) * 1000)::bigint as match_at,
      (select count(*) from rally_events r where r.match_id = m.id) as entries,
      (select count(*) from live_scorekeepers k where k.match_id = m.id) as keepers,
      coalesce((select (extract(epoch from max(coalesce(k.ended_at, k.claimed_at))) * 1000)::bigint
                  from live_scorekeepers k where k.match_id = m.id), 0) as keeper_at,
      coalesce((select (extract(epoch from s.updated_at) * 1000)::bigint
                  from live_match_state s where s.match_id = m.id), 0) as state_at,
      ${streamsStampSql(now)}
    from matches m
    where m.id = ${matchId}::uuid
    limit 1`);
  const rows = (
    Array.isArray(result) ? result : (result as { rows: unknown[] }).rows
  ) as Record<string, unknown>[];
  const row = rows[0];
  if (!row) return undefined;
  return [
    row.status,
    row.match_at,
    row.entries,
    row.keepers,
    row.keeper_at,
    row.state_at,
    // STREAMS: a stream appearing, ending or going away moves the version.
    streamsStampOf(row),
  ]
    .map((value) => String(value))
    .join(".");
}

async function cardFor(
  context: ScoringContext,
  audience: "public" | "player" | "staff",
) {
  const event = await loadLiveEvent(
    { sessionId: context.sessionId },
    audience === "staff" ? "operator" : "published",
  );
  const division = event?.divisions.find(
    (candidate) => candidate.id === context.divisionId,
  );
  const match = division?.matches.find(
    (candidate) => candidate.id === context.match.id,
  );
  if (!event || !division || !match) return undefined;
  return {
    event,
    card: matchCard(
      cardContext(event, audience),
      resolveDivision(division),
      match,
    ),
    match,
  };
}

const PUBLIC_STATUSES = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);

async function eventMatch(matchId: string): Promise<ScoringContext> {
  const context = await loadScoringContext(matchId);
  if (!context) {
    throw new LiveError(
      "NOT_FOUND",
      "This match is not part of an event's current draw.",
    );
  }
  return context;
}

/**
 * The score sheet for a signed-in person: the point log, the score, who is
 * keeping score, whether this person is (or may become) the scorekeeper,
 * and if their turn ended, how. Names follow the event's rules.
 */
export async function loadScoringState(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly deviceId?: string;
  readonly version?: string;
  readonly now: Date;
}) {
  const version = await loadScoringVersion(input.matchId);
  if (!version) throw new LiveError("NOT_FOUND", "This match was not found.");
  if (input.version && input.version === version) {
    return { changed: false as const, version };
  }
  const context = await eventMatch(input.matchId);
  const capacity = await capacityOf(input.actor, context);
  const audience = capacity === "staff" ? "staff" : "player";
  if (audience !== "staff" && !PUBLIC_STATUSES.has(context.sessionStatus)) {
    throw new LiveError("NOT_FOUND", "This match was not found.");
  }
  const [found, log, standing] = await Promise.all([
    cardFor(context, audience),
    loadPointLog(context.match),
    scoringHeartbeatless(input.matchId, input.actor.personId),
  ]);
  if (!found) throw new LiveError("NOT_FOUND", "This match was not found.");
  const active = context.active;
  const mine = active?.personId === input.actor.personId;
  let refusal: ScoringRefusal | undefined = claimRefusal({
    context,
    capacity,
    adult: input.actor.ageBand === "adult",
  });
  if (!refusal && active && !mine && !isStale(active.lastSeenAt, input.now))
    refusal = "taken";
  return {
    changed: true as const,
    version,
    match: found.card,
    format: log.format,
    events: [...log.events],
    score: log.score,
    nextSequence: log.nextSequence,
    nextMonotonicCounter: log.nextMonotonicCounter,
    scoreAccess: context.scoreAccess,
    lockedToStaff: context.lockedToStaff,
    you: {
      capacity,
      scorekeeper: mine,
      ...(mine && input.deviceId
        ? { thisDevice: active!.deviceId === input.deviceId }
        : {}),
      ...(!mine && standing ? { ended: standing } : {}),
    },
    claim: {
      allowed: !refusal,
      ...(refusal
        ? { refusal, message: SCORING_REFUSALS[refusal].message }
        : {}),
      ...(active && !mine && found.match.scorekeeper
        ? {
            heldBy: scorekeeperRef(
              found.event,
              found.match.scorekeeper,
              audience,
            ),
            replaceableAt: new Date(
              active.lastSeenAt.getTime() +
                LIVE_POLICY.scorekeeperStaleMinutes * 60_000,
            ).toISOString(),
          }
        : {}),
    },
    staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
    heartbeatSeconds: SCORING_HEARTBEAT_SECONDS,
  };
}

/** How a person's last turn at this match ended, without touching it. */
async function scoringHeartbeatless(matchId: string, personId: string) {
  const result = await getDatabase().execute(sql`
    select ended_reason as reason, ended_at as at
      from live_scorekeepers
     where match_id = ${matchId}::uuid and person_id = ${personId}::uuid
     order by claimed_at desc
     limit 1`);
  const rows = (
    Array.isArray(result) ? result : (result as { rows: unknown[] }).rows
  ) as { reason: string | null; at: Date | string | null }[];
  const row = rows[0];
  if (!row?.reason || !row.at) return undefined;
  return {
    reason: row.reason as Displaced["reason"],
    at: new Date(row.at).toISOString(),
  };
}

/**
 * Point by point for anyone: the match card, the score, and the last
 * points won. No name beyond the event's public naming rules, and never
 * who sent which point.
 */
export async function loadPublicMatchScoring(input: {
  readonly matchId: string;
  readonly version?: string;
  readonly now?: Date;
}) {
  const version = await loadScoringVersion(input.matchId, input.now);
  if (!version) throw new LiveError("NOT_FOUND", "This match was not found.");
  if (input.version && input.version === version) {
    return { changed: false as const, version };
  }
  const context = await loadScoringContext(input.matchId);
  if (!context || !PUBLIC_STATUSES.has(context.sessionStatus)) {
    throw new LiveError("NOT_FOUND", "This match was not found.");
  }
  const [found, log, streams] = await Promise.all([
    cardFor(context, "public"),
    loadPointLog(context.match),
    loadMatchStreams({
      matchId: input.matchId,
      ...(input.now ? { now: input.now } : {}),
    }),
  ]);
  if (!found) throw new LiveError("NOT_FOUND", "This match was not found.");
  const undone = new Set(
    log.events.flatMap((event) =>
      event.type === "undo" ? [event.targetEventId] : [],
    ),
  );
  const points = log.events
    .flatMap((event) =>
      event.type === "rally-won" && !undone.has(event.id)
        ? [{ winner: event.winner, at: event.occurredAt }]
        : [],
    )
    .slice(-40);
  return {
    changed: true as const,
    version,
    match: found.card,
    score: log.score,
    points,
    streams,
  };
}

// --- The scorekeeper's writes -------------------------------------------------

export async function tellDisplaced(
  displaced: Displaced | undefined,
  now: Date,
): Promise<void> {
  if (!displaced) return;
  // One in-app notice, to the displaced scorekeeper only. The two teams are
  // not told: the change is in the match's public activity line.
  await queueLiveNotices({
    organizationId: displaced.organizationId,
    sessionId: displaced.sessionId,
    trigger: "scorekeeper-displaced",
    matchId: displaced.matchId,
    dedupeKey: `scorekeeper-displaced:${displaced.reason}:${displaced.rowId}`,
    playerIds: [displaced.personId],
    now,
  });
  await deliverQuietly(displaced.sessionId, now);
}

function claimAnswer(
  claim: Awaited<ReturnType<typeof claimScoring>>,
  version: string,
) {
  return {
    matchId: claim.context.match.id,
    version,
    scorekeeper: true as const,
    capacity: claim.scorekeeper.capacity as LiveScorekeeperCapacity,
    surface: claim.scorekeeper.surface as LiveScorekeeperSurface,
    started: claim.started,
    replaced: Boolean(claim.displaced),
    staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
    heartbeatSeconds: SCORING_HEARTBEAT_SECONDS,
  };
}

export async function claimMatchScoring(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly matchId: string;
    readonly deviceId: string;
    readonly surface: LiveScorekeeperSurface;
    readonly initialServer?: "A" | "B";
    readonly mode?: "claim" | "takeover";
    readonly reason?: string;
  },
) {
  const claim = await claimScoring({ ...input, mode: input.mode ?? "claim" });
  if (claim.started) {
    await storeMatchStartWeather({
      matchId: input.matchId,
      ...(claim.context.match.venueId
        ? { venueId: claim.context.match.venueId }
        : {}),
      now: input.now,
    });
  }
  await tellDisplaced(claim.displaced, input.now);
  return claimAnswer(claim, (await loadScoringVersion(input.matchId)) ?? "0");
}

export async function releaseMatchScoring(
  input: WriteMeta & { readonly actor: ApiActor; readonly matchId: string },
) {
  const released = await releaseScoring(input);
  return { released: released.released };
}

export async function heartbeat(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly deviceId: string;
  readonly now: Date;
}) {
  const state = await scoringHeartbeat({
    personId: input.actor.personId,
    matchId: input.matchId,
    deviceId: input.deviceId,
    now: input.now,
  });
  return {
    scorekeeper: state.active,
    ...(state.ended ? { ended: state.ended } : {}),
    staleAfterMinutes: LIVE_POLICY.scorekeeperStaleMinutes,
  };
}

interface AppendInput extends WriteMeta {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly deviceId: string;
  readonly surface: LiveScorekeeperSurface;
}

function written(
  result: Awaited<ReturnType<typeof appendMatchEvents>>,
  version: string,
) {
  const ended = result.scoring.status !== "live";
  return {
    accepted: result.accepted,
    version,
    score: result.scoring.score,
    nextSequence: result.scoring.nextSequence,
    nextMonotonicCounter: result.scoring.nextMonotonicCounter,
    /** The match has a final score: no more entries are taken. */
    ended,
    matchStatus: result.scoring.status,
  };
}

async function append(
  input: AppendInput,
  envelopes: readonly ScoreEventEnvelope[],
) {
  const result = await throughPointLog(() =>
    appendMatchEvents({
      actor: input.actor,
      matchId: input.matchId,
      deviceId: input.deviceId,
      events: envelopes,
      surface: input.surface,
      requestId: input.requestId,
      ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
      now: input.now,
    }),
  );
  return written(result, (await loadScoringVersion(input.matchId)) ?? "0");
}

/**
 * Send entries from the scoring device's queue, oldest first: points,
 * timeouts and undos, each with the sequence the device gave it. An entry
 * already stored is skipped, so a retry is safe.
 */
export async function recordPoints(
  input: AppendInput & { readonly entries: readonly ScoreEventEnvelope[] },
) {
  await eventMatch(input.matchId);
  for (const entry of input.entries) {
    if (
      entry.event.type !== "rally-won" &&
      entry.event.type !== "timeout" &&
      entry.event.type !== "technical-timeout-completed" &&
      entry.event.type !== "undo"
    ) {
      throw new LiveError(
        "BAD_REQUEST",
        "Only points, timeouts and undos are sent this way. End a set or a match with its own action.",
      );
    }
  }
  return append(input, input.entries);
}

/** One entry the server numbers itself. Repeating the same `eventId` is a no-op. */
async function appendOne(
  input: AppendInput & { readonly eventId: string },
  build: (log: PointLog) => ScoreEvent,
) {
  const context = await eventMatch(input.matchId);
  const log = await loadPointLog(context.match);
  if (log.events.some((event) => event.id === input.eventId)) {
    return {
      accepted: 0,
      version: (await loadScoringVersion(input.matchId)) ?? "0",
      score: log.score,
      nextSequence: log.nextSequence,
      nextMonotonicCounter: log.nextMonotonicCounter,
      ended: context.match.status !== "live",
      matchStatus: context.match.status,
    };
  }
  return append(input, [
    {
      sequence: log.nextSequence,
      monotonicCounter: log.nextMonotonicCounter,
      event: build(log),
    },
  ]);
}

/** Take back the last point, timeout or retirement. */
export async function undoPoint(
  input: AppendInput & {
    readonly eventId: string;
    readonly occurredAt: string;
  },
) {
  return appendOne(input, (log) => {
    const undo = createUndoEvent(log.events, {
      id: input.eventId,
      occurredAt: input.occurredAt,
    });
    if (!undo) throw new LiveError("CONFLICT", "There is nothing to undo.");
    return undo;
  });
}

/**
 * Close the set in play at the score it stands at, for the team ahead (a
 * time cap, or a set the point log did not close by itself).
 */
export async function endSet(
  input: AppendInput & {
    readonly eventId: string;
    readonly occurredAt: string;
  },
) {
  return appendOne(input, (log) => {
    const current = log.score.sets[log.score.setIndex];
    if (log.score.status !== "live" || !current) {
      throw new LiveError("CONFLICT", "There is no set in play to end.");
    }
    if (current.a === current.b) {
      throw new LiveError(
        "CONFLICT",
        `A set cannot end level at ${current.a}-${current.b}. Record the next point first.`,
      );
    }
    return {
      id: input.eventId,
      type: "set-score-recorded",
      setIndex: log.score.setIndex,
      a: current.a,
      b: current.b,
      final: true,
      occurredAt: input.occurredAt,
    };
  });
}

export type EndMatchHow =
  /** The next point, if it would end the match. */
  | { readonly kind: "point"; readonly winner: "A" | "B" }
  /** Closing the set in play at its score, if that would end the match. */
  | { readonly kind: "set" }
  /** A team stops: the other team wins. */
  | { readonly kind: "retirement"; readonly side: "A" | "B" };

function eventFor(
  how: EndMatchHow,
  log: PointLog,
  id: string,
  occurredAt: string,
): ScoreEvent | undefined {
  if (how.kind === "point")
    return { id, type: "rally-won", winner: how.winner, occurredAt };
  if (how.kind === "retirement")
    return {
      id,
      type: "match-forfeited",
      winner: how.side === "A" ? "B" : "A",
      occurredAt,
    };
  const current = log.score.sets[log.score.setIndex];
  if (!current || current.a === current.b) return undefined;
  return {
    id,
    type: "set-score-recorded",
    setIndex: log.score.setIndex,
    a: current.a,
    b: current.b,
    final: true,
    occurredAt,
  };
}

/**
 * Before the entry that would end the match: the final score it gives and,
 * through the existing result preview, what advances. Writes nothing.
 */
export async function previewEndMatch(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly how: EndMatchHow;
  readonly now: Date;
}) {
  const context = await eventMatch(input.matchId);
  const capacity = await capacityOf(input.actor, context);
  const log = await loadPointLog(context.match);
  const event = eventFor(
    input.how,
    log,
    "00000000-0000-4000-8000-000000000000",
    input.now.toISOString(),
  );
  const after = event
    ? foldScore([...log.events, event], log.format)
    : log.score;
  const ends = after.status === "complete" || after.status === "forfeit";
  if (!ends || !context.match.teamAId || !context.match.teamBId) {
    return {
      endsMatch: false as const,
      score: after,
      standsAtOnce: false,
    };
  }
  const result: LiveResultInput =
    after.status === "forfeit"
      ? {
          kind: "forfeit",
          forfeitTeamId:
            after.winner === "A"
              ? context.match.teamBId
              : context.match.teamAId,
        }
      : {
          kind: "score",
          sets: after.sets
            .filter((set) => set.winner)
            .map((set) => [set.a, set.b] as [number, number]),
        };
  const event_ = await loadLiveEvent(
    { sessionId: context.sessionId },
    "operator",
  );
  const audience = capacity === "staff" ? "staff" : "player";
  const preview = event_
    ? previewResultOf(event_, input.matchId, result, input.now, audience)
    : undefined;
  return {
    endsMatch: true as const,
    score: after,
    winnerTeamId:
      after.winner === "A" ? context.match.teamAId : context.match.teamBId,
    /**
     * Club staff and the officiating team: the bracket moves at once. A
     * player in the match or another member: it waits for the other team to
     * confirm, or for the desk.
     */
    standsAtOnce: (
      LIVE_POLICY.officialCapacities as readonly string[]
    ).includes(capacity),
    ...(preview
      ? {
          // Outside the club's staff, teams are named on the match cards
          // only (a junior is "First L." there).
          downstream:
            audience === "staff"
              ? preview.downstream
              : preview.downstream.map((entry) => ({
                  match: entry.match,
                  change: entry.change,
                  before: {},
                  after: {},
                })),
          blocked: preview.blocked,
        }
      : {}),
  };
}

/**
 * End the match: a retirement, or closing the last set at its score. (The
 * point that wins the match ends it by itself; `previewEndMatch` shows
 * what follows before it is sent.) Advancement is the existing one.
 */
export async function endMatch(
  input: AppendInput & {
    readonly eventId: string;
    readonly occurredAt: string;
    readonly how: Exclude<EndMatchHow, { kind: "point" }>;
  },
) {
  return appendOne(input, (log) => {
    const event = eventFor(input.how, log, input.eventId, input.occurredAt);
    const after = event
      ? foldScore([...log.events, event], log.format)
      : log.score;
    if (!event || (after.status !== "complete" && after.status !== "forfeit")) {
      const current = log.score.sets[log.score.setIndex];
      throw new LiveError(
        "CONFLICT",
        `The score is not final yet${current ? ` (${current.a}-${current.b} in set ${log.score.setIndex + 1})` : ""}. End the set, record a retirement, or ask the desk to enter the result.`,
      );
    }
    return event;
  });
}

// --- The club -----------------------------------------------------------------

/**
 * Club staff become the scorekeeper, whoever was. The earlier scorekeeper
 * is told; entries they had not sent can only be put aside.
 */
export async function takeOverScoring(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly matchId: string;
    readonly deviceId: string;
    readonly surface: LiveScorekeeperSurface;
    readonly initialServer?: "A" | "B";
    readonly reason?: string;
  },
) {
  const context = await loadScoringContext(input.matchId);
  if (!context || context.organizationId !== input.organizationId) {
    throw new LiveError("NOT_FOUND", "This match was not found.");
  }
  return claimMatchScoring({ ...input, mode: "takeover" });
}

export async function removeMatchScorekeeper(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly matchId: string;
    readonly reason: string;
  },
) {
  const removed = await removeScorekeeper({
    ...input,
    actorPersonId: input.actor.personId,
  });
  await tellDisplaced(removed.displaced, input.now);
  return { removed: removed.removed };
}

export async function lockMatchScoring(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly matchId: string;
    readonly locked: boolean;
    readonly reason: string;
  },
) {
  const locked = await lockScoringToStaff({
    ...input,
    actorPersonId: input.actor.personId,
  });
  await tellDisplaced(locked.displaced, input.now);
  return {
    lockedToStaff: locked.locked,
    scorekeeperRemoved: Boolean(locked.displaced),
  };
}

export type OverrideTarget =
  | { readonly kind: "current-set"; readonly a: number; readonly b: number }
  | {
      readonly kind: "result";
      readonly result: LiveResultInput;
      readonly previewHash: string;
    };

/**
 * The club sets the score: the points of the set in play (an entry in the
 * point log, in the staff member's name), or the whole result (the
 * director's result that stands, which ends the match and moves the
 * bracket). The scorekeeper keeps their turn after a set-score override;
 * their device reloads the log.
 */
export async function overrideScore(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly matchId: string;
    readonly target: OverrideTarget;
    readonly reason: string;
  },
) {
  const context = await loadScoringContext(input.matchId);
  if (!context || context.organizationId !== input.organizationId) {
    throw new LiveError("NOT_FOUND", "This match was not found.");
  }
  if (context.finished && input.target.kind === "current-set") {
    throw new LiveError(
      "PRECONDITION_FAILED",
      "This event is finished, so scoring is closed.",
    );
  }
  const write: LiveWriteContext = {
    organizationId: input.organizationId,
    actorPersonId: input.actor.personId,
    requestId: input.requestId,
    ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
    now: input.now,
  };
  const mark = (kind: "current-set" | "result") =>
    getTransactionalDatabase().transaction(async (transaction) => {
      await markMatchActivity(transaction, {
        matchId: input.matchId,
        organizationId: context.organizationId,
        sessionId: context.sessionId,
        kind: "score-overridden",
        capacity: "staff",
        now: input.now,
      });
      await audit(transaction, write, {
        action: "match.score_overridden",
        entityType: "match",
        entityId: input.matchId,
        after: { kind },
        reason: input.reason,
      });
      await bumpRevision(transaction, context.sessionId, input.now);
    });
  if (input.target.kind === "result") {
    const recorded = await recordMatchResult({
      ...write,
      matchId: input.matchId,
      result: input.target.result,
      previewHash: input.target.previewHash,
      reason: input.reason,
    });
    await endScorekeeperForMatch({
      matchId: input.matchId,
      reason: "match_ended",
      now: input.now,
    });
    await mark("result");
    const settled = await settleAfterResult(write, {
      sessionId: recorded.sessionId,
      matchId: recorded.matchId,
      winnerTeamId: recorded.winnerTeamId,
    });
    return {
      kind: "result" as const,
      match: recorded.match,
      revision: recorded.revision,
      downstream: recorded.downstream,
      autoAssigned: settled.autoAssigned,
    };
  }
  const { a, b } = input.target;
  if (context.match.status !== "live") {
    throw new LiveError(
      "CONFLICT",
      "Only a match in play has a set score to change. Enter or correct its result instead.",
    );
  }
  const log = await loadPointLog(context.match);
  const result = await throughPointLog(() =>
    appendMatchEvents({
      actor: input.actor,
      matchId: input.matchId,
      deviceId: `override:${input.actor.personId}`,
      staffOverride: true,
      events: [
        {
          sequence: log.nextSequence,
          monotonicCounter: log.nextMonotonicCounter,
          event: {
            id: crypto.randomUUID(),
            type: "set-score-recorded",
            setIndex: log.score.setIndex,
            a,
            b,
            occurredAt: input.now.toISOString(),
          },
        },
      ],
      requestId: input.requestId,
      ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
      now: input.now,
    }),
  );
  await mark("current-set");
  const version = (await loadScoringVersion(input.matchId)) ?? "0";
  return { kind: "current-set" as const, ...written(result, version) };
}
