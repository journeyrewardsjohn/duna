/**
 * Duna Live (LIVE-API-2): who keeps score of a match.
 *
 * A match has at most one scorekeeper at a time: a signed-in person, with
 * the capacity they keep score in (club staff, the officiating team, a
 * player in the match, or any other Duna member), the surface they use and
 * the device their entries come from. The event says who may keep score;
 * the club can take scoring over, remove a scorekeeper, or lock a match to
 * staff.
 *
 * This is the one gate in front of the point log (`rally_events`) for a
 * match that belongs to an event: the scoring procedures in ./scoring.ts
 * and the older `startMatchScoring` / `appendMatchEvents` procedures all
 * pass through `claimScoring` and `scorekeeperGate`. The one-device rule is
 * unchanged: the scorekeeper's device is the match's scoring device.
 *
 * Nothing here imports the match service (it imports this file).
 */
import {
  brackets,
  divisions,
  eventTypes,
  getDatabase,
  getTransactionalDatabase,
  liveEventState,
  liveMatchState,
  livePersonSettings,
  liveScorekeepers,
  matches,
  organizationMemberships,
  people,
  programs,
  rallyEvents,
  sessions,
  teamMembers,
  teams,
  venues,
} from "@duna/db";
import type { ScoreEvent } from "@duna/league-engine";
import type { PersonRole } from "@duna/core";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { scopesForRoles } from "../../role-scopes";
import { juniorBySettings, type LiveReader } from "./load";
import { audit, bumpRevision, reader, type LiveTx } from "./store";
import {
  LIVE_POLICY,
  LiveError,
  type LiveMatchActivityKind,
  type LiveScoreAccess,
  type LiveScorekeeperCapacity,
  type LiveScorekeeperSurface,
} from "./types";

export type ScorekeeperEndReason =
  | "released"
  | "taken_over"
  | "removed"
  | "replaced_stale"
  | "locked_to_staff"
  | "match_ended"
  | "event_finished";

/** Why a person cannot keep score: stable words for the screens to branch on. */
export type ScoringRefusal =
  | "event_finished"
  | "match_not_playable"
  | "taken"
  | "locked_to_staff"
  | "staff_only"
  | "entrants_and_officials_only"
  | "adult_required";

export interface ScoringActor {
  readonly personId: string;
  readonly organizationId?: string;
  readonly scopes: readonly string[];
  readonly ageBand: ApiActor["ageBand"];
}

type ScorekeeperRow = typeof liveScorekeepers.$inferSelect;

export interface ScoringContext {
  readonly match: typeof matches.$inferSelect;
  readonly divisionId: string;
  readonly divisionName: string;
  readonly sessionId: string;
  readonly sessionStatus: string;
  readonly organizationId: string;
  readonly scoreAccess: LiveScoreAccess;
  readonly finished: boolean;
  readonly lockedToStaff: boolean;
  readonly officiatingTeamId?: string;
  readonly junior: boolean;
  readonly teamAIds: readonly string[];
  readonly teamBIds: readonly string[];
  readonly officiatingIds: readonly string[];
  readonly active?: ScorekeeperRow;
}

const organizationOfSession = sql<
  string | null
>`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`;

/**
 * A match as the scorekeeper rules read it, or undefined when it is not a
 * match of an event's current draw (a pickup match, an earlier draw).
 */
export async function loadScoringContext(
  matchId: string,
  database: LiveReader = getDatabase(),
): Promise<ScoringContext | undefined> {
  const [row] = await database
    .select({
      match: matches,
      divisionId: divisions.id,
      divisionName: divisions.name,
      divisionSettings: divisions.settings,
      sessionId: sessions.id,
      sessionStatus: sessions.status,
      organizationId: organizationOfSession,
    })
    .from(matches)
    .innerJoin(divisions, eq(matches.divisionId, divisions.id))
    .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(matches.id, matchId))
    .limit(1);
  if (!row?.match.bracketId || !row.organizationId) return undefined;
  const [latest] = await database
    .select({ id: brackets.id })
    .from(brackets)
    .where(eq(brackets.divisionId, row.divisionId))
    .orderBy(desc(brackets.version))
    .limit(1);
  if (!latest || latest.id !== row.match.bracketId) return undefined;
  if ((row.match.format as Record<string, unknown>).voided) return undefined;
  const [eventStateRows, matchStateRows, activeRows, minorRows] =
    await Promise.all([
      database
        .select()
        .from(liveEventState)
        .where(eq(liveEventState.sessionId, row.sessionId))
        .limit(1),
      database
        .select()
        .from(liveMatchState)
        .where(eq(liveMatchState.matchId, matchId))
        .limit(1),
      database
        .select()
        .from(liveScorekeepers)
        .where(
          and(
            eq(liveScorekeepers.matchId, matchId),
            isNull(liveScorekeepers.endedAt),
          ),
        )
        .limit(1),
      database
        .select({ id: people.id })
        .from(teams)
        .innerJoin(teamMembers, eq(teamMembers.teamId, teams.id))
        .innerJoin(people, eq(people.id, teamMembers.personId))
        .where(
          and(eq(teams.divisionId, row.divisionId), eq(people.isMinor, true)),
        )
        .limit(1),
    ]);
  const officiatingTeamId = matchStateRows[0]?.officiatingTeamId ?? undefined;
  const teamIds = [
    row.match.teamAId,
    row.match.teamBId,
    officiatingTeamId,
  ].filter((id): id is string => Boolean(id));
  const members = teamIds.length
    ? await database
        .select({ teamId: teamMembers.teamId, personId: teamMembers.personId })
        .from(teamMembers)
        .where(inArray(teamMembers.teamId, teamIds))
    : [];
  const of = (teamId: string | null | undefined) =>
    teamId
      ? members.filter((m) => m.teamId === teamId).map((m) => m.personId)
      : [];
  const eventState = eventStateRows[0];
  return {
    match: row.match,
    divisionId: row.divisionId,
    divisionName: row.divisionName,
    sessionId: row.sessionId,
    sessionStatus: row.sessionStatus,
    organizationId: row.organizationId,
    scoreAccess:
      (eventState?.scoreAccess as LiveScoreAccess | undefined) ??
      LIVE_POLICY.defaultScoreAccess,
    finished:
      Boolean(eventState?.finishedAt) ||
      row.sessionStatus === "completed" ||
      row.sessionStatus === "cancelled",
    lockedToStaff: matchStateRows[0]?.scoringLockedToStaff ?? false,
    ...(officiatingTeamId ? { officiatingTeamId } : {}),
    junior: juniorBySettings(row.divisionSettings) || minorRows.length > 0,
    teamAIds: of(row.match.teamAId),
    teamBIds: of(row.match.teamBId),
    officiatingIds: of(officiatingTeamId),
    ...(activeRows[0] ? { active: activeRows[0] } : {}),
  };
}

const holdsScore = (scopes: readonly string[]) =>
  scopes.includes("*") || scopes.includes("matches:score");

/** Whether this person is club staff who may score, in this club. */
async function isScoringStaff(
  actor: ScoringActor,
  organizationId: string,
  database: LiveReader,
): Promise<boolean> {
  if (actor.organizationId === organizationId && holdsScore(actor.scopes))
    return true;
  // Signed in to the Player app, a staff member carries no club context:
  // their membership still says what they may do.
  const rows = await database
    .select({
      role: organizationMemberships.role,
      scopes: organizationMemberships.scopes,
    })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.personId, actor.personId),
        eq(organizationMemberships.active, true),
      ),
    );
  return rows.some((row) =>
    holdsScore([...scopesForRoles([row.role as PersonRole]), ...row.scopes]),
  );
}

export async function capacityOf(
  actor: ScoringActor,
  context: ScoringContext,
  database: LiveReader = getDatabase(),
): Promise<LiveScorekeeperCapacity> {
  if (await isScoringStaff(actor, context.organizationId, database))
    return "staff";
  if (context.officiatingIds.includes(actor.personId))
    return "officiating_team";
  if (
    context.teamAIds.includes(actor.personId) ||
    context.teamBIds.includes(actor.personId)
  )
    return "entrant";
  return "member";
}

const PLAYABLE = new Set(["scheduled", "warmup", "live"]);

export function isStale(lastSeenAt: Date, now: Date): boolean {
  return (
    now.getTime() - lastSeenAt.getTime() >
    LIVE_POLICY.scorekeeperStaleMinutes * 60_000
  );
}

/**
 * Whether this person may become the scorekeeper now, ignoring who holds
 * the match (that is `taken`, decided by the caller with the clock).
 */
export function claimRefusal(input: {
  readonly context: ScoringContext;
  readonly capacity: LiveScorekeeperCapacity;
  readonly adult: boolean;
}): ScoringRefusal | undefined {
  const { context, capacity } = input;
  if (context.finished) return "event_finished";
  // LIVE-FINISH: a published schedule shows matches before the event is
  // live. Players and members keep score once it is; staff may start early.
  if (
    capacity !== "staff" &&
    context.sessionStatus !== "live" &&
    context.sessionStatus !== "weather-hold"
  )
    return "match_not_playable";
  if (
    !PLAYABLE.has(context.match.status) ||
    !context.match.teamAId ||
    !context.match.teamBId ||
    (context.match.format as Record<string, unknown>).kobHeat === true
  )
    return "match_not_playable";
  if (capacity === "staff") return undefined;
  if (context.lockedToStaff) return "locked_to_staff";
  if (context.scoreAccess === "staff_only") return "staff_only";
  if (context.scoreAccess === "entrants_and_officials" && capacity === "member")
    return "entrants_and_officials_only";
  if (context.junior && capacity === "member" && !input.adult)
    return "adult_required";
  return undefined;
}

/** How each refusal is said, and the error it is raised as. */
export const SCORING_REFUSALS: Readonly<
  Record<
    ScoringRefusal,
    { readonly code: LiveError["code"]; readonly message: string }
  >
> = {
  event_finished: {
    code: "PRECONDITION_FAILED",
    message: "This event is finished, so scoring is closed.",
  },
  match_not_playable: {
    code: "CONFLICT",
    message:
      "This match cannot be scored now: the event must be live, and the match needs both teams and no result yet.",
  },
  taken: {
    code: "CONFLICT",
    message: "Someone else is keeping score of this match.",
  },
  locked_to_staff: {
    code: "FORBIDDEN",
    message: "The club has locked this match: only club staff keep its score.",
  },
  staff_only: {
    code: "FORBIDDEN",
    message: "At this event only club staff keep score.",
  },
  entrants_and_officials_only: {
    code: "FORBIDDEN",
    message:
      "At this event the score is kept by the players in the match, the officiating team or club staff.",
  },
  adult_required: {
    code: "FORBIDDEN",
    message:
      "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult.",
  },
};

function refuse(refusal: ScoringRefusal, message?: string): never {
  const entry = SCORING_REFUSALS[refusal];
  throw new LiveError(entry.code, message ?? entry.message);
}

/**
 * A person's name as another signed-in person may read it: a junior is
 * "First L."; a person hidden from event search is not named.
 */
export async function scorekeeperDisplayName(
  personId: string,
  database: LiveReader = getDatabase(),
): Promise<string | undefined> {
  const [row] = await database
    .select({
      displayName: people.displayName,
      givenName: people.givenName,
      familyName: people.familyName,
      isMinor: people.isMinor,
      hidden: livePersonSettings.hideFromEventSearch,
    })
    .from(people)
    .leftJoin(livePersonSettings, eq(livePersonSettings.personId, people.id))
    .where(eq(people.id, personId))
    .limit(1);
  if (!row || row.hidden) return undefined;
  if (!row.isMinor) return row.displayName;
  const first = (row.givenName ?? row.displayName.split(/\s+/)[0] ?? "").trim();
  const last = (
    row.familyName ??
    (row.displayName.trim().split(/\s+/).length > 1
      ? row.displayName.trim().split(/\s+/).at(-1)!
      : "")
  ).trim();
  return `${first}${last ? ` ${last[0]!.toUpperCase()}.` : ""}`.trim();
}

const CAPACITY_WORDS: Readonly<Record<LiveScorekeeperCapacity, string>> = {
  staff: "club staff",
  officiating_team: "the officiating team",
  entrant: "a player in the match",
  member: "a Duna member",
};

async function takenMessage(
  row: ScorekeeperRow,
  database: LiveReader,
): Promise<string> {
  const name = await scorekeeperDisplayName(row.personId, database);
  return name
    ? `${name} is keeping score of this match.`
    : `Someone else is keeping score of this match (${CAPACITY_WORDS[row.capacity as LiveScorekeeperCapacity]}).`;
}

async function setActivity(
  transaction: LiveTx,
  context: ScoringContext,
  kind: LiveMatchActivityKind,
  capacity: LiveScorekeeperCapacity | undefined,
  now: Date,
): Promise<void> {
  await transaction
    .insert(liveMatchState)
    .values({
      matchId: context.match.id,
      organizationId: context.organizationId,
      sessionId: context.sessionId,
      activityKind: kind,
      activityCapacity: capacity ?? null,
      activityAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: liveMatchState.matchId,
      set: {
        activityKind: kind,
        activityCapacity: capacity ?? null,
        activityAt: now,
        updatedAt: now,
      },
    });
}

export interface WriteMeta {
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

const auditContext = (
  context: ScoringContext,
  actorPersonId: string | undefined,
  meta: WriteMeta,
) => ({
  organizationId: context.organizationId,
  ...(actorPersonId ? { actorPersonId } : {}),
  requestId: meta.requestId,
  ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
  now: meta.now,
});

/** Ends the active scorekeeper of a match, inside the caller's transaction. */
export async function endScorekeeper(
  transaction: LiveTx,
  input: {
    readonly matchId: string;
    readonly reason: ScorekeeperEndReason;
    readonly endedByPersonId?: string;
    readonly now: Date;
  },
): Promise<ScorekeeperRow | undefined> {
  const [ended] = await transaction
    .update(liveScorekeepers)
    .set({
      endedAt: input.now,
      endedReason: input.reason,
      endedByPersonId: input.endedByPersonId ?? null,
    })
    .where(
      and(
        eq(liveScorekeepers.matchId, input.matchId),
        isNull(liveScorekeepers.endedAt),
      ),
    )
    .returning();
  return ended;
}

export interface Displaced {
  readonly rowId: string;
  readonly personId: string;
  readonly reason: ScorekeeperEndReason;
  readonly sessionId: string;
  readonly organizationId: string;
  readonly matchId: string;
}

export interface ClaimResult {
  readonly context: ScoringContext;
  readonly scorekeeper: ScorekeeperRow;
  /** False when this person already held the match from this device. */
  readonly changed: boolean;
  readonly started: boolean;
  /** The scorekeeper this claim replaced, to be told. */
  readonly displaced?: Displaced;
}

/**
 * Become the scorekeeper of a match. `takeover` is the club's: it replaces
 * whoever is keeping score. A plain claim is refused while another person
 * holds the match and is not stale. Starting a scheduled match writes the
 * point log's first entry. Safe to repeat.
 */
export async function claimScoring(
  input: WriteMeta & {
    readonly actor: ScoringActor;
    readonly matchId: string;
    readonly deviceId: string;
    readonly surface: LiveScorekeeperSurface;
    readonly initialServer?: "A" | "B";
    readonly mode: "claim" | "takeover";
    readonly reason?: string;
  },
): Promise<ClaimResult> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const database = reader(transaction);
    await transaction.execute(
      sql`select id from matches where id = ${input.matchId}::uuid for update`,
    );
    const context = await loadScoringContext(input.matchId, database);
    if (!context) {
      throw new LiveError(
        "NOT_FOUND",
        "This match is not part of an event's current draw.",
      );
    }
    const capacity = await capacityOf(input.actor, context, database);
    if (input.mode === "takeover" && capacity !== "staff") {
      throw new LiveError(
        "FORBIDDEN",
        "Only club staff who may score can take over scoring.",
      );
    }
    const [self] = await database
      .select({ isMinor: people.isMinor })
      .from(people)
      .where(eq(people.id, input.actor.personId))
      .limit(1);
    const refusal = claimRefusal({
      context,
      capacity,
      adult: input.actor.ageBand === "adult" && self?.isMinor !== true,
    });
    if (refusal) refuse(refusal);
    const current = context.active;
    let displaced: Displaced | undefined;
    if (current) {
      if (current.personId === input.actor.personId) {
        if (current.deviceId === input.deviceId) {
          await transaction
            .update(liveScorekeepers)
            .set({ lastSeenAt: input.now })
            .where(eq(liveScorekeepers.id, current.id));
          return {
            context,
            scorekeeper: { ...current, lastSeenAt: input.now },
            changed: false,
            started: false,
          };
        }
        // The same person on another device: that device becomes the
        // scoring device; the old one's unsent entries can only be put aside.
        const [moved] = await transaction
          .update(liveScorekeepers)
          .set({
            deviceId: input.deviceId,
            surface: input.surface,
            lastSeenAt: input.now,
          })
          .where(eq(liveScorekeepers.id, current.id))
          .returning();
        await transaction
          .update(matches)
          .set({ authoritativeDeviceId: input.deviceId, updatedAt: input.now })
          .where(eq(matches.id, input.matchId));
        await audit(
          transaction,
          auditContext(context, input.actor.personId, input),
          {
            action: "match.scorekeeper_device_moved",
            entityType: "match",
            entityId: input.matchId,
            after: { surface: input.surface },
            reason: "The scorekeeper moved to another device.",
          },
        );
        await bumpRevision(transaction, context.sessionId, input.now);
        return {
          context,
          scorekeeper: moved!,
          changed: true,
          started: false,
        };
      }
      const reason: ScorekeeperEndReason | undefined =
        input.mode === "takeover"
          ? "taken_over"
          : isStale(current.lastSeenAt, input.now)
            ? "replaced_stale"
            : undefined;
      if (!reason) refuse("taken", await takenMessage(current, database));
      const ended = await endScorekeeper(transaction, {
        matchId: input.matchId,
        reason,
        endedByPersonId: input.actor.personId,
        now: input.now,
      });
      if (ended) {
        displaced = {
          rowId: ended.id,
          personId: ended.personId,
          reason,
          sessionId: context.sessionId,
          organizationId: context.organizationId,
          matchId: input.matchId,
        };
      }
    }
    const starting = context.match.status !== "live";
    if (starting) {
      await transaction
        .update(matches)
        .set({
          status: "live",
          startedAt: context.match.startedAt ?? input.now,
          authoritativeDeviceId: input.deviceId,
          assignedScorekeeperPersonId: input.actor.personId,
          updatedAt: input.now,
        })
        .where(eq(matches.id, input.matchId));
      const [first] = await database
        .select({ id: rallyEvents.id })
        .from(rallyEvents)
        .where(eq(rallyEvents.matchId, input.matchId))
        .limit(1);
      if (!first) {
        const startEvent: ScoreEvent = {
          id: crypto.randomUUID(),
          type: "match-started",
          initialServer: input.initialServer ?? "A",
          occurredAt: input.now.toISOString(),
        };
        await transaction.insert(rallyEvents).values({
          matchId: input.matchId,
          reportedByPersonId: input.actor.personId,
          sequence: 1,
          deviceId: input.deviceId,
          monotonicCounter: 1,
          eventType: "match-started",
          payload: startEvent,
          wallClockAt: input.now,
          receivedAt: input.now,
        });
      }
    } else {
      await transaction
        .update(matches)
        .set({
          authoritativeDeviceId: input.deviceId,
          assignedScorekeeperPersonId: input.actor.personId,
          updatedAt: input.now,
        })
        .where(eq(matches.id, input.matchId));
    }
    const [scorekeeper] = await transaction
      .insert(liveScorekeepers)
      .values({
        organizationId: context.organizationId,
        sessionId: context.sessionId,
        matchId: input.matchId,
        personId: input.actor.personId,
        capacity,
        surface: input.surface,
        deviceId: input.deviceId,
        claimedAt: input.now,
        lastSeenAt: input.now,
        createdAt: input.now,
      })
      .returning();
    const activity: LiveMatchActivityKind =
      input.mode === "takeover" && displaced
        ? "scoring-taken-over"
        : displaced || !starting
          ? "scorekeeper-changed"
          : "scorekeeper-started";
    await setActivity(transaction, context, activity, capacity, input.now);
    await audit(
      transaction,
      auditContext(context, input.actor.personId, input),
      {
        action:
          input.mode === "takeover"
            ? "match.scoring_taken_over"
            : "match.scorekeeper_claimed",
        entityType: "match",
        entityId: input.matchId,
        ...(displaced
          ? { before: { ended: displaced.rowId, reason: displaced.reason } }
          : {}),
        after: { capacity, surface: input.surface, started: starting },
        reason:
          input.reason ??
          (input.mode === "takeover"
            ? "The club took over scoring of this match."
            : displaced
              ? "The earlier scorekeeper had sent nothing for a while and was replaced."
              : "A signed-in person became the scorekeeper of this match."),
      },
    );
    await bumpRevision(transaction, context.sessionId, input.now);
    return {
      context,
      scorekeeper: scorekeeper!,
      changed: true,
      started: starting,
      ...(displaced ? { displaced } : {}),
    };
  });
}

/** The scorekeeper stops keeping score. The match stays in play. */
export async function releaseScoring(
  input: WriteMeta & {
    readonly actor: ScoringActor;
    readonly matchId: string;
  },
): Promise<{ readonly released: boolean; readonly sessionId?: string }> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const context = await loadScoringContext(
      input.matchId,
      reader(transaction),
    );
    if (!context?.active || context.active.personId !== input.actor.personId)
      return {
        released: false,
        ...(context ? { sessionId: context.sessionId } : {}),
      };
    await endScorekeeper(transaction, {
      matchId: input.matchId,
      reason: "released",
      endedByPersonId: input.actor.personId,
      now: input.now,
    });
    await transaction
      .update(matches)
      .set({
        authoritativeDeviceId: null,
        assignedScorekeeperPersonId: null,
        updatedAt: input.now,
      })
      .where(eq(matches.id, input.matchId));
    await setActivity(
      transaction,
      context,
      "scorekeeper-changed",
      undefined,
      input.now,
    );
    await audit(
      transaction,
      auditContext(context, input.actor.personId, input),
      {
        action: "match.scorekeeper_released",
        entityType: "match",
        entityId: input.matchId,
        reason: "The scorekeeper stopped keeping score.",
      },
    );
    await bumpRevision(transaction, context.sessionId, input.now);
    return { released: true, sessionId: context.sessionId };
  });
}

export interface ScorekeeperStanding {
  readonly active: boolean;
  /** Why this person is no longer the scorekeeper. */
  readonly ended?: {
    readonly reason: ScorekeeperEndReason;
    readonly at: string;
  };
}

async function standingOf(
  database: LiveReader,
  matchId: string,
  personId: string,
): Promise<ScorekeeperStanding> {
  const [last] = await database
    .select({
      endedAt: liveScorekeepers.endedAt,
      endedReason: liveScorekeepers.endedReason,
    })
    .from(liveScorekeepers)
    .where(
      and(
        eq(liveScorekeepers.matchId, matchId),
        eq(liveScorekeepers.personId, personId),
      ),
    )
    .orderBy(desc(liveScorekeepers.claimedAt))
    .limit(1);
  if (!last?.endedAt || !last.endedReason) return { active: false };
  return {
    active: false,
    ended: {
      reason: last.endedReason as ScorekeeperEndReason,
      at: last.endedAt.toISOString(),
    },
  };
}

/**
 * "Still here": one write. Answers whether this person, on this device, is
 * still the scorekeeper, and if not, how that ended.
 */
export async function scoringHeartbeat(input: {
  readonly personId: string;
  readonly matchId: string;
  readonly deviceId: string;
  readonly now: Date;
}): Promise<ScorekeeperStanding> {
  const database = getDatabase();
  const touched = await database
    .update(liveScorekeepers)
    .set({ lastSeenAt: input.now })
    .where(
      and(
        eq(liveScorekeepers.matchId, input.matchId),
        eq(liveScorekeepers.personId, input.personId),
        eq(liveScorekeepers.deviceId, input.deviceId),
        isNull(liveScorekeepers.endedAt),
      ),
    )
    .returning({ id: liveScorekeepers.id });
  if (touched[0]) return { active: true };
  return standingOf(database, input.matchId, input.personId);
}

const ENDED_WORDS: Readonly<Record<ScorekeeperEndReason, string>> = {
  released: "You stopped keeping score of this match.",
  taken_over:
    "The club took over scoring of this match. Entries not sent from this device can only be put aside.",
  removed:
    "The club removed you as scorekeeper of this match. Entries not sent from this device can only be put aside.",
  replaced_stale:
    "Someone else took over the score after this device sent nothing for a while. Entries not sent from it can only be put aside.",
  locked_to_staff:
    "The club locked this match to its own staff. Entries not sent from this device can only be put aside.",
  match_ended: "This match has ended.",
  event_finished: "This event is finished, so scoring is closed.",
};

const NO_TURN_WORDS =
  "Nobody is keeping score of this match. Start keeping score to send points.";

/**
 * The gate in front of every entry sent to the point log.
 *
 * - Not a match of an event's current draw: `not-event`, and the older
 *   rules of the caller apply.
 * - The active scorekeeper on their device: passes (and counts as a
 *   heartbeat).
 * - Nobody is keeping score: refused. Sending never claims the turn; only
 *   an explicit claim does (`claimScoring`, which the older
 *   `startMatchScoring` also goes through). Otherwise a scorekeeper the
 *   club removed would be put back by their phone's next queued send
 *   (FINDINGS F6, Scoring.tla `FixNoImplicitClaim`). The sender is told
 *   how their own turn ended, if it did.
 * - Anyone else is refused, with how their own turn ended if it did.
 */
export async function scorekeeperGate(
  input: WriteMeta & {
    readonly actor: ScoringActor;
    readonly matchId: string;
    readonly deviceId: string;
    /** For a sender who becomes the scorekeeper by sending. */
    readonly surface: LiveScorekeeperSurface;
  },
): Promise<"not-event" | ScoringContext> {
  const database = getDatabase();
  const context = await loadScoringContext(input.matchId, database);
  if (!context) return "not-event";
  const active = context.active;
  if (!active) {
    if (context.match.status !== "live") refuse("match_not_playable");
    const own = await standingOf(database, input.matchId, input.actor.personId);
    throw new LiveError(
      "CONFLICT",
      own.ended ? ENDED_WORDS[own.ended.reason] : NO_TURN_WORDS,
    );
  }
  if (active.personId !== input.actor.personId) {
    const own = await standingOf(database, input.matchId, input.actor.personId);
    throw new LiveError(
      "CONFLICT",
      own.ended
        ? ENDED_WORDS[own.ended.reason]
        : await takenMessage(active, database),
    );
  }
  if (active.deviceId !== input.deviceId) {
    throw new LiveError(
      "CONFLICT",
      "This match is being scored from your other device. That device's score stands; entries not sent from this one can only be put aside.",
    );
  }
  if (context.finished) refuse("event_finished");
  await database
    .update(liveScorekeepers)
    .set({ lastSeenAt: input.now })
    .where(eq(liveScorekeepers.id, active.id));
  return context;
}

/** After the last entry: the scorekeeper's turn ends with the match. */
export async function endScorekeeperForMatch(input: {
  readonly matchId: string;
  readonly reason: ScorekeeperEndReason;
  readonly now: Date;
}): Promise<void> {
  await getDatabase()
    .update(liveScorekeepers)
    .set({ endedAt: input.now, endedReason: input.reason })
    .where(
      and(
        eq(liveScorekeepers.matchId, input.matchId),
        isNull(liveScorekeepers.endedAt),
      ),
    );
}

// --- The club ----------------------------------------------------------------

async function ownedScoringContext(
  transaction: LiveTx,
  organizationId: string,
  matchId: string,
): Promise<ScoringContext> {
  const context = await loadScoringContext(matchId, reader(transaction));
  if (!context || context.organizationId !== organizationId) {
    throw new LiveError("NOT_FOUND", "This match was not found.");
  }
  return context;
}

/** Remove whoever is keeping score. Nothing to do when nobody is. */
export async function removeScorekeeper(
  input: WriteMeta & {
    readonly organizationId: string;
    readonly actorPersonId: string;
    readonly matchId: string;
    readonly reason: string;
  },
): Promise<{
  readonly removed: boolean;
  readonly sessionId: string;
  readonly displaced?: Displaced;
}> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const context = await ownedScoringContext(
      transaction,
      input.organizationId,
      input.matchId,
    );
    const ended = await endScorekeeper(transaction, {
      matchId: input.matchId,
      reason: "removed",
      endedByPersonId: input.actorPersonId,
      now: input.now,
    });
    if (!ended) return { removed: false, sessionId: context.sessionId };
    await transaction
      .update(matches)
      .set({
        authoritativeDeviceId: null,
        assignedScorekeeperPersonId: null,
        updatedAt: input.now,
      })
      .where(eq(matches.id, input.matchId));
    await setActivity(
      transaction,
      context,
      "scorekeeper-removed",
      undefined,
      input.now,
    );
    await audit(
      transaction,
      auditContext(context, input.actorPersonId, input),
      {
        action: "match.scorekeeper_removed",
        entityType: "match",
        entityId: input.matchId,
        before: { ended: ended.id, capacity: ended.capacity },
        reason: input.reason,
      },
    );
    await bumpRevision(transaction, context.sessionId, input.now);
    return {
      removed: true,
      sessionId: context.sessionId,
      displaced: {
        rowId: ended.id,
        personId: ended.personId,
        reason: "removed",
        sessionId: context.sessionId,
        organizationId: context.organizationId,
        matchId: input.matchId,
      },
    };
  });
}

/**
 * Only club staff may keep score of this match (or anyone the event's rule
 * allows again). Locking ends a scorekeeper who is not staff.
 */
export async function lockScoringToStaff(
  input: WriteMeta & {
    readonly organizationId: string;
    readonly actorPersonId: string;
    readonly matchId: string;
    readonly locked: boolean;
    readonly reason: string;
  },
): Promise<{
  readonly locked: boolean;
  readonly sessionId: string;
  readonly displaced?: Displaced;
}> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const context = await ownedScoringContext(
      transaction,
      input.organizationId,
      input.matchId,
    );
    if (context.lockedToStaff === input.locked) {
      return { locked: input.locked, sessionId: context.sessionId };
    }
    await transaction
      .insert(liveMatchState)
      .values({
        matchId: input.matchId,
        organizationId: context.organizationId,
        sessionId: context.sessionId,
        scoringLockedToStaff: input.locked,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: liveMatchState.matchId,
        set: { scoringLockedToStaff: input.locked, updatedAt: input.now },
      });
    let displaced: Displaced | undefined;
    if (input.locked && context.active && context.active.capacity !== "staff") {
      const ended = await endScorekeeper(transaction, {
        matchId: input.matchId,
        reason: "locked_to_staff",
        endedByPersonId: input.actorPersonId,
        now: input.now,
      });
      if (ended) {
        await transaction
          .update(matches)
          .set({
            authoritativeDeviceId: null,
            assignedScorekeeperPersonId: null,
            updatedAt: input.now,
          })
          .where(eq(matches.id, input.matchId));
        await setActivity(
          transaction,
          context,
          "scorekeeper-removed",
          undefined,
          input.now,
        );
        displaced = {
          rowId: ended.id,
          personId: ended.personId,
          reason: "locked_to_staff",
          sessionId: context.sessionId,
          organizationId: context.organizationId,
          matchId: input.matchId,
        };
      }
    }
    await audit(
      transaction,
      auditContext(context, input.actorPersonId, input),
      {
        action: input.locked
          ? "match.scoring_locked_to_staff"
          : "match.scoring_unlocked",
        entityType: "match",
        entityId: input.matchId,
        before: { locked: context.lockedToStaff },
        after: { locked: input.locked },
        reason: input.reason,
      },
    );
    await bumpRevision(transaction, context.sessionId, input.now);
    return {
      locked: input.locked,
      sessionId: context.sessionId,
      ...(displaced ? { displaced } : {}),
    };
  });
}

/** The event's "Who may keep score" as it stands (the default until set). */
export async function loadScoreAccess(input: {
  readonly sessionId: string;
}): Promise<{ readonly scoreAccess: LiveScoreAccess }> {
  const [current] = await getDatabase()
    .select({ scoreAccess: liveEventState.scoreAccess })
    .from(liveEventState)
    .where(eq(liveEventState.sessionId, input.sessionId))
    .limit(1);
  return {
    scoreAccess:
      (current?.scoreAccess as LiveScoreAccess | undefined) ??
      LIVE_POLICY.defaultScoreAccess,
  };
}

/** The event's "Who may keep score". Applies to claims from now on. */
export async function setScoreAccess(
  input: WriteMeta & {
    readonly organizationId: string;
    readonly actorPersonId: string;
    readonly sessionId: string;
    readonly access: LiveScoreAccess;
  },
): Promise<{ readonly scoreAccess: LiveScoreAccess }> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const [current] = await transaction
      .select({ scoreAccess: liveEventState.scoreAccess })
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, input.sessionId))
      .limit(1);
    const before = current?.scoreAccess ?? LIVE_POLICY.defaultScoreAccess;
    if (before === input.access) return { scoreAccess: input.access };
    await transaction
      .insert(liveEventState)
      .values({
        sessionId: input.sessionId,
        scoreAccess: input.access,
        updatedByPersonId: input.actorPersonId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: liveEventState.sessionId,
        set: {
          scoreAccess: input.access,
          updatedByPersonId: input.actorPersonId,
          updatedAt: input.now,
        },
      });
    await audit(
      transaction,
      {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        requestId: input.requestId,
        ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
        now: input.now,
      },
      {
        action: "event.score_access_changed",
        entityType: "session",
        entityId: input.sessionId,
        before: { scoreAccess: before },
        after: { scoreAccess: input.access },
        reason: "A person changed who may keep score at this event.",
      },
    );
    await bumpRevision(transaction, input.sessionId, input.now);
    return { scoreAccess: input.access };
  });
}

/**
 * The team the schedule assigns to officiate a match (or none). Its players
 * keep score as `officiating_team`.
 */
export async function assignOfficiatingTeam(
  input: WriteMeta & {
    readonly organizationId: string;
    readonly actorPersonId: string;
    readonly matchId: string;
    readonly teamId?: string;
  },
): Promise<{ readonly matchId: string; readonly officiatingTeamId?: string }> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const context = await ownedScoringContext(
      transaction,
      input.organizationId,
      input.matchId,
    );
    if (input.teamId) {
      if (
        input.teamId === context.match.teamAId ||
        input.teamId === context.match.teamBId
      ) {
        throw new LiveError(
          "BAD_REQUEST",
          "A team cannot officiate its own match.",
        );
      }
      const [team] = await transaction
        .select({ id: teams.id })
        .from(teams)
        .innerJoin(divisions, eq(teams.divisionId, divisions.id))
        .where(
          and(
            eq(teams.id, input.teamId),
            eq(divisions.sessionId, context.sessionId),
          ),
        )
        .limit(1);
      if (!team) {
        throw new LiveError("NOT_FOUND", "This team is not in this event.");
      }
    }
    if ((context.officiatingTeamId ?? undefined) === input.teamId) {
      return {
        matchId: input.matchId,
        ...(input.teamId ? { officiatingTeamId: input.teamId } : {}),
      };
    }
    await transaction
      .insert(liveMatchState)
      .values({
        matchId: input.matchId,
        organizationId: context.organizationId,
        sessionId: context.sessionId,
        officiatingTeamId: input.teamId ?? null,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: liveMatchState.matchId,
        set: { officiatingTeamId: input.teamId ?? null, updatedAt: input.now },
      });
    await audit(
      transaction,
      auditContext(context, input.actorPersonId, input),
      {
        action: "match.officiating_team_assigned",
        entityType: "match",
        entityId: input.matchId,
        before: { teamId: context.officiatingTeamId ?? null },
        after: { teamId: input.teamId ?? null },
        reason: "A person chose the team that officiates this match.",
      },
    );
    await bumpRevision(transaction, context.sessionId, input.now);
    return {
      matchId: input.matchId,
      ...(input.teamId ? { officiatingTeamId: input.teamId } : {}),
    };
  });
}

/** Marks the match's public activity line, inside the caller's transaction. */
export async function markMatchActivity(
  transaction: LiveTx,
  input: {
    readonly matchId: string;
    readonly organizationId: string;
    readonly sessionId: string;
    readonly kind: LiveMatchActivityKind;
    readonly capacity?: LiveScorekeeperCapacity;
    readonly now: Date;
  },
): Promise<void> {
  await transaction
    .insert(liveMatchState)
    .values({
      matchId: input.matchId,
      organizationId: input.organizationId,
      sessionId: input.sessionId,
      activityKind: input.kind,
      activityCapacity: input.capacity ?? null,
      activityAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: liveMatchState.matchId,
      set: {
        activityKind: input.kind,
        activityCapacity: input.capacity ?? null,
        activityAt: input.now,
        updatedAt: input.now,
      },
    });
}
