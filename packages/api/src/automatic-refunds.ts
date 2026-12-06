/**
 * Refund records written before the processor is asked (FINDINGS G2), and
 * the one kind of money movement Duna starts by itself: returning a payment
 * already taken for something that was not delivered (FINDINGS F2, F3, G3).
 *
 * Every refund here follows the same three steps, each safe to repeat:
 *
 * 1. A `refund_records` row is written as `pending` with an idempotency key.
 * 2. The processor is asked with that same key, so a retry after a crash
 *    returns the same refund instead of a second one.
 * 3. The row is resolved with the processor's refund id and status.
 *
 * A crash after step 1 leaves a pending row that the retried job (or the
 * refund webhook, through the record id in the refund's metadata) resolves.
 * Logs carry no amounts, card details or personal data.
 */
import {
  auditLog,
  getDatabase,
  orders,
  organizations,
  people,
  refundRecords,
} from "@duna/db";
import { log } from "@duna/observability";
import { eq } from "drizzle-orm";
import { refundPayment } from "./payments";
import { sendTransactionalEmail } from "./resend";

export type RefundRecordStatus = "pending" | "succeeded" | "failed";

/** The processor's refund status, as Duna records it. */
export function refundRecordStatus(
  processorStatus: string | null | undefined,
): RefundRecordStatus {
  if (processorStatus === "succeeded") return "succeeded";
  if (processorStatus === "failed" || processorStatus === "canceled") {
    return "failed";
  }
  return "pending";
}

/**
 * Step 1: the pending record, once per idempotency key. Returns the record
 * (the existing one when the key was used before).
 */
export async function recordPendingRefund(input: {
  readonly idempotencyKey: string;
  readonly organizationId: string;
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly reason: string;
  readonly initiatedByPersonId: string;
}): Promise<typeof refundRecords.$inferSelect> {
  const database = getDatabase();
  await database
    .insert(refundRecords)
    .values({
      organizationId: input.organizationId,
      orderId: input.orderId,
      disposition: "original-payment",
      amountMinor: input.amountMinor,
      currency: input.currency,
      reason: input.reason,
      status: "pending",
      initiatedByPersonId: input.initiatedByPersonId,
      idempotencyKey: input.idempotencyKey,
    })
    .onConflictDoNothing({ target: refundRecords.idempotencyKey });
  const record = await database.query.refundRecords.findFirst({
    where: eq(refundRecords.idempotencyKey, input.idempotencyKey),
  });
  if (!record) throw new Error("The refund record could not be written.");
  return record;
}

/**
 * Steps 2 and 3 for a record written by `recordPendingRefund`: asks the
 * processor (with the record's own key) unless the record already carries a
 * refund, and stores what it answered.
 */
export async function requestRecordedRefund(input: {
  readonly record: typeof refundRecords.$inferSelect;
  readonly paymentIntentId: string;
  readonly destinationCharge: boolean;
  readonly reason?: "duplicate" | "requested_by_customer";
  readonly now: Date;
}): Promise<{
  readonly stripeRefundId: string;
  readonly status: RefundRecordStatus;
}> {
  const { record } = input;
  if (record.stripeRefundId && record.status !== "pending") {
    return {
      stripeRefundId: record.stripeRefundId,
      status: refundRecordStatus(record.status),
    };
  }
  if (!record.idempotencyKey) {
    throw new Error("A refund record needs its idempotency key.");
  }
  const refund = await refundPayment({
    paymentIntentId: input.paymentIntentId,
    amountMinor: record.amountMinor,
    reason: input.reason ?? "requested_by_customer",
    idempotencyKey: record.idempotencyKey,
    reverseTransfer: input.destinationCharge,
    refundApplicationFee: input.destinationCharge,
    refundRecordId: record.id,
  });
  const status = refundRecordStatus(refund.status);
  await getDatabase()
    .update(refundRecords)
    .set({ stripeRefundId: refund.id, status, updatedAt: input.now })
    .where(eq(refundRecords.id, record.id));
  return { stripeRefundId: refund.id, status };
}

export type UnappliedPaymentReason =
  "court-taken" | "order-ended" | "split-unfilled";

const BUYER_WORDS: Record<UnappliedPaymentReason, string> = {
  "court-taken":
    "Your payment for a court booking reached us after the court's hold had ended, and the court had been booked by someone else in the meantime, so the booking could not be made.",
  "order-ended":
    "Your payment reached us after this purchase had already ended (its checkout had expired or been cancelled), so it could not be completed.",
  "split-unfilled":
    "The shared court booking you paid your share of was not filled by everyone before its time ran out, so it did not go ahead.",
};

/**
 * Returns, in full and automatically, a payment the processor took for an
 * order Duna could not deliver. Audited, idempotent per payment and reason,
 * and the payer is told by e-mail. Never moves money for anything else.
 */
export async function refundUnappliedPayment(input: {
  readonly orderId: string;
  readonly paymentIntentId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly why: UnappliedPaymentReason;
  /** The person whose card paid (the buyer unless a share says otherwise). */
  readonly payerPersonId?: string;
  readonly traceId: string;
  readonly now: Date;
}): Promise<RefundRecordStatus> {
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, input.orderId),
  });
  if (!order?.organizationId) {
    throw new Error("The order of an unapplied payment was not found.");
  }
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error("An unapplied payment needs a positive amount.");
  }
  const payerPersonId = input.payerPersonId ?? order.buyerPersonId;
  // One key per payment, whatever the reason: a replay that now sees the
  // order ended (not the court taken) must resume this refund, not start a
  // second one.
  const idempotencyKey = `unapplied-payment:${input.paymentIntentId}`;
  const record = await recordPendingRefund({
    idempotencyKey,
    organizationId: order.organizationId,
    orderId: order.id,
    amountMinor: input.amountMinor,
    currency: input.currency,
    reason: `Automatic refund: ${BUYER_WORDS[input.why]}`,
    initiatedByPersonId: payerPersonId,
  });
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, order.organizationId),
  });
  const { stripeRefundId, status } = await requestRecordedRefund({
    record,
    paymentIntentId: input.paymentIntentId,
    destinationCharge: Boolean(organization?.stripeAccountId),
    now: input.now,
  });
  const auditKey = `${idempotencyKey}:audit`;
  const audited = await database.query.auditLog.findFirst({
    where: eq(auditLog.traceId, auditKey),
  });
  if (!audited) {
    await database.insert(auditLog).values({
      organizationId: order.organizationId,
      actorType: "system",
      action:
        status === "failed"
          ? "order.automatic_refund_failed"
          : "order.refunded_automatically",
      entityType: "refund",
      entityId: record.id,
      reason: `${BUYER_WORDS[input.why]} Refund ${stripeRefundId} (${status}).`,
      traceId: auditKey,
      createdAt: input.now,
    });
  }
  if (status === "failed") {
    // Alert-worthy: money was taken and the automatic return failed. Staff
    // see the failed refund record on the order.
    log.error("money.automatic_refund_failed", { why: input.why });
  } else {
    log.info("money.automatic_refund", { why: input.why, status });
  }
  const payer = await database.query.people.findFirst({
    where: eq(people.id, payerPersonId),
  });
  if (payer?.email && status !== "failed") {
    try {
      await sendTransactionalEmail({
        organizationId: order.organizationId,
        personId: payer.id,
        to: payer.email,
        subject: "We have refunded your payment",
        text: `${BUYER_WORDS[input.why]}\n\nWe have refunded the full amount to the card you paid with. Refunds usually show within 5 to 10 days. Nothing else is needed from you.`,
        idempotencyKey: `${idempotencyKey}:notice`,
      });
    } catch {
      // The refund stands; only the notice failed. It is not retried, so
      // the money is never asked for twice because of a mail outage.
      log.warn("money.automatic_refund_notice_failed", { why: input.why });
    }
  }
  return status;
}
