/**
 * Confirming a tryout registration: the one place that puts a registered
 * player on a tryout's list. A free registration confirms inside the
 * family's own request; a paid one when its order is paid, from
 * `fulfillPaidCatalogOrder` (catalog-checkout.ts), by card or by a demo
 * club's simulated payment. Replays change nothing.
 *
 * Money that lands after the hold ended still gets the place, even on a full
 * date: the family has paid, so the club decides what happens next (model
 * TryoutRegistration, `PaidMeansPlace`).
 */
import {
  getTransactionalDatabase,
  organizationParticipants,
  trainingTryoutAttendees,
  trainingTryoutRegistrations,
  trainingTryouts,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, eq, ne } from "drizzle-orm";
import type { Transaction } from "../training-programs/shared";

type RegistrationRow = typeof trainingTryoutRegistrations.$inferSelect;

/** Inside a transaction that holds the tryout's row lock. */
export async function confirmRegistration(
  tx: Transaction,
  registration: RegistrationRow,
  input: { readonly orderId?: string; readonly now: Date },
): Promise<void> {
  const { now } = input;
  await tx
    .update(trainingTryoutRegistrations)
    .set({
      status: "confirmed",
      confirmedAt: now,
      heldUntil: null,
      cancelledAt: null,
      ...(input.orderId ? { orderId: input.orderId } : {}),
      updatedAt: now,
    })
    .where(eq(trainingTryoutRegistrations.id, registration.id));
  const interestProgramId = registration.interestProgramId;
  await tx
    .insert(trainingTryoutAttendees)
    .values({
      tryoutId: registration.tryoutId,
      organizationId: registration.organizationId,
      personId: registration.personId,
      source:
        registration.registeredByPersonId === registration.personId
          ? "self"
          : "guardian",
      addedByPersonId: registration.registeredByPersonId,
      interestProgramId,
      createdAt: now,
      updatedAt: now,
    })
    // Staff may have added them by hand while the family was paying.
    .onConflictDoUpdate({
      target: [
        trainingTryoutAttendees.tryoutId,
        trainingTryoutAttendees.personId,
      ],
      set: { interestProgramId, updatedAt: now },
    });
  await tx
    .insert(organizationParticipants)
    .values({
      organizationId: registration.organizationId,
      personId: registration.personId,
      relationship: "player",
      status: "active",
      addedByPersonId: registration.registeredByPersonId,
    })
    .onConflictDoNothing();
}

export async function confirmPaidTryoutRegistration(input: {
  readonly registrationId: string;
  readonly orderId: string;
  readonly now: Date;
}): Promise<void> {
  await getTransactionalDatabase().transaction(async (tx) => {
    const [paid] = await tx
      .select()
      .from(trainingTryoutRegistrations)
      .where(eq(trainingTryoutRegistrations.id, input.registrationId));
    if (!paid) return;
    await tx
      .select({ id: trainingTryouts.id })
      .from(trainingTryouts)
      .where(eq(trainingTryouts.id, paid.tryoutId))
      .for("update");
    // The family may have ended this one and started another.
    const [open] = await tx
      .select()
      .from(trainingTryoutRegistrations)
      .where(
        and(
          eq(trainingTryoutRegistrations.tryoutId, paid.tryoutId),
          eq(trainingTryoutRegistrations.personId, paid.personId),
          ne(trainingTryoutRegistrations.status, "cancelled"),
        ),
      );
    if (open?.status === "confirmed") {
      if (open.orderId !== input.orderId) {
        // Two payments for one place: the club refunds this order.
        log.warn("training-teams.registration.paidTwice", {
          registrationId: open.id,
          orderId: input.orderId,
        });
      }
      return;
    }
    await confirmRegistration(tx, open ?? paid, {
      orderId: input.orderId,
      now: input.now,
    });
  });
}
