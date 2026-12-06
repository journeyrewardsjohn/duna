/**
 * Shared court bookings: the club's settings, the owner's guarantee as it is
 * offered and stored, and the balance-owed block. Read by court checkout.
 *
 * Contract: docs/product/shared-bookings.md.
 */
import {
  auditLog,
  courtBookingParticipants,
  getDatabase,
  orders,
  sharedBookingSettings,
  sharedBookingSettlements,
  sharedBookingTerms,
} from "@duna/db";
import {
  formatMoneyMinor,
  lateShareWindowEnd,
  normalizeSharedBookingSettings,
  ownerGuaranteeCapMinor,
  ownerGuaranteeConsentText,
  shareDeadline,
  type SharedBookingSettings,
} from "@duna/core";
import { and, eq } from "drizzle-orm";
import { stableHash } from "../../canonical";
import {
  voidUnpaidCheckoutSession,
  voidUnpaidPaymentIntent,
} from "../../payments";
import { SharedBookingError } from "./errors";

export async function loadSharedBookingSettings(
  organizationId: string,
): Promise<SharedBookingSettings> {
  const row = await getDatabase().query.sharedBookingSettings.findFirst({
    where: eq(sharedBookingSettings.organizationId, organizationId),
  });
  return normalizeSharedBookingSettings(row);
}

export async function saveSharedBookingSettings(input: {
  readonly organizationId: string;
  readonly actorPersonId: string;
  readonly settings: Partial<SharedBookingSettings>;
  readonly traceId: string;
  readonly now: Date;
}): Promise<SharedBookingSettings> {
  const current = await loadSharedBookingSettings(input.organizationId);
  const next = normalizeSharedBookingSettings({
    ...current,
    ...input.settings,
  });
  const database = getDatabase();
  await database.batch([
    database
      .insert(sharedBookingSettings)
      .values({
        organizationId: input.organizationId,
        ...next,
        updatedByPersonId: input.actorPersonId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: sharedBookingSettings.organizationId,
        set: {
          ...next,
          updatedByPersonId: input.actorPersonId,
          updatedAt: input.now,
        },
      }),
    database.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: "shared-bookings.settings_changed",
      entityType: "organization",
      entityId: input.organizationId,
      reason: "Shared booking and open match rules were changed.",
      afterHash: stableHash({ ...next }),
      traceId: input.traceId,
      createdAt: input.now,
    }),
  ]);
  return next;
}

export async function loadSharedBookingTerms(bookingId: string) {
  return getDatabase().query.sharedBookingTerms.findFirst({
    where: eq(sharedBookingTerms.bookingId, bookingId),
  });
}

/** What the booking flow shows before the owner agrees. */
export interface SharedPaymentOffer {
  /** False when the club has switched shared payment off. */
  readonly offered: boolean;
  /** The most the owner can be charged automatically, all in (with tax). */
  readonly capMinor: number;
  readonly shareDeadlineAt: string;
  /** The words to show and agree to; stored exactly as shown. */
  readonly consentText: string;
  readonly graceHours: number;
  /** A balance the owner already owes this club; it blocks new bookings. */
  readonly balanceOwedMinor: number;
}

export async function sharedPaymentOffer(input: {
  readonly organizationId: string;
  readonly ownerPersonId: string;
  readonly totalMinor: number;
  readonly ownerShareMinor: number;
  readonly currency: string;
  readonly endsAt: Date;
  readonly timeZone: string;
  /** Sales tax estimated on the other shares, when it can be known now. */
  readonly estimatedTaxMinor?: number;
}): Promise<SharedPaymentOffer> {
  const [settings, owed] = await Promise.all([
    loadSharedBookingSettings(input.organizationId),
    balanceOwed({
      personId: input.ownerPersonId,
      organizationId: input.organizationId,
    }),
  ]);
  const capMinor = ownerGuaranteeCapMinor(input);
  const deadline = shareDeadline(input.endsAt);
  return {
    offered: settings.sharedPaymentEnabled,
    capMinor,
    shareDeadlineAt: deadline.toISOString(),
    consentText: ownerGuaranteeConsentText({
      capMinor,
      currency: input.currency,
      deadline,
      timeZone: input.timeZone,
    }),
    graceHours: settings.graceHours,
    balanceOwedMinor: owed.amountMinor,
  };
}

/**
 * The terms row of a new shared booking, or a refusal: shared payment must
 * be offered by the club, and the owner must have agreed to exactly the cap
 * the server works out.
 */
export function sharedBookingTermsRow(input: {
  readonly settings: SharedBookingSettings;
  readonly ownerGuarantee?: {
    readonly accepted: boolean;
    readonly capMinor: number;
  };
  readonly ownerPersonId: string;
  readonly organizationId: string;
  readonly totalMinor: number;
  readonly ownerShareMinor: number;
  readonly currency: string;
  readonly endsAt: Date;
  readonly timeZone: string;
  readonly estimatedTaxMinor?: number;
  readonly ipAddress?: string;
  readonly now: Date;
}): Omit<typeof sharedBookingTerms.$inferInsert, "bookingId"> {
  if (!input.settings.sharedPaymentEnabled) {
    throw new SharedBookingError(
      "SHARED_PAYMENT_NOT_OFFERED",
      "This club does not offer shared payment. Nothing was charged. You can pay for the court in full instead.",
    );
  }
  const capMinor = ownerGuaranteeCapMinor(input);
  if (!input.ownerGuarantee?.accepted) {
    throw new SharedBookingError(
      "SHARED_PAYMENT_CONSENT_REQUIRED",
      "To share the cost, agree to cover any share that is still unpaid two hours after the booking ends. Nothing was charged. You can pay in full instead.",
    );
  }
  if (input.ownerGuarantee.capMinor !== capMinor) {
    throw new SharedBookingError(
      "SHARED_PAYMENT_CONSENT_REQUIRED",
      `The most you could be charged for unpaid shares is now ${formatMoneyMinor(capMinor, input.currency)}. Nothing was charged. Review and confirm again.`,
    );
  }
  const deadline = shareDeadline(input.endsAt);
  const consentText = ownerGuaranteeConsentText({
    capMinor,
    currency: input.currency,
    deadline,
    timeZone: input.timeZone,
  });
  return {
    organizationId: input.organizationId,
    ownerPersonId: input.ownerPersonId,
    rule: "owner-guarantee",
    shareDeadlineAt: deadline,
    latePayUntil: lateShareWindowEnd(deadline),
    consentText,
    consentTextHash: stableHash(consentText),
    capMinor,
    currency: input.currency,
    acceptedAt: input.now,
    acceptedByPersonId: input.ownerPersonId,
    ipAddress: input.ipAddress,
    graceHours: input.settings.graceHours,
    createdAt: input.now,
    updatedAt: input.now,
  };
}

/** What a person owes a club for shared bookings whose grace period passed. */
export async function balanceOwed(input: {
  readonly personId: string;
  readonly organizationId: string;
}): Promise<{
  readonly amountMinor: number;
  readonly currency: string;
  readonly bookingIds: readonly string[];
}> {
  const rows = await getDatabase()
    .select({
      bookingId: sharedBookingSettlements.bookingId,
      amountMinor: sharedBookingSettlements.amountMinor,
      currency: sharedBookingSettlements.currency,
    })
    .from(sharedBookingSettlements)
    .where(
      and(
        eq(sharedBookingSettlements.ownerPersonId, input.personId),
        eq(sharedBookingSettlements.organizationId, input.organizationId),
        eq(sharedBookingSettlements.status, "owed"),
      ),
    );
  return {
    amountMinor: rows.reduce((total, row) => total + row.amountMinor, 0),
    currency: rows[0]?.currency ?? "USD",
    bookingIds: rows.map((row) => row.bookingId),
  };
}

export async function assertNoBalanceOwed(input: {
  readonly personId: string;
  readonly organizationId: string;
}): Promise<void> {
  const owed = await balanceOwed(input);
  if (owed.amountMinor <= 0) return;
  throw new SharedBookingError(
    "BALANCE_OWED",
    `You owe this club ${formatMoneyMinor(owed.amountMinor, owed.currency)} for unpaid shares of a shared booking. Pay it from Play to book here again. Nothing was charged.`,
  );
}

/**
 * Before a share is checked out again: an earlier, still unpaid attempt is
 * made unpayable at the processor and its order ended. Refuses when that
 * attempt was in fact paid or is settling, so a share is never paid twice.
 */
export async function releaseStaleShareOrder(input: {
  readonly participant: typeof courtBookingParticipants.$inferSelect;
  readonly now: Date;
}): Promise<void> {
  const { participant } = input;
  if (!participant.orderId) return;
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, participant.orderId),
  });
  if (!order) return;
  if (order.status === "paid") {
    throw new SharedBookingError(
      "PAYMENT_IN_PROGRESS",
      "This share has already been paid.",
    );
  }
  if (order.status === "pending") {
    const released = order.stripeCheckoutSessionId
      ? await voidUnpaidCheckoutSession(order.stripeCheckoutSessionId)
      : order.stripePaymentIntentId
        ? await voidUnpaidPaymentIntent(order.stripePaymentIntentId)
        : true;
    if (!released) {
      throw new SharedBookingError(
        "PAYMENT_IN_PROGRESS",
        "A payment for this share is already being processed. Check again in a moment.",
      );
    }
  }
  await database.batch([
    database
      .update(orders)
      .set({ status: "cancelled", updatedAt: input.now })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"))),
    database
      .update(courtBookingParticipants)
      .set({ status: "invited", orderId: null, updatedAt: input.now })
      .where(
        and(
          eq(courtBookingParticipants.id, participant.id),
          eq(courtBookingParticipants.orderId, order.id),
        ),
      ),
  ]);
}
