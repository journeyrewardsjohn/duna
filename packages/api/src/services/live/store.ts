/**
 * Duna Live: the small database helpers every write shares (ownership,
 * the change counter, audit rows).
 */
import {
  auditLog,
  brackets,
  divisions,
  eventTypes,
  getDatabase,
  getTransactionalDatabase,
  liveEventState,
  matches,
  programs,
  sessions,
  venues,
} from "@duna/db";
import { desc, eq, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { findLiveSession, type LiveReader } from "./load";
import { LiveError } from "./types";

export type LiveTx = Parameters<
  Parameters<ReturnType<typeof getTransactionalDatabase>["transaction"]>[0]
>[0];

/** A transaction as the loaders read it. */
export const reader = (transaction: LiveTx) =>
  transaction as unknown as LiveReader;

export interface LiveWriteContext {
  readonly organizationId: string;
  readonly actorPersonId?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export function writeContext(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): LiveWriteContext {
  return {
    organizationId: input.organizationId,
    actorPersonId: input.actor.personId,
    requestId: input.requestId,
    ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
    now: input.now,
  };
}

/** The club's event, or NOT_FOUND (another club's id looks like a missing one). */
export async function ownedEvent(organizationId: string, sessionId: string) {
  const found = await findLiveSession({ sessionId });
  if (!found || found.organizationId !== organizationId) {
    throw new LiveError("NOT_FOUND", "This event was not found.");
  }
  return found.session;
}

export async function ownedMatch(organizationId: string, matchId: string) {
  const [row] = await getDatabase()
    .select({
      match: matches,
      division: divisions,
      session: sessions,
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
  if (!row || row.organizationId !== organizationId) {
    throw new LiveError("NOT_FOUND", "This match was not found.");
  }
  return row;
}

export async function ownedDivision(
  organizationId: string,
  divisionId: string,
) {
  const [row] = await getDatabase()
    .select({
      division: divisions,
      session: sessions,
      organizationId: sql<
        string | null
      >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
    })
    .from(divisions)
    .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(divisions.id, divisionId))
    .limit(1);
  if (!row || row.organizationId !== organizationId) {
    throw new LiveError("NOT_FOUND", "This division was not found.");
  }
  return row;
}

/** The latest draw of a division: the only one results advance. */
export async function latestBracket(database: LiveReader, divisionId: string) {
  const [row] = await database
    .select()
    .from(brackets)
    .where(eq(brackets.divisionId, divisionId))
    .orderBy(desc(brackets.version))
    .limit(1);
  return row;
}

/** Raises the event's change counter so a poll sees that something moved. */
export async function bumpRevision(
  transaction: LiveTx,
  sessionId: string,
  now: Date,
): Promise<void> {
  await transaction
    .insert(liveEventState)
    .values({ sessionId, revision: 1, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: liveEventState.sessionId,
      set: {
        revision: sql`${liveEventState.revision} + 1`,
        updatedAt: now,
      },
    });
}

export async function audit(
  transaction: LiveTx,
  context: LiveWriteContext,
  entry: {
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string;
    readonly before?: unknown;
    readonly after?: unknown;
    readonly reason: string;
  },
): Promise<void> {
  await transaction.insert(auditLog).values({
    organizationId: context.organizationId,
    actorPersonId: context.actorPersonId,
    actorType: context.actorPersonId ? "person" : "system",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    ...(entry.before !== undefined
      ? { beforeHash: stableHash(entry.before) }
      : {}),
    ...(entry.after !== undefined
      ? { afterHash: stableHash(entry.after) }
      : {}),
    reason: entry.reason,
    traceId: context.requestId,
    ipAddress: context.ipAddress,
    createdAt: context.now,
  });
}
