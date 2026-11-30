/**
 * The solo private offer for catalog group sessions (participation.md §8,
 * "Only one player booked"). A club switches it on in the group rule; when
 * only one player has booked a session that would be called off, that
 * player (or whoever booked or pays for them) may agree to run it as a
 * private lesson for the club's private price in credits.
 *
 * - The answer lives on the booking (`catalog_fulfillments.details
 *   .soloPrivateOffer`); no new table.
 * - Accepting checks the paying wallet can cover the difference NOW, so it
 *   never fails later at the lock without warning.
 * - A second player booking before the lock lapses any acceptance.
 * - At the lock (`runSoloPrivateAtLock`, called by the decision in
 *   ../../catalog-participation.ts) an accepted offer charges the difference
 *   as its own credit-paid order and settles the booking at the private
 *   price in ONE transaction. If the wallet can no longer cover it, the
 *   usual call-off runs and every credit comes back.
 * - The server decides every price; clients never send one.
 */
import {
  auditLog,
  catalogFulfillments,
  catalogItems,
  catalogParticipationSettlements,
  catalogSessionOccurrences,
  getDatabase,
  getTransactionalDatabase,
  guardianships,
  orders,
  organizationCreditApplications,
  organizationCreditGrants,
  organizationWallets,
  participationDecisions,
} from "@duna/db";
import {
  readSoloPrivateOfferRecord,
  ruleHasSoloPrivateOffer,
  soloPrivateLockDecision,
  soloPrivateOfferView,
  type ResolvedParticipationRule,
  type SoloPrivateOfferAnswer,
  type SoloPrivateOfferFacts,
  type SoloPrivateOfferRecord,
  type SoloPrivateOfferView,
} from "@duna/core";
import { log } from "@duna/observability";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import {
  ensureLedgerAccount,
  refundOrganizationOrder,
} from "../../catalog-service";
import type { ApiActor } from "../../context";
import {
  decisionRule,
  effectiveLockAt,
  loadDecision,
  occurrencePlaces,
  ParticipationError,
  queueParticipationNotices,
  requireParticipationDatabase,
  type OccurrencePlaceBooking,
  type ParticipationDecisionRow,
} from "./catalog";

type Fulfillment = typeof catalogFulfillments.$inferSelect;
type Order = typeof orders.$inferSelect;

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

/** The booking facts the core offer function reads. */
export function soloPrivateBookingFacts(booking: {
  readonly fulfillment: Pick<Fulfillment, "details">;
  readonly order: Pick<Order, "status" | "stripePaymentIntentId">;
  readonly quantity: number;
  readonly confirmed: boolean;
  readonly paymentMethod?: string;
  readonly reservedCredits: number;
}): NonNullable<SoloPrivateOfferFacts["booking"]> {
  const paid =
    booking.order.status === "paid" ||
    booking.order.status === "partially-refunded";
  return {
    confirmed: booking.confirmed,
    quantity: booking.quantity,
    paidWithCredits:
      paid &&
      booking.paymentMethod === "credit" &&
      booking.reservedCredits > 0 &&
      !booking.order.stripePaymentIntentId,
    heldCredits: booking.reservedCredits,
    record: readSoloPrivateOfferRecord(
      booking.fulfillment.details.soloPrivateOffer,
    ),
  };
}

/** The offer as one booking sees it: what it holds and what accepting adds. */
export type BookingSoloPrivateOffer = SoloPrivateOfferView & {
  readonly heldCredits: number;
  readonly extraCredits: number;
};

/** The offer as one booking sees it (undefined when the rule has none). */
export function bookingSoloPrivateOffer(input: {
  readonly rule: ResolvedParticipationRule;
  readonly decision?: Pick<
    ParticipationDecisionRow,
    "outcome" | "forcedOutcome"
  > | null;
  readonly lockAt: Date;
  readonly confirmedPlaces: number;
  readonly booking: Parameters<typeof soloPrivateBookingFacts>[0];
  readonly now: Date;
}): BookingSoloPrivateOffer | undefined {
  const view = soloPrivateOfferView({
    rule: input.rule,
    lockAt: input.lockAt,
    now: input.now,
    outcome: input.decision?.outcome as SoloPrivateOfferFacts["outcome"],
    forcedRun: input.decision?.forcedOutcome === "run",
    confirmedPlaces: input.confirmedPlaces,
    booking: soloPrivateBookingFacts(input.booking),
  });
  return view
    ? {
        ...view,
        heldCredits: view.heldCredits ?? 0,
        extraCredits: view.extraCredits ?? 0,
      }
    : undefined;
}

/** The session already ran as a private (read from its active bookings). */
export function sessionRanPrivate(
  bookings: readonly Pick<OccurrencePlaceBooking, "fulfillment">[],
): boolean {
  return bookings.some(
    (booking) =>
      readSoloPrivateOfferRecord(booking.fulfillment.details.soloPrivateOffer)
        ?.ranPrivateAt !== undefined,
  );
}

/**
 * Credits the paying wallet can spend at `at`: the cached balance, capped by
 * what its active, unexpired grants still hold.
 */
async function spendableCredits(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly at: Date;
}): Promise<number> {
  const database = getDatabase();
  const wallet = await database.query.organizationWallets.findFirst({
    where: and(
      eq(organizationWallets.organizationId, input.organizationId),
      eq(organizationWallets.personId, input.personId),
      eq(organizationWallets.status, "active"),
    ),
  });
  if (!wallet) return 0;
  const [row] = await database
    .select({
      credits: sql<number>`coalesce(sum(${organizationCreditGrants.remainingCredits}), 0)::int`,
    })
    .from(organizationCreditGrants)
    .where(
      and(
        eq(organizationCreditGrants.organizationId, input.organizationId),
        eq(organizationCreditGrants.organizationWalletId, wallet.id),
        eq(organizationCreditGrants.status, "active"),
        gt(organizationCreditGrants.remainingCredits, 0),
        or(
          isNull(organizationCreditGrants.expiresAt),
          gt(organizationCreditGrants.expiresAt, input.at),
        ),
      ),
    );
  return Math.max(
    0,
    Math.min(wallet.cachedAvailableCredits, Number(row?.credits ?? 0)),
  );
}

async function isVerifiedGuardian(
  guardianPersonId: string,
  minorPersonId: string,
): Promise<boolean> {
  const row = await getDatabase().query.guardianships.findFirst({
    where: and(
      eq(guardianships.guardianId, guardianPersonId),
      eq(guardianships.minorId, minorPersonId),
      eq(guardianships.verified, true),
      eq(guardianships.reviewStatus, "verified"),
    ),
  });
  return row !== undefined;
}

export interface SoloPrivateOfferAnswerResult {
  readonly bookingId: string;
  readonly answer: SoloPrivateOfferAnswer;
  readonly offer: BookingSoloPrivateOffer;
  readonly message: string;
}

/**
 * The player's answer: accept (run it as a private at the lock) or decline
 * (the usual call-off). The booker, the payer, the participant (an adult,
 * or a junior who pays for themselves) or a verified guardian of the
 * participant may answer, until the lock. Accepting checks the paying wallet
 * can cover the difference first. Answering twice the same way changes
 * nothing; changing the answer before the lock is allowed.
 */
export async function answerSoloPrivateOffer(input: {
  readonly actor: ApiActor;
  readonly bookingId: string;
  readonly answer: "accept" | "decline";
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<SoloPrivateOfferAnswerResult> {
  requireParticipationDatabase();
  const database = getDatabase();
  const row = await database
    .select({
      fulfillment: catalogFulfillments,
      order: orders,
      occurrence: catalogSessionOccurrences,
      title: catalogItems.title,
    })
    .from(catalogFulfillments)
    .innerJoin(orders, eq(catalogFulfillments.orderId, orders.id))
    .innerJoin(
      catalogSessionOccurrences,
      eq(
        catalogFulfillments.catalogSessionOccurrenceId,
        catalogSessionOccurrences.id,
      ),
    )
    .innerJoin(
      catalogItems,
      eq(catalogFulfillments.catalogItemId, catalogItems.id),
    )
    .where(eq(catalogFulfillments.id, input.bookingId))
    .limit(1)
    .then((rows) => rows[0]);
  const actorId = input.actor.personId;
  const bookedBy =
    typeof row?.fulfillment.details.bookedByPersonId === "string"
      ? row.fulfillment.details.bookedByPersonId
      : undefined;
  const participant = row?.fulfillment.personId;
  const payer = row?.order.buyerPersonId;
  const allowed =
    row !== undefined &&
    (actorId === payer ||
      actorId === bookedBy ||
      // The participant answers for themselves, but a junior never commits
      // someone else's credits.
      (actorId === participant &&
        (input.actor.ageBand === "adult" || actorId === payer)) ||
      (participant !== undefined &&
        input.actor.ageBand === "adult" &&
        (await isVerifiedGuardian(actorId, participant))));
  if (!row || !allowed) {
    log.info("participation.solo_private.refused", {
      bookingId: input.bookingId,
      actorPersonId: actorId,
      reason: row ? "scope.not-booking-party" : "booking.not-found",
    });
    throw new ParticipationError(
      "NOT_FOUND",
      "This booking was not found in your Duna account.",
    );
  }
  const refuse = (
    code: ConstructorParameters<typeof ParticipationError>[0],
    reason: string,
    message: string,
  ): never => {
    log.info("participation.solo_private.refused", {
      organizationId: row.fulfillment.organizationId,
      bookingId: row.fulfillment.id,
      actorPersonId: actorId,
      reason,
    });
    throw new ParticipationError(code, message);
  };
  const decision = await loadDecision(row.occurrence.id);
  const rule = decision
    ? decisionRule(decision, row.occurrence.capacity)
    : undefined;
  if (!decision || !rule || !ruleHasSoloPrivateOffer(rule)) {
    return refuse(
      "NO_RULE",
      "offer.none",
      "This session doesn't offer a private lesson.",
    );
  }
  const lockAt = effectiveLockAt(decision);
  const places = await occurrencePlaces(row.occurrence.id, input.now);
  const placeBooking = places.bookings.find(
    (booking) => booking.fulfillment.id === row.fulfillment.id,
  );
  if (!placeBooking) {
    return refuse(
      "NOT_ALLOWED",
      "booking.inactive",
      "This booking is no longer active.",
    );
  }
  const view = bookingSoloPrivateOffer({
    rule,
    decision,
    lockAt,
    confirmedPlaces: places.confirmed,
    booking: placeBooking,
    now: input.now,
  })!;
  if (!view.canAnswer) {
    return refuse(
      view.status === "private" ||
        view.status === "called-off" ||
        view.status === "closed" ||
        input.now >= lockAt
        ? "ALREADY_DECIDED"
        : "NOT_ALLOWED",
      `offer.${view.status}`,
      view.status === "not-open"
        ? "The private-lesson offer isn't open yet."
        : view.status === "not-needed"
          ? "Another player has booked, so this session runs as a group."
          : view.status === "unavailable"
            ? "Only a booking paid with credits can become a private lesson."
            : "The group has already been decided.",
    );
  }
  const answer: SoloPrivateOfferAnswer =
    input.answer === "accept" ? "accepted" : "declined";
  if (answer === "accepted" && view.extraCredits > 0) {
    const available = await spendableCredits({
      organizationId: row.fulfillment.organizationId,
      personId: row.order.buyerPersonId,
      at: lockAt,
    });
    if (available < view.extraCredits) {
      return refuse(
        "INSUFFICIENT_CREDITS",
        "credits.insufficient",
        `A private lesson needs ${plural(view.extraCredits, "more credit")} from the wallet that paid for this booking, which has ${plural(available, "credit")} to spend. Add credits, or let it be cancelled and get everything back.`,
      );
    }
  }
  const previous = view.answer;
  if (previous !== answer) {
    await getTransactionalDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`
        SELECT id FROM catalog_fulfillments
        WHERE id = ${row.fulfillment.id}::uuid
        FOR UPDATE
      `);
      const fresh = await transaction.query.catalogFulfillments.findFirst({
        where: eq(catalogFulfillments.id, row.fulfillment.id),
      });
      const decided = await transaction.query.participationDecisions.findFirst({
        where: eq(participationDecisions.id, decision.id),
      });
      if (!fresh || decided?.outcome) {
        throw new ParticipationError(
          "ALREADY_DECIDED",
          "The group has already been decided.",
        );
      }
      const record: SoloPrivateOfferRecord = {
        ...readSoloPrivateOfferRecord(fresh.details.soloPrivateOffer),
        answer,
        answeredAt: input.now.toISOString(),
        answeredByPersonId: actorId,
        privateCredits: view.privateCredits,
      };
      delete (record as { lapsedAt?: string }).lapsedAt;
      await transaction
        .update(catalogFulfillments)
        .set({
          details: { ...fresh.details, soloPrivateOffer: record },
          updatedAt: input.now,
        })
        .where(eq(catalogFulfillments.id, fresh.id));
      await transaction.insert(auditLog).values({
        organizationId: row.fulfillment.organizationId,
        actorPersonId: actorId,
        actorType: "person",
        action: "catalog.solo_private_answered",
        entityType: "catalog-fulfillment",
        entityId: fresh.id,
        beforeHash: stableHash({ answer: previous ?? null }),
        afterHash: stableHash({
          answer,
          occurrenceId: row.occurrence.id,
          privateCredits: view.privateCredits,
        }),
        reason:
          answer === "accepted"
            ? "The only booked player agreed to run the session as a private lesson if nobody else books."
            : "The only booked player declined the private lesson.",
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      });
    });
  }
  log.info("participation.solo_private.answered", {
    organizationId: row.fulfillment.organizationId,
    subjectId: row.occurrence.id,
    bookingId: row.fulfillment.id,
    actorPersonId: actorId,
    answer,
    changed: previous !== answer,
  });
  const offer: BookingSoloPrivateOffer = {
    ...view,
    status: answer,
    answer,
    answeredAt:
      previous === answer && view.answeredAt
        ? view.answeredAt
        : input.now.toISOString(),
  };
  return {
    bookingId: row.fulfillment.id,
    answer,
    offer,
    message:
      answer === "accepted"
        ? `If nobody else books ${row.title} by the decision time, it runs as a private lesson for ${plural(view.privateCredits, "credit")}. If someone does, it's a group again and nothing extra is charged.`
        : `If nobody else books ${row.title} by the decision time, it's cancelled and your credits come back.`,
  };
}

/**
 * Queues "you're the only player: run it as a private?" for the sole booked
 * player whose offer is open. Once per booking (the outbox's unique key).
 */
export async function queueSoloPrivateOfferNotice(input: {
  readonly occurrence: typeof catalogSessionOccurrences.$inferSelect;
  readonly decision: ParticipationDecisionRow;
  readonly now: Date;
}): Promise<number> {
  if (input.decision.outcome) return 0;
  const rule = decisionRule(input.decision, input.occurrence.capacity);
  if (!ruleHasSoloPrivateOffer(rule)) return 0;
  const places = await occurrencePlaces(input.occurrence.id, input.now);
  if (places.confirmed !== 1) return 0;
  const booking = places.bookings.find((entry) => entry.confirmed);
  if (!booking) return 0;
  const view = bookingSoloPrivateOffer({
    rule,
    decision: input.decision,
    lockAt: effectiveLockAt(input.decision),
    confirmedPlaces: places.confirmed,
    booking,
    now: input.now,
  });
  if (!view?.canAnswer) return 0;
  return queueParticipationNotices([
    {
      organizationId: input.occurrence.organizationId,
      subjectId: input.occurrence.id,
      recipientPersonId: booking.bookerPersonId,
      bookingId: booking.fulfillment.id,
      kind: "solo-private-offer",
      scheduledFor: input.now,
    },
  ]);
}

/**
 * A second player booked before the lock: the session is a normal group
 * again. Any acceptance lapses (nothing extra is ever charged for it).
 */
export async function lapseSoloPrivateAnswers(input: {
  readonly occurrenceId: string;
  readonly now: Date;
}): Promise<number> {
  const places = await occurrencePlaces(input.occurrenceId, input.now);
  if (places.confirmed < 2) return 0;
  let lapsed = 0;
  for (const booking of places.bookings) {
    const record = readSoloPrivateOfferRecord(
      booking.fulfillment.details.soloPrivateOffer,
    );
    if (record?.answer !== "accepted" || record.ranPrivateAt) continue;
    const kept: SoloPrivateOfferRecord = {
      ...record,
      lapsedAt: input.now.toISOString(),
    };
    delete (kept as { answer?: string }).answer;
    delete (kept as { answeredAt?: string }).answeredAt;
    const updated = await getDatabase()
      .update(catalogFulfillments)
      .set({
        details: { ...booking.fulfillment.details, soloPrivateOffer: kept },
        updatedAt: input.now,
      })
      .where(
        and(
          eq(catalogFulfillments.id, booking.fulfillment.id),
          sql`${catalogFulfillments.details} -> 'soloPrivateOffer' ->> 'answer' = 'accepted'`,
        ),
      )
      .returning({ id: catalogFulfillments.id });
    lapsed += updated.length;
  }
  if (lapsed > 0) {
    log.info("participation.solo_private.lapsed", {
      subjectId: input.occurrenceId,
      bookings: lapsed,
      groupSize: places.confirmed,
    });
  }
  return lapsed;
}

export type SoloPrivateLockResult =
  | { readonly ran: false; readonly reason?: string }
  | {
      readonly ran: true;
      readonly fulfillmentId: string;
      readonly bookerPersonId: string;
      readonly privateCredits: number;
      readonly extraCredits: number;
    };

/**
 * At the lock, before the decision is claimed: when the only booked player
 * accepted, charge the difference to the paying wallet and settle the
 * booking at the private price, all in ONE transaction. Re-entrant: a
 * booking already settled as a private reports `ran` without charging
 * again. Any failure (the wallet no longer covers it) leaves every balance
 * untouched and returns `ran: false`, so the usual call-off runs.
 */
export async function runSoloPrivateAtLock(input: {
  readonly occurrence: typeof catalogSessionOccurrences.$inferSelect;
  readonly rule: ResolvedParticipationRule;
  readonly forcedRun: boolean;
  readonly late: boolean;
  readonly actorPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<SoloPrivateLockResult> {
  if (!ruleHasSoloPrivateOffer(input.rule)) return { ran: false };
  const places = await occurrencePlaces(input.occurrence.id, input.now);
  const booking = places.bookings.find((entry) => entry.confirmed);
  const facts = booking ? soloPrivateBookingFacts(booking) : undefined;
  if (booking && facts?.record?.ranPrivateAt) {
    return {
      ran: true,
      fulfillmentId: booking.fulfillment.id,
      bookerPersonId: booking.bookerPersonId,
      privateCredits:
        facts.record.privateCredits ??
        input.rule.soloPrivateOffer!.privateCredits,
      extraCredits: facts.record.extraCredits ?? 0,
    };
  }
  const decided = soloPrivateLockDecision({
    rule: input.rule,
    confirmedPlaces: places.confirmed,
    forcedRun: input.forcedRun,
    late: input.late,
    booking: facts,
  });
  if (decided.kind !== "run-private" || !booking) return { ran: false };
  const organizationId = input.occurrence.organizationId;
  const order = booking.order;
  const payerPersonId = order.buyerPersonId;
  const currency = order.currency;
  const unit = `${organizationId}:CREDIT`;
  try {
    const [
      controlAccountId,
      walletAccountId,
      deferredRevenueAccountId,
      earnedRevenueAccountId,
    ] = await Promise.all([
      ensureLedgerAccount({
        organizationId,
        code: "CREDIT_REDEMPTION_CONTROL",
        name: "Credit redemption control",
        accountType: "memo",
        normalSide: "credit",
        unitKind: "organization-credit",
        unit,
      }),
      ensureLedgerAccount({
        organizationId,
        ownerPersonId: payerPersonId,
        code: `MEMBER_CREDITS_${payerPersonId}`,
        name: "Member credit wallet",
        accountType: "liability",
        normalSide: "credit",
        unitKind: "organization-credit",
        unit,
      }),
      ensureLedgerAccount({
        organizationId,
        code: "DEFERRED_CREDIT_REVENUE",
        name: "Deferred organization-credit revenue",
        accountType: "liability",
        normalSide: "credit",
        unitKind: "money",
        unit: currency,
        currency,
      }),
      ensureLedgerAccount({
        organizationId,
        code: "SERVICE_REVENUE",
        name: "Service revenue",
        accountType: "revenue",
        normalSide: "credit",
        unitKind: "money",
        unit: currency,
        currency,
      }),
    ]);
    const result = await getTransactionalDatabase().transaction(
      async (transaction) => {
        await transaction.execute(sql`
          SELECT id FROM catalog_fulfillments
          WHERE id = ${booking.fulfillment.id}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `);
        const fresh = await transaction.query.catalogFulfillments.findFirst({
          where: eq(catalogFulfillments.id, booking.fulfillment.id),
        });
        const record = readSoloPrivateOfferRecord(
          fresh?.details.soloPrivateOffer,
        );
        if (!fresh) return undefined;
        if (record?.ranPrivateAt) {
          return {
            privateCredits: record.privateCredits ?? decided.privateCredits,
            extraCredits: record.extraCredits ?? 0,
          };
        }
        if (record?.answer !== "accepted") return undefined;
        // The ledger, not the booking's JSON, says what the wallet gave.
        const applications = await transaction
          .select()
          .from(organizationCreditApplications)
          .where(
            and(
              eq(organizationCreditApplications.organizationId, organizationId),
              eq(organizationCreditApplications.orderId, order.id),
              isNull(organizationCreditApplications.restoredAt),
            ),
          );
        const held = applications.reduce(
          (total, application) =>
            total + application.credits - application.returnedCredits,
          0,
        );
        if (held <= 0 || held > decided.privateCredits) return undefined;
        const extraCredits = decided.privateCredits - held;
        let supplementOrderId: string | undefined;
        if (extraCredits > 0) {
          supplementOrderId = crypto.randomUUID();
          // The difference is its own order, paid with credits, so the
          // original booking's redemption stays one journal and both can be
          // refunded on their own if a person at the club cancels later.
          await transaction.insert(orders).values({
            id: supplementOrderId,
            organizationId,
            buyerPersonId: payerPersonId,
            status: "pending",
            currency,
            subtotalMinor: 0,
            totalMinor: 0,
            idempotencyKey: `solo-private:${fresh.id}`,
            createdAt: input.now,
            updatedAt: input.now,
          });
          await transaction.execute(sql`
            SELECT duna_redeem_organization_credits(
              ${organizationId}::uuid,
              ${payerPersonId}::uuid,
              ${supplementOrderId}::uuid,
              ${extraCredits}::integer,
              ${walletAccountId}::uuid,
              ${controlAccountId}::uuid,
              ${crypto.randomUUID()}::uuid,
              ${deferredRevenueAccountId}::uuid,
              ${earnedRevenueAccountId}::uuid,
              ${crypto.randomUUID()}::uuid,
              ${currency}::text,
              ${`solo-private:${fresh.id}:credits`}::text,
              ${input.now}::timestamptz
            )
          `);
        }
        // Settled at the private price: the held credits stay spent (none
        // return), the difference was charged above.
        await transaction
          .insert(catalogParticipationSettlements)
          .values({
            organizationId,
            catalogSessionOccurrenceId: input.occurrence.id,
            catalogFulfillmentId: fresh.id,
            orderId: order.id,
            payerPersonId,
            basis: "cutoff",
            headcount: 1,
            quantity: 1,
            creditsPerPlayer: decided.privateCredits,
            reservedCredits: held,
            settledCredits: held,
            returnedCredits: 0,
            createdAt: input.now,
          })
          .onConflictDoNothing();
        await transaction
          .update(catalogFulfillments)
          .set({
            details: {
              ...fresh.details,
              creditsSettled: decided.privateCredits,
              creditsReturned: 0,
              settledHeadcount: 1,
              settledCreditsPerPlayer: decided.privateCredits,
              settledAt: input.now.toISOString(),
              soloPrivateOffer: {
                ...record,
                ranPrivateAt: input.now.toISOString(),
                privateCredits: decided.privateCredits,
                extraCredits,
                ...(supplementOrderId ? { supplementOrderId } : {}),
              },
            },
            updatedAt: input.now,
          })
          .where(eq(catalogFulfillments.id, fresh.id));
        await transaction.insert(auditLog).values({
          organizationId,
          actorPersonId: input.actorPersonId,
          actorType: input.actorPersonId ? "person" : "system",
          action: "catalog.solo_private_settled",
          entityType: "catalog-fulfillment",
          entityId: fresh.id,
          afterHash: stableHash({
            occurrenceId: input.occurrence.id,
            orderId: order.id,
            supplementOrderId: supplementOrderId ?? null,
            heldCredits: held,
            extraCredits,
            privateCredits: decided.privateCredits,
          }),
          reason: `Only one player booked and they agreed to a private lesson: settled at ${plural(decided.privateCredits, "credit")} (${extraCredits} more than held).`,
          traceId: input.requestId,
          createdAt: input.now,
        });
        return { privateCredits: decided.privateCredits, extraCredits };
      },
    );
    if (!result) return { ran: false, reason: "not-accepted" };
    log.info("participation.solo_private.settled", {
      organizationId,
      subjectId: input.occurrence.id,
      bookingId: booking.fulfillment.id,
      extraCredits: result.extraCredits,
    });
    return {
      ran: true,
      fulfillmentId: booking.fulfillment.id,
      bookerPersonId: booking.bookerPersonId,
      ...result,
    };
  } catch (error) {
    // Nothing was written: the transaction rolled back.
    const messages: string[] = [];
    for (
      let cause: unknown = error;
      cause instanceof Error && messages.length < 5;
      cause = cause.cause
    ) {
      messages.push(cause.message);
    }
    const insufficient = messages.some((message) =>
      /insufficient/i.test(message),
    );
    log.warn("participation.solo_private.charge_failed", {
      organizationId,
      subjectId: input.occurrence.id,
      bookingId: booking.fulfillment.id,
      reason: insufficient ? "credits.insufficient" : "charge.failed",
    });
    // Only a wallet that truly cannot pay falls back to the call-off. Anything
    // else (a concurrent wallet change, a database hiccup) must not cancel a
    // session the player agreed to: this run fails and the next scheduled run
    // tries again.
    if (!insufficient) throw error;
    return { ran: false, reason: "charge-failed" };
  }
}

/**
 * A session that ran as a private and is then cancelled by a person at the
 * club (or decided as a call-off by a concurrent run) returns the difference
 * too: the supplement order goes back through the same refund path.
 */
export async function refundSoloPrivateSupplement(input: {
  readonly organizationId: string;
  readonly fulfillment: Pick<Fulfillment, "id" | "details">;
  readonly actor: ApiActor;
  readonly reason: string;
  readonly now: Date;
}): Promise<"none" | "credits-restored" | "review-required"> {
  const supplementOrderId = readSoloPrivateOfferRecord(
    input.fulfillment.details.soloPrivateOffer,
  )?.supplementOrderId;
  if (!supplementOrderId) return "none";
  const order = await getDatabase().query.orders.findFirst({
    where: and(
      eq(orders.id, supplementOrderId),
      eq(orders.organizationId, input.organizationId),
    ),
  });
  if (!order || order.status !== "paid") return "none";
  try {
    await refundOrganizationOrder({
      actor: input.actor,
      orderId: order.id,
      amountMinor: order.totalMinor,
      disposition: "original-payment",
      reason: input.reason,
      requestId: `solo-private-refund:${input.fulfillment.id}`,
      now: input.now,
    });
    return "credits-restored";
  } catch (error) {
    log.warn("participation.solo_private.refund_failed", {
      organizationId: input.organizationId,
      bookingId: input.fulfillment.id,
      error,
    });
    return "review-required";
  }
}
