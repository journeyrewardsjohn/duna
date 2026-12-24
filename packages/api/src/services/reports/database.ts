/**
 * Reports' facts from the Duna database (H-REPORTS). Reporting is
 * latency-tolerant, so every read here goes to the read replica
 * (`getReadOnlyDatabase()`, which falls back to the primary). Money rows are
 * read only when the actor may see money; person names only when the actor
 * may read members. Logs carry counts, never names or amounts.
 */
import {
  courts,
  getReadOnlyDatabase,
  orderItems,
  orders,
  organizationParticipants,
  people,
  programs,
  registrations,
  sessionAttendance,
  sessions,
  venues,
} from "@duna/db";
import { and, eq, gte, inArray, lt, ne } from "drizzle-orm";
import type { ReportsPeriod } from "../../contracts/reports";
import type { ReportsFacts } from "./compose";
import { ownRegistration } from "../club-entries/entered-by-club";

const DAY_MS = 86_400_000;
const PAID = ["paid", "partially-refunded", "refunded"] as const;

export async function loadReportsFacts(input: {
  readonly organizationId: string;
  readonly period: ReportsPeriod;
  readonly now: Date;
  readonly members: number;
  readonly paymentsReady: boolean;
  readonly includeMoney: boolean;
}): Promise<ReportsFacts> {
  const db = getReadOnlyDatabase();
  const { organizationId, period } = input;
  const from = new Date(period.previousStartsAt);
  const to = new Date(period.endsAt);
  // Plays reach back far enough to see who went quiet, and forward to see
  // who has something booked.
  const asOf = Math.min(input.now.getTime(), to.getTime());
  const playsFrom = new Date(asOf - 2 * 84 * DAY_MS);
  // "Nothing booked" looks a year ahead; every read is bounded by time.
  const playsTo = new Date(asOf + 365 * DAY_MS);

  const [sessionRows, courtRows, joinedRows, playRows] = await Promise.all([
    db
      .select({
        id: sessions.id,
        title: sessions.title,
        startsAt: sessions.startsAt,
        capacity: sessions.capacity,
        status: sessions.status,
      })
      .from(sessions)
      .innerJoin(programs, eq(programs.id, sessions.programId))
      .where(
        and(
          eq(programs.organizationId, organizationId),
          gte(sessions.startsAt, from),
          lt(sessions.startsAt, to),
        ),
      ),
    db
      .select({ id: courts.id })
      .from(courts)
      .innerJoin(venues, eq(venues.id, courts.venueId))
      .where(eq(venues.organizationId, organizationId)),
    db
      .select({
        personId: organizationParticipants.personId,
        displayName: people.displayName,
        relationship: organizationParticipants.relationship,
        joinedAt: organizationParticipants.joinedAt,
      })
      .from(organizationParticipants)
      .innerJoin(people, eq(people.id, organizationParticipants.personId))
      .where(
        and(
          eq(organizationParticipants.organizationId, organizationId),
          ne(organizationParticipants.status, "inactive"),
          gte(organizationParticipants.joinedAt, from),
          lt(organizationParticipants.joinedAt, to),
        ),
      ),
    db
      .select({
        personId: registrations.personId,
        displayName: people.displayName,
        sessionStartsAt: sessions.startsAt,
      })
      .from(registrations)
      .innerJoin(sessions, eq(sessions.id, registrations.sessionId))
      .innerJoin(programs, eq(programs.id, sessions.programId))
      .innerJoin(people, eq(people.id, registrations.personId))
      .where(
        and(
          eq(programs.organizationId, organizationId),
          ownRegistration(),
          inArray(registrations.status, ["confirmed", "checked-in"]),
          ne(sessions.status, "cancelled"),
          gte(sessions.startsAt, playsFrom),
          lt(sessions.startsAt, playsTo),
        ),
      ),
  ]);

  const sessionIds = sessionRows.map((row) => row.id);
  const [registrationRows, attendanceRows, saleRows] = await Promise.all([
    sessionIds.length === 0
      ? []
      : db
          .select({
            sessionId: registrations.sessionId,
            personId: registrations.personId,
            status: registrations.status,
          })
          .from(registrations)
          .where(inArray(registrations.sessionId, sessionIds)),
    sessionIds.length === 0
      ? []
      : db
          .select({
            sessionId: sessionAttendance.sessionId,
            personId: sessionAttendance.personId,
            status: sessionAttendance.status,
          })
          .from(sessionAttendance)
          .where(
            and(
              eq(sessionAttendance.organizationId, organizationId),
              inArray(sessionAttendance.sessionId, sessionIds),
            ),
          ),
    input.includeMoney
      ? db
          .select({
            orderId: orders.id,
            paidAt: orders.createdAt,
            currency: orders.currency,
            kind: orderItems.kind,
            description: orderItems.description,
            amountMinor: orderItems.totalAmountMinor,
          })
          .from(orderItems)
          .innerJoin(orders, eq(orders.id, orderItems.orderId))
          .where(
            and(
              eq(orders.organizationId, organizationId),
              inArray(orders.status, [...PAID]),
              gte(orders.createdAt, from),
              lt(orders.createdAt, to),
            ),
          )
      : undefined,
  ]);

  const currencies = new Map<string, number>();
  for (const row of saleRows ?? []) {
    currencies.set(row.currency, (currencies.get(row.currency) ?? 0) + 1);
  }
  const currency =
    [...currencies.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "USD";

  return {
    club: {
      members: input.members,
      courts: courtRows.length,
      paymentsReady: input.paymentsReady,
      currency: currency as ReportsFacts["club"]["currency"],
    },
    sessions: sessionRows.map((row) => ({
      ...row,
      startsAt: row.startsAt.toISOString(),
    })),
    registrations: registrationRows,
    attendance: attendanceRows,
    joined: joinedRows.flatMap((row) =>
      row.relationship === "player" ||
      row.relationship === "member" ||
      row.relationship === "guardian"
        ? [
            {
              personId: row.personId,
              displayName: row.displayName,
              relationship: row.relationship,
              joinedAt: row.joinedAt.toISOString(),
            },
          ]
        : [],
    ),
    plays: playRows.map((row) => ({
      ...row,
      sessionStartsAt: row.sessionStartsAt.toISOString(),
    })),
    ...(saleRows
      ? {
          sales: saleRows
            .filter((row) => row.currency === currency)
            .map((row) => ({
              orderId: row.orderId,
              paidAt: row.paidAt.toISOString(),
              kind: row.kind,
              description: row.description,
              amountMinor: Math.max(0, row.amountMinor),
            })),
        }
      : {}),
  };
}
