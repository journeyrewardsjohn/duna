/**
 * What one person can be checked in to at one club near one moment
 * (docs/product/check-in.md, "What a scan can match"). A fixed number of
 * queries whatever the person is booked on. Nothing here writes.
 */
import {
  activityAttendance,
  catalogFulfillments,
  catalogItems,
  catalogSessionOccurrences,
  checkIns,
  checkInSettings,
  courtBookingParticipants,
  courtBookings,
  courts,
  eventTypes,
  getDatabase,
  membershipTiers,
  memberships,
  orders,
  organizationMemberships,
  organizationParticipants,
  organizations,
  participationAttendance,
  people,
  pickupParticipants,
  pickupSessions,
  programs,
  registrations,
  sessions,
  staffArrivals,
  venues,
  waiverAssignments,
  waiverDocuments,
  waiverExecutions,
  waiverVersions,
} from "@duna/db";
import { localDateOf } from "@duna/scheduling";
import {
  and,
  arrayContains,
  desc,
  eq,
  gt,
  inArray,
  lt,
  sql,
} from "drizzle-orm";
import type {
  CheckInBlocker,
  CheckInMatch,
  CheckInMembership,
  CheckInSettings,
} from "../../contracts/check-in";
import { operatorEventPaymentTreatment } from "../../event-entry-payment";
import { canonicalPublicWebUrl } from "../../public-web-url";
import { requiredWaiverSigners } from "../../waiver-service";
import { bookingIncludesPerson } from "../attendees";
import {
  CHECK_IN_DEFAULTS,
  CHECK_IN_LOOK_AHEAD_MINUTES,
  CHECK_IN_LOOK_BACK_MINUTES,
  checkInOpensAt,
  checkInWindowState,
  orderBlockers,
  windowBlocker,
} from "./model";
import { ownRegistration } from "../club-entries/entered-by-club";

/** Who is asking decides what money and which actions the answer carries. */
export interface CheckInViewer {
  /** Whether a payment being owed may be said at all. */
  readonly paidState: boolean;
  /** Whether the amount owed may be said. */
  readonly amounts: boolean;
  /** Whether "take payment" may be offered. */
  readonly takesPayment: boolean;
  /** Whether the booking and membership screens may be offered. */
  readonly staffActions: boolean;
}

/** A match plus what the confirm needs and the screen must not see. */
export interface CheckInCandidate {
  readonly match: CheckInMatch;
  /** The booking, registration or participant row the writer takes. */
  readonly participationId?: string;
  readonly opensAt: Date;
  /** Who coaches it (a coach may check people in to their own sessions). */
  readonly coachPersonIds: readonly string[];
  /** What is owed, whoever is asking (the self seam shows a member their own). */
  readonly owed?: { readonly amountMinor?: number; readonly currency: string };
  /** For a coach's arrival: the sessions they run that day. */
  readonly coaching?: readonly {
    readonly kind: "catalog-session" | "session";
    readonly id: string;
    readonly startsAt: string;
  }[];
}

export interface ClubClock {
  readonly timezone: string;
  readonly localDate: string;
}

const UNPAID_ORDER = new Set(["draft", "pending", "failed"]);
const ACTIVE_BOOKING = ["held", "pending", "ready", "fulfilled"];
const ACTIVE_MEMBERSHIP = ["active", "trialing"];

export async function loadCheckInSettings(
  organizationId: string,
): Promise<CheckInSettings> {
  const row = await getDatabase().query.checkInSettings.findFirst({
    where: eq(checkInSettings.organizationId, organizationId),
  });
  return row
    ? {
        opensMinutesBefore: row.opensMinutesBefore,
        closesMinutesAfterEnd: row.closesMinutesAfterEnd,
        autoConfirm: row.autoConfirm,
        autoConfirmSeconds: row.autoConfirmSeconds,
        selfCheckIn: row.selfCheckIn,
        arrivalCheckIn: row.arrivalCheckIn,
        arrivalRadiusMeters: row.arrivalRadiusMeters,
      }
    : CHECK_IN_DEFAULTS;
}

export async function loadClubClock(
  organizationId: string,
  at: Date,
): Promise<ClubClock> {
  const [club] = await getDatabase()
    .select({ timezone: organizations.timezone })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  const timezone = club?.timezone ?? "UTC";
  return { timezone, localDate: localDateOf(at.getTime(), timezone) };
}

/** The person's standing at this club; undefined when they have none. */
export async function loadClubStanding(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly at: Date;
}): Promise<{ membership: CheckInMembership; known: boolean }> {
  const database = getDatabase();
  const [plans, staff, participant] = await Promise.all([
    database
      .select({
        status: memberships.status,
        endsAt: memberships.currentPeriodEndsAt,
        planName: membershipTiers.name,
      })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .where(
        and(
          eq(memberships.personId, input.personId),
          eq(membershipTiers.organizationId, input.organizationId),
        ),
      )
      .orderBy(desc(memberships.currentPeriodEndsAt)),
    database
      .select({ id: organizationMemberships.id })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, input.organizationId),
          eq(organizationMemberships.personId, input.personId),
          eq(organizationMemberships.active, true),
        ),
      )
      .limit(1),
    database
      .select({ status: organizationParticipants.status })
      .from(organizationParticipants)
      .where(
        and(
          eq(organizationParticipants.organizationId, input.organizationId),
          eq(organizationParticipants.personId, input.personId),
        ),
      )
      .limit(1),
  ]);
  const active = plans.find(
    (plan) =>
      ACTIVE_MEMBERSHIP.includes(plan.status) &&
      (!plan.endsAt || plan.endsAt > input.at),
  );
  const plan = active ?? plans[0];
  const membership: CheckInMembership = active
    ? {
        state: "active",
        planName: active.planName,
        ...(active.endsAt ? { validUntil: active.endsAt.toISOString() } : {}),
      }
    : plan
      ? {
          state: "lapsed",
          planName: plan.planName,
          ...(plan.endsAt ? { validUntil: plan.endsAt.toISOString() } : {}),
        }
      : staff.length > 0
        ? { state: "staff" }
        : { state: "none" };
  return {
    membership,
    known: plans.length > 0 || staff.length > 0 || participant.length > 0,
  };
}

function catalogLabel(subtype: string): CheckInMatch["label"] {
  if (/lesson/.test(subtype)) return "lesson";
  if (/class|clinic|camp/.test(subtype)) return "class";
  return "session";
}

function sessionLabel(kind: string | null): CheckInMatch["label"] {
  if (kind === "tournament" || kind === "league") return "event";
  if (kind === "open-play") return "open-play";
  if (kind === "clinic") return "class";
  if (kind === "private-lesson") return "lesson";
  return "session";
}

export async function loadCheckInCandidates(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly at: Date;
  readonly settings: CheckInSettings;
  readonly clock: ClubClock;
  readonly membership: CheckInMembership;
  readonly viewer: CheckInViewer;
}): Promise<CheckInCandidate[]> {
  const database = getDatabase();
  const { organizationId, personId, at, settings } = input;
  const from = new Date(at.getTime() - CHECK_IN_LOOK_BACK_MINUTES * 60_000);
  const until = new Date(at.getTime() + CHECK_IN_LOOK_AHEAD_MINUTES * 60_000);
  const sessionClub = sql<string>`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`;
  const sessionKind = sql<
    string | null
  >`coalesce(${programs.kind}::text, ${eventTypes.kind}::text)`;
  const liveSession = inArray(sessions.status, [
    "published",
    "registration-open",
    "live",
    "weather-hold",
    "completed",
  ]);

  const [
    catalogRows,
    registrationRows,
    courtRows,
    pickupRows,
    coachedOccurrences,
    coachedSessions,
    openPlayRows,
    ledgerRows,
    arrivalRows,
    waiverRows,
    signedRows,
  ] = await Promise.all([
    database
      .select({
        bookingId: catalogFulfillments.id,
        occurrenceId: catalogSessionOccurrences.id,
        itemId: catalogItems.id,
        title: catalogItems.title,
        subtype: catalogItems.subtype,
        membershipRequired: catalogItems.membershipRequired,
        startsAt: catalogSessionOccurrences.startsAt,
        endsAt: catalogSessionOccurrences.endsAt,
        coachPersonIds: catalogSessionOccurrences.coachPersonIds,
        orderStatus: orders.status,
        orderTotalMinor: orders.totalMinor,
        orderCurrency: orders.currency,
        attendance: participationAttendance.status,
        markedAt: participationAttendance.markedAt,
      })
      .from(catalogFulfillments)
      .innerJoin(
        catalogSessionOccurrences,
        eq(
          catalogFulfillments.catalogSessionOccurrenceId,
          catalogSessionOccurrences.id,
        ),
      )
      .innerJoin(
        catalogItems,
        eq(catalogSessionOccurrences.catalogItemId, catalogItems.id),
      )
      .leftJoin(orders, eq(catalogFulfillments.orderId, orders.id))
      .leftJoin(
        participationAttendance,
        eq(participationAttendance.bookingId, catalogFulfillments.id),
      )
      .where(
        and(
          eq(catalogFulfillments.organizationId, organizationId),
          bookingIncludesPerson([personId]),
          inArray(catalogFulfillments.status, ACTIVE_BOOKING),
          sql`${catalogSessionOccurrences.status} <> 'cancelled'`,
          gt(catalogSessionOccurrences.endsAt, from),
          lt(catalogSessionOccurrences.startsAt, until),
        ),
      ),
    database
      .select({
        registrationId: registrations.id,
        status: registrations.status,
        checkedInAt: registrations.checkedInAt,
        eligibilityDecision: registrations.eligibilityDecision,
        sessionId: sessions.id,
        title: sessions.title,
        startsAt: sessions.startsAt,
        endsAt: sessions.endsAt,
        coachPersonId: sessions.coachPersonId,
        kind: sessionKind,
        placeId: venues.id,
        placeName: venues.name,
        courtName: courts.name,
        orderStatus: orders.status,
        orderTotalMinor: orders.totalMinor,
        orderCurrency: orders.currency,
      })
      .from(registrations)
      .innerJoin(sessions, eq(registrations.sessionId, sessions.id))
      .leftJoin(programs, eq(sessions.programId, programs.id))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .leftJoin(courts, eq(sessions.courtId, courts.id))
      .leftJoin(orders, eq(registrations.orderId, orders.id))
      .where(
        and(
          eq(registrations.personId, personId),
          ownRegistration(),
          inArray(registrations.status, ["confirmed", "checked-in"]),
          sql`${sessionClub} = ${organizationId}`,
          liveSession,
          gt(sessions.endsAt, from),
          lt(sessions.startsAt, until),
        ),
      ),
    database
      .select({
        bookingId: courtBookings.id,
        participantId: courtBookingParticipants.id,
        participantStatus: courtBookingParticipants.status,
        shareAmountMinor: courtBookingParticipants.shareAmountMinor,
        paidAt: courtBookingParticipants.paidAt,
        paymentMode: courtBookings.paymentMode,
        totalAmountMinor: courtBookings.totalAmountMinor,
        fundedAmountMinor: courtBookings.fundedAmountMinor,
        currency: courtBookings.currency,
        startsAt: courtBookings.startsAt,
        endsAt: courtBookings.endsAt,
        placeId: venues.id,
        placeName: venues.name,
        courtName: courts.name,
      })
      .from(courtBookingParticipants)
      .innerJoin(
        courtBookings,
        eq(courtBookingParticipants.bookingId, courtBookings.id),
      )
      .innerJoin(courts, eq(courtBookings.courtId, courts.id))
      .innerJoin(venues, eq(courtBookings.venueId, venues.id))
      .where(
        and(
          eq(courtBookingParticipants.personId, personId),
          inArray(courtBookingParticipants.status, [
            "organizer",
            "accepted",
            "paid",
          ]),
          eq(courtBookings.organizationId, organizationId),
          eq(courtBookings.status, "confirmed"),
          gt(courtBookings.endsAt, from),
          lt(courtBookings.startsAt, until),
        ),
      ),
    database
      .select({
        pickupId: pickupSessions.id,
        participantId: pickupParticipants.id,
        title: pickupSessions.title,
        startsAt: pickupSessions.startsAt,
        endsAt: pickupSessions.endsAt,
        placeName: pickupSessions.venueLabel,
        courtBookingId: pickupSessions.courtBookingId,
      })
      .from(pickupParticipants)
      .innerJoin(
        pickupSessions,
        eq(pickupParticipants.pickupSessionId, pickupSessions.id),
      )
      .where(
        and(
          eq(pickupParticipants.personId, personId),
          inArray(pickupParticipants.status, ["confirmed", "checked-in"]),
          eq(pickupSessions.organizationId, organizationId),
          inArray(pickupSessions.status, ["active", "completed"]),
          gt(pickupSessions.endsAt, from),
          lt(pickupSessions.startsAt, until),
        ),
      ),
    database
      .select({
        id: catalogSessionOccurrences.id,
        startsAt: catalogSessionOccurrences.startsAt,
        endsAt: catalogSessionOccurrences.endsAt,
      })
      .from(catalogSessionOccurrences)
      .where(
        and(
          eq(catalogSessionOccurrences.organizationId, organizationId),
          eq(catalogSessionOccurrences.localDate, input.clock.localDate),
          eq(catalogSessionOccurrences.status, "scheduled"),
          arrayContains(catalogSessionOccurrences.coachPersonIds, [personId]),
        ),
      ),
    database
      .select({
        id: sessions.id,
        startsAt: sessions.startsAt,
        endsAt: sessions.endsAt,
      })
      .from(sessions)
      .leftJoin(programs, eq(sessions.programId, programs.id))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .where(
        and(
          eq(sessions.coachPersonId, personId),
          sql`${sessionClub} = ${organizationId}`,
          liveSession,
          // The club's local day, whatever the session's own zone says.
          gt(sessions.endsAt, new Date(at.getTime() - 24 * 3_600_000)),
          lt(sessions.startsAt, new Date(at.getTime() + 24 * 3_600_000)),
        ),
      ),
    database
      .select({
        sessionId: sessions.id,
        title: sessions.title,
        startsAt: sessions.startsAt,
        endsAt: sessions.endsAt,
        coachPersonId: sessions.coachPersonId,
        placeId: venues.id,
        placeName: venues.name,
        courtName: courts.name,
      })
      .from(sessions)
      .leftJoin(programs, eq(sessions.programId, programs.id))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .leftJoin(courts, eq(sessions.courtId, courts.id))
      .where(
        and(
          sql`${sessionClub} = ${organizationId}`,
          sql`${sessionKind} = 'open-play'`,
          inArray(sessions.status, ["published", "registration-open", "live"]),
          gt(sessions.endsAt, from),
          lt(sessions.startsAt, until),
          sql`NOT EXISTS (SELECT 1 FROM ${registrations} WHERE ${registrations.sessionId} = ${sessions.id} AND ${registrations.personId} = ${personId} AND ${registrations.status} NOT IN ('cancelled', 'refunded'))`,
        ),
      )
      .limit(6),
    database
      .select({
        targetKind: checkIns.targetKind,
        targetId: checkIns.targetId,
        checkedInAt: checkIns.checkedInAt,
      })
      .from(checkIns)
      .where(
        and(
          eq(checkIns.organizationId, organizationId),
          eq(checkIns.personId, personId),
          gt(checkIns.checkedInAt, new Date(at.getTime() - 36 * 3_600_000)),
        ),
      ),
    database
      .select({ arrivedAt: staffArrivals.arrivedAt })
      .from(staffArrivals)
      .where(
        and(
          eq(staffArrivals.organizationId, organizationId),
          eq(staffArrivals.personId, personId),
          eq(staffArrivals.localDate, input.clock.localDate),
        ),
      )
      .limit(1),
    database
      .select({
        documentId: waiverDocuments.id,
        title: waiverDocuments.title,
        scope: waiverAssignments.scope,
        catalogItemId: waiverAssignments.catalogItemId,
        versionId: waiverVersions.id,
        requiresParentForMinors: waiverVersions.requiresParentForMinors,
        playerAcknowledgementMinimumAge:
          waiverVersions.playerAcknowledgementMinimumAge,
      })
      .from(waiverAssignments)
      .innerJoin(
        waiverDocuments,
        eq(waiverAssignments.waiverDocumentId, waiverDocuments.id),
      )
      .leftJoin(
        waiverVersions,
        eq(waiverVersions.id, waiverDocuments.currentVersionId),
      )
      .where(
        and(
          eq(waiverAssignments.organizationId, organizationId),
          eq(waiverAssignments.required, true),
          eq(waiverDocuments.status, "active"),
        ),
      ),
    database
      .select({
        documentId: waiverExecutions.waiverDocumentId,
        versionId: waiverExecutions.waiverVersionId,
        signerRole: waiverExecutions.signerRole,
      })
      .from(waiverExecutions)
      .where(
        and(
          eq(waiverExecutions.organizationId, organizationId),
          eq(waiverExecutions.subjectPersonId, personId),
          gt(waiverExecutions.expiresAt, at),
        ),
      ),
  ]);

  const attended = new Set<string>();
  const activityIds = [
    ...courtRows.map((row) => row.bookingId),
    ...pickupRows.map((row) => row.pickupId),
  ];
  if (activityIds.length > 0) {
    const rows = await database
      .select({ activityId: activityAttendance.activityId })
      .from(activityAttendance)
      .where(
        and(
          eq(activityAttendance.organizationId, organizationId),
          eq(activityAttendance.personId, personId),
          eq(activityAttendance.status, "attended"),
          inArray(activityAttendance.activityId, activityIds),
        ),
      );
    for (const row of rows) attended.add(row.activityId);
  }

  // A waiver is signed only for its current version and by every signer
  // that version needs for this person (FINDINGS G7): a new version, or a
  // junior's half-finished signatures, still blocks.
  const [subject] = waiverRows.length
    ? await database
        .select({ isMinor: people.isMinor, ageBand: people.ageBand })
        .from(people)
        .where(eq(people.id, personId))
        .limit(1)
    : [];
  const signedBy = (documentId: string, versionId: string) =>
    new Set(
      signedRows
        .filter(
          (row) => row.documentId === documentId && row.versionId === versionId,
        )
        .map((row) => row.signerRole),
    );
  const unsigned = waiverRows.filter((row) => {
    // No current version recorded: any signature of the document counts.
    if (!row.versionId || row.requiresParentForMinors === null)
      return !signedRows.some((signed) => signed.documentId === row.documentId);
    const roles = signedBy(row.documentId, row.versionId);
    return !requiredWaiverSigners(
      {
        requiresParentForMinors: row.requiresParentForMinors,
        playerAcknowledgementMinimumAge: row.playerAcknowledgementMinimumAge,
      },
      subject ?? { isMinor: false, ageBand: "unknown" },
    ).every((role) => roles.has(role));
  });
  const ledger = new Map(
    ledgerRows.map((row) => [
      `${row.targetKind}:${row.targetId}`,
      row.checkedInAt,
    ]),
  );
  const { viewer } = input;

  const waiverBlocker = (
    applies: (row: (typeof unsigned)[number]) => boolean,
  ): CheckInBlocker | undefined => {
    const missing = unsigned.find(applies);
    return missing
      ? {
          code: "waiver-unsigned",
          message: "Waiver not signed.",
          action: {
            kind: "sign-waiver",
            documentTitle: missing.title,
            url: canonicalPublicWebUrl(
              `/waivers/complete?organizationId=${organizationId}&waiverDocumentId=${missing.documentId}&subjectPersonId=${personId}`,
            ),
          },
        }
      : undefined;
  };

  const paymentBlocker = (
    owed: CheckInCandidate["owed"],
    schedule?: {
      readonly source:
        "court-booking" | "pickup" | "calendar-session" | "catalog-occurrence";
      readonly id: string;
      readonly startsAt: Date;
    },
  ): CheckInBlocker | undefined => {
    if (!owed) return undefined;
    if (!viewer.paidState) {
      return {
        code: "desk-hold",
        message: "The front desk needs to see this person first.",
      };
    }
    return {
      code: "payment-owed",
      message: "Payment owed.",
      ...(viewer.takesPayment && schedule
        ? {
            action: {
              kind: "take-payment" as const,
              scheduleSource: schedule.source,
              scheduleItemId: schedule.id,
              localDate: localDateOf(
                schedule.startsAt.getTime(),
                input.clock.timezone,
              ),
            },
          }
        : {}),
    };
  };

  const build = (base: {
    readonly target: CheckInMatch["target"];
    readonly label: CheckInMatch["label"];
    readonly title: string;
    readonly startsAt: Date;
    readonly endsAt: Date;
    readonly placeId?: string | null;
    readonly placeName?: string | null;
    readonly courtName?: string | null;
    readonly booked: boolean;
    readonly checkedInAt?: Date | null;
    readonly blockers: readonly (CheckInBlocker | undefined)[];
    readonly owed?: CheckInCandidate["owed"];
    readonly participationId?: string;
    readonly coachPersonIds?: readonly string[];
  }): CheckInCandidate => {
    const blockers = base.checkedInAt
      ? []
      : orderBlockers([
          ...base.blockers.filter((blocker) => blocker !== undefined),
          ...[
            windowBlocker(
              checkInWindowState({
                startsAt: base.startsAt,
                endsAt: base.endsAt,
                at,
                settings,
              }),
            ),
          ].filter((blocker) => blocker !== undefined),
        ]);
    return {
      match: {
        target: base.target,
        label: base.label,
        title: base.title,
        startsAt: base.startsAt.toISOString(),
        endsAt: base.endsAt.toISOString(),
        ...(base.placeId ? { placeId: base.placeId } : {}),
        ...(base.placeName ? { placeName: base.placeName } : {}),
        ...(base.courtName ? { courtName: base.courtName } : {}),
        role: "player",
        booked: base.booked,
        state: base.checkedInAt
          ? "checked-in"
          : blockers.length > 0
            ? "blocked"
            : "ready",
        ...(base.checkedInAt
          ? { checkedInAt: base.checkedInAt.toISOString() }
          : {}),
        blockers,
        ...(base.owed && !base.checkedInAt && viewer.paidState
          ? {
              payment:
                viewer.amounts && base.owed.amountMinor
                  ? {
                      amountMinor: base.owed.amountMinor,
                      currency: base.owed.currency,
                    }
                  : {},
            }
          : {}),
      },
      participationId: base.participationId,
      opensAt: checkInOpensAt(base.startsAt, settings),
      coachPersonIds: base.coachPersonIds ?? [],
      owed: base.checkedInAt ? undefined : base.owed,
    };
  };

  const orderOwed = (row: {
    readonly orderStatus: string | null;
    readonly orderTotalMinor: number | null;
    readonly orderCurrency: string | null;
  }): CheckInCandidate["owed"] =>
    row.orderStatus &&
    UNPAID_ORDER.has(row.orderStatus) &&
    (row.orderTotalMinor ?? 0) > 0
      ? {
          amountMinor: row.orderTotalMinor!,
          currency: row.orderCurrency ?? "USD",
        }
      : undefined;

  const lapsed: CheckInBlocker = {
    code: "membership-lapsed",
    message: "Membership has lapsed.",
    ...(viewer.staffActions
      ? { action: { kind: "renew-membership" as const } }
      : {}),
  };
  const candidates: CheckInCandidate[] = [];

  for (const row of catalogRows) {
    const owed = orderOwed(row);
    candidates.push(
      build({
        target: { kind: "catalog-session", id: row.occurrenceId },
        label: catalogLabel(row.subtype),
        title: row.title,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        booked: true,
        checkedInAt: row.attendance === "attended" ? row.markedAt : undefined,
        owed,
        participationId: row.bookingId,
        coachPersonIds: row.coachPersonIds,
        blockers: [
          row.membershipRequired &&
          input.membership.state !== "active" &&
          input.membership.state !== "staff"
            ? lapsed
            : undefined,
          paymentBlocker(owed, {
            source: "catalog-occurrence",
            id: row.occurrenceId,
            startsAt: row.startsAt,
          }),
          waiverBlocker(
            (waiver) =>
              waiver.scope === "all-members" ||
              (waiver.scope === "catalog-item" &&
                waiver.catalogItemId === row.itemId),
          ),
        ],
      }),
    );
  }

  for (const row of registrationRows) {
    const treatment = operatorEventPaymentTreatment(row.eligibilityDecision);
    const paid =
      row.orderStatus !== null && !UNPAID_ORDER.has(row.orderStatus ?? "");
    const owed: CheckInCandidate["owed"] =
      treatment === "complimentary" || paid
        ? undefined
        : (orderOwed(row) ??
          (treatment === "to-be-paid"
            ? { currency: row.orderCurrency ?? "USD" }
            : undefined));
    candidates.push(
      build({
        target: { kind: "session", id: row.sessionId },
        label: sessionLabel(row.kind),
        title: row.title,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        placeId: row.placeId,
        placeName: row.placeName,
        courtName: row.courtName,
        booked: true,
        checkedInAt:
          row.status === "checked-in" ? (row.checkedInAt ?? at) : undefined,
        owed,
        participationId: row.registrationId,
        coachPersonIds: row.coachPersonId ? [row.coachPersonId] : [],
        blockers: [
          paymentBlocker(owed, {
            source: "calendar-session",
            id: row.sessionId,
            startsAt: row.startsAt,
          }),
          waiverBlocker((waiver) => waiver.scope === "all-members"),
        ],
      }),
    );
  }

  const linkedBookings = new Set(
    pickupRows.flatMap((row) =>
      row.courtBookingId ? [row.courtBookingId] : [],
    ),
  );
  for (const row of courtRows) {
    if (linkedBookings.has(row.bookingId)) continue;
    const dueMinor =
      row.paymentMode === "split"
        ? row.participantStatus !== "paid" && !row.paidAt
          ? row.shareAmountMinor
          : 0
        : row.participantStatus === "organizer"
          ? row.totalAmountMinor - row.fundedAmountMinor
          : 0;
    const owed =
      dueMinor > 0
        ? { amountMinor: dueMinor, currency: row.currency }
        : undefined;
    candidates.push(
      build({
        target: { kind: "court-booking", id: row.bookingId },
        label: "court-booking",
        title: `Court booking · ${row.courtName}`,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        placeId: row.placeId,
        placeName: row.placeName,
        courtName: row.courtName,
        booked: true,
        checkedInAt: attended.has(row.bookingId)
          ? (ledger.get(`court-booking:${row.bookingId}`) ?? at)
          : undefined,
        owed,
        participationId: row.participantId,
        blockers: [
          paymentBlocker(owed, {
            source: "court-booking",
            id: row.bookingId,
            startsAt: row.startsAt,
          }),
          waiverBlocker(
            (waiver) =>
              waiver.scope === "all-members" || waiver.scope === "booking",
          ),
        ],
      }),
    );
  }

  for (const row of pickupRows) {
    candidates.push(
      build({
        target: { kind: "match", id: row.pickupId },
        label: "match",
        title: row.title,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        placeName: row.placeName,
        booked: true,
        checkedInAt: attended.has(row.pickupId)
          ? (ledger.get(`match:${row.pickupId}`) ?? at)
          : undefined,
        participationId: row.participantId,
        blockers: [
          waiverBlocker(
            (waiver) =>
              waiver.scope === "all-members" || waiver.scope === "booking",
          ),
        ],
      }),
    );
  }

  // Open play is offered to people who hold (or held) a membership here.
  // Anyone else is simply "not booked on anything": the desk books them.
  const holdsMembership =
    input.membership.state === "active" || input.membership.state === "lapsed";
  for (const row of holdsMembership ? openPlayRows : []) {
    const entered = ledger.get(`member-entry:${row.sessionId}`);
    candidates.push(
      build({
        target: { kind: "member-entry", id: row.sessionId },
        label: "open-play",
        title: row.title,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        placeId: row.placeId,
        placeName: row.placeName,
        courtName: row.courtName,
        booked: false,
        checkedInAt: entered,
        coachPersonIds: row.coachPersonId ? [row.coachPersonId] : [],
        blockers: [
          input.membership.state === "active" ? undefined : lapsed,
          waiverBlocker((waiver) => waiver.scope === "all-members"),
        ],
      }),
    );
  }

  const coaching = [
    ...coachedOccurrences.map((row) => ({
      kind: "catalog-session" as const,
      ...row,
    })),
    ...coachedSessions
      .filter(
        (row) =>
          localDateOf(row.startsAt.getTime(), input.clock.timezone) ===
          input.clock.localDate,
      )
      .map((row) => ({ kind: "session" as const, ...row })),
  ].sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime());
  const arrivedAt = arrivalRows[0]?.arrivedAt;
  const lastEnd = Math.max(...coaching.map((row) => row.endsAt.getTime()));
  if (coaching.length > 0 && (arrivedAt || lastEnd >= from.getTime())) {
    const next =
      coaching.find((row) => row.endsAt.getTime() >= at.getTime()) ??
      coaching.at(-1)!;
    candidates.push({
      match: {
        target: { kind: "staff-arrival", id: organizationId },
        label: "coaching",
        title:
          coaching.length === 1
            ? "Coaching 1 session today"
            : `Coaching ${coaching.length} sessions today`,
        startsAt: next.startsAt.toISOString(),
        endsAt: next.endsAt.toISOString(),
        role: "coach",
        booked: true,
        state: arrivedAt ? "checked-in" : "ready",
        ...(arrivedAt ? { checkedInAt: arrivedAt.toISOString() } : {}),
        blockers: [],
        sessionCount: coaching.length,
      },
      opensAt: new Date(0),
      coachPersonIds: [personId],
      coaching: coaching.map((row) => ({
        kind: row.kind,
        id: row.id,
        startsAt: row.startsAt.toISOString(),
      })),
    });
  }
  return candidates;
}
