/**
 * What a tryout asks of a family besides turning up (fee, places, birth
 * dates, waiver, program of interest), read the same way by staff, by
 * families and by the registration that enforces it.
 */
import {
  getDatabase,
  trainingPrograms,
  trainingTryoutPrograms,
  trainingTryoutRegistrations,
  trainingTryouts,
  waiverDocuments,
} from "@duna/db";
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import type { Transaction } from "../training-programs/shared";

type TryoutRow = typeof trainingTryouts.$inferSelect;

export interface ProgramRef {
  readonly programId: string;
  readonly title: string;
}

export type BirthDateFit = "yes" | "too-young" | "too-old" | "unknown";

/** Dates are ISO days, so they compare as text. */
export function birthDateFit(
  tryout: Pick<TryoutRow, "bornFrom" | "bornTo">,
  birthDate: string | null | undefined,
): BirthDateFit {
  if (!tryout.bornFrom && !tryout.bornTo) return "yes";
  if (!birthDate) return "unknown";
  if (tryout.bornFrom && birthDate < tryout.bornFrom) return "too-old";
  if (tryout.bornTo && birthDate > tryout.bornTo) return "too-young";
  return "yes";
}

/** Whether joining takes the registration, not one tap. */
export function needsRegistration(
  tryout: TryoutRow,
  linkedPrograms: number,
): boolean {
  return Boolean(
    tryout.feeMinor > 0 ||
    tryout.waiverDocumentId ||
    tryout.capacity !== null ||
    tryout.bornFrom ||
    tryout.bornTo ||
    linkedPrograms > 0,
  );
}

/** The other programs of each tryout, in the club's order. */
export async function linkedPrograms(
  tryoutIds: readonly string[],
): Promise<Map<string, ProgramRef[]>> {
  const linked = new Map<string, ProgramRef[]>();
  if (tryoutIds.length === 0) return linked;
  const rows = await getDatabase()
    .select({
      tryoutId: trainingTryoutPrograms.tryoutId,
      programId: trainingPrograms.id,
      title: trainingPrograms.title,
    })
    .from(trainingTryoutPrograms)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTryoutPrograms.programId),
    )
    .where(inArray(trainingTryoutPrograms.tryoutId, [...tryoutIds]))
    .orderBy(asc(trainingTryoutPrograms.sortOrder));
  for (const { tryoutId, ...program } of rows) {
    linked.set(tryoutId, [...(linked.get(tryoutId) ?? []), program]);
  }
  return linked;
}

export async function waiverTitles(
  ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await getDatabase()
    .select({ id: waiverDocuments.id, title: waiverDocuments.title })
    .from(waiverDocuments)
    .where(inArray(waiverDocuments.id, unique));
  return new Map(rows.map((row) => [row.id, row.title]));
}

export async function programTitles(
  ids: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await getDatabase()
    .select({ id: trainingPrograms.id, title: trainingPrograms.title })
    .from(trainingPrograms)
    .where(inArray(trainingPrograms.id, unique));
  return new Map(rows.map((row) => [row.id, row.title]));
}

/** Places held while a family pays, per tryout. A lapsed hold is free. */
export async function heldPlaces(
  tryoutIds: readonly string[],
  now: Date,
): Promise<Map<string, number>> {
  if (tryoutIds.length === 0) return new Map();
  const rows = await getDatabase()
    .select({
      tryoutId: trainingTryoutRegistrations.tryoutId,
      held: sql<number>`count(*)::int`,
    })
    .from(trainingTryoutRegistrations)
    .where(
      and(
        inArray(trainingTryoutRegistrations.tryoutId, [...tryoutIds]),
        eq(trainingTryoutRegistrations.status, "pending-payment"),
        gt(trainingTryoutRegistrations.heldUntil, now),
      ),
    )
    .groupBy(trainingTryoutRegistrations.tryoutId);
  return new Map(rows.map((row) => [row.tryoutId, row.held]));
}

/**
 * Closes a person's registration with their place on the list. A paid fee
 * stays with its order: the club refunds it from there.
 */
export async function closeRegistration(
  tx: Transaction,
  input: {
    readonly tryoutId: string;
    readonly personId: string;
    readonly now: Date;
  },
): Promise<void> {
  await tx
    .update(trainingTryoutRegistrations)
    .set({
      status: "cancelled",
      cancelledAt: input.now,
      heldUntil: null,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(trainingTryoutRegistrations.tryoutId, input.tryoutId),
        eq(trainingTryoutRegistrations.personId, input.personId),
        ne(trainingTryoutRegistrations.status, "cancelled"),
      ),
    );
}
