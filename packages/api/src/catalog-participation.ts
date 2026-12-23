import {
  auditLog,
  catalogFulfillments,
  catalogItems,
  catalogParticipationSettlements,
  catalogSessionOccurrences,
  courts,
  getDatabase,
  guardianships,
  getTransactionalDatabase,
  ledgerEntries,
  ledgerJournals,
  orders,
  organizationCreditApplications,
  participationAttendance,
  participationDecisions,
  organizationCreditGrants,
  organizationWallets,
  people,
  refundRecords,
  venues,
} from "@duna/db";
import { log } from "@duna/observability";
import {
  assertBalancedJournal,
  creditTiersFromPriceTiers,
  decideParticipationMinimum,
  planParticipationSettlement,
  reverseLedgerPostings,
  type LedgerPosting,
  type ParticipationCreditTier,
  type ParticipationMinimumOutcome,
  type SoloPrivateOfferStatus,
} from "@duna/core";
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { notDemoOrganization } from "./demo-workspaces";
import { stableHash } from "./canonical";
import {
  positiveInteger,
  readBookingSnapshot,
  type BookingParticipationSnapshot,
  type OccurrenceParticipationState,
} from "./catalog-participation-rules";
import { refundOrganizationOrder } from "./catalog-service";
import type { ApiActor } from "./context";
import {
  bookerNotices,
  catalogSessionPictures,
  occurrenceBookingRows,
  type OccurrenceBookingRow,
  decisionRule,
  effectiveLockAt,
  ensureCatalogDecision,
  loadDecision,
  queueParticipationNotices,
} from "./services/participation/catalog";
import { attendeesByBooking } from "./services/attendees";
import {
  bookingSoloPrivateOffer,
  lapseSoloPrivateAnswers,
  queueSoloPrivateOfferNotice,
  refundSoloPrivateSupplement,
  runSoloPrivateAtLock,
} from "./services/participation/solo-private";

export class CatalogParticipationError extends Error {
  constructor(
    readonly code:
      | "DATABASE_REQUIRED"
      | "OCCURRENCE_NOT_FOUND"
      | "NO_PARTICIPATION_RULES"
      | "NOT_DUE"
      | "ATTENDANCE_REQUIRED"
      | "INVALID_ATTENDANCE",
    message: string,
  ) {
    super(message);
    this.name = "CatalogParticipationError";
  }
}

/**
 * How long after a session ends an attendance-priced session waits for
 * attendance before settling on the players who booked instead. Reserved
 * credits must never stay held indefinitely because nobody recorded
 * attendance. The booked headcount is never smaller than the attended one, so
 * with the usual pricing (larger groups pay less each) the fallback favors
 * the player; with any pricing, nobody pays more than they reserved.
 */
export const ATTENDANCE_SETTLEMENT_FALLBACK_MINUTES = 24 * 60;

/** Bookings in these states hold a place in the session. */
export const ACTIVE_CATALOG_BOOKING_STATUSES = [
  "held",
  "pending",
  "ready",
  "fulfilled",
] as const;

export interface OccurrenceBooking {
  readonly fulfillment: typeof catalogFulfillments.$inferSelect;
  readonly order: typeof orders.$inferSelect;
  readonly quantity: number;
  readonly paymentMethod?: string;
  /** Paid, or an unexpired pay-in-person reservation. */
  readonly confirmed: boolean;
  readonly reservedCredits: number;
  readonly snapshot?: BookingParticipationSnapshot;
}

export async function loadOccurrenceBookings(
  occurrenceId: string,
  now: Date,
): Promise<readonly OccurrenceBooking[]> {
  return (await occurrenceBookingRows([occurrenceId])).map((row) =>
    toOccurrenceBooking(row, now),
  );
}

/** One booking row as the engine reads it (shared by every loader). */
export function toOccurrenceBooking(
  { fulfillment, order }: OccurrenceBookingRow,
  now: Date,
): OccurrenceBooking {
  const paymentMethod =
    typeof fulfillment.details.paymentMethod === "string"
      ? fulfillment.details.paymentMethod
      : undefined;
  const paid = order.status === "paid" || order.status === "partially-refunded";
  const cashReservation =
    paymentMethod === "cash" &&
    order.status === "pending" &&
    (!order.expiresAt || order.expiresAt > now);
  const credits = Number(fulfillment.details.creditsApplied ?? 0);
  return {
    fulfillment,
    order,
    quantity: positiveInteger(fulfillment.details.quantity, 1),
    paymentMethod,
    confirmed: paid || cashReservation,
    reservedCredits: Number.isSafeInteger(credits) && credits > 0 ? credits : 0,
    snapshot: readBookingSnapshot(fulfillment.details),
  };
}

/** Confirmed places in a session: the headcount minimums and tiers price on. */
export async function confirmedOccurrenceHeadcount(
  occurrenceId: string,
  now: Date,
): Promise<number> {
  return (await loadOccurrenceBookings(occurrenceId, now))
    .filter((booking) => booking.confirmed)
    .reduce((total, booking) => total + booking.quantity, 0);
}

export interface ParticipationSettlementResult {
  readonly fulfillmentId: string;
  readonly orderId: string;
  readonly payerPersonId: string;
  readonly quantity: number;
  readonly creditsPerPlayer: number;
  readonly reservedCredits: number;
  readonly settledCredits: number;
  readonly returnedCredits: number;
  /** False when this call found the booking already settled. */
  readonly applied: boolean;
}

/**
 * Settles one credit-paid booking to its final price and returns the
 * difference to the wallet it came from. Everything happens in one
 * transaction: the ledger journal, the grant and wallet balances, the refund
 * record, and the settlement row whose unique fulfillment index makes a
 * second attempt a no-op.
 */
async function settleBookingCredits(input: {
  readonly organizationId: string;
  readonly occurrenceId: string;
  readonly fulfillmentId: string;
  readonly basis: "cutoff" | "attendance";
  readonly headcount: number;
  readonly creditTiers: readonly ParticipationCreditTier[];
  readonly actorPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<ParticipationSettlementResult | undefined> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`
      SELECT id
      FROM catalog_fulfillments
      WHERE id = ${input.fulfillmentId}::uuid
        AND organization_id = ${input.organizationId}::uuid
      FOR UPDATE
    `);
    const fulfillment = await transaction.query.catalogFulfillments.findFirst({
      where: and(
        eq(catalogFulfillments.id, input.fulfillmentId),
        eq(catalogFulfillments.organizationId, input.organizationId),
      ),
    });
    if (!fulfillment) return undefined;
    const order = await transaction.query.orders.findFirst({
      where: eq(orders.id, fulfillment.orderId),
    });
    if (!order) return undefined;
    const quantity = positiveInteger(fulfillment.details.quantity, 1);
    const existing =
      await transaction.query.catalogParticipationSettlements.findFirst({
        where: eq(
          catalogParticipationSettlements.catalogFulfillmentId,
          fulfillment.id,
        ),
      });
    if (existing) {
      return {
        fulfillmentId: fulfillment.id,
        orderId: order.id,
        payerPersonId: existing.payerPersonId,
        quantity: existing.quantity,
        creditsPerPlayer: existing.creditsPerPlayer,
        reservedCredits: existing.reservedCredits,
        settledCredits: existing.settledCredits,
        returnedCredits: existing.returnedCredits,
        applied: false,
      };
    }
    if (
      !(ACTIVE_CATALOG_BOOKING_STATUSES as readonly string[]).includes(
        fulfillment.status,
      ) ||
      order.status !== "paid"
    ) {
      return undefined;
    }

    await transaction.execute(sql`
      SELECT id
      FROM organization_credit_applications
      WHERE organization_id = ${input.organizationId}::uuid
        AND order_id = ${order.id}::uuid
        AND restored_at IS NULL
      FOR UPDATE
    `);
    const applications = await transaction
      .select()
      .from(organizationCreditApplications)
      .where(
        and(
          eq(
            organizationCreditApplications.organizationId,
            input.organizationId,
          ),
          eq(organizationCreditApplications.orderId, order.id),
          isNull(organizationCreditApplications.restoredAt),
        ),
      );
    // The ledger, not the booking's JSON, is the source of truth for what was
    // actually taken from the wallet.
    const reservedCredits = applications.reduce(
      (total, application) =>
        total + application.credits - application.returnedCredits,
      0,
    );
    if (applications.length === 0 || reservedCredits <= 0) return undefined;
    const [line] = planParticipationSettlement({
      creditTiers: input.creditTiers,
      headcount: input.headcount,
      bookings: [{ id: fulfillment.id, quantity, reservedCredits }],
    });
    if (!line) return undefined;

    let creditJournalId: string | undefined;
    let refundRecordId: string | undefined;
    let returnedValueMinor = 0;
    if (line.returnedCredits > 0) {
      const originalJournalIds = [
        ...new Set(applications.map((application) => application.journalId)),
      ];
      if (originalJournalIds.length !== 1) {
        throw new Error(
          "This booking has an ambiguous credit redemption. No wallet changes were made.",
        );
      }
      const grantIds = [
        ...new Set(
          applications.map(
            (application) => application.organizationCreditGrantId,
          ),
        ),
      ];
      for (const grantId of grantIds) {
        await transaction.execute(sql`
          SELECT id
          FROM organization_credit_grants
          WHERE id = ${grantId}::uuid
            AND organization_id = ${input.organizationId}::uuid
          FOR UPDATE
        `);
      }
      const walletIds = [
        ...new Set(
          applications.map((application) => application.organizationWalletId),
        ),
      ];
      for (const walletId of walletIds) {
        await transaction.execute(sql`
          SELECT id
          FROM organization_wallets
          WHERE id = ${walletId}::uuid
            AND organization_id = ${input.organizationId}::uuid
          FOR UPDATE
        `);
      }
      const grants = await transaction
        .select()
        .from(organizationCreditGrants)
        .where(
          and(
            eq(organizationCreditGrants.organizationId, input.organizationId),
            inArray(organizationCreditGrants.id, grantIds),
          ),
        );
      const grantById = new Map(grants.map((grant) => [grant.id, grant]));
      // Redemption spends the soonest-expiring grant first. Returning in the
      // opposite order gives the player back their longest-lived credits.
      const returnOrder = [...applications].sort((left, right) => {
        const leftGrant = grantById.get(left.organizationCreditGrantId);
        const rightGrant = grantById.get(right.organizationCreditGrantId);
        const leftExpiry =
          leftGrant?.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
        const rightExpiry =
          rightGrant?.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
        if (leftExpiry !== rightExpiry) return rightExpiry - leftExpiry;
        const created =
          (rightGrant?.createdAt.getTime() ?? 0) -
          (leftGrant?.createdAt.getTime() ?? 0);
        return created !== 0
          ? created
          : right.organizationCreditGrantId.localeCompare(
              left.organizationCreditGrantId,
            );
      });
      let remaining = line.returnedCredits;
      const returns: {
        readonly application: (typeof applications)[number];
        readonly credits: number;
        readonly valueMinor: number;
      }[] = [];
      for (const application of returnOrder) {
        if (remaining === 0) break;
        const outstandingCredits =
          application.credits - application.returnedCredits;
        if (outstandingCredits <= 0) continue;
        const outstandingValue =
          application.valueMinor - application.returnedValueMinor;
        const credits = Math.min(remaining, outstandingCredits);
        const valueMinor =
          credits === outstandingCredits
            ? outstandingValue
            : Math.floor((outstandingValue * credits) / outstandingCredits);
        returns.push({ application, credits, valueMinor });
        remaining -= credits;
      }
      if (remaining !== 0) {
        throw new Error(
          "The redeemed credits for this booking do not cover its settlement.",
        );
      }
      returnedValueMinor = returns.reduce(
        (total, entry) => total + entry.valueMinor,
        0,
      );

      const originalCreditEntries = await transaction
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.journalId, originalJournalIds[0]!))
        .orderBy(asc(ledgerEntries.sequence));
      if (originalCreditEntries.length === 0) {
        throw new Error("The original credit redemption journal is missing.");
      }
      const creditPostings = reverseLedgerPostings(
        originalCreditEntries.map((entry): LedgerPosting => ({
          accountId: entry.accountId,
          side: entry.side,
          amount: line.returnedCredits,
          unit: entry.unit,
          unitKind: entry.unitKind,
          currency: entry.currency ?? undefined,
        })),
      );
      assertBalancedJournal(creditPostings);
      creditJournalId = crypto.randomUUID();
      await transaction.insert(ledgerJournals).values({
        id: creditJournalId,
        organizationId: input.organizationId,
        idempotencyKey: `participation-settlement:${fulfillment.id}`,
        sourceType: "catalog-credit-settlement",
        sourceId: order.id,
        description:
          "Return unused organization credits after headcount settlement",
        status: "draft",
        actorPersonId: input.actorPersonId,
        occurredAt: input.now,
        metadata: {
          orderId: order.id,
          fulfillmentId: fulfillment.id,
          occurrenceId: input.occurrenceId,
          settlesJournalId: originalJournalIds[0],
          headcount: input.headcount,
          basis: input.basis,
          reservedCredits,
          settledCredits: line.settledCredits,
          returnedCredits: line.returnedCredits,
        },
      });
      await transaction.insert(ledgerEntries).values(
        creditPostings.map((posting, sequence) => ({
          id: crypto.randomUUID(),
          organizationId: input.organizationId,
          journalId: creditJournalId!,
          sequence,
          ...posting,
        })),
      );
      await transaction
        .update(ledgerJournals)
        .set({ status: "posted", postedAt: input.now })
        .where(eq(ledgerJournals.id, creditJournalId));

      if (returnedValueMinor > 0) {
        const valueJournals = await transaction
          .select()
          .from(ledgerJournals)
          .where(
            and(
              eq(ledgerJournals.organizationId, input.organizationId),
              eq(ledgerJournals.sourceType, "catalog-credit-revenue"),
              eq(ledgerJournals.sourceId, order.id),
              eq(ledgerJournals.status, "posted"),
            ),
          );
        if (valueJournals.length !== 1) {
          throw new Error(
            "This booking has an ambiguous credit value journal. No wallet changes were made.",
          );
        }
        const valueEntries = await transaction
          .select()
          .from(ledgerEntries)
          .where(eq(ledgerEntries.journalId, valueJournals[0]!.id))
          .orderBy(asc(ledgerEntries.sequence));
        const valuePostings = reverseLedgerPostings(
          valueEntries.map((entry): LedgerPosting => ({
            accountId: entry.accountId,
            side: entry.side,
            amount: returnedValueMinor,
            unit: entry.unit,
            unitKind: entry.unitKind,
            currency: entry.currency ?? undefined,
          })),
        );
        assertBalancedJournal(valuePostings);
        const valueJournalId = crypto.randomUUID();
        await transaction.insert(ledgerJournals).values({
          id: valueJournalId,
          organizationId: input.organizationId,
          idempotencyKey: `participation-settlement:${fulfillment.id}:value`,
          sourceType: "catalog-credit-settlement-value",
          sourceId: order.id,
          description: "Defer credit value returned by a headcount settlement",
          status: "draft",
          actorPersonId: input.actorPersonId,
          occurredAt: input.now,
          metadata: {
            orderId: order.id,
            fulfillmentId: fulfillment.id,
            settlesJournalId: valueJournals[0]!.id,
            valueMinor: returnedValueMinor,
          },
        });
        await transaction.insert(ledgerEntries).values(
          valuePostings.map((posting, sequence) => ({
            id: crypto.randomUUID(),
            organizationId: input.organizationId,
            journalId: valueJournalId,
            sequence,
            ...posting,
          })),
        );
        await transaction
          .update(ledgerJournals)
          .set({ status: "posted", postedAt: input.now })
          .where(eq(ledgerJournals.id, valueJournalId));
      }

      const walletCredits = new Map<string, number>();
      // One redemption journal touches each grant at most once, so every
      // return here belongs to a different grant.
      for (const entry of returns) {
        const grant = grantById.get(
          entry.application.organizationCreditGrantId,
        );
        if (!grant) throw new Error("The original credit grant is missing.");
        const restoredCredits = grant.remainingCredits + entry.credits;
        const restoredValue = grant.remainingValueMinor + entry.valueMinor;
        if (
          restoredCredits > grant.initialCredits ||
          restoredValue > grant.initialValueMinor
        ) {
          throw new Error(
            "Returning these credits would overstate the original credit grant.",
          );
        }
        await transaction
          .update(organizationCreditGrants)
          .set({
            remainingCredits: restoredCredits,
            remainingValueMinor: restoredValue,
            status: grant.status === "exhausted" ? "active" : grant.status,
            updatedAt: input.now,
          })
          .where(eq(organizationCreditGrants.id, grant.id));
      }
      for (const entry of returns) {
        walletCredits.set(
          entry.application.organizationWalletId,
          (walletCredits.get(entry.application.organizationWalletId) ?? 0) +
            entry.credits,
        );
        await transaction
          .update(organizationCreditApplications)
          .set({
            returnedCredits: sql`${organizationCreditApplications.returnedCredits} + ${entry.credits}`,
            returnedValueMinor: sql`${organizationCreditApplications.returnedValueMinor} + ${entry.valueMinor}`,
          })
          .where(eq(organizationCreditApplications.id, entry.application.id));
      }
      for (const [walletId, credits] of walletCredits) {
        await transaction
          .update(organizationWallets)
          .set({
            cachedAvailableCredits: sql`${organizationWallets.cachedAvailableCredits} + ${credits}`,
            cachedAt: input.now,
            updatedAt: input.now,
          })
          .where(
            and(
              eq(organizationWallets.id, walletId),
              eq(organizationWallets.organizationId, input.organizationId),
            ),
          );
      }
      refundRecordId = crypto.randomUUID();
      await transaction.insert(refundRecords).values({
        id: refundRecordId,
        organizationId: input.organizationId,
        orderId: order.id,
        disposition: "organization-credit-restoration",
        amountMinor: 0,
        currency: order.currency,
        creditsRestored: line.returnedCredits,
        ledgerJournalId: creditJournalId,
        reason: `Headcount settlement: ${input.headcount} player${input.headcount === 1 ? "" : "s"} at ${line.creditsPerPlayer} credit${line.creditsPerPlayer === 1 ? "" : "s"} each.`,
        status: "succeeded",
        initiatedByPersonId: input.actorPersonId ?? order.buyerPersonId,
      });
    }

    await transaction.insert(catalogParticipationSettlements).values({
      organizationId: input.organizationId,
      catalogSessionOccurrenceId: input.occurrenceId,
      catalogFulfillmentId: fulfillment.id,
      orderId: order.id,
      payerPersonId: order.buyerPersonId,
      basis: input.basis,
      headcount: input.headcount,
      quantity,
      creditsPerPlayer: line.creditsPerPlayer,
      reservedCredits,
      settledCredits: line.settledCredits,
      returnedCredits: line.returnedCredits,
      returnedValueMinor,
      creditJournalId,
      refundRecordId,
      createdAt: input.now,
    });
    await transaction
      .update(catalogFulfillments)
      .set({
        details: {
          ...fulfillment.details,
          creditsSettled: line.settledCredits,
          creditsReturned: line.returnedCredits,
          settledHeadcount: input.headcount,
          settledCreditsPerPlayer: line.creditsPerPlayer,
          settledAt: input.now.toISOString(),
        },
        updatedAt: input.now,
      })
      .where(eq(catalogFulfillments.id, fulfillment.id));
    await transaction.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorType: input.actorPersonId ? "person" : "system",
      action: "catalog.participation_settled",
      entityType: "catalog-fulfillment",
      entityId: fulfillment.id,
      afterHash: stableHash({
        orderId: order.id,
        occurrenceId: input.occurrenceId,
        basis: input.basis,
        headcount: input.headcount,
        reservedCredits,
        settledCredits: line.settledCredits,
        returnedCredits: line.returnedCredits,
        creditJournalId,
      }),
      reason:
        line.returnedCredits > 0
          ? "Booking settled to the final headcount; unused credits returned to the wallet."
          : "Booking settled to the final headcount; nothing to return.",
      traceId: input.requestId,
      createdAt: input.now,
    });
    return {
      fulfillmentId: fulfillment.id,
      orderId: order.id,
      payerPersonId: order.buyerPersonId,
      quantity,
      creditsPerPlayer: line.creditsPerPlayer,
      reservedCredits,
      settledCredits: line.settledCredits,
      returnedCredits: line.returnedCredits,
      applied: true,
    };
  });
}

export interface ParticipationCancellationResult {
  readonly fulfillmentId: string;
  readonly orderId: string;
  readonly personId: string;
  readonly refundStatus:
    "credits-restored" | "refund-submitted" | "released" | "review-required";
}

async function systemActor(
  personId: string,
  organizationId: string,
): Promise<ApiActor> {
  const person = await getDatabase().query.people.findFirst({
    where: eq(people.id, personId),
  });
  return {
    personId,
    displayName: person?.displayName ?? "Duna",
    roles: ["player"],
    organizationId,
    scopes: [],
    ageBand: "adult",
    isDemo: false,
  };
}

/** How a booking was paid, as the cancellation plan and its preview say it. */
export type ParticipationCancellationMethod =
  "credits" | "card" | "cash" | "free" | "unpaid";

/**
 * What cancelling a session does to one booking. Computed by
 * `planOccurrenceCancellation`, which BOTH the refund below and the operator
 * preview (`operator.participation.cancelPreview`) call: the preview can
 * never promise something the cancellation does not do.
 */
export interface ParticipationCancellationLine {
  readonly booking: OccurrenceBooking;
  /** release: an unpaid reservation or a free place; refund: the order refund path. */
  readonly action: "release" | "refund";
  readonly method: ParticipationCancellationMethod;
  /** Credits restored to the wallet (the redeemed credits still held). */
  readonly creditsBack: number;
  /** Money returned to the original payment (card, or cash at the desk). */
  readonly refundMinor: number;
  readonly currency: string;
  /** The status the cancellation reports when the refund path succeeds. */
  readonly expectedStatus: ParticipationCancellationResult["refundStatus"];
}

/**
 * The plan for every remaining booking of a session about to be cancelled:
 * three queries, whatever the number of bookings. Read-only.
 */
export async function planOccurrenceCancellation(input: {
  readonly organizationId: string;
  readonly occurrenceId: string;
  readonly now: Date;
}): Promise<readonly ParticipationCancellationLine[]> {
  const database = getDatabase();
  const bookings = await loadOccurrenceBookings(input.occurrenceId, input.now);
  const orderIds = bookings.map((booking) => booking.order.id);
  const [applications, refunds] =
    orderIds.length === 0
      ? [[], []]
      : await Promise.all([
          database
            .select({
              orderId: organizationCreditApplications.orderId,
              credits: organizationCreditApplications.credits,
              returnedCredits: organizationCreditApplications.returnedCredits,
            })
            .from(organizationCreditApplications)
            .where(
              and(
                eq(
                  organizationCreditApplications.organizationId,
                  input.organizationId,
                ),
                inArray(organizationCreditApplications.orderId, orderIds),
                isNull(organizationCreditApplications.restoredAt),
              ),
            ),
          database
            .select({
              orderId: refundRecords.orderId,
              amount: sql<number>`coalesce(sum(${refundRecords.amountMinor}), 0)::bigint`,
            })
            .from(refundRecords)
            .where(
              and(
                eq(refundRecords.organizationId, input.organizationId),
                inArray(refundRecords.orderId, orderIds),
                inArray(refundRecords.status, ["pending", "succeeded"]),
              ),
            )
            .groupBy(refundRecords.orderId),
        ]);
  const redeemed = new Map<string, { count: number; credits: number }>();
  for (const row of applications) {
    const entry = redeemed.get(row.orderId) ?? { count: 0, credits: 0 };
    entry.count += 1;
    entry.credits += row.credits - row.returnedCredits;
    redeemed.set(row.orderId, entry);
  }
  const refundedByOrder = new Map(
    refunds.map((row) => [row.orderId, Number(row.amount)]),
  );
  return bookings.map((booking) => {
    const paid =
      booking.order.status === "paid" ||
      booking.order.status === "partially-refunded";
    const currency = booking.order.currency;
    if (!paid) {
      return {
        booking,
        action: "release" as const,
        method: "unpaid" as const,
        creditsBack: 0,
        refundMinor: 0,
        currency,
        expectedStatus: "released" as const,
      };
    }
    if (booking.order.totalMinor === 0 && booking.reservedCredits === 0) {
      return {
        booking,
        action: "release" as const,
        method: "free" as const,
        creditsBack: 0,
        refundMinor: 0,
        currency,
        expectedStatus: "released" as const,
      };
    }
    // Mirrors refundOrganizationOrder: an order paid with redeemed credits
    // (no card payment) restores the credits; anything else refunds the
    // order total to the original payment.
    const credits = redeemed.get(booking.order.id);
    const restoresCredits =
      credits !== undefined &&
      credits.count > 0 &&
      !booking.order.stripePaymentIntentId;
    const alreadyRefunded = refundedByOrder.get(booking.order.id) ?? 0;
    const method: ParticipationCancellationMethod = restoresCredits
      ? "credits"
      : booking.paymentMethod === "cash"
        ? "cash"
        : "card";
    const refundable = restoresCredits
      ? credits.credits > 0
      : booking.order.totalMinor > 0 &&
        alreadyRefunded + booking.order.totalMinor <= booking.order.totalMinor;
    return {
      booking,
      action: "refund" as const,
      method,
      creditsBack: restoresCredits ? Math.max(0, credits.credits) : 0,
      refundMinor: restoresCredits ? 0 : booking.order.totalMinor,
      currency,
      expectedStatus: !refundable
        ? ("review-required" as const)
        : booking.reservedCredits > 0
          ? ("credits-restored" as const)
          : ("refund-submitted" as const),
    };
  });
}

/**
 * Releases every remaining booking of a session cancelled for missing its
 * minimum. Credits and card payments go back through the existing order
 * refund path; an unpaid pay-in-person reservation is simply released.
 * Re-entrant: bookings already refunded are no longer active and are skipped.
 */
export async function refundCancelledOccurrenceBookings(input: {
  readonly organizationId: string;
  readonly occurrenceId: string;
  readonly actorPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
  /** Stored on each booking; default "minimum-not-met". */
  readonly cancellationReason?: string;
  readonly refundReason?: string;
}): Promise<readonly ParticipationCancellationResult[]> {
  const cancellationReason = input.cancellationReason ?? "minimum-not-met";
  const refundReason =
    input.refundReason ??
    "Session cancelled: the minimum number of players was not met.";
  const database = getDatabase();
  const plan = await planOccurrenceCancellation(input);
  const results: ParticipationCancellationResult[] = [];
  for (const line of plan) {
    const { booking } = line;
    const base = {
      fulfillmentId: booking.fulfillment.id,
      orderId: booking.order.id,
      personId: booking.fulfillment.personId,
    };
    if (line.method === "unpaid") {
      await database.batch([
        database
          .update(catalogFulfillments)
          .set({
            status: "cancelled",
            details: {
              ...booking.fulfillment.details,
              cancelledAt: input.now.toISOString(),
              cancellationReason,
            },
            updatedAt: input.now,
          })
          .where(eq(catalogFulfillments.id, booking.fulfillment.id)),
        database
          .update(orders)
          .set({ status: "cancelled", updatedAt: input.now })
          .where(
            and(eq(orders.id, booking.order.id), eq(orders.status, "pending")),
          ),
      ]);
      results.push({ ...base, refundStatus: "released" });
      continue;
    }
    if (line.method === "free") {
      await database
        .update(catalogFulfillments)
        .set({
          status: "cancelled",
          details: {
            ...booking.fulfillment.details,
            cancelledAt: input.now.toISOString(),
            cancellationReason,
          },
          updatedAt: input.now,
        })
        .where(eq(catalogFulfillments.id, booking.fulfillment.id));
      results.push({ ...base, refundStatus: "released" });
      continue;
    }
    // A booking that ran as a private also paid a difference on its own
    // order: it comes back too.
    const supplement = await refundSoloPrivateSupplement({
      organizationId: input.organizationId,
      fulfillment: booking.fulfillment,
      actor: await systemActor(
        input.actorPersonId ?? booking.order.buyerPersonId,
        input.organizationId,
      ),
      reason: refundReason,
      now: input.now,
    });
    try {
      const refund = await refundOrganizationOrder({
        actor: await systemActor(
          input.actorPersonId ?? booking.order.buyerPersonId,
          input.organizationId,
        ),
        orderId: booking.order.id,
        amountMinor: booking.order.totalMinor,
        disposition: "original-payment",
        reason: refundReason,
        requestId: `participation-cancel:${booking.fulfillment.id}`,
        now: input.now,
      });
      results.push({
        ...base,
        refundStatus:
          refund.status === "failed" || supplement === "review-required"
            ? "review-required"
            : booking.reservedCredits > 0
              ? "credits-restored"
              : "refund-submitted",
      });
    } catch {
      results.push({ ...base, refundStatus: "review-required" });
    }
  }
  return results;
}

export interface ParticipationEvaluation {
  readonly occurrenceId: string;
  readonly status:
    "no-rules" | "not-due" | "cancelled" | "awaiting-attendance" | "settled";
  readonly outcome?: ParticipationMinimumOutcome;
  readonly headcount?: number;
  readonly minParticipants?: number;
  readonly settlements: readonly ParticipationSettlementResult[];
  readonly cancellations: readonly ParticipationCancellationResult[];
}

/**
 * Applies a session's participation rules once its cutoff has passed:
 * checks the minimum, cancels and refunds an under-filled session when the
 * policy says so, and otherwise settles every credit-paid booking to the
 * final headcount. Safe to call repeatedly from a schedule, a booking, or an
 * operator action; each step claims its work atomically and is re-entrant.
 */
export async function evaluateCatalogSessionParticipation(input: {
  readonly occurrenceId: string;
  readonly organizationId?: string;
  /** Operators may decide before the cutoff; a schedule may not. */
  readonly force?: boolean;
  /** Bookings that attended. Required to settle an attendance-priced session. */
  readonly attendedFulfillmentIds?: readonly string[];
  readonly actorPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<ParticipationEvaluation> {
  if (!process.env.DATABASE_URL) {
    throw new CatalogParticipationError(
      "DATABASE_REQUIRED",
      "Session participation requires the connected Duna database.",
    );
  }
  const database = getDatabase();
  const row = await database
    .select({ occurrence: catalogSessionOccurrences, item: catalogItems })
    .from(catalogSessionOccurrences)
    .innerJoin(
      catalogItems,
      eq(catalogSessionOccurrences.catalogItemId, catalogItems.id),
    )
    .where(
      and(
        eq(catalogSessionOccurrences.id, input.occurrenceId),
        input.organizationId
          ? eq(catalogSessionOccurrences.organizationId, input.organizationId)
          : undefined,
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (!row) {
    throw new CatalogParticipationError(
      "OCCURRENCE_NOT_FOUND",
      "This session was not found.",
    );
  }
  let occurrence = row.occurrence;
  const organizationId = occurrence.organizationId;
  const empty = { settlements: [], cancellations: [] } as const;
  // The rule is the snapshot taken at the first booking (or, before anyone
  // booked, the offering's current rule or the club default), never the
  // offering's live configuration (participation.md §4.3).
  let decision = await ensureCatalogDecision({
    occurrence,
    item: row.item,
    now: input.now,
  });
  if (!decision) {
    return { occurrenceId: occurrence.id, status: "no-rules", ...empty };
  }
  const resolved = decisionRule(decision, occurrence.capacity);
  const rules = {
    minParticipants: resolved.minParticipants,
    minimumPolicy: resolved.minimumPolicy,
    // Decision 2: only 289 bookings that agreed to attendance pricing keep it.
    settlementBasis: resolved.legacySettlementBasis ?? ("cutoff" as const),
    creditTiers: creditTiersFromPriceTiers(resolved.tiers),
  };
  if (decision.outcome === "cancelled-by-club") {
    // A person at the club cancelled; keep releasing anything left.
    return {
      occurrenceId: occurrence.id,
      status: "cancelled",
      headcount: decision.decidedGroupSize ?? 0,
      minParticipants: rules.minParticipants,
      settlements: [],
      cancellations: await refundCancelledOccurrenceBookings({
        organizationId,
        occurrenceId: occurrence.id,
        actorPersonId: input.actorPersonId,
        requestId: input.requestId,
        now: input.now,
        cancellationReason: decision.cancelReason ?? "other",
        refundReason: "Session cancelled by the club.",
      }),
    };
  }

  if (!decision.outcome) {
    if (occurrence.status !== "scheduled") {
      return { occurrenceId: occurrence.id, status: "no-rules", ...empty };
    }
    if (!input.force && input.now < effectiveLockAt(decision)) {
      // The solo private offer: a second player lapses any acceptance; a
      // sole player whose offer opened hears about it once.
      if (resolved.soloPrivateOffer) {
        await lapseSoloPrivateAnswers({
          occurrenceId: occurrence.id,
          now: input.now,
        });
        await queueSoloPrivateOfferNotice({
          occurrence,
          decision,
          now: input.now,
        });
      }
      return {
        occurrenceId: occurrence.id,
        status: "not-due",
        minParticipants: rules.minParticipants,
        ...empty,
      };
    }
    const headcount = await confirmedOccurrenceHeadcount(
      occurrence.id,
      input.now,
    );
    const decided = decideParticipationMinimum(rules, headcount);
    // A session that has already started is never cancelled automatically.
    // If the decision was missed (a paused schedule, a late rule change) the
    // session runs under its minimum and an operator can refund by hand.
    // "Run anyway" (an operator, before the lock) also keeps it running.
    const decidedLate =
      decided === "cancel-under-minimum" && input.now >= occurrence.startsAt;
    const forcedRun =
      decided === "cancel-under-minimum" && decision.forcedOutcome === "run";
    // The solo private offer: the only booked player agreed to run it as a
    // private lesson. The difference is charged and the booking settled at
    // the private price before the decision is claimed; if that fails,
    // nothing changed and the usual call-off runs.
    const soloPrivate =
      decided === "cancel-under-minimum" &&
      !decidedLate &&
      !forcedRun &&
      resolved.soloPrivateOffer
        ? await runSoloPrivateAtLock({
            occurrence,
            rule: resolved,
            forcedRun,
            late: decidedLate,
            actorPersonId: input.actorPersonId,
            requestId: input.requestId,
            now: input.now,
          })
        : { ran: false as const };
    const outcome: ParticipationMinimumOutcome =
      decidedLate || forcedRun || soloPrivate.ran
        ? "run-under-minimum"
        : decided;
    // Claiming the decision in one statement means two concurrent runs cannot
    // both decide; the loser re-reads what the winner recorded.
    const claimed = await database
      .update(participationDecisions)
      .set({
        outcome,
        decidedAt: input.now,
        decidedGroupSize: headcount,
        decidedByPersonId: input.actorPersonId,
        cancelReason:
          outcome === "cancel-under-minimum" ? "minimum-not-met" : null,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(participationDecisions.id, decision.id),
          isNull(participationDecisions.outcome),
        ),
      )
      .returning({ id: participationDecisions.id });
    decision = (await loadDecision(occurrence.id)) ?? decision;
    if (!decision.outcome || decision.outcome === "cancelled-by-club") {
      return { occurrenceId: occurrence.id, status: "no-rules", ...empty };
    }
    // Only the run whose conditional update claimed the decision audits,
    // notifies and logs it.
    const won = claimed.length > 0;
    // The payments model reads the occurrence columns: mirror the decision.
    await database
      .update(catalogSessionOccurrences)
      .set({
        participationOutcome: decision.outcome,
        participationDecidedAt: decision.decidedAt,
        decidedHeadcount: decision.decidedGroupSize,
        status:
          decision.outcome === "cancel-under-minimum"
            ? "cancelled"
            : "scheduled",
        updatedAt: input.now,
      })
      .where(
        and(
          eq(catalogSessionOccurrences.id, occurrence.id),
          eq(catalogSessionOccurrences.status, "scheduled"),
          isNull(catalogSessionOccurrences.participationOutcome),
        ),
      );
    const mirrored = await database.query.catalogSessionOccurrences.findFirst({
      where: eq(catalogSessionOccurrences.id, occurrence.id),
    });
    if (!mirrored?.participationOutcome) {
      return { occurrenceId: occurrence.id, status: "no-rules", ...empty };
    }
    if (won) {
      await database.insert(auditLog).values({
        organizationId,
        actorPersonId: input.actorPersonId,
        actorType: input.actorPersonId ? "person" : "system",
        action:
          outcome === "cancel-under-minimum"
            ? "catalog.session_cancelled_under_minimum"
            : "catalog.session_minimum_decided",
        entityType: "catalog-session-occurrence",
        entityId: occurrence.id,
        beforeHash: stableHash({ status: occurrence.status }),
        afterHash: stableHash({
          outcome,
          headcount,
          minParticipants: rules.minParticipants,
          minimumPolicy: rules.minimumPolicy,
          forcedRun,
          ...(soloPrivate.ran ? { soloPrivate: true } : {}),
        }),
        reason:
          outcome === "cancel-under-minimum"
            ? `Session cancelled with ${headcount} of the ${rules.minParticipants} players it needs.`
            : decidedLate
              ? `Session had ${headcount} of the ${rules.minParticipants} players it needs, but had already started when this was decided. It was not cancelled automatically.`
              : forcedRun
                ? `Session runs with ${headcount} players, under its minimum of ${rules.minParticipants}, because the club chose to run it anyway.`
                : soloPrivate.ran
                  ? `Session runs as a private lesson: the one booked player agreed to pay ${soloPrivate.privateCredits} credits.`
                  : outcome === "run-under-minimum"
                    ? `Session runs with ${headcount} players, under its minimum of ${rules.minParticipants}.`
                    : `Session confirmed with ${headcount} players.`,
        traceId: input.requestId,
        createdAt: input.now,
      });
      const { bookings: active } = {
        bookings: (
          await loadOccurrenceBookings(occurrence.id, input.now)
        ).filter((booking) => booking.confirmed),
      };
      const hasMinimum = rules.minParticipants > 1;
      const notices = hasMinimum
        ? bookerNotices({
            organizationId,
            occurrenceId: occurrence.id,
            bookings: active.map((booking) => ({
              fulfillment: booking.fulfillment,
              bookerPersonId:
                typeof booking.fulfillment.details.bookedByPersonId === "string"
                  ? booking.fulfillment.details.bookedByPersonId
                  : booking.order.buyerPersonId,
            })),
            kind:
              outcome === "cancel-under-minimum"
                ? "cancelled-low"
                : soloPrivate.ran
                  ? "solo-private-confirmed"
                  : "confirmed",
            at: input.now,
          })
        : [];
      if (soloPrivate.ran) {
        // The coach is told the session became a private (owner question:
        // the coach does not have to agree).
        for (const coach of occurrence.coachPersonIds) {
          notices.push({
            organizationId,
            subjectId: occurrence.id,
            recipientPersonId: coach,
            bookingId: null,
            kind: "staff-private",
            scheduledFor: input.now,
          });
        }
      }
      if (outcome === "cancel-under-minimum") {
        for (const coach of occurrence.coachPersonIds) {
          notices.push({
            organizationId,
            subjectId: occurrence.id,
            recipientPersonId: coach,
            bookingId: null,
            kind: "staff-cancelled",
            scheduledFor: input.now,
          });
        }
      }
      await queueParticipationNotices(notices);
      log.info("participation.session.locked", {
        organizationId,
        subjectType: "catalog-session-occurrence",
        subjectId: occurrence.id,
        outcome,
        groupSize: headcount,
        min: rules.minParticipants,
        capacity: occurrence.capacity,
        decidedLate,
        soloPrivate: soloPrivate.ran,
      });
    }
    occurrence = mirrored;
  }

  const outcome =
    occurrence.participationOutcome as ParticipationMinimumOutcome;
  if (outcome === "cancel-under-minimum") {
    return {
      occurrenceId: occurrence.id,
      status: "cancelled",
      outcome,
      headcount: occurrence.decidedHeadcount ?? 0,
      minParticipants: rules.minParticipants,
      settlements: [],
      cancellations: await refundCancelledOccurrenceBookings({
        organizationId,
        occurrenceId: occurrence.id,
        actorPersonId: input.actorPersonId,
        requestId: input.requestId,
        now: input.now,
      }),
    };
  }

  const bookings = (
    await loadOccurrenceBookings(occurrence.id, input.now)
  ).filter((booking) => booking.confirmed);
  if (!occurrence.participationSettledAt) {
    let headcount = occurrence.decidedHeadcount ?? 0;
    const attendanceFallbackAt = new Date(
      occurrence.endsAt.getTime() +
        ATTENDANCE_SETTLEMENT_FALLBACK_MINUTES * 60_000,
    );
    if (
      rules.settlementBasis === "attendance" &&
      !input.attendedFulfillmentIds
    ) {
      if (input.now < attendanceFallbackAt) {
        return {
          occurrenceId: occurrence.id,
          status: "awaiting-attendance",
          outcome,
          headcount: occurrence.decidedHeadcount ?? 0,
          minParticipants: rules.minParticipants,
          ...empty,
        };
      }
      // Nobody recorded attendance in time: settle on the players who booked.
      headcount = bookings.reduce(
        (total, booking) => total + booking.quantity,
        0,
      );
      await database.insert(auditLog).values({
        organizationId,
        actorType: "system",
        action: "catalog.participation_attendance_fallback",
        entityType: "catalog-session-occurrence",
        entityId: occurrence.id,
        afterHash: stableHash({ headcount, basis: "booked-headcount" }),
        reason: `No attendance was recorded within ${ATTENDANCE_SETTLEMENT_FALLBACK_MINUTES / 60} hours of the session ending. Settled on the ${headcount} players who booked.`,
        traceId: input.requestId,
        createdAt: input.now,
      });
    } else if (rules.settlementBasis === "attendance") {
      if (input.now < occurrence.startsAt) {
        throw new CatalogParticipationError(
          "INVALID_ATTENDANCE",
          "Attendance can only be recorded once the session starts.",
        );
      }
      const attended = new Set(input.attendedFulfillmentIds ?? []);
      const known = new Set(bookings.map((booking) => booking.fulfillment.id));
      if ([...attended].some((id) => !known.has(id))) {
        throw new CatalogParticipationError(
          "INVALID_ATTENDANCE",
          "Attendance includes a booking that is not part of this session.",
        );
      }
      headcount = bookings
        .filter((booking) => attended.has(booking.fulfillment.id))
        .reduce((total, booking) => total + booking.quantity, 0);
      for (const booking of bookings) {
        const present = attended.has(booking.fulfillment.id);
        await database
          .update(catalogFulfillments)
          .set({
            status: present ? "fulfilled" : booking.fulfillment.status,
            fulfilledAt: present
              ? (booking.fulfillment.fulfilledAt ?? input.now)
              : booking.fulfillment.fulfilledAt,
            details: {
              ...booking.fulfillment.details,
              attendance: present ? "attended" : "no-show",
              attendanceRecordedAt: input.now.toISOString(),
            },
            updatedAt: input.now,
          })
          .where(eq(catalogFulfillments.id, booking.fulfillment.id));
      }
    }
    await database
      .update(catalogSessionOccurrences)
      .set({
        settledHeadcount: headcount,
        participationSettledAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(catalogSessionOccurrences.id, occurrence.id),
          isNull(catalogSessionOccurrences.participationSettledAt),
        ),
      );
    await database
      .update(participationDecisions)
      .set({
        settledAt: input.now,
        settledGroupSize: headcount,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(participationDecisions.id, decision.id),
          isNull(participationDecisions.settledAt),
          inArray(participationDecisions.outcome, [
            "minimum-met",
            "run-under-minimum",
          ]),
        ),
      );
    const settled = await database.query.catalogSessionOccurrences.findFirst({
      where: eq(catalogSessionOccurrences.id, occurrence.id),
    });
    if (!settled?.participationSettledAt) {
      throw new Error("The session headcount could not be finalized.");
    }
    occurrence = settled;
  }

  const headcount = occurrence.settledHeadcount ?? 0;
  // An attendance-priced session that fell back to its booked headcount has
  // no attendance on any booking.
  const settledBasis =
    rules.settlementBasis === "attendance" &&
    bookings.some(
      (booking) => typeof booking.fulfillment.details.attendance === "string",
    )
      ? "attendance"
      : "cutoff";
  const settlements: ParticipationSettlementResult[] = [];
  for (const booking of bookings) {
    // Only credit bookings that reserved against a tier table are settled.
    // Card, cash, membership-included, and late bookings priced at the final
    // headcount already paid exactly what they agreed to.
    if (
      booking.paymentMethod !== "credit" ||
      booking.reservedCredits <= 0 ||
      !booking.snapshot ||
      booking.snapshot.creditTiers.length === 0 ||
      booking.snapshot.pricedAtSettledHeadcount !== undefined
    ) {
      continue;
    }
    const result = await settleBookingCredits({
      organizationId,
      occurrenceId: occurrence.id,
      fulfillmentId: booking.fulfillment.id,
      basis: settledBasis,
      headcount,
      creditTiers: booking.snapshot.creditTiers,
      actorPersonId: input.actorPersonId,
      requestId: input.requestId,
      now: input.now,
    });
    if (result) settlements.push(result);
  }
  return {
    occurrenceId: occurrence.id,
    status: "settled",
    outcome,
    headcount,
    minParticipants: rules.minParticipants,
    settlements,
    cancellations: [],
  };
}

/**
 * Finds sessions whose participation cutoff has passed and applies their
 * rules. Intended for a frequent schedule; every evaluation is idempotent.
 */
export async function processDueCatalogParticipation(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<{
  readonly examined: number;
  readonly cancelled: number;
  readonly settled: number;
  readonly awaitingAttendance: number;
  readonly failed: number;
}> {
  if (!process.env.DATABASE_URL) {
    return {
      examined: 0,
      cancelled: 0,
      settled: 0,
      awaitingAttendance: 0,
      failed: 0,
    };
  }
  const limit = Math.min(200, Math.max(1, input.limit ?? 50));
  const horizon = new Date(input.now.getTime() + 7 * 24 * 60 * 60_000);
  const lookback = new Date(input.now.getTime() - 14 * 24 * 60 * 60_000);
  const candidates = await getDatabase()
    .select({ id: catalogSessionOccurrences.id })
    .from(catalogSessionOccurrences)
    .innerJoin(
      catalogItems,
      eq(catalogSessionOccurrences.catalogItemId, catalogItems.id),
    )
    .where(
      and(
        // Demo clubs never settle, refund or send from the cron.
        notDemoOrganization(catalogItems.organizationId),
        or(
          sql`${catalogItems.configuration} ? 'participation'`,
          // A session under the club default has a decision row from its
          // first booking.
          sql`EXISTS (
            SELECT 1 FROM participation_decisions AS decision
            WHERE decision.subject_type = 'catalog-session-occurrence'
              AND decision.subject_id = ${catalogSessionOccurrences.id}
          )`,
        ),
        gte(catalogSessionOccurrences.startsAt, lookback),
        lte(catalogSessionOccurrences.startsAt, horizon),
        or(
          // Not decided yet.
          and(
            eq(catalogSessionOccurrences.status, "scheduled"),
            isNull(catalogSessionOccurrences.participationOutcome),
          ),
          // Decided to run but not settled (cutoff basis settles here;
          // attendance basis waits for an operator).
          and(
            eq(catalogSessionOccurrences.status, "scheduled"),
            inArray(catalogSessionOccurrences.participationOutcome, [
              "minimum-met",
              "run-under-minimum",
            ]),
            isNull(catalogSessionOccurrences.participationSettledAt),
          ),
          // Cancelled by the club with bookings still to release.
          and(
            eq(catalogSessionOccurrences.status, "cancelled"),
            sql`EXISTS (
              SELECT 1 FROM participation_decisions AS decision
              WHERE decision.subject_type = 'catalog-session-occurrence'
                AND decision.subject_id = ${catalogSessionOccurrences.id}
                AND decision.outcome = 'cancelled-by-club'
            )`,
            sql`EXISTS (
              SELECT 1 FROM catalog_fulfillments AS booking
              WHERE booking.catalog_session_occurrence_id = ${catalogSessionOccurrences.id}
                AND booking.status IN ('held', 'pending', 'ready', 'fulfilled')
            )`,
          ),
          // Cancelled under minimum with bookings still to release.
          and(
            eq(
              catalogSessionOccurrences.participationOutcome,
              "cancel-under-minimum",
            ),
            sql`EXISTS (
              SELECT 1 FROM catalog_fulfillments AS booking
              WHERE booking.catalog_session_occurrence_id = ${catalogSessionOccurrences.id}
                AND booking.status IN ('held', 'pending', 'ready', 'fulfilled')
            )`,
          ),
        ),
      ),
    )
    .orderBy(asc(catalogSessionOccurrences.startsAt))
    .limit(limit);
  const summary = {
    examined: candidates.length,
    cancelled: 0,
    settled: 0,
    awaitingAttendance: 0,
    failed: 0,
  };
  for (const candidate of candidates) {
    try {
      const evaluation = await evaluateCatalogSessionParticipation({
        occurrenceId: candidate.id,
        requestId: `participation-schedule:${candidate.id}`,
        now: input.now,
      });
      if (evaluation.status === "cancelled") summary.cancelled += 1;
      if (evaluation.status === "settled") summary.settled += 1;
      if (evaluation.status === "awaiting-attendance") {
        summary.awaitingAttendance += 1;
      }
    } catch {
      summary.failed += 1;
    }
  }
  return summary;
}

export interface OperatorCatalogSessionOccurrence {
  readonly id: string;
  readonly catalogItemId: string;
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timezone: string;
  readonly status: "scheduled" | "cancelled" | "complete";
  readonly capacity: number;
  readonly confirmedCount: number;
  /** PART-B: the first assigned coach (null when none). */
  readonly coach?: { readonly id: string; readonly displayName: string } | null;
  /** PART-B: the offering's court, when it names one. */
  readonly court?: { readonly id: string; readonly name: string } | null;
  /** PART-B: the offering's venue, when it names one. */
  readonly venue?: {
    readonly id: string;
    readonly name: string;
    readonly timeZone: string;
  } | null;
  readonly participation?: OccurrenceParticipationState & {
    readonly minimumPolicy: "cancel" | "run";
    readonly settlementBasis: "cutoff" | "attendance";
    readonly decidedAt?: string;
    readonly settledAt?: string;
    /** PART: with `payments:read` only. */
    readonly atStakeCredits?: number;
    readonly atStakeMinor?: number;
  };
  readonly bookings: readonly {
    readonly fulfillmentId: string;
    readonly orderId: string;
    readonly personId: string;
    readonly displayName: string;
    readonly payerPersonId: string;
    readonly quantity: number;
    /** Who each place is for, in order, as far as the buyer said. */
    readonly attendees?: readonly {
      readonly name: string;
      readonly personId?: string;
      readonly isMinor: boolean;
      readonly guardianDisplayName?: string;
    }[];
    readonly paymentMethod?: string;
    readonly confirmed: boolean;
    readonly reservedCredits: number;
    readonly settledCredits?: number;
    readonly returnedCredits?: number;
    readonly attendance?: "attended" | "no-show";
    /** PART-B: a junior (never a birth date or an age). */
    readonly isMinor?: boolean;
    /** PART-B: a junior's guardian (the one who booked, else a linked guardian). */
    readonly guardianDisplayName?: string;
    /** The solo private offer's state; `extraCredits` with `payments:read` only. */
    readonly soloPrivateOffer?: {
      readonly status: SoloPrivateOfferStatus;
      readonly answeredAt?: string;
      readonly extraCredits?: number;
    };
  }[];
}

function configurationId(value: unknown): string | undefined {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
    ? value
    : undefined;
}

const NO_ID = "00000000-0000-4000-8000-000000000000";

/** The session's offer without the club's private price. */
function withoutPrivateCredits(
  offer: NonNullable<OccurrenceParticipationState["soloPrivateOffer"]>,
): NonNullable<OccurrenceParticipationState["soloPrivateOffer"]> {
  const kept = { ...offer };
  delete (kept as { privateCredits?: number }).privateCredits;
  return kept;
}

/**
 * Rosters with headcount, minimum, settlement state, coach, court, venue and
 * juniors for staff screens. A fixed number of queries whatever the number
 * of sessions (no per-session reads); never writes.
 */
export async function loadOperatorCatalogSessionOccurrences(input: {
  readonly actor: ApiActor;
  readonly catalogItemId?: string;
  /** One session (the Pro session screen); the window still applies when given. */
  readonly occurrenceId?: string;
  readonly from?: Date;
  readonly to?: Date;
  readonly now: Date;
}): Promise<readonly OperatorCatalogSessionOccurrence[]> {
  const organizationId = input.actor.organizationId;
  if (!organizationId) throw new Error("Choose an organization first.");
  const database = getDatabase();
  const from =
    input.from ??
    (input.occurrenceId
      ? undefined
      : new Date(input.now.getTime() - 24 * 60 * 60_000));
  const to =
    input.to ??
    (input.occurrenceId
      ? undefined
      : new Date(input.now.getTime() + 60 * 24 * 60 * 60_000));
  const rows = await database
    .select({ occurrence: catalogSessionOccurrences, item: catalogItems })
    .from(catalogSessionOccurrences)
    .innerJoin(
      catalogItems,
      eq(catalogSessionOccurrences.catalogItemId, catalogItems.id),
    )
    .where(
      and(
        eq(catalogSessionOccurrences.organizationId, organizationId),
        input.catalogItemId
          ? eq(catalogSessionOccurrences.catalogItemId, input.catalogItemId)
          : undefined,
        input.occurrenceId
          ? eq(catalogSessionOccurrences.id, input.occurrenceId)
          : undefined,
        from ? gte(catalogSessionOccurrences.startsAt, from) : undefined,
        to ? lte(catalogSessionOccurrences.startsAt, to) : undefined,
      ),
    )
    .orderBy(asc(catalogSessionOccurrences.startsAt))
    .limit(200);
  if (rows.length === 0) return [];
  const bookingRows = await occurrenceBookingRows(
    rows.map((row) => row.occurrence.id),
  );
  const bookingsByOccurrence = new Map<string, OccurrenceBooking[]>();
  const personIds = new Set<string>();
  const bookerById = new Map<string, string>();
  for (const row of bookingRows) {
    const booking = toOccurrenceBooking(row, input.now);
    const id = row.fulfillment.catalogSessionOccurrenceId!;
    const list = bookingsByOccurrence.get(id) ?? [];
    list.push(booking);
    bookingsByOccurrence.set(id, list);
    personIds.add(row.fulfillment.personId);
    const booker =
      typeof row.fulfillment.details.bookedByPersonId === "string"
        ? row.fulfillment.details.bookedByPersonId
        : row.order.buyerPersonId;
    bookerById.set(row.fulfillment.id, booker);
    personIds.add(booker);
  }
  const venueIds = new Set<string>();
  const courtIds = new Set<string>();
  for (const { occurrence, item } of rows) {
    const coach = occurrence.coachPersonIds[0];
    if (coach) personIds.add(coach);
    const venue = configurationId(item.configuration.venueId);
    if (venue) venueIds.add(venue);
    const court = configurationId(item.configuration.courtId);
    if (court) courtIds.add(court);
  }
  const fulfillmentIds = bookingRows.map((row) => row.fulfillment.id);
  // Names first: a player named on a booking needs their person row too.
  const named = await attendeesByBooking(fulfillmentIds);
  for (const attendees of named.values()) {
    for (const attendee of attendees) {
      if (attendee.personId) personIds.add(attendee.personId);
    }
  }
  const [pictures, personRows, venueRows, courtRows, attendance] =
    await Promise.all([
      catalogSessionPictures({
        organizationId,
        rows,
        bookingRows,
        now: input.now,
      }),
      personIds.size === 0
        ? Promise.resolve([])
        : database
            .select({
              id: people.id,
              displayName: people.displayName,
              isMinor: people.isMinor,
            })
            .from(people)
            .where(inArray(people.id, [...personIds])),
      venueIds.size === 0
        ? Promise.resolve([])
        : database
            .select({
              id: venues.id,
              name: venues.name,
              timeZone: venues.timezone,
            })
            .from(venues)
            .where(
              and(
                eq(venues.organizationId, organizationId),
                inArray(venues.id, [...venueIds]),
              ),
            ),
      courtIds.size === 0
        ? Promise.resolve([])
        : database
            .select({ id: courts.id, name: courts.name })
            .from(courts)
            .innerJoin(venues, eq(courts.venueId, venues.id))
            .where(
              and(
                eq(venues.organizationId, organizationId),
                inArray(courts.id, [...courtIds]),
              ),
            ),
      database
        .select({
          bookingId: participationAttendance.bookingId,
          status: participationAttendance.status,
        })
        .from(participationAttendance)
        .where(
          inArray(
            participationAttendance.bookingId,
            fulfillmentIds.length > 0 ? fulfillmentIds : [NO_ID],
          ),
        ),
    ]);
  const personById = new Map(personRows.map((row) => [row.id, row]));
  const minors = [...personById.values()]
    .filter((person) => person.isMinor)
    .map((person) => person.id);
  const guardianRows =
    minors.length === 0
      ? []
      : await database
          .select({
            minorId: guardianships.minorId,
            guardianId: guardianships.guardianId,
            displayName: people.displayName,
          })
          .from(guardianships)
          .innerJoin(people, eq(guardianships.guardianId, people.id))
          .where(
            and(
              inArray(guardianships.minorId, minors),
              eq(guardianships.verified, true),
            ),
          )
          .orderBy(asc(guardianships.createdAt));
  const venueById = new Map(venueRows.map((row) => [row.id, row]));
  const courtById = new Map(courtRows.map((row) => [row.id, row]));
  const attendanceById = new Map(
    attendance.map((row) => [row.bookingId, row.status]),
  );
  const seesMoney =
    input.actor.scopes.includes("*") ||
    input.actor.scopes.includes("payments:read");
  const guardianFor = (minorId: string, bookerId: string) => {
    const linked = guardianRows.filter((row) => row.minorId === minorId);
    if (bookerId !== minorId) {
      const booker = linked.find((row) => row.guardianId === bookerId);
      if (booker) return booker.displayName;
      // The adult who booked for the junior speaks for them on this booking.
      const person = personById.get(bookerId);
      if (person && !person.isMinor) return person.displayName;
    }
    return linked[0]?.displayName;
  };
  return rows.map(({ occurrence, item }) => {
    const bookings = bookingsByOccurrence.get(occurrence.id) ?? [];
    const confirmedCount = bookings
      .filter((booking) => booking.confirmed)
      .reduce((total, booking) => total + booking.quantity, 0);
    const picture = pictures.get(occurrence.id);
    const confirmedBookings = bookings.filter((booking) => booking.confirmed);
    const coachId = occurrence.coachPersonIds[0];
    const coach = coachId ? personById.get(coachId) : undefined;
    const venueId = configurationId(item.configuration.venueId);
    const venue = venueId ? venueById.get(venueId) : undefined;
    const courtId = configurationId(item.configuration.courtId);
    const court = courtId ? courtById.get(courtId) : undefined;
    return {
      id: occurrence.id,
      catalogItemId: item.id,
      title: item.title,
      startsAt: occurrence.startsAt.toISOString(),
      endsAt: occurrence.endsAt.toISOString(),
      timezone: occurrence.timezone,
      status:
        occurrence.status === "cancelled" || occurrence.status === "complete"
          ? occurrence.status
          : "scheduled",
      capacity: occurrence.capacity,
      confirmedCount,
      coach: coach ? { id: coach.id, displayName: coach.displayName } : null,
      court: court ? { id: court.id, name: court.name } : null,
      venue: venue
        ? { id: venue.id, name: venue.name, timeZone: venue.timeZone }
        : null,
      participation: picture
        ? {
            ...picture.state,
            // The private price is club money: staff without payments:read
            // see that an offer exists and its state, never the credits.
            ...(picture.state.soloPrivateOffer && !seesMoney
              ? {
                  soloPrivateOffer: withoutPrivateCredits(
                    picture.state.soloPrivateOffer,
                  ),
                }
              : {}),
            minimumPolicy: picture.rule.minimumPolicy,
            settlementBasis: picture.rule.legacySettlementBasis ?? "cutoff",
            decidedAt: occurrence.participationDecidedAt?.toISOString(),
            settledAt: occurrence.participationSettledAt?.toISOString(),
            ...(seesMoney
              ? {
                  atStakeCredits: confirmedBookings.reduce(
                    (total, booking) => total + booking.reservedCredits,
                    0,
                  ),
                  atStakeMinor: confirmedBookings.reduce(
                    (total, booking) => total + booking.order.totalMinor,
                    0,
                  ),
                }
              : {}),
          }
        : undefined,
      bookings: bookings.map((booking) => {
        const person = personById.get(booking.fulfillment.personId);
        const isMinor = person?.isMinor === true;
        const guardian = isMinor
          ? guardianFor(
              booking.fulfillment.personId,
              bookerById.get(booking.fulfillment.id) ??
                booking.order.buyerPersonId,
            )
          : undefined;
        return {
          fulfillmentId: booking.fulfillment.id,
          orderId: booking.order.id,
          personId: booking.fulfillment.personId,
          displayName: person?.displayName ?? "Duna member",
          payerPersonId: booking.order.buyerPersonId,
          quantity: booking.quantity,
          attendees: (named.get(booking.fulfillment.id) ?? []).map(
            (attendee) => {
              const junior =
                attendee.personId !== undefined &&
                personById.get(attendee.personId)?.isMinor === true;
              const speaksFor = junior
                ? guardianFor(
                    attendee.personId!,
                    bookerById.get(booking.fulfillment.id) ??
                      booking.order.buyerPersonId,
                  )
                : undefined;
              return {
                name: attendee.name,
                ...(attendee.personId ? { personId: attendee.personId } : {}),
                isMinor: junior,
                ...(speaksFor ? { guardianDisplayName: speaksFor } : {}),
              };
            },
          ),
          paymentMethod: booking.paymentMethod,
          confirmed: booking.confirmed,
          reservedCredits: booking.reservedCredits,
          settledCredits:
            typeof booking.fulfillment.details.creditsSettled === "number"
              ? booking.fulfillment.details.creditsSettled
              : undefined,
          returnedCredits:
            typeof booking.fulfillment.details.creditsReturned === "number"
              ? booking.fulfillment.details.creditsReturned
              : undefined,
          attendance:
            attendanceById.get(booking.fulfillment.id) === "attended"
              ? ("attended" as const)
              : attendanceById.get(booking.fulfillment.id) === "absent"
                ? ("no-show" as const)
                : booking.fulfillment.details.attendance === "attended" ||
                    booking.fulfillment.details.attendance === "no-show"
                  ? booking.fulfillment.details.attendance
                  : undefined,
          isMinor,
          ...(guardian ? { guardianDisplayName: guardian } : {}),
          ...(() => {
            if (!picture?.rule.soloPrivateOffer || !booking.confirmed) {
              return {};
            }
            const offer = bookingSoloPrivateOffer({
              rule: picture.rule,
              decision: picture.decision,
              lockAt: picture.lockAt,
              confirmedPlaces: picture.confirmed,
              booking,
              now: input.now,
            });
            return offer
              ? {
                  soloPrivateOffer: {
                    status: offer.status,
                    ...(offer.answeredAt
                      ? { answeredAt: offer.answeredAt }
                      : {}),
                    ...(seesMoney
                      ? { extraCredits: offer.extraCredits ?? 0 }
                      : {}),
                  },
                }
              : {};
          })(),
        };
      }),
    };
  });
}
