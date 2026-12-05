/**
 * What the Player app needs after a payment sheet closes, for every kind of
 * order (catalog, event, court):
 *
 * - `readPaymentOutcome`: the order's outcome and receipt. Webhooks normally
 *   settle an order; when one is slow this reads the payment processor
 *   directly and runs the same projection, so the app is never stranded.
 * - `cancelUnpaidCheckout`: the buyer closed the sheet. The payment is made
 *   unpayable first, then the order and everything it held are released.
 * - `expireAbandonedCheckouts`: the same, for attempts nobody came back to
 *   (hosted pages and native sheets), so an old pending order never blocks a
 *   new attempt.
 *
 * Nothing here charges or transfers money. An order is cancelled only after
 * the processor confirms its payment can no longer be paid. The sweep also
 * ends split court bookings that never filled, and their paid shares are
 * refunded automatically (split-bookings.ts).
 */
import {
  catalogFulfillments,
  getDatabase,
  orderItems,
  orders,
  orderTaxContexts,
} from "@duna/db";
import type { PaymentCharge } from "@duna/core";
import { and, asc, eq, gt, isNotNull, lt, or, sql } from "drizzle-orm";
import { log, report } from "@duna/observability";
import {
  isHeldForMembership,
  releaseMembershipFollowOnOrders,
  settleMembershipFollowOnOrders,
} from "./catalog-checkout";
import type { ApiActor } from "./context";
import { refundUnfilledSplitBookings } from "./split-bookings";
import {
  getStripeClient,
  isStripeConfigured,
  readProviderPaymentState,
  readProviderSubscriptionState,
  voidUnpaidCheckoutSession,
  voidUnpaidPaymentIntent,
  voidUnstartedSubscription,
} from "./payments";
import {
  projectSubscriptionOrderPaid,
  projectSucceededOrderPayment,
  releaseUnpaidOrder,
} from "./workflows";

export class PaymentOutcomeError extends Error {
  constructor(
    readonly code: "ORDER_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "PaymentOutcomeError";
  }
}

export interface PaymentOutcome {
  readonly orderId: string;
  /**
   * `paid`: taken and recorded. `pending`: not known yet; the purchase
   * appears by itself once it is. `cancelled` and `failed`: nothing was
   * charged for this order.
   */
  readonly outcome: "paid" | "pending" | "cancelled" | "failed";
  /** What was bought and what it cost: the buyer's own order. */
  readonly receipt: PaymentCharge & { readonly creditsApplied: number };
  /**
   * A purchase held for a required membership, until that membership is
   * paid (it completes then) or not (it is released, credits returned).
   */
  readonly followOn?: "waiting";
  readonly heldUntil?: string;
}

type OrderRow = typeof orders.$inferSelect;

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return JSON.parse(JSON.stringify(value)) as Readonly<Record<string, unknown>>;
}

async function fulfillmentDetails(orderId: string) {
  const fulfillment = await getDatabase().query.catalogFulfillments.findFirst({
    where: eq(catalogFulfillments.orderId, orderId),
  });
  const details = fulfillment?.details ?? {};
  return {
    nativeSubscriptionId:
      typeof details.nativeSubscriptionId === "string"
        ? details.nativeSubscriptionId
        : undefined,
    nativeTrial: details.nativeTrial === true,
    awaitingMembershipOrderId:
      typeof details.awaitingMembershipOrderId === "string"
        ? details.awaitingMembershipOrderId
        : undefined,
    paymentMethod:
      typeof details.paymentMethod === "string"
        ? details.paymentMethod
        : undefined,
    creditsApplied: Number(details.creditsApplied ?? 0),
    /** Made for a membership and neither completed nor released yet. */
    held: isHeldForMembership(details),
    /** Its membership was not paid: nothing was taken, credits returned. */
    released: typeof details.followOnReleasedAt === "string",
  };
}

/**
 * Brings a pending order up to date with the payment processor. Returns
 * after projecting a payment that succeeded; changes nothing otherwise.
 */
async function reconcilePendingOrder(
  order: OrderRow,
  now: Date,
  depth = 0,
): Promise<void> {
  const details = await fulfillmentDetails(order.id);
  // A held purchase whose credits are reserved already reads `paid`.
  if ((order.status !== "pending" && !details.held) || !isStripeConfigured()) {
    return;
  }
  if (details.awaitingMembershipOrderId && depth === 0) {
    const membershipOrder = await getDatabase().query.orders.findFirst({
      where: eq(orders.id, details.awaitingMembershipOrderId),
    });
    if (membershipOrder) await reconcilePendingOrder(membershipOrder, now, 1);
    await settleMembershipFollowOnOrders({
      membershipOrderId: details.awaitingMembershipOrderId,
      requestId: `direct:${order.id}`,
      now,
    });
  }
  if (order.status !== "pending") return;
  if (order.stripePaymentIntentId) {
    const payment = await readProviderPaymentState(order.stripePaymentIntentId);
    if (payment.state === "succeeded") {
      await projectSucceededOrderPayment({
        object: asRecord(payment.intent),
        occurredAt: now,
        traceId: `direct:${order.stripePaymentIntentId}`,
      });
    }
    return;
  }
  if (details.nativeSubscriptionId && details.nativeTrial) {
    const subscription = await readProviderSubscriptionState(
      details.nativeSubscriptionId,
    );
    if (subscription.status === "trialing" && subscription.hasPaymentMethod) {
      await projectSubscriptionOrderPaid({
        orderId: order.id,
        subscriptionId: details.nativeSubscriptionId,
        trialStarted: true,
        occurredAt: now,
        traceId: `direct:${details.nativeSubscriptionId}`,
      });
    }
  }
}

async function buildOutcome(order: OrderRow): Promise<PaymentOutcome> {
  const database = getDatabase();
  const [items, taxContext, details] = await Promise.all([
    database
      .select({
        description: orderItems.description,
        totalAmountMinor: orderItems.totalAmountMinor,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id)),
    database.query.orderTaxContexts.findFirst({
      where: eq(orderTaxContexts.orderId, order.id),
    }),
    fulfillmentDetails(order.id),
  ]);
  // A held purchase is not the buyer's until its membership is paid, even
  // though an order with reserved credits already reads `paid`; one that was
  // released reads `refunded` and was never theirs.
  const paid =
    !details.held &&
    !details.released &&
    (order.status === "paid" ||
      order.status === "partially-refunded" ||
      order.status === "refunded" ||
      order.status === "disputed");
  const taxMinor = paid
    ? order.taxTotalMinor
    : (taxContext?.taxAmountMinor ?? order.taxTotalMinor);
  // Lines are the order's own subtotal and fee, so they always add up to
  // the total even when a promo code or a payment plan changed an item.
  const itemLabel =
    items.map((item) => item.description).join(", ") || "Purchase";
  const lines = [
    { label: itemLabel, amountMinor: order.subtotalMinor },
    ...(order.feeTotalMinor > 0
      ? [{ label: "Service fee", amountMinor: order.feeTotalMinor }]
      : []),
  ];
  const membershipOrder = details.awaitingMembershipOrderId
    ? await database.query.orders.findFirst({
        where: eq(orders.id, details.awaitingMembershipOrderId),
      })
    : undefined;
  return {
    orderId: order.id,
    outcome: paid
      ? "paid"
      : order.status === "failed"
        ? "failed"
        : order.status === "cancelled" || details.released
          ? "cancelled"
          : "pending",
    receipt: {
      lines,
      taxMinor,
      totalMinor: order.subtotalMinor + order.feeTotalMinor + taxMinor,
      currency: order.currency,
      creditsApplied: details.creditsApplied,
    },
    ...(details.held && membershipOrder
      ? {
          followOn: "waiting" as const,
          heldUntil: order.expiresAt?.toISOString(),
        }
      : {}),
  };
}

async function loadOwnOrder(input: {
  readonly actor: ApiActor;
  readonly orderId?: string;
  readonly paymentIntentId?: string;
}): Promise<OrderRow> {
  const order = await getDatabase().query.orders.findFirst({
    where: input.orderId
      ? eq(orders.id, input.orderId)
      : eq(orders.stripePaymentIntentId, input.paymentIntentId ?? ""),
  });
  if (!order || order.buyerPersonId !== input.actor.personId) {
    throw new PaymentOutcomeError(
      "ORDER_NOT_FOUND",
      "This purchase was not found.",
    );
  }
  return order;
}

export async function readPaymentOutcome(input: {
  readonly actor: ApiActor;
  readonly orderId?: string;
  readonly paymentIntentId?: string;
  readonly now: Date;
}): Promise<PaymentOutcome> {
  let order = await loadOwnOrder(input);
  if (order.status === "pending" || (await fulfillmentDetails(order.id)).held) {
    try {
      await reconcilePendingOrder(order, input.now);
    } catch (error) {
      // The webhook remains the primary path; a failed direct read only
      // means the answer is still "pending".
      report(error, { event: "checkout.direct_read_failed" });
    }
    order =
      (await getDatabase().query.orders.findFirst({
        where: eq(orders.id, order.id),
      })) ?? order;
  }
  return buildOutcome(order);
}

/**
 * Makes an order's payment unpayable at the processor. False means it was
 * paid (or is settling) after all and the order must be left alone.
 */
async function voidOrderPayment(order: OrderRow): Promise<boolean> {
  if (!isStripeConfigured()) return true;
  const details = await fulfillmentDetails(order.id);
  if (details.nativeSubscriptionId) {
    return voidUnstartedSubscription({
      subscriptionId: details.nativeSubscriptionId,
      endTrialWithoutPaymentMethod: details.nativeTrial,
    });
  }
  if (order.stripePaymentIntentId) {
    return voidUnpaidPaymentIntent(order.stripePaymentIntentId);
  }
  if (order.stripeCheckoutSessionId) {
    return voidUnpaidCheckoutSession(order.stripeCheckoutSessionId);
  }
  return true;
}

async function endUnpaidOrder(
  order: OrderRow,
  now: Date,
  traceId: string,
): Promise<boolean> {
  if (order.status !== "pending") return false;
  if (!(await voidOrderPayment(order))) {
    await reconcilePendingOrder(order, now);
    return false;
  }
  return releaseUnpaidOrder({
    orderId: order.id,
    action: "order.checkout_expired",
    traceId,
    now,
    onlyIfPending: true,
  });
}

/**
 * The buyer closed the sheet without paying. Ends the order, and with it the
 * other half of a membership bundle. Returns the outcome, which is `paid`
 * when a payment had in fact gone through.
 */
export async function cancelUnpaidCheckout(input: {
  readonly actor: ApiActor;
  readonly orderId?: string;
  readonly paymentIntentId?: string;
  readonly now: Date;
}): Promise<PaymentOutcome> {
  const order = await loadOwnOrder(input);
  const details = await fulfillmentDetails(order.id);
  const traceId = `buyer-cancel:${order.id}`;
  if (details.awaitingMembershipOrderId) {
    // Closing either sheet of a bundle ends the membership payment; ending
    // that releases this held purchase with it.
    const membershipOrder = await getDatabase().query.orders.findFirst({
      where: eq(orders.id, details.awaitingMembershipOrderId),
    });
    if (
      membershipOrder?.status === "pending" &&
      membershipOrder.buyerPersonId === input.actor.personId
    ) {
      await endUnpaidOrder(membershipOrder, input.now, traceId);
    } else if (
      membershipOrder &&
      (membershipOrder.status === "cancelled" ||
        membershipOrder.status === "failed")
    ) {
      await releaseMembershipFollowOnOrders({
        membershipOrderId: membershipOrder.id,
        now: input.now,
      });
    }
  } else {
    await endUnpaidOrder(order, input.now, traceId);
  }
  const current =
    (await getDatabase().query.orders.findFirst({
      where: eq(orders.id, order.id),
    })) ?? order;
  return buildOutcome(current);
}

/**
 * Ends unpaid checkouts whose hold ran out: hosted pages nobody finished and
 * native sheets nobody came back to. Each order is checked with the payment
 * processor first; one that was paid is projected as paid instead. Every
 * step is conditional on the order still being pending, so overlapping runs
 * and webhooks are safe.
 */
export async function expireAbandonedCheckouts(input: {
  readonly now: Date;
  readonly limit?: number;
  /** Leave the newest attempts to their own sheet or page. */
  readonly graceMinutes?: number;
}): Promise<{
  readonly examined: number;
  readonly expired: number;
  readonly recovered: number;
  readonly splitBookingsEnded: number;
  readonly splitSharesRefunded: number;
}> {
  const database = getDatabase();
  const before = new Date(
    input.now.getTime() - (input.graceMinutes ?? 5) * 60_000,
  );
  const since = new Date(input.now.getTime() - 14 * 24 * 60 * 60_000);
  const candidates = await database
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.status, "pending"),
        isNotNull(orders.expiresAt),
        lt(orders.expiresAt, before),
        gt(orders.expiresAt, since),
        or(
          isNotNull(orders.stripeCheckoutSessionId),
          isNotNull(orders.stripePaymentIntentId),
          // Native subscriptions awaiting a trial setup, and purchases held
          // for a membership, carry no payment reference of their own.
          sql`exists (
            select 1 from ${catalogFulfillments}
            where ${catalogFulfillments.orderId} = ${orders.id}
              and (
                ${catalogFulfillments.details} ? 'nativeSubscriptionId'
                or (
                  ${catalogFulfillments.details} ? 'awaitingMembershipOrderId'
                  and ${catalogFulfillments.details}->>'paymentMethod' <> 'cash'
                )
              )
          )`,
        ),
      ),
    )
    .orderBy(asc(orders.expiresAt))
    .limit(input.limit ?? 50);
  let expired = 0;
  let recovered = 0;
  // Purchases whose credits are reserved read `paid`, so the query above
  // never sees them. One left held past its time is completed if its
  // membership was paid and released (credits returned) if it was not.
  const heldWithCredits = await database
    .select({ details: catalogFulfillments.details })
    .from(catalogFulfillments)
    .innerJoin(orders, eq(orders.id, catalogFulfillments.orderId))
    .where(
      and(
        eq(orders.status, "paid"),
        isNotNull(orders.expiresAt),
        lt(orders.expiresAt, before),
        gt(orders.expiresAt, since),
        sql`${catalogFulfillments.details} ? 'awaitingMembershipOrderId'`,
        sql`not ${catalogFulfillments.details} ? 'followOnSettledAt'`,
        sql`not ${catalogFulfillments.details} ? 'followOnReleasedAt'`,
      ),
    )
    .limit(input.limit ?? 50);
  for (const { details } of heldWithCredits) {
    try {
      const membershipOrderId = String(details.awaitingMembershipOrderId);
      const membershipOrder = await database.query.orders.findFirst({
        where: eq(orders.id, membershipOrderId),
      });
      if (membershipOrder?.status === "paid") {
        await settleMembershipFollowOnOrders({
          membershipOrderId,
          requestId: `sweep:${membershipOrderId}`,
          now: input.now,
        });
        recovered += 1;
      } else if (
        membershipOrder?.status === "cancelled" ||
        membershipOrder?.status === "failed"
      ) {
        await releaseMembershipFollowOnOrders({
          membershipOrderId,
          now: input.now,
        });
        expired += 1;
      }
    } catch (error) {
      report(error, { event: "checkout.sweep_failed" });
    }
  }
  for (const order of candidates) {
    try {
      const details = await fulfillmentDetails(order.id);
      if (details.awaitingMembershipOrderId) {
        // A purchase held for a membership (with or without an authorised
        // card payment of its own) is never ended by itself: it is resolved
        // with its membership order (FINDINGS F1). While that payment is
        // pending or still payable it waits; the sweep ends the membership
        // order itself once its own time is up (after making its payment
        // unpayable), and that releases this purchase with it. A paid
        // membership completes it; an ended one releases it.
        const membershipOrder = await database.query.orders.findFirst({
          where: eq(orders.id, details.awaitingMembershipOrderId),
        });
        if (membershipOrder?.status === "pending") continue;
        if (membershipOrder?.status === "paid") {
          await settleMembershipFollowOnOrders({
            membershipOrderId: membershipOrder.id,
            requestId: `sweep:${order.id}`,
            now: input.now,
          });
          recovered += 1;
          continue;
        }
        if (membershipOrder) {
          await releaseMembershipFollowOnOrders({
            membershipOrderId: membershipOrder.id,
            now: input.now,
          });
          expired += 1;
          continue;
        }
      }
      if (
        order.stripeCheckoutSessionId &&
        !order.stripePaymentIntentId &&
        isStripeConfigured()
      ) {
        // A hosted page that was paid although its webhook never landed.
        const session = await getStripeClient().checkout.sessions.retrieve(
          order.stripeCheckoutSessionId,
        );
        const sessionIntent =
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id;
        if (session.mode === "payment" && sessionIntent) {
          const payment = await readProviderPaymentState(sessionIntent);
          if (payment.state === "succeeded") {
            await projectSucceededOrderPayment({
              object: asRecord(payment.intent),
              occurredAt: input.now,
              traceId: `sweep:${sessionIntent}`,
            });
          }
        }
      }
      const current = await database.query.orders.findFirst({
        where: eq(orders.id, order.id),
      });
      if (!current || current.status !== "pending") {
        if (current?.status === "paid") recovered += 1;
        continue;
      }
      if (await endUnpaidOrder(current, input.now, `sweep:${order.id}`)) {
        expired += 1;
      } else {
        const after = await database.query.orders.findFirst({
          where: eq(orders.id, order.id),
        });
        if (after?.status === "paid") recovered += 1;
      }
    } catch (error) {
      report(error, { event: "checkout.sweep_failed" });
    }
  }
  const split = await refundUnfilledSplitBookings({
    now: input.now,
    graceMinutes: input.graceMinutes,
  });
  log.info("checkout.sweep", {
    examined: candidates.length,
    expired,
    recovered,
    splitRefunds: split.refundedShares,
  });
  return {
    examined: candidates.length,
    expired,
    recovered,
    splitBookingsEnded: split.bookings,
    splitSharesRefunded: split.refundedShares,
  };
}
