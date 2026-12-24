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
  clubEntryTeams,
  divisions,
  getDatabase,
  getTransactionalDatabase,
  orders,
  people,
  refundRecords,
  registrations,
  teamEntries,
  teamMembers,
  teams,
} from "@duna/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { operatorEventPaymentTreatment } from "../../event-entry-payment";
import { createMessagingConversation } from "../../messaging-service";
import { createConciergeDraftFromHandoff } from "../concierge/handoff";
import { draftConciergeSend } from "../concierge/proposals";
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
  /** Only these teams of the event (the teams not checked in, say). */
  readonly teamIds?: readonly string[];
  readonly text: string;
  readonly kind: "conversation" | "operational";
  readonly requestId: string;
  readonly now: Date;
}) {
  const session = await ownedEvent(input.organizationId, input.sessionId);
  if (input.divisionId) {
    const owned = await ownedDivision(input.organizationId, input.divisionId);
    if (owned.session.id !== input.sessionId) {
      throw new LiveError("NOT_FOUND", "This division was not found.");
    }
  }
  if (input.teamIds?.length) {
    return messageTeams({ ...input, teamIds: input.teamIds }, session.title);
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

/**
 * A Send review for some teams of the event only. The thread holds exactly
 * those teams' players; Concierge adds the verified guardian of each junior
 * and applies consent, quiet hours and blocks when a person confirms it.
 * A team of another event, or of another division than the one named,
 * answers "not found".
 */
async function messageTeams(
  input: {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly sessionId: string;
    readonly divisionId?: string;
    readonly teamIds: readonly string[];
    readonly text: string;
    readonly kind: "conversation" | "operational";
    readonly requestId: string;
    readonly now: Date;
  },
  eventTitle: string,
) {
  const wanted = [...new Set(input.teamIds)];
  const rows = await getDatabase()
    .select({
      teamId: teams.id,
      teamName: teams.name,
      divisionId: divisions.id,
      personId: teamMembers.personId,
    })
    .from(teams)
    .innerJoin(divisions, eq(divisions.id, teams.divisionId))
    .leftJoin(teamMembers, eq(teamMembers.teamId, teams.id))
    .where(
      and(
        inArray(teams.id, wanted),
        eq(divisions.sessionId, input.sessionId),
        ...(input.divisionId ? [eq(divisions.id, input.divisionId)] : []),
      ),
    );
  const found = new Set(rows.map((row) => row.teamId));
  if (found.size !== wanted.length) {
    throw new LiveError("NOT_FOUND", "One of these teams was not found.");
  }
  const personIds = [
    ...new Set(rows.flatMap((row) => (row.personId ? [row.personId] : []))),
  ];
  if (personIds.length === 0) {
    throw new LiveError(
      "PRECONDITION_FAILED",
      "These teams have no players to message yet.",
    );
  }
  const names = [...new Set(rows.map((row) => row.teamName))];
  const title =
    `${eventTitle}: ${names.length === 1 ? names[0] : `${names.length} teams`}`.slice(
      0,
      120,
    );
  const created = await createMessagingConversation({
    actor: { ...input.actor, organizationId: input.organizationId },
    asPrincipal: "organization",
    requestId: input.requestId,
    now: input.now,
    conversation: {
      type: "group",
      title,
      recipientPersonIds: personIds,
      announcementOnly: false,
      followerBroadcast: false,
    },
  });
  const proposal = await draftConciergeSend({
    actor: input.actor,
    organizationId: input.organizationId,
    conversationId: created.id!,
    body: input.text.slice(0, 4000),
    draftedBy: "person",
    kind: input.kind,
    source: "live.messageEntrants.teams",
    requestId: input.requestId,
    now: input.now,
  });
  return {
    sent: false as const,
    conversationId: created.id!,
    review: proposal,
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
      teamName: sql<
        string | null
      >`coalesce(${teams.name}, ${teamEntries.teamName})`,
      // One club order pays for several teams: this is what this one cost.
      clubAmountMinor: clubEntryTeams.amountMinor,
    })
    .from(registrations)
    .innerJoin(people, eq(people.id, registrations.personId))
    .leftJoin(
      clubEntryTeams,
      eq(clubEntryTeams.registrationId, registrations.id),
    )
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
      // A refund on a club's order is for a team that left, not this one.
      const refundedMinor =
        row.orderId && row.clubAmountMinor === null
          ? (refundedOf.get(row.orderId) ?? 0)
          : 0;
      // What they paid for the entry itself, before any service fee or tax.
      const paidMinor = paid
        ? (row.clubAmountMinor ?? row.subtotalMinor ?? 0)
        : 0;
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
