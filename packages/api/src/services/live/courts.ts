/**
 * Duna Live: courts. Assigning a match to a court (never double-booking a
 * court or a team), the "next free court" proposal (applied only by a
 * person, or by Duna when the event's auto-assign switch is on), and calling
 * the teams to a court.
 */
import {
  courts,
  getDatabase,
  getTransactionalDatabase,
  guardianships,
  liveCourtCallRecipients,
  liveCourtCalls,
  liveEventState,
  liveScheduleChanges,
  matches,
  people,
  venues,
} from "@duna/db";
import { proposeCourtAssignments } from "@duna/league-engine";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { loadLiveEvent } from "./load";
import { deskIndex, playersOfMatch, resolveEvent } from "./model";
import {
  audit,
  bumpRevision,
  ownedEvent,
  ownedMatch,
  reader,
  type LiveTx,
  type LiveWriteContext,
} from "./store";
import { LiveError, type LiveEvent } from "./types";

export interface ScheduleChange {
  readonly matchId: string;
  readonly changeIds: readonly {
    readonly id: string;
    readonly kind: "court" | "time";
  }[];
  readonly courtId?: string;
  readonly scheduledAt?: string;
}

async function lockEvent(transaction: LiveTx, sessionId: string) {
  await transaction.execute(
    sql`select id from sessions where id = ${sessionId}::uuid for update`,
  );
}

function courtName(event: LiveEvent, courtId: string): string {
  return (
    event.courts.find((court) => court.id === courtId)?.name ?? "That court"
  );
}

/** One assignment inside a transaction that already holds the event lock. */
async function assignInTransaction(
  transaction: LiveTx,
  context: LiveWriteContext,
  event: LiveEvent,
  input: {
    readonly matchId: string;
    readonly courtId: string;
    readonly scheduledAt?: Date;
    readonly reason: string;
    readonly source: "director" | "auto-assign";
  },
): Promise<ScheduleChange> {
  const resolved = resolveEvent(event);
  const index = deskIndex(event, resolved, "staff");
  const desk = index.matches.find((match) => match.id === input.matchId);
  const row = event.divisions
    .flatMap((division) => division.matches)
    .find((match) => match.id === input.matchId);
  if (!desk || !row) {
    throw new LiveError("CONFLICT", "This match belongs to an earlier draw.");
  }
  if (desk.state === "decided" || desk.state === "cancelled") {
    throw new LiveError(
      "CONFLICT",
      "This match is over, so it cannot be moved to a court.",
    );
  }
  if (row.status !== "scheduled") {
    throw new LiveError(
      "CONFLICT",
      "This match has started. Finish or stop it before moving it.",
    );
  }
  if (!event.courts.some((court) => court.id === input.courtId)) {
    throw new LiveError("BAD_REQUEST", "Choose a court at this event's venue.");
  }
  const time = input.scheduledAt?.toISOString() ?? row.scheduledAt;
  const others = index.matches.filter((match) => match.id !== input.matchId);
  // A court holds one match at a time.
  const onCourt = others.find(
    (match) => match.state === "on-court" && match.courtId === input.courtId,
  );
  if (onCourt && (!time || input.source === "auto-assign")) {
    throw new LiveError(
      "CONFLICT",
      `${courtName(event, input.courtId)} has a match on it now. Give this match a time, or choose another court.`,
    );
  }
  const sameSlot = time
    ? others.find(
        (match) =>
          match.courtId === input.courtId &&
          match.scheduledAt === time &&
          (match.state === "ready" ||
            match.state === "waiting" ||
            match.state === "on-court"),
      )
    : undefined;
  if (sameSlot) {
    throw new LiveError(
      "CONFLICT",
      `${courtName(event, input.courtId)} already has ${index.cardOf.get(sameSlot.id)?.label ?? "a match"} at that time.`,
    );
  }
  // A team plays one match at a time.
  const teamIds = new Set(desk.teamIds);
  const busy = others.find(
    (match) =>
      match.teamIds.some((teamId) => teamIds.has(teamId)) &&
      ((match.state === "on-court" && !time) ||
        (time !== undefined &&
          match.scheduledAt === time &&
          (match.state === "ready" || match.state === "on-court"))),
  );
  if (busy) {
    throw new LiveError(
      "CONFLICT",
      busy.state === "on-court"
        ? "One of these teams is on a court now."
        : "One of these teams has another match at that time.",
    );
  }
  const courtChanged = row.courtId !== input.courtId;
  const timeChanged =
    input.scheduledAt !== undefined &&
    row.scheduledAt !== input.scheduledAt.toISOString();
  if (!courtChanged && !timeChanged) {
    return {
      matchId: input.matchId,
      changeIds: [],
      courtId: input.courtId,
      ...(row.scheduledAt ? { scheduledAt: row.scheduledAt } : {}),
    };
  }
  const updated = await transaction
    .update(matches)
    .set({
      courtId: input.courtId,
      ...(event.session.venueId ? { venueId: event.session.venueId } : {}),
      ...(input.scheduledAt ? { scheduledAt: input.scheduledAt } : {}),
      updatedAt: context.now,
    })
    .where(and(eq(matches.id, input.matchId), eq(matches.status, "scheduled")))
    .returning({ id: matches.id });
  if (!updated[0]) {
    throw new LiveError("CONFLICT", "This match started a moment ago.");
  }
  const changeIds: { id: string; kind: "court" | "time" }[] = [];
  for (const kind of ["court", "time"] as const) {
    if (kind === "court" ? !courtChanged : !timeChanged) continue;
    const id = crypto.randomUUID();
    changeIds.push({ id, kind });
    await transaction.insert(liveScheduleChanges).values({
      id,
      organizationId: context.organizationId,
      sessionId: event.session.id,
      matchId: input.matchId,
      kind,
      source: input.source,
      fromCourtId: row.courtId,
      toCourtId: input.courtId,
      fromScheduledAt: row.scheduledAt ? new Date(row.scheduledAt) : undefined,
      toScheduledAt:
        input.scheduledAt ??
        (row.scheduledAt ? new Date(row.scheduledAt) : undefined),
      reason: input.reason,
      actorPersonId: context.actorPersonId,
      createdAt: context.now,
    });
  }
  await audit(transaction, context, {
    action: "match.schedule_updated",
    entityType: "match",
    entityId: input.matchId,
    before: { courtId: row.courtId, scheduledAt: row.scheduledAt },
    after: { courtId: input.courtId, scheduledAt: time },
    reason: input.reason,
  });
  return {
    matchId: input.matchId,
    changeIds,
    courtId: input.courtId,
    ...(time ? { scheduledAt: time } : {}),
  };
}

export async function assignMatchToCourt(
  input: LiveWriteContext & {
    readonly matchId: string;
    readonly courtId: string;
    readonly scheduledAt?: Date;
    readonly reason: string;
  },
): Promise<{ sessionId: string; changes: ScheduleChange[] }> {
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const [court] = await getDatabase()
    .select({ id: courts.id })
    .from(courts)
    .innerJoin(venues, eq(courts.venueId, venues.id))
    .where(
      and(
        eq(courts.id, input.courtId),
        eq(venues.organizationId, input.organizationId),
      ),
    )
    .limit(1);
  if (!court) {
    throw new LiveError("BAD_REQUEST", "Choose a court at this event's venue.");
  }
  const sessionId = owned.session.id;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockEvent(transaction, sessionId);
    const event = await loadLiveEvent(
      { sessionId },
      "operator",
      reader(transaction),
    );
    if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
    const change = await assignInTransaction(transaction, input, event, {
      matchId: input.matchId,
      courtId: input.courtId,
      scheduledAt: input.scheduledAt,
      reason: input.reason,
      source: "director",
    });
    if (change.changeIds.length) {
      await bumpRevision(transaction, sessionId, input.now);
    }
    return { sessionId, changes: [change] };
  });
}

/** The proposals a person may apply. Reads only. */
export async function loadCourtProposals(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly now: Date;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  const event = await loadLiveEvent({ sessionId: input.sessionId }, "operator");
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  const index = deskIndex(event, resolveEvent(event), "staff");
  const proposals = proposeCourtAssignments({
    matches: index.matches,
    courtIds: event.courts.map((court) => court.id),
    now: input.now.toISOString(),
  });
  return {
    autoAssignCourts: event.autoAssignCourts,
    proposals: proposals.flatMap((proposal) => {
      const match = index.cardOf.get(proposal.matchId);
      const court = event.courts.find((c) => c.id === proposal.courtId);
      return match && court ? [{ match, court, reason: proposal.reason }] : [];
    }),
  };
}

/**
 * Applies proposals. `source: "director"`: the ones a person picked and
 * confirmed. `source: "auto-assign"`: whatever is proposed now, and only
 * when the event's switch is on. Each is checked again as it is applied.
 */
export async function applyCourtProposals(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly source: "director" | "auto-assign";
    readonly proposals?: readonly {
      readonly matchId: string;
      readonly courtId: string;
    }[];
  },
): Promise<{ sessionId: string; changes: ScheduleChange[] }> {
  await ownedEvent(input.organizationId, input.sessionId);
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockEvent(transaction, input.sessionId);
    let event = await loadLiveEvent(
      { sessionId: input.sessionId },
      "operator",
      reader(transaction),
    );
    if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
    if (input.source === "auto-assign" && !event.autoAssignCourts) {
      return { sessionId: input.sessionId, changes: [] };
    }
    const wanted =
      input.source === "auto-assign"
        ? proposeCourtAssignments({
            matches: deskIndex(event, resolveEvent(event), "staff").matches,
            courtIds: event.courts.map((court) => court.id),
            now: input.now.toISOString(),
          })
        : (input.proposals ?? []);
    const changes: ScheduleChange[] = [];
    for (const proposal of wanted) {
      try {
        const change = await assignInTransaction(transaction, input, event, {
          matchId: proposal.matchId,
          courtId: proposal.courtId,
          reason:
            input.source === "auto-assign"
              ? "Next free court (automatic for this event)."
              : "Next free court.",
          source: input.source,
        });
        if (change.changeIds.length) changes.push(change);
      } catch (error) {
        // An automatic pass skips what no longer fits; a person is told.
        if (input.source === "director" || !(error instanceof LiveError))
          throw error;
        continue;
      }
      event = (await loadLiveEvent(
        { sessionId: input.sessionId },
        "operator",
        reader(transaction),
      ))!;
    }
    if (changes.length) {
      await bumpRevision(transaction, input.sessionId, input.now);
    }
    return { sessionId: input.sessionId, changes };
  });
}

export async function setAutoAssign(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly enabled: boolean;
  },
): Promise<{ autoAssignCourts: boolean }> {
  await ownedEvent(input.organizationId, input.sessionId);
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .insert(liveEventState)
      .values({
        sessionId: input.sessionId,
        autoAssignCourts: input.enabled,
        revision: 1,
        updatedByPersonId: input.actorPersonId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: liveEventState.sessionId,
        set: {
          autoAssignCourts: input.enabled,
          revision: sql`${liveEventState.revision} + 1`,
          updatedByPersonId: input.actorPersonId,
          updatedAt: input.now,
        },
      });
    await audit(transaction, input, {
      action: "event.auto_assign_courts_set",
      entityType: "session",
      entityId: input.sessionId,
      after: { enabled: input.enabled },
      reason: input.enabled
        ? "Duna may send the next match to a free court without asking."
        : "The next free court is proposed and a person applies it.",
    });
  });
  return { autoAssignCourts: input.enabled };
}

/** Verified guardians of the given juniors (the junior's notices go to them too). */
export async function verifiedGuardiansOf(
  minorIds: readonly string[],
): Promise<{ guardianId: string; minorId: string }[]> {
  if (minorIds.length === 0) return [];
  return getDatabase()
    .select({
      guardianId: guardianships.guardianId,
      minorId: guardianships.minorId,
    })
    .from(guardianships)
    .innerJoin(people, eq(people.id, guardianships.guardianId))
    .where(
      and(
        inArray(guardianships.minorId, [...minorIds]),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
        eq(people.status, "active"),
        eq(people.isMinor, false),
      ),
    );
}

export interface CourtCall {
  readonly sessionId: string;
  readonly callId: string;
  readonly matchId: string;
  readonly court: { readonly id: string; readonly name: string };
  readonly called: number;
}

/** A person calls both teams of a match to its court. Records who was called. */
export async function callTeamsToCourt(
  input: LiveWriteContext & { readonly matchId: string },
): Promise<CourtCall> {
  if (!input.actorPersonId) {
    throw new LiveError("FORBIDDEN", "A person calls teams to a court.");
  }
  const owned = await ownedMatch(input.organizationId, input.matchId);
  const sessionId = owned.session.id;
  const callerId = input.actorPersonId;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockEvent(transaction, sessionId);
    const event = await loadLiveEvent(
      { sessionId },
      "operator",
      reader(transaction),
    );
    if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
    if (event.finishedAt || event.session.status === "completed") {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "This event is finished, so nobody is called to a court.",
      );
    }
    const resolved = resolveEvent(event);
    const index = deskIndex(event, resolved, "staff");
    const desk = index.matches.find((match) => match.id === input.matchId);
    const rd = index.divisionOf.get(input.matchId);
    const row = rd?.division.matches.find((m) => m.id === input.matchId);
    if (!desk || !rd || !row) {
      throw new LiveError("CONFLICT", "This match belongs to an earlier draw.");
    }
    if (desk.state !== "ready" && desk.state !== "on-court") {
      throw new LiveError(
        "CONFLICT",
        desk.state === "waiting"
          ? "Both teams are not known yet, so there is nobody to call."
          : "This match is over.",
      );
    }
    if (row.status !== "scheduled") {
      throw new LiveError("CONFLICT", "This match has already started.");
    }
    const court = event.courts.find((c) => c.id === row.courtId);
    if (!court) {
      throw new LiveError(
        "PRECONDITION_FAILED",
        "Give this match a court before calling the teams.",
      );
    }
    const occupied = index.matches.find(
      (match) =>
        match.id !== input.matchId &&
        match.state === "on-court" &&
        match.courtId === court.id,
    );
    if (occupied) {
      throw new LiveError("CONFLICT", `${court.name} still has a match on it.`);
    }
    const players = playersOfMatch(rd, row);
    const minors = players.filter(
      (player) => event.people[player.personId]?.isMinor,
    );
    const guardians = await verifiedGuardiansOf(
      minors.map((player) => player.personId),
    );
    const callId = crypto.randomUUID();
    await transaction.insert(liveCourtCalls).values({
      id: callId,
      organizationId: input.organizationId,
      sessionId,
      matchId: input.matchId,
      courtId: court.id,
      calledByPersonId: callerId,
      createdAt: input.now,
    });
    const teamOf = new Map(players.map((p) => [p.personId, p.teamId]));
    const recipients = new Map<
      string,
      { personId: string; teamId: string; guardianOfPersonId?: string }
    >();
    for (const player of players) recipients.set(player.personId, player);
    for (const guardian of guardians) {
      if (recipients.has(guardian.guardianId)) continue;
      recipients.set(guardian.guardianId, {
        personId: guardian.guardianId,
        teamId: teamOf.get(guardian.minorId)!,
        guardianOfPersonId: guardian.minorId,
      });
    }
    if (recipients.size > 0) {
      await transaction.insert(liveCourtCallRecipients).values(
        [...recipients.values()].map((recipient) => ({
          callId,
          personId: recipient.personId,
          teamId: recipient.teamId,
          guardianOfPersonId: recipient.guardianOfPersonId,
        })),
      );
    }
    await audit(transaction, input, {
      action: "match.teams_called",
      entityType: "match",
      entityId: input.matchId,
      after: { callId, courtId: court.id, called: recipients.size },
      reason: "A person called both teams to the court.",
    });
    await bumpRevision(transaction, sessionId, input.now);
    return {
      sessionId,
      callId,
      matchId: input.matchId,
      court: { id: court.id, name: court.name },
      called: recipients.size,
    };
  });
}

/** The person (or a guardian called for their junior) opened the call. */
export async function openCourtCall(input: {
  readonly personId: string;
  readonly callId: string;
  readonly now: Date;
}): Promise<{ opened: boolean }> {
  const [call] = await getDatabase()
    .select({ sessionId: liveCourtCalls.sessionId })
    .from(liveCourtCalls)
    .innerJoin(
      liveCourtCallRecipients,
      eq(liveCourtCallRecipients.callId, liveCourtCalls.id),
    )
    .where(
      and(
        eq(liveCourtCalls.id, input.callId),
        eq(liveCourtCallRecipients.personId, input.personId),
      ),
    )
    .limit(1);
  if (!call) throw new LiveError("NOT_FOUND", "This call was not found.");
  await getTransactionalDatabase().transaction(async (transaction) => {
    const updated = await transaction
      .update(liveCourtCallRecipients)
      .set({ openedAt: input.now })
      .where(
        and(
          eq(liveCourtCallRecipients.callId, input.callId),
          eq(liveCourtCallRecipients.personId, input.personId),
          isNull(liveCourtCallRecipients.openedAt),
        ),
      )
      .returning({ callId: liveCourtCallRecipients.callId });
    if (updated[0]) await bumpRevision(transaction, call.sessionId, input.now);
  });
  return { opened: true };
}
