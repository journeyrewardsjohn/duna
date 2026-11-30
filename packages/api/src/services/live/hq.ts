/**
 * Duna Live: the two HQ Events procedures that are not results.
 *
 * - `messageEntrants` hands the text to Concierge and returns its Send
 *   review. Nothing is sent here: a person confirms the review in Concierge,
 *   which applies consent, quiet hours, blocks and the guardian rule.
 * - `previewDivisionFee` / `changeDivisionFee` change a division's entry fee
 *   for entries from now on, after showing who already paid what. No money
 *   moves: the result says what a person may now refund or collect.
 *   `payments:write` only (docs/product/money-visibility.md).
 */
import {
  divisions,
  getDatabase,
  getTransactionalDatabase,
  orders,
  people,
  refundRecords,
  registrations,
  teamEntries,
  teams,
} from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { operatorEventPaymentTreatment } from "../../event-entry-payment";
import { createConciergeDraftFromHandoff } from "../concierge/handoff";
import {
  audit,
  ownedDivision,
  ownedEvent,
  type LiveWriteContext,
} from "./store";
import { LiveError } from "./types";

export async function messageEntrants(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly divisionId?: string;
  readonly text: string;
  readonly kind: "conversation" | "operational";
  readonly requestId: string;
  readonly now: Date;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  if (input.divisionId) {
    const owned = await ownedDivision(input.organizationId, input.divisionId);
    if (owned.session.id !== input.sessionId) {
      throw new LiveError("NOT_FOUND", "This division was not found.");
    }
  }
  const handoff = await createConciergeDraftFromHandoff({
    actor: input.actor,
    organizationId: input.organizationId,
    source: "live.messageEntrants",
    contextType: input.divisionId ? "division" : "event",
    contextId: input.divisionId ?? input.sessionId,
    suggestedText: input.text,
    draftedBy: "person",
    kind: input.kind,
    requestId: input.requestId,
    now: input.now,
  });
  return {
    sent: false as const,
    conversationId: handoff.conversationId,
    ...(handoff.proposal ? { review: handoff.proposal } : {}),
  };
}

const ACTIVE = ["pending", "confirmed", "waitlisted"] as const;

export async function previewDivisionFee(input: {
  readonly organizationId: string;
  readonly divisionId: string;
  readonly entryFeeMinor: number;
}) {
  const { division } = await ownedDivision(
    input.organizationId,
    input.divisionId,
  );
  const database = getDatabase();
  const rows = await database
    .select({
      registrationId: registrations.id,
      payerName: people.displayName,
      decision: registrations.eligibilityDecision,
      orderId: registrations.orderId,
      orderStatus: orders.status,
      subtotalMinor: orders.subtotalMinor,
      teamName: teams.name,
    })
    .from(registrations)
    .innerJoin(people, eq(people.id, registrations.personId))
    .leftJoin(orders, eq(orders.id, registrations.orderId))
    .leftJoin(teamEntries, eq(teamEntries.registrationId, registrations.id))
    .leftJoin(teams, eq(teams.id, teamEntries.teamId))
    .where(
      and(
        eq(registrations.divisionId, input.divisionId),
        inArray(registrations.status, [...ACTIVE]),
      ),
    );
  const orderIds = rows.flatMap((row) => (row.orderId ? [row.orderId] : []));
  const refunds = orderIds.length
    ? await database
        .select({
          orderId: refundRecords.orderId,
          amountMinor: refundRecords.amountMinor,
        })
        .from(refundRecords)
        .where(
          and(
            inArray(refundRecords.orderId, orderIds),
            eq(refundRecords.status, "succeeded"),
          ),
        )
    : [];
  const refundedOf = new Map<string, number>();
  for (const refund of refunds) {
    refundedOf.set(
      refund.orderId,
      (refundedOf.get(refund.orderId) ?? 0) + refund.amountMinor,
    );
  }
  const entrants = rows
    .map((row) => {
      const paid =
        row.orderStatus === "paid" || row.orderStatus === "partially-refunded";
      const refundedMinor = row.orderId
        ? (refundedOf.get(row.orderId) ?? 0)
        : 0;
      // What they paid for the entry itself, before any service fee or tax.
      const paidMinor = paid ? (row.subtotalMinor ?? 0) : 0;
      const complimentary =
        operatorEventPaymentTreatment(row.decision) === "complimentary";
      const state = paid
        ? refundedMinor >= paidMinor && paidMinor > 0
          ? ("refunded" as const)
          : ("paid" as const)
        : row.orderStatus === "refunded"
          ? ("refunded" as const)
          : complimentary
            ? ("complimentary" as const)
            : ("unpaid" as const);
      return {
        teamName: row.teamName ?? row.payerName,
        payerName: row.payerName,
        paidMinor,
        refundedMinor: Math.min(refundedMinor, paidMinor),
        differenceMinor:
          state === "paid"
            ? paidMinor -
              Math.min(refundedMinor, paidMinor) -
              input.entryFeeMinor
            : 0,
        state,
      };
    })
    .sort((left, right) => left.teamName.localeCompare(right.teamName));
  const totals = {
    paidEntrants: entrants.filter((entry) => entry.state === "paid").length,
    overpaidMinor: entrants.reduce(
      (sum, entry) => sum + Math.max(0, entry.differenceMinor),
      0,
    ),
    underpaidMinor: entrants.reduce(
      (sum, entry) => sum + Math.max(0, -entry.differenceMinor),
      0,
    ),
  };
  return {
    divisionId: division.id,
    currency: division.currency,
    currentFeeMinor: division.entryFeeMinor,
    newFeeMinor: input.entryFeeMinor,
    entrants,
    totals,
    previewHash: stableHash({
      divisionId: division.id,
      from: division.entryFeeMinor,
      to: input.entryFeeMinor,
      entrants,
    }),
  };
}

export async function changeDivisionFee(
  input: LiveWriteContext & {
    readonly divisionId: string;
    readonly entryFeeMinor: number;
    readonly previewHash: string;
    readonly reason: string;
  },
) {
  const preview = await previewDivisionFee(input);
  if (preview.previewHash !== input.previewHash) {
    throw new LiveError(
      "CONFLICT",
      "Entries or payments changed since you reviewed this fee. Review it again.",
    );
  }
  if (preview.currentFeeMinor !== input.entryFeeMinor) {
    await getTransactionalDatabase().transaction(async (transaction) => {
      await transaction
        .update(divisions)
        .set({ entryFeeMinor: input.entryFeeMinor, updatedAt: input.now })
        .where(eq(divisions.id, input.divisionId));
      await audit(transaction, input, {
        action: "division.entry_fee_changed",
        entityType: "division",
        entityId: input.divisionId,
        before: { entryFeeMinor: preview.currentFeeMinor },
        after: { entryFeeMinor: input.entryFeeMinor },
        reason: input.reason,
      });
    });
  }
  const over = preview.entrants.filter((entry) => entry.differenceMinor > 0);
  const under = preview.entrants.filter((entry) => entry.differenceMinor < 0);
  return {
    divisionId: input.divisionId,
    entryFeeMinor: input.entryFeeMinor,
    currency: preview.currency,
    moneyMoved: false as const,
    toSettle: {
      overpaidEntrants: over.length,
      overpaidMinor: preview.totals.overpaidMinor,
      underpaidEntrants: under.length,
      underpaidMinor: preview.totals.underpaidMinor,
    },
  };
}
