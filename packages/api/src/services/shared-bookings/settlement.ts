/**
 * Shared court bookings: settlement at the deadline (docs/product/
 * shared-bookings.md, docs/state-machines/money/shared-booking-settlement.md).
 *
 * Two hours after a shared booking's scheduled end, the shares nobody paid
 * are charged to the owner's saved payment method: the one automatic charge
 * in Duna, made only under the consent stored with the booking and never
 * above its cap (also a database CHECK).
 *
 * Every step is keyed and conditional, so overlapping job runs, duplicated
 * or reordered webhooks and a crash between any two steps are safe:
 *
 * 1. `openSettlement` fixes the unpaid shares in one transaction under the
 *    booking's row lock (unique per booking). A crash before it leaves
 *    nothing; the next run opens it.
 * 2. `attemptCharge` asks the processor with a key made of the booking, the
 *    card and the amount. A crash after the processor answered is recovered
 *    two ways: the retry returns the same charge, and the payment webhook
 *    projects the order as paid.
 * 3. `reconcileSettlement` derives everything else from stored facts (is the
 *    order paid; which covered players have paid since; which refunds
 *    exist), so running it twice changes nothing.
 *
 * Logs carry ids, states and counts: never amounts, cards or names.
 */
import {
  appliedFees,
  auditLog,
  courtBookingParticipants,
  courtBookings,
  getDatabase,
  getTransactionalDatabase,
  orderItems,
  orderTaxContexts,
  orders,
  organizations,
  people,
  pickupParticipants,
  refundRecords,
  sharedBookingSettlements,
  sharedBookingTerms,
  venues,
  type SharedBookingCoveredShare,
} from "@duna/db";
import {
  formatMoneyMinor,
  ownerRefundDueMinor,
  withinOwnerCap,
  settlementAmount,
  shareReminderSchedule,
} from "@duna/core";
import { log, report } from "@duna/observability";
import {
  calculateOperatorProcessingFee,
  calculateOrganizationCommissionFee,
  type CurrencyCode,
} from "@duna/pricing";
import {
  and,
  eq,
  gt,
  inArray,
  like,
  lte,
  ne,
  notExists,
  sql,
} from "drizzle-orm";
import { notDemoOrganization } from "../../demo-workspaces";
import {
  recordPendingRefund,
  requestRecordedRefund,
} from "../../automatic-refunds";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { loadOrganizationCommissionPolicy } from "../../organization-billing";
import {
  automaticTaxEnabledInCurrentStripeMode,
  calculateNativePaymentTax,
  chargeSavedCardOffSession,
  createCourtBookingPaymentIntent,
  createCourtCheckoutSession,
  createMobilePaymentCustomerSession,
  getOrCreatePlayerStripeCustomer,
  getStripeClient,
  getStripePublishableKey,
  isStripeConfigured,
  listSavedCardIds,
  paymentMethodOfIntent,
  voidUnpaidCheckoutSession,
  voidUnpaidPaymentIntent,
  type NativeTaxCalculation,
} from "../../payments";
import {
  MARKETPLACE_TAX_POLICY_VERSION,
  STRIPE_TAX_CODES,
} from "../../tax-policy";
import { SharedBookingError } from "./errors";
import {
  bookingNoticeContext,
  queueSharedNotices,
  type QueuedNotice,
} from "./notices";
import { releaseStaleShareOrder } from "./terms";

type Settlement = typeof sharedBookingSettlements.$inferSelect;
type Participant = typeof courtBookingParticipants.$inferSelect;

const isUnpaidShare = (participant: Participant) =>
  participant.role !== "organizer" &&
  participant.shareAmountMinor > 0 &&
  participant.status !== "paid";

async function participantsOf(bookingId: string): Promise<Participant[]> {
  return getDatabase()
    .select()
    .from(courtBookingParticipants)
    .where(eq(courtBookingParticipants.bookingId, bookingId));
}

async function namesOf(participants: readonly Participant[]) {
  const ids = participants.flatMap((row) =>
    row.personId ? [row.personId] : [],
  );
  const rows =
    ids.length > 0
      ? await getDatabase()
          .select({ id: people.id, displayName: people.displayName })
          .from(people)
          .where(inArray(people.id, ids))
      : [];
  const nameOf = new Map(rows.map((row) => [row.id, row.displayName]));
  return participants.map(
    (row) =>
      (row.personId ? nameOf.get(row.personId) : undefined) ??
      row.invitedName ??
      "Invited player",
  );
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

/**
 * Queues each unpaid player's reminders (see `shareReminderSchedule`). Run
 * when the owner's payment confirms the booking; a repeat queues nothing.
 * Players without a Duna account get the booking flow's invitation only.
 */
export async function scheduleShareReminders(input: {
  readonly bookingId: string;
  readonly now: Date;
}): Promise<number> {
  const [context, terms, participants] = await Promise.all([
    bookingNoticeContext(input.bookingId),
    getDatabase().query.sharedBookingTerms.findFirst({
      where: eq(sharedBookingTerms.bookingId, input.bookingId),
    }),
    participantsOf(input.bookingId),
  ]);
  if (!context || !terms) return 0;
  const notices: QueuedNotice[] = [];
  for (const participant of participants) {
    if (!isUnpaidShare(participant)) continue;
    if (participant.status === "declined") continue;
    // Without a Duna account there is no app or push: the invitation and
    // the final reminder go to the e-mail the owner supplied.
    if (!participant.personId && !participant.invitedEmail) continue;
    const data = {
      ownerName: context.ownerFirstName,
      where: context.where,
      shareMinor: participant.shareAmountMinor,
      currency: context.currency,
      deadlineAt: terms.shareDeadlineAt.toISOString(),
      deadlineDay: context.day(terms.shareDeadlineAt),
      timeZone: context.timeZone,
    };
    for (const reminder of shareReminderSchedule({
      invitedAt: input.now,
      startsAt: context.startsAt,
      endsAt: context.endsAt,
      timeZone: context.timeZone,
    })) {
      if (
        !participant.personId &&
        reminder.kind !== "invited" &&
        reminder.kind !== "final"
      ) {
        continue;
      }
      notices.push({
        organizationId: context.organizationId,
        bookingId: input.bookingId,
        recipientPersonId: participant.personId ?? null,
        participantId: participant.id,
        kind: `share-${reminder.kind}` as const,
        dedupeKey: `share:${participant.id}:${reminder.kind}`,
        data,
        scheduledFor: reminder.at,
      });
    }
  }
  return queueSharedNotices(notices, input.now);
}

/**
 * The owner's one summary, when the booking ends: how many shares are
 * unpaid and what they will be charged at the deadline. Built from the
 * shares as they stand then.
 */
export async function queueOwnerSummaries(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<number> {
  const database = getDatabase();
  const ended = await database
    .select({ bookingId: sharedBookingTerms.bookingId })
    .from(sharedBookingTerms)
    .innerJoin(
      courtBookings,
      eq(courtBookings.id, sharedBookingTerms.bookingId),
    )
    .where(
      and(
        eq(courtBookings.status, "confirmed"),
        lte(courtBookings.endsAt, input.now),
        gt(sharedBookingTerms.shareDeadlineAt, input.now),
        sql`not exists (select 1 from shared_booking_notices n where n.dedupe_key = 'owner-summary:' || ${sharedBookingTerms.bookingId}::text)`,
        notDemoOrganization(courtBookings.organizationId),
      ),
    )
    .limit(input.limit ?? 100);
  let queued = 0;
  for (const { bookingId } of ended) {
    const [context, terms, participants] = await Promise.all([
      bookingNoticeContext(bookingId),
      database.query.sharedBookingTerms.findFirst({
        where: eq(sharedBookingTerms.bookingId, bookingId),
      }),
      participantsOf(bookingId),
    ]);
    if (!context || !terms) continue;
    const { amountMinor, unpaid } = settlementAmount({
      shares: participants
        .filter((row) => row.role !== "organizer")
        .map((row) => ({
          participantId: row.id,
          shareMinor: row.shareAmountMinor,
          paid: row.status === "paid",
        })),
      capMinor: terms.capMinor,
    });
    if (amountMinor <= 0) continue;
    queued += await queueSharedNotices(
      [
        {
          organizationId: context.organizationId,
          bookingId,
          recipientPersonId: terms.ownerPersonId,
          kind: "owner-summary",
          dedupeKey: `owner-summary:${bookingId}`,
          data: {
            where: context.where,
            unpaidCount: unpaid.length,
            amountMinor,
            currency: context.currency,
            deadlineAt: terms.shareDeadlineAt.toISOString(),
            timeZone: context.timeZone,
          },
          scheduledFor: input.now,
        },
      ],
      input.now,
    );
  }
  return queued;
}

/** The owner's one nudge of the players who have not paid. */
export async function nudgeUnpaidPlayers(input: {
  readonly actor: ApiActor;
  readonly bookingId: string;
  readonly traceId: string;
  readonly now: Date;
}): Promise<{ readonly nudged: number }> {
  const database = getDatabase();
  const terms = await database.query.sharedBookingTerms.findFirst({
    where: eq(sharedBookingTerms.bookingId, input.bookingId),
  });
  if (!terms || terms.ownerPersonId !== input.actor.personId) {
    throw new SharedBookingError("NOT_FOUND", "Shared booking was not found.");
  }
  const booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.id, input.bookingId),
  });
  if (booking?.status !== "confirmed" || terms.shareDeadlineAt <= input.now) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "The time to pay shares for this booking has passed.",
    );
  }
  const [claimed] = await database
    .update(sharedBookingTerms)
    .set({ nudgedAt: input.now, updatedAt: input.now })
    .where(
      and(
        eq(sharedBookingTerms.bookingId, input.bookingId),
        sql`${sharedBookingTerms.nudgedAt} is null`,
      ),
    )
    .returning({ bookingId: sharedBookingTerms.bookingId });
  if (!claimed) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "You have already nudged these players. They also get reminders before the deadline.",
    );
  }
  const [context, participants] = await Promise.all([
    bookingNoticeContext(input.bookingId),
    participantsOf(input.bookingId),
  ]);
  const unpaid = participants.filter(
    (row) => isUnpaidShare(row) && row.status !== "declined" && row.personId,
  );
  const nudged = context
    ? await queueSharedNotices(
        unpaid.map((participant) => ({
          organizationId: context.organizationId,
          bookingId: input.bookingId,
          recipientPersonId: participant.personId!,
          participantId: participant.id,
          kind: "share-nudge" as const,
          dedupeKey: `share:${participant.id}:nudge`,
          data: {
            ownerName: context.ownerFirstName,
            where: context.where,
            shareMinor: participant.shareAmountMinor,
            currency: context.currency,
            deadlineAt: terms.shareDeadlineAt.toISOString(),
            timeZone: context.timeZone,
          },
          scheduledFor: input.now,
        })),
        input.now,
      )
    : 0;
  await database.insert(auditLog).values({
    organizationId: terms.organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "court-booking.share_nudge",
    entityType: "court-booking",
    entityId: input.bookingId,
    reason: "The owner nudged the players who have not paid their share.",
    traceId: input.traceId,
    createdAt: input.now,
  });
  return { nudged };
}

/**
 * The owner removes an invited player who has not paid. The other shares do
 * not change (nobody's agreed amount moves); the removed player's share
 * stays with the owner and is charged at the deadline like any unpaid share.
 */
export async function removeSharedBookingPlayer(input: {
  readonly actor: ApiActor;
  readonly bookingId: string;
  readonly participantId: string;
  readonly traceId: string;
  readonly now: Date;
}): Promise<{ readonly removed: true; readonly ownerNowCoversMinor: number }> {
  const database = getDatabase();
  const terms = await database.query.sharedBookingTerms.findFirst({
    where: eq(sharedBookingTerms.bookingId, input.bookingId),
  });
  if (!terms || terms.ownerPersonId !== input.actor.personId) {
    throw new SharedBookingError("NOT_FOUND", "Shared booking was not found.");
  }
  const participant = (await participantsOf(input.bookingId)).find(
    (row) => row.id === input.participantId,
  );
  if (!participant || participant.role === "organizer") {
    throw new SharedBookingError(
      "NOT_FOUND",
      "That player is not on this booking.",
    );
  }
  if (terms.shareDeadlineAt <= input.now) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "Players can no longer be removed: the time to pay has passed.",
    );
  }
  if (participant.status === "paid") {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "This player has paid their share. Ask the club to refund them before removing them.",
    );
  }
  if (participant.status !== "declined") {
    await releaseStaleShareOrder({ participant, now: input.now });
    await database.batch([
      database
        .update(courtBookingParticipants)
        .set({ status: "declined", updatedAt: input.now })
        .where(
          and(
            eq(courtBookingParticipants.id, participant.id),
            ne(courtBookingParticipants.status, "paid"),
          ),
        ),
      database.insert(auditLog).values({
        organizationId: terms.organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "court-booking.shared_player_removed",
        entityType: "court-booking",
        entityId: input.bookingId,
        reason:
          "The owner removed an unpaid player; that share stays with the owner.",
        traceId: input.traceId,
        createdAt: input.now,
      }),
    ]);
  }
  return { removed: true, ownerNowCoversMinor: participant.shareAmountMinor };
}

// ---------------------------------------------------------------------------
// Settlement
// ---------------------------------------------------------------------------

/** How a share's amount divides into the court's price and the fees on it. */
async function shareEconomics(input: {
  readonly bookingId: string;
  readonly organizationId: string;
  readonly amountMinor: number;
  readonly currency: string;
}) {
  const database = getDatabase();
  const [organizer] = await database
    .select({ orderId: courtBookingParticipants.orderId })
    .from(courtBookingParticipants)
    .where(
      and(
        eq(courtBookingParticipants.bookingId, input.bookingId),
        eq(courtBookingParticipants.role, "organizer"),
      ),
    )
    .limit(1);
  const organizerOrder = organizer?.orderId
    ? await database.query.orders.findFirst({
        where: eq(orders.id, organizer.orderId),
      })
    : undefined;
  // The owner's own order may carry tax in its total; the ratio is of the
  // amounts before tax.
  const organizerTotal = organizerOrder
    ? organizerOrder.subtotalMinor + organizerOrder.feeTotalMinor
    : 0;
  const subtotalMinor =
    organizerOrder && organizerTotal > 0
      ? Math.min(
          input.amountMinor,
          Math.round(
            (input.amountMinor * organizerOrder.subtotalMinor) / organizerTotal,
          ),
        )
      : input.amountMinor;
  const currency = input.currency as CurrencyCode;
  const processingFee = calculateOperatorProcessingFee({
    amountMinor: subtotalMinor,
    currency,
    method: "online-card",
  });
  const commissionPolicy = await loadOrganizationCommissionPolicy(
    input.organizationId,
  );
  const commissionFee = calculateOrganizationCommissionFee({
    amountMinor: subtotalMinor,
    currency,
    rateBps: commissionPolicy.rateBps,
    organizationId: input.organizationId,
    plan: commissionPolicy.effectivePlan,
    source: commissionPolicy.source,
  });
  const feeTotalMinor = input.amountMinor - subtotalMinor;
  return {
    organizerOrder,
    subtotalMinor,
    feeTotalMinor,
    processingFee,
    commissionFee,
    commissionRateBps: commissionPolicy.rateBps,
    applicationFeeMinor: Math.min(
      input.amountMinor,
      feeTotalMinor + processingFee.amountMinor + commissionFee.amountMinor,
    ),
  };
}

/** Step 1: fixes the unpaid shares and writes the settlement and its order. */
async function openSettlement(input: {
  readonly bookingId: string;
  readonly now: Date;
}): Promise<Settlement | undefined> {
  const settlementId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  const opened = await getTransactionalDatabase().transaction(async (tx) => {
    const lock = await tx.execute(
      sql`select status from court_bookings where id = ${input.bookingId}::uuid for update`,
    );
    const status = (lock.rows[0] as { status?: string } | undefined)?.status;
    const terms = await tx.query.sharedBookingTerms.findFirst({
      where: eq(sharedBookingTerms.bookingId, input.bookingId),
    });
    // Only a confirmed booking made under the owner guarantee is settled.
    if (status !== "confirmed" || !terms) return undefined;
    if (terms.shareDeadlineAt > input.now) return undefined;
    const existing = await tx.query.sharedBookingSettlements.findFirst({
      where: eq(sharedBookingSettlements.bookingId, input.bookingId),
    });
    if (existing) return existing;
    const participants = await tx
      .select()
      .from(courtBookingParticipants)
      .where(eq(courtBookingParticipants.bookingId, input.bookingId));
    const { amountMinor, unpaid, overCap } = settlementAmount({
      shares: participants
        .filter((row) => row.role !== "organizer")
        .map((row) => ({
          participantId: row.id,
          shareMinor: row.shareAmountMinor,
          paid: row.status === "paid",
        })),
      capMinor: terms.capMinor,
    });
    if (overCap) {
      // Never expected: shares are fixed at booking. The charge is held to
      // the cap the owner agreed to, and the defect is reported.
      report(new Error("Unpaid shares exceed the owner's stored cap"), {
        event: "shared-bookings.settlement.over_cap",
      });
    }
    const covered: SharedBookingCoveredShare[] = unpaid.map((share) => ({
      participantId: share.participantId,
      shareMinor: share.shareMinor,
    }));
    if (amountMinor > 0) {
      await tx.insert(orders).values({
        id: orderId,
        organizationId: terms.organizationId,
        buyerPersonId: terms.ownerPersonId,
        status: "pending",
        currency: terms.currency,
        // The split into price and fees is written by `prepareOrder`.
        subtotalMinor: amountMinor,
        feeTotalMinor: 0,
        taxTotalMinor: 0,
        totalMinor: amountMinor,
        idempotencyKey: `shared-settlement:${input.bookingId}`,
        checkoutSurface: "off-session",
        // No expiry: the checkout sweep must never end this order.
        expiresAt: null,
      });
      await tx.insert(orderItems).values({
        orderId,
        kind: "booking",
        referenceId: input.bookingId,
        description:
          "Shared court booking · unpaid shares covered by the owner",
        quantity: 1,
        unitAmountMinor: amountMinor,
        totalAmountMinor: amountMinor,
      });
    }
    const [settlement] = await tx
      .insert(sharedBookingSettlements)
      .values({
        id: settlementId,
        bookingId: input.bookingId,
        organizationId: terms.organizationId,
        ownerPersonId: terms.ownerPersonId,
        status: amountMinor > 0 ? "charging" : "nothing-due",
        covered,
        amountMinor,
        capMinor: terms.capMinor,
        currency: terms.currency,
        orderId: amountMinor > 0 ? orderId : null,
        resolvedAt: amountMinor > 0 ? null : input.now,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoNothing({ target: sharedBookingSettlements.bookingId })
      .returning();
    if (!settlement) {
      return tx.query.sharedBookingSettlements.findFirst({
        where: eq(sharedBookingSettlements.bookingId, input.bookingId),
      });
    }
    await tx.insert(auditLog).values({
      organizationId: terms.organizationId,
      actorType: "system",
      action: "court-booking.settlement_opened",
      entityType: "court-booking",
      entityId: input.bookingId,
      afterHash: stableHash({ covered: covered.length, capped: overCap }),
      reason:
        amountMinor > 0
          ? "The share deadline passed; the unpaid shares are charged to the owner under their stored consent."
          : "The share deadline passed; every share had been paid.",
      traceId: `shared-settlement:${input.bookingId}`,
      createdAt: input.now,
    });
    return settlement;
  });
  if (opened) {
    log.info("shared-bookings.settlement.opened", {
      bookingId: input.bookingId,
      status: opened.status,
      covered: opened.covered.length,
    });
  }
  return opened;
}

async function bookingResource(bookingId: string) {
  const [row] = await getDatabase()
    .select({
      bookingId: courtBookings.id,
      organizationId: courtBookings.organizationId,
      venueId: courtBookings.venueId,
      totalAmountMinor: courtBookings.totalAmountMinor,
      venueName: venues.name,
      line1: venues.addressLine1,
      line2: venues.addressLine2,
      city: venues.locality,
      region: venues.administrativeArea,
      postalCode: venues.postalCode,
      country: venues.countryCode,
      organizationName: organizations.name,
      stripeAccountId: organizations.stripeAccountId,
      stripeChargesEnabled: organizations.stripeChargesEnabled,
      stripeTaxEnabled: organizations.stripeTaxEnabled,
    })
    .from(courtBookings)
    .innerJoin(venues, eq(venues.id, courtBookings.venueId))
    .innerJoin(
      organizations,
      eq(organizations.id, courtBookings.organizationId),
    )
    .where(eq(courtBookings.id, bookingId));
  return row;
}

/**
 * Brings the settlement's pending order to the amount now asked, with its
 * price / fee split, fee rows and tax context. Safe to repeat.
 */
async function prepareOrder(input: {
  readonly settlement: Settlement;
  readonly now: Date;
}) {
  const { settlement } = input;
  const database = getDatabase();
  const resource = await bookingResource(settlement.bookingId);
  if (!resource || !settlement.orderId) {
    throw new Error("A settlement's booking or order is missing.");
  }
  const economics = await shareEconomics({
    bookingId: settlement.bookingId,
    organizationId: settlement.organizationId,
    amountMinor: settlement.amountMinor,
    currency: settlement.currency,
  });
  const [item] = await database
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(eq(orderItems.orderId, settlement.orderId))
    .limit(1);
  await database.batch([
    database
      .update(orders)
      .set({
        subtotalMinor: economics.subtotalMinor,
        feeTotalMinor: economics.feeTotalMinor,
        taxTotalMinor: 0,
        totalMinor: settlement.amountMinor,
        updatedAt: input.now,
      })
      .where(
        and(eq(orders.id, settlement.orderId), eq(orders.status, "pending")),
      ),
    database
      .update(orderItems)
      .set({
        unitAmountMinor: economics.subtotalMinor,
        totalAmountMinor: economics.subtotalMinor,
      })
      .where(eq(orderItems.orderId, settlement.orderId)),
    database
      .delete(appliedFees)
      .where(eq(appliedFees.orderId, settlement.orderId)),
    ...[
      economics.feeTotalMinor > 0
        ? {
            ruleId: "duna-booking-split-share",
            payer: "consumer" as const,
            amountMinor: economics.feeTotalMinor,
            currency: settlement.currency,
            ruleInputs: { coveredShares: settlement.covered.length },
          }
        : undefined,
      economics.processingFee.amountMinor > 0
        ? {
            ruleId: economics.processingFee.id,
            payer: economics.processingFee.payer,
            amountMinor: economics.processingFee.amountMinor,
            currency: economics.processingFee.currency,
            ruleInputs: economics.processingFee.ruleInputs,
          }
        : undefined,
      economics.commissionFee.amountMinor > 0
        ? {
            ruleId: economics.commissionFee.id,
            payer: economics.commissionFee.payer,
            amountMinor: economics.commissionFee.amountMinor,
            currency: economics.commissionFee.currency,
            ruleInputs: economics.commissionFee.ruleInputs,
          }
        : undefined,
    ]
      .filter((fee) => fee !== undefined)
      .map((fee) =>
        database
          .insert(appliedFees)
          .values({ ...fee, orderId: settlement.orderId! }),
      ),
    database
      .insert(orderTaxContexts)
      .values({
        orderId: settlement.orderId,
        organizationId: settlement.organizationId,
        venueId: resource.venueId,
        source: "venue",
        addressSnapshot: {
          line1: resource.line1 ?? undefined,
          line2: resource.line2 ?? undefined,
          city: resource.city ?? undefined,
          region: resource.region ?? undefined,
          postalCode: resource.postalCode ?? undefined,
          country: resource.country,
        },
        itemTaxCodes: item
          ? [
              {
                orderItemId: item.id,
                stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
              },
            ]
          : [],
        policyVersion: MARKETPLACE_TAX_POLICY_VERSION,
        currency: settlement.currency,
      })
      .onConflictDoNothing(),
  ]);
  return { resource, economics };
}

async function taxFor(input: {
  readonly settlement: Settlement;
  readonly customerId: string;
  readonly taxEnabled: boolean;
}): Promise<NativeTaxCalculation | undefined> {
  if (!automaticTaxEnabledInCurrentStripeMode(input.taxEnabled))
    return undefined;
  const tax = await calculateNativePaymentTax({
    customerId: input.customerId,
    currency: input.settlement.currency as CurrencyCode,
    lines: [
      {
        reference: input.settlement.orderId!,
        amountMinor: input.settlement.amountMinor,
        stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
      },
    ],
  });
  await getDatabase()
    .update(orderTaxContexts)
    .set({
      stripeTaxCalculationId: tax.calculationId,
      taxAmountMinor: tax.taxMinor,
    })
    .where(eq(orderTaxContexts.orderId, input.settlement.orderId!));
  return tax;
}

/**
 * Step 2: the automatic charge. Tries the card saved at checkout, then the
 * owner's other saved cards. Returns true when one succeeded.
 */
async function attemptCharge(input: {
  readonly settlement: Settlement;
  readonly now: Date;
}): Promise<boolean> {
  const { settlement } = input;
  const database = getDatabase();
  // The cap is checked here as well as by the database.
  if (
    settlement.amountMinor <= 0 ||
    settlement.amountMinor > settlement.capMinor
  ) {
    throw new Error("A settlement amount is outside the owner's cap.");
  }
  const owner = await database.query.people.findFirst({
    where: eq(people.id, settlement.ownerPersonId),
  });
  const { resource, economics } = await prepareOrder(input);
  let failureCode = "no-saved-method";
  let attempts = 0;
  if (
    owner?.stripeCustomerId &&
    resource.stripeAccountId &&
    resource.stripeChargesEnabled &&
    isStripeConfigured()
  ) {
    const methods: string[] = [];
    const organizerIntent = economics.organizerOrder?.stripePaymentIntentId;
    if (organizerIntent) {
      try {
        const saved = await paymentMethodOfIntent(organizerIntent);
        if (saved) methods.push(saved);
      } catch {
        // Fall back to the customer's saved cards.
      }
    }
    for (const method of await listSavedCardIds(owner.stripeCustomerId)) {
      if (!methods.includes(method)) methods.push(method);
    }
    let tax: NativeTaxCalculation | undefined;
    try {
      tax = await taxFor({
        settlement,
        customerId: owner.stripeCustomerId,
        taxEnabled: resource.stripeTaxEnabled,
      });
    } catch {
      // No usable tax location: the owner pays with the pay-now link, where
      // they can give one.
      methods.length = 0;
      failureCode = "tax-location-required";
    }
    if (
      !withinOwnerCap({
        amountMinor: settlement.amountMinor,
        taxMinor: tax?.taxMinor ?? 0,
        capMinor: settlement.capMinor,
      })
    ) {
      // Tax would take the charge past the one figure the owner agreed to:
      // nothing is charged automatically. They are asked to pay instead.
      methods.length = 0;
      failureCode = "above-cap";
    }
    for (const method of methods.slice(0, 4)) {
      attempts += 1;
      const result = await chargeSavedCardOffSession({
        orderId: settlement.orderId!,
        bookingId: settlement.bookingId,
        personId: settlement.ownerPersonId,
        customerId: owner.stripeCustomerId,
        paymentMethodId: method,
        description: `${resource.venueName} · unpaid shares of your shared court booking`,
        amountMinor: settlement.amountMinor,
        currency: settlement.currency,
        applicationFeeMinor: economics.applicationFeeMinor,
        connectedAccountId: resource.stripeAccountId,
        idempotencyKey: `shared-settlement:${settlement.bookingId}:${method}:${settlement.amountMinor}`,
        charge: { tax },
      });
      if (result.outcome === "succeeded") {
        await database
          .update(orders)
          .set({
            stripePaymentIntentId: result.paymentIntentId,
            updatedAt: input.now,
          })
          .where(eq(orders.id, settlement.orderId!));
        // Projected exactly as the payment webhook would (whichever comes
        // first wins; the other is a no-op).
        const intent = await getStripeClient().paymentIntents.retrieve(
          result.paymentIntentId,
        );
        const { projectSucceededOrderPayment } =
          await import("../../workflows");
        await projectSucceededOrderPayment({
          object: intent as unknown as Readonly<Record<string, unknown>>,
          occurredAt: input.now,
          traceId: `shared-settlement:${settlement.bookingId}`,
        });
        return true;
      }
      failureCode = result.code;
    }
  } else if (!isStripeConfigured() || !resource.stripeAccountId) {
    failureCode = "payments-not-ready";
  }
  const terms = await database.query.sharedBookingTerms.findFirst({
    where: eq(sharedBookingTerms.bookingId, settlement.bookingId),
  });
  const graceEndsAt = new Date(
    input.now.getTime() + (terms?.graceHours ?? 48) * 3_600_000,
  );
  const [moved] = await database
    .update(sharedBookingSettlements)
    .set({
      status: "action-required",
      attemptCount: settlement.attemptCount + attempts,
      lastFailureCode: failureCode.slice(0, 64),
      graceEndsAt,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(sharedBookingSettlements.id, settlement.id),
        eq(sharedBookingSettlements.status, "charging"),
      ),
    )
    .returning({ id: sharedBookingSettlements.id });
  if (moved) {
    const context = await bookingNoticeContext(settlement.bookingId);
    await database.insert(auditLog).values({
      organizationId: settlement.organizationId,
      actorType: "system",
      action: "court-booking.settlement_charge_failed",
      entityType: "court-booking",
      entityId: settlement.bookingId,
      afterHash: stableHash({ attempts, failureCode }),
      reason:
        "The owner's saved payment methods could not be charged automatically; the owner was asked to pay.",
      traceId: `shared-settlement:${settlement.bookingId}`,
      createdAt: input.now,
    });
    if (context) {
      await queueSharedNotices(
        [
          {
            organizationId: settlement.organizationId,
            bookingId: settlement.bookingId,
            recipientPersonId: settlement.ownerPersonId,
            kind: "owner-action-required",
            dedupeKey: `owner-action-required:${settlement.bookingId}`,
            data: {
              where: context.where,
              amountMinor: settlement.amountMinor,
              currency: settlement.currency,
              graceEndsDay: context.day(graceEndsAt),
            },
            scheduledFor: input.now,
          },
        ],
        input.now,
      );
    }
    log.warn("shared-bookings.settlement.charge_failed", {
      bookingId: settlement.bookingId,
      attempts,
      code: failureCode,
    });
  }
  return false;
}

/**
 * Step 3: brings a settlement in line with the facts. Safe to run any
 * number of times, from the job, a webhook or a read.
 */
export async function reconcileSettlement(input: {
  readonly bookingId: string;
  readonly now: Date;
}): Promise<Settlement | undefined> {
  const database = getDatabase();
  let settlement = await database.query.sharedBookingSettlements.findFirst({
    where: eq(sharedBookingSettlements.bookingId, input.bookingId),
  });
  if (!settlement) return undefined;
  const reload = async () =>
    (await database.query.sharedBookingSettlements.findFirst({
      where: eq(sharedBookingSettlements.bookingId, input.bookingId),
    }))!;
  const order = settlement.orderId
    ? await database.query.orders.findFirst({
        where: eq(orders.id, settlement.orderId),
      })
    : undefined;
  const participants = await participantsOf(input.bookingId);
  const byId = new Map(participants.map((row) => [row.id, row]));
  const coveredRows = settlement.covered.map((share) => ({
    share,
    participant: byId.get(share.participantId),
  }));
  const stillUnpaid = coveredRows.filter(
    (row) => row.participant?.status !== "paid",
  );
  const stillUnpaidMinor = Math.min(
    settlement.capMinor,
    stillUnpaid.reduce((total, row) => total + row.share.shareMinor, 0),
  );
  const context = await bookingNoticeContext(input.bookingId);
  const orderPaid =
    order?.status === "paid" ||
    order?.status === "partially-refunded" ||
    order?.status === "refunded";

  // The owner's payment landed (automatic, pay-now or its webhook).
  if (
    orderPaid &&
    ["charging", "action-required", "owed"].includes(settlement.status)
  ) {
    const chargedMinor = Math.min(
      settlement.capMinor,
      order!.totalMinor - order!.taxTotalMinor,
    );
    const [moved] = await database
      .update(sharedBookingSettlements)
      .set({
        status: "charged",
        chargedMinor,
        resolvedAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(sharedBookingSettlements.id, settlement.id),
          inArray(sharedBookingSettlements.status, [
            "charging",
            "action-required",
            "owed",
          ]),
        ),
      )
      .returning({ id: sharedBookingSettlements.id });
    if (moved) {
      const names = await namesOf(
        stillUnpaid.flatMap((row) =>
          row.participant ? [row.participant] : [],
        ),
      );
      await database.batch([
        database
          .update(courtBookings)
          .set({
            fundedAmountMinor: sql`${courtBookings.totalAmountMinor}`,
            updatedAt: input.now,
          })
          .where(eq(courtBookings.id, input.bookingId)),
        database.insert(auditLog).values({
          organizationId: settlement.organizationId,
          actorType: "system",
          action: "court-booking.settlement_charged",
          entityType: "court-booking",
          entityId: input.bookingId,
          afterHash: stableHash({ covered: settlement.covered.length }),
          reason:
            "The owner paid the shares that were unpaid at the deadline, under the consent stored with the booking.",
          traceId: `shared-settlement:${input.bookingId}:charged`,
          createdAt: input.now,
        }),
      ]);
      const terms = await database.query.sharedBookingTerms.findFirst({
        where: eq(sharedBookingTerms.bookingId, input.bookingId),
      });
      if (context) {
        await queueSharedNotices(
          [
            {
              organizationId: settlement.organizationId,
              bookingId: input.bookingId,
              recipientPersonId: settlement.ownerPersonId,
              kind: "owner-charged",
              dedupeKey: `owner-charged:${input.bookingId}`,
              data: {
                where: context.where,
                amountMinor: chargedMinor,
                currency: settlement.currency,
                names: names.join(", "),
              },
              scheduledFor: input.now,
            },
            ...stillUnpaid.flatMap((row) =>
              row.participant?.personId && row.participant.status !== "declined"
                ? [
                    {
                      organizationId: settlement!.organizationId,
                      bookingId: input.bookingId,
                      recipientPersonId: row.participant.personId,
                      participantId: row.participant.id,
                      kind: "share-covered" as const,
                      dedupeKey: `share:${row.participant.id}:covered`,
                      data: {
                        ownerName: context.ownerFirstName,
                        where: context.where,
                        shareMinor: row.share.shareMinor,
                        currency: settlement!.currency,
                        lateUntilDay: terms
                          ? context.day(terms.latePayUntil)
                          : null,
                      },
                      scheduledFor: input.now,
                    },
                  ]
                : [],
            ),
          ],
          input.now,
        );
      }
      log.info("shared-bookings.settlement.charged", {
        bookingId: input.bookingId,
      });
    }
    settlement = await reload();
  }

  // Covered players who paid late: each such share goes back to the owner.
  if (settlement.status === "charged" && order?.stripePaymentIntentId) {
    const refunds = await database
      .select({
        key: refundRecords.idempotencyKey,
        status: refundRecords.status,
      })
      .from(refundRecords)
      .where(
        and(
          eq(refundRecords.orderId, order.id),
          like(refundRecords.idempotencyKey, "shared-late-share:%"),
        ),
      );
    const settled = new Set(
      refunds.filter((row) => row.status !== "failed").map((row) => row.key),
    );
    let refundedMinor = coveredRows
      .filter((row) =>
        settled.has(`shared-late-share:${row.share.participantId}`),
      )
      .reduce((total, row) => total + row.share.shareMinor, 0);
    for (const row of coveredRows) {
      if (row.participant?.status !== "paid") continue;
      const key = `shared-late-share:${row.share.participantId}`;
      const existing = refunds.find((refund) => refund.key === key);
      if (existing && existing.status !== "pending") continue;
      if (
        !existing &&
        ownerRefundDueMinor({
          chargedMinor: settlement.chargedMinor,
          refundedMinor,
          stillUnpaidCoveredMinor: stillUnpaidMinor,
        }) < row.share.shareMinor
      ) {
        continue;
      }
      // The owner paid tax on the share too: it goes back in proportion.
      const preTax = Math.max(1, order.totalMinor - order.taxTotalMinor);
      const amountMinor = Math.round(
        (row.share.shareMinor * order.totalMinor) / preTax,
      );
      try {
        const record = await recordPendingRefund({
          idempotencyKey: key,
          organizationId: settlement.organizationId,
          orderId: order.id,
          amountMinor,
          currency: settlement.currency,
          reason:
            "Automatic refund: a player paid their share after the owner had been charged for it.",
          initiatedByPersonId: settlement.ownerPersonId,
        });
        const { status } = await requestRecordedRefund({
          record,
          paymentIntentId: order.stripePaymentIntentId,
          destinationCharge: true,
          now: input.now,
        });
        refundedMinor += row.share.shareMinor;
        const auditKey = `${key}:audit`;
        const audited = await database.query.auditLog.findFirst({
          where: eq(auditLog.traceId, auditKey),
        });
        if (!audited) {
          await database.insert(auditLog).values({
            organizationId: settlement.organizationId,
            actorType: "system",
            action:
              status === "failed"
                ? "court-booking.late_share_refund_failed"
                : "court-booking.late_share_refunded",
            entityType: "refund",
            entityId: record.id,
            reason:
              "A covered player paid their share late; the owner is refunded that share.",
            traceId: auditKey,
            createdAt: input.now,
          });
        }
        if (status === "failed") {
          log.error("shared-bookings.late_share_refund_failed", {
            bookingId: input.bookingId,
          });
        } else if (context) {
          const [payerName] = await namesOf([row.participant]);
          await queueSharedNotices(
            [
              {
                organizationId: settlement.organizationId,
                bookingId: input.bookingId,
                recipientPersonId: settlement.ownerPersonId,
                participantId: row.participant.id,
                kind: "owner-refunded",
                dedupeKey: `owner-refunded:${row.participant.id}`,
                data: {
                  where: context.where,
                  amountMinor,
                  currency: settlement.currency,
                  payerName: payerName ?? null,
                },
                scheduledFor: input.now,
              },
            ],
            input.now,
          );
        }
      } catch (error) {
        report(error, { event: "shared-bookings.late_share_refund_error" });
      }
    }
  }

  // Not yet paid by the owner: late payers lower what is asked.
  if (["action-required", "owed"].includes(settlement.status) && !orderPaid) {
    if (stillUnpaidMinor !== settlement.amountMinor) {
      const cleared = stillUnpaidMinor === 0;
      if (cleared && order) {
        const released = order.stripeCheckoutSessionId
          ? await voidUnpaidCheckoutSession(order.stripeCheckoutSessionId)
          : order.stripePaymentIntentId
            ? await voidUnpaidPaymentIntent(order.stripePaymentIntentId)
            : true;
        // The owner's own payment is landing: the next pass sees it paid
        // and refunds the late shares instead.
        if (!released) return settlement;
      }
      await database.batch([
        database
          .update(sharedBookingSettlements)
          .set({
            amountMinor: stillUnpaidMinor,
            ...(cleared ? { status: "cleared", resolvedAt: input.now } : {}),
            updatedAt: input.now,
          })
          .where(
            and(
              eq(sharedBookingSettlements.id, settlement.id),
              inArray(sharedBookingSettlements.status, [
                "action-required",
                "owed",
              ]),
            ),
          ),
        ...(cleared && order
          ? [
              database
                .update(orders)
                .set({ status: "cancelled", updatedAt: input.now })
                .where(
                  and(eq(orders.id, order.id), eq(orders.status, "pending")),
                ),
              database
                .update(courtBookings)
                .set({
                  fundedAmountMinor: sql`${courtBookings.totalAmountMinor}`,
                  updatedAt: input.now,
                })
                .where(eq(courtBookings.id, input.bookingId)),
            ]
          : []),
      ]);
      settlement = await reload();
    }
    if (
      settlement.status === "action-required" &&
      settlement.graceEndsAt &&
      settlement.graceEndsAt <= input.now
    ) {
      const [moved] = await database
        .update(sharedBookingSettlements)
        .set({ status: "owed", owedAt: input.now, updatedAt: input.now })
        .where(
          and(
            eq(sharedBookingSettlements.id, settlement.id),
            eq(sharedBookingSettlements.status, "action-required"),
          ),
        )
        .returning({ id: sharedBookingSettlements.id });
      if (moved) {
        const [organization] = await database
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, settlement.organizationId));
        await database.insert(auditLog).values({
          organizationId: settlement.organizationId,
          actorType: "system",
          action: "court-booking.balance_owed",
          entityType: "court-booking",
          entityId: input.bookingId,
          reason:
            "The grace period passed without payment; the unpaid shares are a balance owed to the club and block the owner's new bookings there.",
          traceId: `shared-settlement:${input.bookingId}:owed`,
          createdAt: input.now,
        });
        if (context) {
          await queueSharedNotices(
            [
              {
                organizationId: settlement.organizationId,
                bookingId: input.bookingId,
                recipientPersonId: settlement.ownerPersonId,
                kind: "owner-owed",
                dedupeKey: `owner-owed:${input.bookingId}`,
                data: {
                  where: context.where,
                  amountMinor: settlement.amountMinor,
                  currency: settlement.currency,
                  clubName: organization?.name ?? null,
                },
                scheduledFor: input.now,
              },
            ],
            input.now,
          );
        }
      }
      settlement = await reload();
    }
  }
  return settlement;
}

/** The job: settles every booking whose deadline has passed. */
export async function settleDueSharedBookings(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<{
  readonly opened: number;
  readonly charged: number;
  readonly actionRequired: number;
  readonly owed: number;
}> {
  const database = getDatabase();
  const due = await database
    .select({ bookingId: sharedBookingTerms.bookingId })
    .from(sharedBookingTerms)
    .innerJoin(
      courtBookings,
      eq(courtBookings.id, sharedBookingTerms.bookingId),
    )
    .where(
      and(
        eq(courtBookings.status, "confirmed"),
        lte(sharedBookingTerms.shareDeadlineAt, input.now),
        // Demo clubs never charge or chase a share.
        notDemoOrganization(courtBookings.organizationId),
        notExists(
          database
            .select({ id: sharedBookingSettlements.id })
            .from(sharedBookingSettlements)
            .where(
              eq(
                sharedBookingSettlements.bookingId,
                sharedBookingTerms.bookingId,
              ),
            ),
        ),
      ),
    )
    .limit(input.limit ?? 50);
  let opened = 0;
  for (const { bookingId } of due) {
    try {
      if (await openSettlement({ bookingId, now: input.now })) opened += 1;
    } catch (error) {
      report(error, { event: "shared-bookings.settlement.open_failed" });
    }
  }
  const open = await database
    .select()
    .from(sharedBookingSettlements)
    .where(
      inArray(sharedBookingSettlements.status, [
        "charging",
        "action-required",
        "owed",
      ]),
    )
    .limit(200);
  const tally = { charged: 0, actionRequired: 0, owed: 0 };
  for (const row of open) {
    try {
      let settlement = await reconcileSettlement({
        bookingId: row.bookingId,
        now: input.now,
      });
      if (settlement?.status === "charging") {
        await attemptCharge({ settlement, now: input.now });
        settlement = await reconcileSettlement({
          bookingId: row.bookingId,
          now: input.now,
        });
      }
      if (settlement?.status === "charged" && row.status !== "charged") {
        tally.charged += 1;
      } else if (settlement?.status === "action-required") {
        tally.actionRequired += 1;
      } else if (settlement?.status === "owed") {
        tally.owed += 1;
      }
    } catch (error) {
      report(error, { event: "shared-bookings.settlement.failed" });
    }
  }
  return { opened, ...tally };
}

/**
 * Called after any order payment is projected (workflows.ts): the owner's
 * own share starts the reminders; an invited share or the settlement order
 * brings the settlement up to date.
 */
export async function afterSharedBookingPayment(input: {
  readonly orderId: string;
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const participant = await database.query.courtBookingParticipants.findFirst({
    where: eq(courtBookingParticipants.orderId, input.orderId),
  });
  if (participant) {
    const terms = await database.query.sharedBookingTerms.findFirst({
      where: eq(sharedBookingTerms.bookingId, participant.bookingId),
    });
    if (!terms) return;
    if (participant.role === "organizer") {
      await scheduleShareReminders({
        bookingId: participant.bookingId,
        now: input.now,
      });
    } else {
      await reconcileSettlement({
        bookingId: participant.bookingId,
        now: input.now,
      });
    }
    return;
  }
  const settlement = await database.query.sharedBookingSettlements.findFirst({
    where: eq(sharedBookingSettlements.orderId, input.orderId),
  });
  if (settlement) {
    await reconcileSettlement({
      bookingId: settlement.bookingId,
      now: input.now,
    });
    return;
  }
  // A place in an open match was paid: the court may now be held or locked.
  const place = await database.query.pickupParticipants.findFirst({
    where: eq(pickupParticipants.orderId, input.orderId),
  });
  if (place) {
    const { evaluateOpenMatch } = await import("./open-match");
    await evaluateOpenMatch({
      pickupSessionId: place.pickupSessionId,
      now: input.now,
    });
  }
}

/**
 * The owner pays what the automatic charge could not take ("Pay now"), in
 * the native sheet or on the hosted page. One tap from the notice.
 */
export async function startSettlementPayment(input: {
  readonly actor: ApiActor;
  readonly bookingId: string;
  readonly paymentSurface: "hosted" | "native";
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const settlement = await reconcileSettlement({
    bookingId: input.bookingId,
    now: input.now,
  });
  if (!settlement || settlement.ownerPersonId !== input.actor.personId) {
    throw new SharedBookingError(
      "NOT_FOUND",
      "Nothing is owed on this booking.",
    );
  }
  if (!["action-required", "owed"].includes(settlement.status)) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      settlement.status === "charged"
        ? "This has already been paid. Nothing was charged."
        : "Nothing is owed on this booking.",
    );
  }
  const owner = await database.query.people.findFirst({
    where: eq(people.id, settlement.ownerPersonId),
  });
  const { resource, economics } = await prepareOrder({
    settlement,
    now: input.now,
  });
  if (
    !owner ||
    !resource.stripeAccountId ||
    !resource.stripeChargesEnabled ||
    !isStripeConfigured()
  ) {
    throw new SharedBookingError(
      "PAYMENTS_NOT_READY",
      "This club cannot take payments right now. Nothing was charged.",
    );
  }
  const order = (await database.query.orders.findFirst({
    where: eq(orders.id, settlement.orderId!),
  }))!;
  // An earlier attempt is made unpayable first, so it is never paid twice.
  const released = order.stripeCheckoutSessionId
    ? await voidUnpaidCheckoutSession(order.stripeCheckoutSessionId)
    : order.stripePaymentIntentId
      ? await voidUnpaidPaymentIntent(order.stripePaymentIntentId)
      : true;
  if (!released) {
    throw new SharedBookingError(
      "PAYMENT_IN_PROGRESS",
      "A payment for this is already being processed. Check again in a moment.",
    );
  }
  const customerId = await getOrCreatePlayerStripeCustomer({
    personId: owner.id,
    existingCustomerId: owner.stripeCustomerId ?? undefined,
    email: owner.email ?? undefined,
    displayName: owner.displayName,
  });
  if (owner.stripeCustomerId !== customerId) {
    await database
      .update(people)
      .set({ stripeCustomerId: customerId, updatedAt: input.now })
      .where(eq(people.id, owner.id));
  }
  const description = `${resource.venueName} · unpaid shares of your shared court booking`;
  const pricing = {
    amountMinor: settlement.amountMinor,
    currency: settlement.currency,
    capMinor: settlement.capMinor,
  };
  if (input.paymentSurface === "native") {
    let tax: NativeTaxCalculation | undefined;
    try {
      tax = await taxFor({
        settlement,
        customerId,
        taxEnabled: resource.stripeTaxEnabled,
      });
    } catch {
      tax = undefined;
    }
    const [intent, customerSessionClientSecret] = await Promise.all([
      createCourtBookingPaymentIntent({
        charge: { tax },
        orderId: order.id,
        bookingId: settlement.bookingId,
        personId: owner.id,
        customerId,
        customerEmail: owner.email ?? undefined,
        description,
        amountMinor: settlement.amountMinor,
        currency: settlement.currency,
        applicationFeeMinor: economics.applicationFeeMinor,
        organizationCommissionMinor: economics.commissionFee.amountMinor,
        organizationCommissionRateBps: economics.commissionRateBps,
        connectedAccountId: resource.stripeAccountId,
        idempotencyKey: input.idempotencyKey,
      }),
      createMobilePaymentCustomerSession(customerId),
    ]);
    await database
      .update(orders)
      .set({
        stripePaymentIntentId: intent.id,
        stripeCheckoutSessionId: null,
        checkoutSurface: "native",
        updatedAt: input.now,
      })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
    return {
      mode: "native" as const,
      ...pricing,
      paymentSheet: {
        publishableKey: getStripePublishableKey(),
        paymentIntentId: intent.id,
        paymentIntentClientSecret: intent.clientSecret,
        customerId,
        customerSessionClientSecret,
      },
      charge: {
        lines: [{ label: description, amountMinor: settlement.amountMinor }],
        taxMinor: tax?.taxMinor ?? 0,
        totalMinor: tax?.totalMinor ?? settlement.amountMinor,
        currency: settlement.currency,
      },
    };
  }
  const checkout = await createCourtCheckoutSession({
    orderId: order.id,
    bookingId: settlement.bookingId,
    personId: owner.id,
    customerEmail: owner.email ?? undefined,
    description,
    amountMinor: settlement.amountMinor,
    currency: settlement.currency,
    applicationFeeMinor: economics.applicationFeeMinor,
    organizationCommissionMinor: economics.commissionFee.amountMinor,
    organizationCommissionRateBps: economics.commissionRateBps,
    connectedAccountId: resource.stripeAccountId,
    automaticTaxEnabled: resource.stripeTaxEnabled,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    expiresAt: new Date(input.now.getTime() + 30 * 60_000),
    idempotencyKey: input.idempotencyKey,
  });
  if (!checkout.url) {
    throw new SharedBookingError(
      "PAYMENTS_NOT_READY",
      "The payment page could not be opened. Nothing was charged.",
    );
  }
  await database
    .update(orders)
    .set({
      stripeCheckoutSessionId: checkout.id,
      stripePaymentIntentId: null,
      checkoutSurface: "hosted",
      updatedAt: input.now,
    })
    .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
  return {
    mode: "hosted" as const,
    ...pricing,
    checkoutUrl: checkout.url,
    checkoutSessionId: checkout.id,
  };
}

/** Staff waive what an owner owes, with a reason. Audited. */
export async function waiveSharedBookingBalance(input: {
  readonly organizationId: string;
  readonly actorPersonId: string;
  readonly bookingId: string;
  readonly reason: string;
  readonly traceId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{
  readonly status: "waived";
  readonly amountMinor: number;
  readonly currency: string;
}> {
  const reason = input.reason.trim();
  if (reason.length < 3) {
    throw new SharedBookingError("INVALID", "Give a reason for the waiver.");
  }
  const database = getDatabase();
  const settlement = await reconcileSettlement({
    bookingId: input.bookingId,
    now: input.now,
  });
  if (!settlement || settlement.organizationId !== input.organizationId) {
    throw new SharedBookingError("NOT_FOUND", "Balance was not found.");
  }
  if (settlement.status === "waived") {
    return {
      status: "waived",
      amountMinor: settlement.amountMinor,
      currency: settlement.currency,
    };
  }
  if (!["action-required", "owed"].includes(settlement.status)) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "Nothing is owed on this booking any more. Nothing was changed.",
    );
  }
  const order = settlement.orderId
    ? await database.query.orders.findFirst({
        where: eq(orders.id, settlement.orderId),
      })
    : undefined;
  if (order?.status === "pending") {
    const released = order.stripeCheckoutSessionId
      ? await voidUnpaidCheckoutSession(order.stripeCheckoutSessionId)
      : order.stripePaymentIntentId
        ? await voidUnpaidPaymentIntent(order.stripePaymentIntentId)
        : true;
    if (!released) {
      throw new SharedBookingError(
        "PAYMENT_IN_PROGRESS",
        "The owner's payment is being processed right now. Nothing was changed.",
      );
    }
  }
  const [moved] = await database
    .update(sharedBookingSettlements)
    .set({
      status: "waived",
      waivedByPersonId: input.actorPersonId,
      waiveReason: reason,
      resolvedAt: input.now,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(sharedBookingSettlements.id, settlement.id),
        inArray(sharedBookingSettlements.status, ["action-required", "owed"]),
      ),
    )
    .returning({ id: sharedBookingSettlements.id });
  if (!moved) {
    throw new SharedBookingError(
      "ALREADY_DECIDED",
      "This balance changed just now. Nothing was changed; reload to see it.",
    );
  }
  const [organization] = await database
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, settlement.organizationId));
  const context = await bookingNoticeContext(input.bookingId);
  await database.batch([
    database.insert(auditLog).values({
      organizationId: settlement.organizationId,
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: "court-booking.balance_waived",
      entityType: "court-booking",
      entityId: input.bookingId,
      beforeHash: stableHash({ status: settlement.status }),
      ...(order
        ? [
            database
              .update(orders)
              .set({ status: "cancelled", updatedAt: input.now })
              .where(
                and(eq(orders.id, order.id), eq(orders.status, "pending")),
              ),
          ]
        : []),
      afterHash: stableHash({ status: "waived" }),
      reason: `Balance owed waived: ${reason}`,
      traceId: input.traceId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  if (context) {
    await queueSharedNotices(
      [
        {
          organizationId: settlement.organizationId,
          bookingId: input.bookingId,
          recipientPersonId: settlement.ownerPersonId,
          kind: "owner-waived",
          dedupeKey: `owner-waived:${input.bookingId}`,
          data: {
            where: context.where,
            amountMinor: settlement.amountMinor,
            currency: settlement.currency,
            clubName: organization?.name ?? null,
          },
          scheduledFor: input.now,
        },
      ],
      input.now,
    );
  }
  return {
    status: "waived",
    amountMinor: settlement.amountMinor,
    currency: settlement.currency,
  };
}

/**
 * Staff record a share paid at the club's desk (cash or the club's own card
 * machine). It counts exactly as a share paid online: before the deadline
 * the owner is not charged for it; after, the owner is refunded it.
 */
export async function recordDeskSharePayment(input: {
  readonly organizationId: string;
  readonly actorPersonId: string;
  readonly bookingId: string;
  readonly participantId: string;
  readonly method: "cash" | "card-at-desk-external" | "other";
  readonly note?: string;
  readonly idempotencyKey: string;
  readonly traceId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
}> {
  const database = getDatabase();
  const existing = await database.query.orders.findFirst({
    where: eq(orders.idempotencyKey, `desk-share:${input.idempotencyKey}`),
  });
  if (existing) {
    return {
      orderId: existing.id,
      amountMinor: existing.totalMinor,
      currency: existing.currency,
    };
  }
  const result = await getTransactionalDatabase().transaction(async (tx) => {
    const lock = await tx.execute(
      sql`select status, organization_id, currency from court_bookings where id = ${input.bookingId}::uuid for update`,
    );
    const booking = lock.rows[0] as
      { status: string; organization_id: string; currency: string } | undefined;
    const terms = await tx.query.sharedBookingTerms.findFirst({
      where: eq(sharedBookingTerms.bookingId, input.bookingId),
    });
    if (
      !booking ||
      booking.organization_id !== input.organizationId ||
      !terms
    ) {
      throw new SharedBookingError(
        "NOT_FOUND",
        "Shared booking was not found.",
      );
    }
    if (booking.status !== "confirmed" || terms.latePayUntil < input.now) {
      throw new SharedBookingError(
        "NOT_AVAILABLE",
        "Shares of this booking can no longer be paid. Nothing was recorded.",
      );
    }
    const [participant] = await tx
      .select()
      .from(courtBookingParticipants)
      .where(
        and(
          eq(courtBookingParticipants.id, input.participantId),
          eq(courtBookingParticipants.bookingId, input.bookingId),
        ),
      );
    if (
      !participant ||
      participant.role === "organizer" ||
      participant.shareAmountMinor <= 0
    ) {
      throw new SharedBookingError("NOT_FOUND", "That share was not found.");
    }
    if (participant.status === "paid") {
      throw new SharedBookingError(
        "NOT_AVAILABLE",
        "This share is already paid. Nothing was recorded.",
      );
    }
    if (participant.orderId) {
      const pending = await tx.query.orders.findFirst({
        where: eq(orders.id, participant.orderId),
      });
      if (pending?.status === "pending") {
        throw new SharedBookingError(
          "PAYMENT_IN_PROGRESS",
          "This player has an online payment open for the share. Ask them to finish or close it first. Nothing was recorded.",
        );
      }
    }
    const orderId = crypto.randomUUID();
    await tx.insert(orders).values({
      id: orderId,
      organizationId: input.organizationId,
      buyerPersonId: participant.personId ?? terms.ownerPersonId,
      status: "paid",
      currency: booking.currency,
      subtotalMinor: participant.shareAmountMinor,
      feeTotalMinor: 0,
      taxTotalMinor: 0,
      totalMinor: participant.shareAmountMinor,
      idempotencyKey: `desk-share:${input.idempotencyKey}`,
      checkoutSurface: "desk",
      checkoutIpAddress: input.ipAddress,
    });
    await tx.insert(orderItems).values({
      orderId,
      kind: "booking",
      referenceId: input.bookingId,
      description: "Shared court booking · share paid at the desk",
      quantity: 1,
      unitAmountMinor: participant.shareAmountMinor,
      totalAmountMinor: participant.shareAmountMinor,
    });
    await tx
      .update(courtBookingParticipants)
      .set({
        status: "paid",
        orderId,
        paidAt: input.now,
        acceptedAt: participant.acceptedAt ?? input.now,
        updatedAt: input.now,
      })
      .where(eq(courtBookingParticipants.id, participant.id));
    await tx.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: "court-booking.desk-share-recorded",
      entityType: "order",
      entityId: orderId,
      afterHash: stableHash({
        status: "paid",
        method: input.method,
        bookingId: input.bookingId,
        participantId: participant.id,
      }),
      reason: input.note?.trim()
        ? `Share paid at the desk (${input.method}): ${input.note.trim()}`
        : `Share paid at the desk (${input.method}).`,
      traceId: input.traceId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    });
    return {
      orderId,
      amountMinor: participant.shareAmountMinor,
      currency: booking.currency,
    };
  });
  await database.execute(sql`
    update court_bookings
       set funded_amount_minor = greatest(funded_amount_minor, least(total_amount_minor, (
             select coalesce(sum(share_amount_minor), 0)::int
               from court_booking_participants
              where booking_id = ${input.bookingId}::uuid and status = 'paid'))),
           updated_at = ${input.now}
     where id = ${input.bookingId}::uuid`);
  await reconcileSettlement({ bookingId: input.bookingId, now: input.now });
  return result;
}

/**
 * The one figure the desk needs at the moment it records a share: that
 * share's amount and whose it is. Nothing else about the booking's money.
 */
export async function deskShareQuote(input: {
  readonly organizationId: string;
  readonly bookingId: string;
  readonly participantId: string;
  readonly now: Date;
}): Promise<{
  readonly participantId: string;
  readonly displayName: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly payable: boolean;
}> {
  const database = getDatabase();
  const [row] = await database
    .select({
      id: courtBookingParticipants.id,
      role: courtBookingParticipants.role,
      status: courtBookingParticipants.status,
      shareMinor: courtBookingParticipants.shareAmountMinor,
      invitedName: courtBookingParticipants.invitedName,
      displayName: people.displayName,
      currency: courtBookings.currency,
      bookingStatus: courtBookings.status,
      organizationId: courtBookings.organizationId,
      latePayUntil: sharedBookingTerms.latePayUntil,
    })
    .from(courtBookingParticipants)
    .innerJoin(
      courtBookings,
      eq(courtBookings.id, courtBookingParticipants.bookingId),
    )
    .innerJoin(
      sharedBookingTerms,
      eq(sharedBookingTerms.bookingId, courtBookings.id),
    )
    .leftJoin(people, eq(people.id, courtBookingParticipants.personId))
    .where(
      and(
        eq(courtBookingParticipants.id, input.participantId),
        eq(courtBookingParticipants.bookingId, input.bookingId),
      ),
    );
  if (
    !row ||
    row.organizationId !== input.organizationId ||
    row.role === "organizer" ||
    row.shareMinor <= 0
  ) {
    throw new SharedBookingError("NOT_FOUND", "That share was not found.");
  }
  return {
    participantId: row.id,
    displayName: row.displayName ?? row.invitedName ?? "Invited player",
    amountMinor: row.shareMinor,
    currency: row.currency,
    payable:
      row.status !== "paid" &&
      row.bookingStatus === "confirmed" &&
      input.now <= row.latePayUntil,
  };
}

/** What money words may say about a settlement. */
export function settlementMoneyLine(settlement: Settlement): string {
  const amount = formatMoneyMinor(settlement.amountMinor, settlement.currency);
  switch (settlement.status) {
    case "charging":
      return `Charging the owner ${amount} for unpaid shares.`;
    case "charged":
      return `The owner was charged ${formatMoneyMinor(settlement.chargedMinor, settlement.currency)} for unpaid shares.`;
    case "nothing-due":
      return "Every share was paid.";
    case "action-required":
      return `The owner's card could not be charged ${amount}. They have been asked to pay.`;
    case "owed":
      return `The owner owes the club ${amount}. Their new bookings here are paused.`;
    case "cleared":
      return "The players paid their shares late; the owner owes nothing.";
    case "waived":
      return `The club waived ${amount}.`;
    default:
      return "";
  }
}
