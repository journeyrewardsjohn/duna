/**
 * A split court booking that never filled (FINDINGS G3). When its hold
 * runs out before every share is paid, the booking ends and every share
 * already paid is refunded in full, automatically, through the automatic
 * refund path; each payer is told.
 *
 * No product document states another rule (for example asking the
 * organiser to cover the rest first), so this is the default the owner is
 * asked to confirm.
 *
 * Each step is conditional and keyed, so overlapping runs, a crash between
 * any two steps and a payment landing late are all safe: the refund is keyed
 * by the share's payment, and a share payment that lands after the booking
 * ended is itself refunded by the payment projection (workflows.ts).
 */
import {
  auditLog,
  courtBookingParticipants,
  courtBookings,
  getDatabase,
  orders,
  payments,
} from "@duna/db";
import { log, report } from "@duna/observability";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { refundUnappliedPayment } from "./automatic-refunds";

/**
 * Only bookings whose hold ended from this date are refunded automatically.
 * Older unfilled bookings may already have taken money before this fix;
 * they are not repaired here but listed for the owner, read only, by
 * `scripts/money-findings-diagnostic.ts`.
 */
export const AUTOMATIC_SPLIT_REFUNDS_FROM = new Date("2026-12-05T00:00:00Z");

export async function refundUnfilledSplitBookings(input: {
  readonly now: Date;
  /** Leave a hold this many minutes past its end before ending it. */
  readonly graceMinutes?: number;
  readonly limit?: number;
}): Promise<{ readonly bookings: number; readonly refundedShares: number }> {
  const database = getDatabase();
  const before = new Date(
    input.now.getTime() - (input.graceMinutes ?? 5) * 60_000,
  );
  const unfilled = await database
    .select()
    .from(courtBookings)
    .where(
      and(
        eq(courtBookings.paymentMode, "split"),
        inArray(courtBookings.status, ["held", "expired"]),
        // A booking under the owner guarantee (shared_booking_terms) is
        // confirmed by its owner's payment and settled at its deadline; it
        // is never refunded here.
        sql`not exists (select 1 from shared_booking_terms t where t.booking_id = ${courtBookings.id})`,
        lt(courtBookings.holdExpiresAt, before),
        gte(courtBookings.holdExpiresAt, AUTOMATIC_SPLIT_REFUNDS_FROM),
        sql`${courtBookings.fundedAmountMinor} < ${courtBookings.totalAmountMinor}`,
        sql`exists (
          select 1 from ${courtBookingParticipants}
          where ${courtBookingParticipants.bookingId} = ${courtBookings.id}
            and ${courtBookingParticipants.status} = 'paid'
            and ${courtBookingParticipants.orderId} is not null
        )`,
      ),
    )
    .limit(input.limit ?? 25);
  let refundedShares = 0;
  for (const booking of unfilled) {
    try {
      // The booking ends first, so no new share can be paid into it.
      await database.batch([
        database
          .update(courtBookings)
          .set({ status: "expired", updatedAt: input.now })
          .where(
            and(
              eq(courtBookings.id, booking.id),
              eq(courtBookings.status, "held"),
              lt(courtBookings.holdExpiresAt, input.now),
            ),
          ),
        database.insert(auditLog).values({
          organizationId: booking.organizationId,
          actorType: "system",
          action: "court-booking.split_unfilled",
          entityType: "court-booking",
          entityId: booking.id,
          reason:
            "The split booking's time ran out before every share was paid; paid shares are refunded.",
          traceId: `split-unfilled:${booking.id}`,
          createdAt: input.now,
        }),
      ]);
      const paidShares = await database
        .select()
        .from(courtBookingParticipants)
        .where(
          and(
            eq(courtBookingParticipants.bookingId, booking.id),
            eq(courtBookingParticipants.status, "paid"),
          ),
        );
      for (const share of paidShares) {
        if (!share.orderId) continue;
        const order = await database.query.orders.findFirst({
          where: eq(orders.id, share.orderId),
        });
        if (!order?.stripePaymentIntentId) continue;
        const [taken] = await database
          .select({
            amount: sql<number>`coalesce(sum(${payments.amountMinor}), 0)::int`,
          })
          .from(payments)
          .where(
            and(
              eq(payments.orderId, order.id),
              eq(payments.status, "succeeded"),
            ),
          );
        const amountMinor = Number(taken?.amount ?? 0) || order.totalMinor;
        const status = await refundUnappliedPayment({
          orderId: order.id,
          paymentIntentId: order.stripePaymentIntentId,
          amountMinor,
          currency: order.currency,
          why: "split-unfilled",
          payerPersonId: share.personId ?? order.buyerPersonId,
          traceId: `split-unfilled:${booking.id}`,
          now: input.now,
        });
        if (status === "failed") continue;
        await database.batch([
          database
            .update(courtBookingParticipants)
            .set({ status: "cancelled", updatedAt: input.now })
            .where(
              and(
                eq(courtBookingParticipants.id, share.id),
                eq(courtBookingParticipants.status, "paid"),
              ),
            ),
          database
            .update(orders)
            .set({ status: "refunded", updatedAt: input.now })
            .where(and(eq(orders.id, order.id), eq(orders.status, "paid"))),
        ]);
        refundedShares += 1;
      }
      await database
        .update(courtBookings)
        .set({ fundedAmountMinor: 0, updatedAt: input.now })
        .where(
          and(
            eq(courtBookings.id, booking.id),
            eq(courtBookings.status, "expired"),
            sql`not exists (
              select 1 from ${courtBookingParticipants}
              where ${courtBookingParticipants.bookingId} = ${courtBookings.id}
                and ${courtBookingParticipants.status} = 'paid'
            )`,
          ),
        );
    } catch (error) {
      report(error, { event: "court.split_unfilled_failed" });
    }
  }
  if (unfilled.length > 0) {
    log.info("court.split_unfilled", {
      bookings: unfilled.length,
      refundedShares,
    });
  }
  return { bookings: unfilled.length, refundedShares };
}
