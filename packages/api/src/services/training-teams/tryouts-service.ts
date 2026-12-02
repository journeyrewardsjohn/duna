/**
 * Tryouts (TEAMS-A), staff side: sessions, the sign-up list, attendance,
 * and the staff-only score and note. Every call checks the program-manage
 * permission and the organisation.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  trainingTryoutAttendees,
  trainingTryouts,
  venues,
} from "@duna/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import type {
  trainingTeamsAttendeeSchema,
  trainingTeamsAttendeesSchema,
  trainingTeamsCancelTryoutInputSchema,
  trainingTeamsCreateTryoutInputSchema,
  trainingTeamsMarkAttendanceInputSchema,
  trainingTeamsScoreAttendeeInputSchema,
  trainingTeamsTryoutSchema,
  trainingTeamsTryoutsSchema,
  trainingTeamsUpdateTryoutInputSchema,
} from "../../contracts/training-teams";
import {
  assertClubPeople,
  audit,
  badRequest,
  conflict,
  loadPersonFacts,
  notFound,
  programForManager,
  scoreFromHalfPoints,
  staffPersonRef,
  tryoutForManager,
  type ProgramRow,
  type TrainingContext,
} from "./shared";

type Tryout = z.infer<typeof trainingTeamsTryoutSchema>;
type TryoutRow = typeof trainingTryouts.$inferSelect;
export const TRYOUT_LIST_LIMIT = 50;
export const ATTENDEE_LIST_LIMIT = 500;

async function venueNames(ids: readonly (string | null)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await getDatabase()
    .select({ id: venues.id, name: venues.name })
    .from(venues)
    .where(inArray(venues.id, unique));
  return new Map(rows.map((row) => [row.id, row.name]));
}

async function countsOf(tryoutIds: readonly string[]) {
  if (tryoutIds.length === 0) return new Map<string, Tryout["counts"]>();
  const rows = await getDatabase()
    .select({
      tryoutId: trainingTryoutAttendees.tryoutId,
      signedUp: sql<number>`count(*)::int`,
      attended: sql<number>`count(*) filter (where ${trainingTryoutAttendees.attendance} = 'attended')::int`,
      absent: sql<number>`count(*) filter (where ${trainingTryoutAttendees.attendance} = 'absent')::int`,
    })
    .from(trainingTryoutAttendees)
    .where(inArray(trainingTryoutAttendees.tryoutId, [...tryoutIds]))
    .groupBy(trainingTryoutAttendees.tryoutId);
  return new Map(
    rows.map((row) => [
      row.tryoutId,
      { signedUp: row.signedUp, attended: row.attended, absent: row.absent },
    ]),
  );
}

export async function buildTryouts(
  rows: readonly TryoutRow[],
  timezone: string,
): Promise<Tryout[]> {
  const [names, counts] = await Promise.all([
    venueNames(rows.map((row) => row.venueId)),
    countsOf(rows.map((row) => row.id)),
  ]);
  return rows.map((row) => {
    const venueName = row.venueId ? names.get(row.venueId) : undefined;
    return {
      id: row.id,
      programId: row.programId,
      title: row.title,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      timezone,
      ...(row.venueId ? { venueId: row.venueId } : {}),
      ...(venueName ? { venueName } : {}),
      ...(row.placeNote ? { placeNote: row.placeNote } : {}),
      ...(row.note ? { note: row.note } : {}),
      signupOpen: row.signupOpen,
      status: row.status === "cancelled" ? "cancelled" : "scheduled",
      ...(row.cancellationReason
        ? { cancellationReason: row.cancellationReason }
        : {}),
      counts: counts.get(row.id) ?? { signedUp: 0, attended: 0, absent: 0 },
    };
  });
}

async function tryoutOf(row: TryoutRow, program: ProgramRow): Promise<Tryout> {
  const [tryout] = await buildTryouts([row], program.timezone);
  return tryout!;
}

async function reload(id: string): Promise<TryoutRow> {
  const [row] = await getDatabase()
    .select()
    .from(trainingTryouts)
    .where(eq(trainingTryouts.id, id));
  if (!row) notFound("This tryout was not found.");
  return row;
}

async function assertVenue(organizationId: string, venueId?: string | null) {
  if (!venueId) return;
  const [row] = await getDatabase()
    .select({ id: venues.id })
    .from(venues)
    .where(
      and(eq(venues.id, venueId), eq(venues.organizationId, organizationId)),
    );
  if (!row) badRequest("Choose one of this club's places.");
}

export async function listTryouts(
  context: TrainingContext,
  programId: string,
): Promise<z.infer<typeof trainingTeamsTryoutsSchema>> {
  const program = await programForManager(context, programId);
  const rows = await getDatabase()
    .select()
    .from(trainingTryouts)
    .where(eq(trainingTryouts.programId, program.id))
    .orderBy(asc(trainingTryouts.startsAt))
    .limit(TRYOUT_LIST_LIMIT);
  return {
    programId: program.id,
    programTitle: program.title,
    timezone: program.timezone,
    items: await buildTryouts(rows, program.timezone),
  };
}

export async function createTryout(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsCreateTryoutInputSchema>,
): Promise<Tryout> {
  const program = await programForManager(context, input.programId);
  if (program.cancelledAt || program.status === "archived") {
    conflict("This program has ended; tryouts cannot be added.");
  }
  await assertVenue(context.organizationId, input.venueId);
  const row = await getTransactionalDatabase().transaction(async (tx) => {
    const [created] = await tx
      .insert(trainingTryouts)
      .values({
        organizationId: context.organizationId,
        programId: program.id,
        title: input.title ?? `${program.title} tryout`,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        venueId: input.venueId ?? null,
        placeNote: input.placeNote ?? null,
        note: input.note ?? null,
        signupOpen: input.signupOpen,
        createdByPersonId: context.actor.personId,
        createdAt: context.now,
        updatedAt: context.now,
      })
      .returning();
    await audit(tx, context, {
      action: "training-teams.tryout.create",
      entityType: "training_tryout",
      entityId: created!.id,
      after: created,
      reason: "Tryout created",
    });
    return created!;
  });
  return tryoutOf(row, program);
}

export async function updateTryout(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsUpdateTryoutInputSchema>,
): Promise<Tryout> {
  const { tryout, program } = await tryoutForManager(context, input.tryoutId);
  if (tryout.status === "cancelled") conflict("This tryout is cancelled.");
  await assertVenue(context.organizationId, input.venueId);
  const startsAt = input.startsAt ? new Date(input.startsAt) : tryout.startsAt;
  const endsAt = input.endsAt ? new Date(input.endsAt) : tryout.endsAt;
  if (!(endsAt > startsAt)) badRequest("A tryout ends after it starts.");
  await getTransactionalDatabase().transaction(async (tx) => {
    const [updated] = await tx
      .update(trainingTryouts)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        startsAt,
        endsAt,
        ...(input.venueId !== undefined ? { venueId: input.venueId } : {}),
        ...(input.placeNote !== undefined
          ? { placeNote: input.placeNote }
          : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.signupOpen !== undefined
          ? { signupOpen: input.signupOpen }
          : {}),
        updatedAt: context.now,
      })
      .where(eq(trainingTryouts.id, tryout.id))
      .returning();
    await audit(tx, context, {
      action: "training-teams.tryout.update",
      entityType: "training_tryout",
      entityId: tryout.id,
      before: tryout,
      after: updated,
      reason: "Tryout updated",
    });
  });
  return tryoutOf(await reload(tryout.id), program);
}

/** Cancel keeps the row, its list and the reason; sign-up closes. */
export async function cancelTryout(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsCancelTryoutInputSchema>,
): Promise<Tryout> {
  const { tryout, program } = await tryoutForManager(context, input.tryoutId);
  if (tryout.status !== "cancelled") {
    await getTransactionalDatabase().transaction(async (tx) => {
      await tx
        .update(trainingTryouts)
        .set({
          status: "cancelled",
          cancelledAt: context.now,
          cancellationReason: input.reason,
          signupOpen: false,
          updatedAt: context.now,
        })
        .where(eq(trainingTryouts.id, tryout.id));
      await audit(tx, context, {
        action: "training-teams.tryout.cancel",
        entityType: "training_tryout",
        entityId: tryout.id,
        before: tryout,
        reason: input.reason,
      });
    });
  }
  return tryoutOf(await reload(tryout.id), program);
}

// --------------------------------------------------------------- attendees

type Attendee = z.infer<typeof trainingTeamsAttendeeSchema>;

async function buildAttendees(
  rows: readonly (typeof trainingTryoutAttendees.$inferSelect)[],
): Promise<Attendee[]> {
  const facts = await loadPersonFacts(rows.map((row) => row.personId));
  return rows.map((row) => {
    const score = scoreFromHalfPoints(row.scoreHalfPoints);
    return {
      person: staffPersonRef(facts.get(row.personId), row.personId),
      isMinor: facts.get(row.personId)?.isMinor ?? false,
      source: row.source as Attendee["source"],
      attendance: row.attendance as Attendee["attendance"],
      ...(score !== undefined ? { score } : {}),
      ...(row.note ? { note: row.note } : {}),
      signedUpAt: row.createdAt.toISOString(),
    };
  });
}

export async function listAttendees(
  context: TrainingContext,
  tryoutId: string,
): Promise<z.infer<typeof trainingTeamsAttendeesSchema>> {
  const { tryout } = await tryoutForManager(context, tryoutId);
  const rows = await getDatabase()
    .select()
    .from(trainingTryoutAttendees)
    .where(eq(trainingTryoutAttendees.tryoutId, tryout.id))
    .orderBy(asc(trainingTryoutAttendees.createdAt))
    .limit(ATTENDEE_LIST_LIMIT);
  return { tryoutId: tryout.id, items: await buildAttendees(rows) };
}

async function attendeeRow(tryoutId: string, personId: string) {
  const [row] = await getDatabase()
    .select()
    .from(trainingTryoutAttendees)
    .where(
      and(
        eq(trainingTryoutAttendees.tryoutId, tryoutId),
        eq(trainingTryoutAttendees.personId, personId),
      ),
    );
  return row;
}

async function attendeeOf(tryoutId: string, personId: string) {
  const row = await attendeeRow(tryoutId, personId);
  if (!row) notFound("This person is not on the tryout list.");
  const [attendee] = await buildAttendees([row]);
  return attendee!;
}

/** Staff add anyone in the club by hand (source "staff"). */
export async function addAttendee(
  context: TrainingContext,
  input: { readonly tryoutId: string; readonly personId: string },
): Promise<Attendee> {
  const { tryout, program } = await tryoutForManager(context, input.tryoutId);
  if (tryout.status === "cancelled") conflict("This tryout is cancelled.");
  await assertClubPeople(context.organizationId, program.id, [input.personId]);
  await getTransactionalDatabase().transaction(async (tx) => {
    const inserted = await tx
      .insert(trainingTryoutAttendees)
      .values({
        tryoutId: tryout.id,
        organizationId: context.organizationId,
        personId: input.personId,
        source: "staff",
        addedByPersonId: context.actor.personId,
        createdAt: context.now,
        updatedAt: context.now,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted.length > 0) {
      await audit(tx, context, {
        action: "training-teams.attendee.add",
        entityType: "training_tryout",
        entityId: tryout.id,
        after: { personId: input.personId },
        reason: "Added to the tryout list",
      });
    }
  });
  return attendeeOf(tryout.id, input.personId);
}

export async function removeAttendee(
  context: TrainingContext,
  input: { readonly tryoutId: string; readonly personId: string },
): Promise<{ readonly removed: boolean }> {
  const { tryout } = await tryoutForManager(context, input.tryoutId);
  const removed = await getTransactionalDatabase().transaction(async (tx) => {
    const rows = await tx
      .delete(trainingTryoutAttendees)
      .where(
        and(
          eq(trainingTryoutAttendees.tryoutId, tryout.id),
          eq(trainingTryoutAttendees.personId, input.personId),
        ),
      )
      .returning();
    if (rows.length > 0) {
      await audit(tx, context, {
        action: "training-teams.attendee.remove",
        entityType: "training_tryout",
        entityId: tryout.id,
        before: { personId: input.personId },
        reason: "Removed from the tryout list",
      });
    }
    return rows.length > 0;
  });
  return { removed };
}

export async function markAttendance(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsMarkAttendanceInputSchema>,
): Promise<Attendee> {
  const { tryout } = await tryoutForManager(context, input.tryoutId);
  const before = await attendeeRow(tryout.id, input.personId);
  if (!before) notFound("This person is not on the tryout list.");
  await getTransactionalDatabase().transaction(async (tx) => {
    await tx
      .update(trainingTryoutAttendees)
      .set({ attendance: input.attendance, updatedAt: context.now })
      .where(
        and(
          eq(trainingTryoutAttendees.tryoutId, tryout.id),
          eq(trainingTryoutAttendees.personId, input.personId),
        ),
      );
    await audit(tx, context, {
      action: "training-teams.attendee.attendance",
      entityType: "training_tryout",
      entityId: tryout.id,
      before: { personId: input.personId, attendance: before.attendance },
      after: { personId: input.personId, attendance: input.attendance },
      reason: "Attendance marked",
    });
  });
  return attendeeOf(tryout.id, input.personId);
}

/** Staff-only score (1–5, half steps) and note; the audit keeps hashes only. */
export async function scoreAttendee(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsScoreAttendeeInputSchema>,
): Promise<Attendee> {
  const { tryout } = await tryoutForManager(context, input.tryoutId);
  const before = await attendeeRow(tryout.id, input.personId);
  if (!before) notFound("This person is not on the tryout list.");
  await getTransactionalDatabase().transaction(async (tx) => {
    const [after] = await tx
      .update(trainingTryoutAttendees)
      .set({
        ...(input.score !== undefined
          ? {
              scoreHalfPoints:
                input.score === null ? null : Math.round(input.score * 2),
            }
          : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        scoredByPersonId: context.actor.personId,
        updatedAt: context.now,
      })
      .where(
        and(
          eq(trainingTryoutAttendees.tryoutId, tryout.id),
          eq(trainingTryoutAttendees.personId, input.personId),
        ),
      )
      .returning();
    await audit(tx, context, {
      action: "training-teams.attendee.score",
      entityType: "training_tryout",
      entityId: tryout.id,
      before,
      after,
      reason: "Coach score or note changed",
    });
  });
  return attendeeOf(tryout.id, input.personId);
}
