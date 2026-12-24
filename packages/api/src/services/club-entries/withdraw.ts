/**
 * The host takes one of a club's teams out of the tournament
 * (docs/product/club-entries.md). One order paid for several teams, so only
 * this team's part goes back: its share of what was paid, fees included. The
 * last team still entered gets whatever is left, so the parts always add up
 * to the whole. The club's other teams keep their places.
 */
import {
  clubEntryTeams,
  getDatabase,
  getTransactionalDatabase,
  orders,
  refundRecords,
  registrations,
  teamEntries,
  teams,
} from "@duna/db";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { refundOrganizationOrder } from "../../catalog-service";
import type { OperatorMutationResult } from "../../contracts";
import { reconcileDivisionSelection } from "../../event-operations-service";
import {
  audit,
  type ClubContext,
  ClubError,
  type Transaction,
} from "../club-teams/access";
import { isPaidOrder } from "./place";

export function refundShare(input: {
  readonly totalMinor: number;
  readonly subtotalMinor: number;
  readonly amountMinor: number;
  readonly refundedMinor: number;
  /** Teams of this order still entered, this one left out. */
  readonly othersEntered: number;
}): number {
  const left = Math.max(0, input.totalMinor - input.refundedMinor);
  if (input.othersEntered === 0) return left;
  if (input.subtotalMinor === 0) return 0;
  return Math.min(
    left,
    Math.round((input.totalMinor * input.amountMinor) / input.subtotalMinor),
  );
}

export async function withdrawClubPlace(
  context: ClubContext,
  input: { readonly registrationId: string; readonly reason: string },
): Promise<OperatorMutationResult> {
  const database = getDatabase();
  const [row] = await database
    .select({
      place: clubEntryTeams,
      registration: registrations,
      order: orders,
    })
    .from(clubEntryTeams)
    .innerJoin(
      registrations,
      eq(registrations.id, clubEntryTeams.registrationId),
    )
    .innerJoin(orders, eq(orders.id, registrations.orderId))
    .where(
      and(
        eq(clubEntryTeams.registrationId, input.registrationId),
        eq(orders.organizationId, context.organizationId),
      ),
    )
    .limit(1);
  if (!row) throw new ClubError("NOT_FOUND", "This team was not found.");
  if (row.place.withdrawnAt) {
    throw new ClubError("CONFLICT", "This team was already withdrawn.");
  }
  if (!isPaidOrder(row.order.status)) {
    throw new ClubError(
      "CONFLICT",
      "This entry is not paid. Its places are released on their own.",
    );
  }
  const requestId = `club-place-refund:${input.registrationId}`;
  const [others, records] = await Promise.all([
    database
      .select({ id: clubEntryTeams.id })
      .from(clubEntryTeams)
      .where(
        and(
          eq(clubEntryTeams.clubEntryId, row.place.clubEntryId),
          ne(clubEntryTeams.id, row.place.id),
          isNull(clubEntryTeams.withdrawnAt),
        ),
      ),
    database
      .select({
        amountMinor: refundRecords.amountMinor,
        status: refundRecords.status,
        key: refundRecords.idempotencyKey,
      })
      .from(refundRecords)
      .where(eq(refundRecords.orderId, row.order.id)),
  ]);
  const own = records.filter((record) => record.key?.includes(requestId));
  // The refund went through and the rest did not: finish, don't pay twice.
  const settled = own.find((record) => record.status !== "failed");
  const amountMinor =
    settled?.amountMinor ??
    refundShare({
      totalMinor: row.order.totalMinor,
      subtotalMinor: row.order.subtotalMinor,
      amountMinor: row.place.amountMinor,
      refundedMinor: records
        .filter((record) => ["pending", "succeeded"].includes(record.status))
        .reduce((sum, record) => sum + record.amountMinor, 0),
      othersEntered: others.length,
    });
  if (amountMinor > 0 && settled?.status !== "succeeded") {
    const failed = own.filter((record) => record.status === "failed").length;
    const refund = await refundOrganizationOrder({
      actor: { ...context.actor, organizationId: context.organizationId },
      orderId: row.order.id,
      amountMinor,
      disposition: "original-payment",
      reason: input.reason,
      requestId: `${requestId}:attempt-${failed + 1}`,
      ipAddress: context.ipAddress,
      now: context.now,
    });
    if (refund.status === "failed") return refund;
  }
  await getTransactionalDatabase().transaction((transaction) =>
    leaveField(transaction, context, {
      registrationId: input.registrationId,
      entryTeamId: row.place.id,
      amountMinor,
      reason: input.reason,
    }),
  );
  if (row.registration.divisionId) {
    await reconcileDivisionSelection({
      actor: { ...context.actor, organizationId: context.organizationId },
      divisionId: row.registration.divisionId,
      requestId: `${context.requestId}:promote`,
      ipAddress: context.ipAddress,
      now: context.now,
    });
  }
  return { id: row.place.id, entity: "team-entry", status: "withdrawn" };
}

async function leaveField(
  transaction: Transaction,
  context: ClubContext,
  input: {
    readonly registrationId: string;
    readonly entryTeamId: string;
    readonly amountMinor: number;
    readonly reason: string;
  },
): Promise<void> {
  const left = await transaction
    .update(clubEntryTeams)
    .set({ withdrawnAt: context.now, updatedAt: context.now })
    .where(
      and(
        eq(clubEntryTeams.id, input.entryTeamId),
        isNull(clubEntryTeams.withdrawnAt),
      ),
    )
    .returning({ id: clubEntryTeams.id });
  if (left.length === 0) return;
  await transaction
    .update(registrations)
    .set({ status: "refunded", updatedAt: context.now })
    .where(eq(registrations.id, input.registrationId));
  const entries = await transaction
    .update(teamEntries)
    .set({
      status: "cancelled",
      selectionStatus: "withdrawn",
      selectionReason: `Withdrawn · ${input.reason}`,
      updatedAt: context.now,
    })
    .where(eq(teamEntries.registrationId, input.registrationId))
    .returning({ teamId: teamEntries.teamId });
  const teamIds = entries.flatMap((entry) => entry.teamId ?? []);
  if (teamIds.length) {
    await transaction
      .update(teams)
      .set({ status: "withdrawn", updatedAt: context.now })
      .where(inArray(teams.id, teamIds));
  }
  await audit(transaction, context, {
    action: "club-entry.team-withdrawn",
    entityType: "club-entry-team",
    entityId: input.entryTeamId,
    after: { refundedMinor: input.amountMinor },
    reason: input.reason,
  });
}
