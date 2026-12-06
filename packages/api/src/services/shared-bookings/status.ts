/**
 * Shared bookings: the one read every surface shows (player app and web,
 * Pro, HQ, a notification, Ask Duna). Who has paid, each share, the
 * deadline, what happens then, and the one next action for the viewer.
 *
 * Money visibility (docs/product/money-visibility.md): a player sees the
 * shares of a booking they are part of. Club staff see amounts only with
 * `payments:read` / `payments:write`; `payments:collect` sees who has paid
 * without amounts; everyone else (coaches, scorers) sees participation only.
 * The decision is made here, on the server.
 */
import {
  courtBookingParticipants,
  courtBookings,
  courts,
  getDatabase,
  people,
  pickupParticipants,
  pickupSessions,
  sharedBookingSettlements,
  sharedBookingTerms,
  venues,
} from "@duna/db";
import {
  formatMoneyMinor,
  formatVenueDateTime,
  juniorDisplayName,
} from "@duna/core";
import { and, asc, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import type { MoneyVisibility } from "../../money-visibility";
import { SharedBookingError } from "./errors";
import { listJoinRequests } from "./join-requests";
import { openMatchCourtView } from "./open-match";
import { reconcileSettlement, settlementMoneyLine } from "./settlement";

export type ShareState = "paid" | "unpaid" | "paying" | "removed" | "covered";

async function loadFacts(bookingId: string) {
  const database = getDatabase();
  const [booking] = await database
    .select({
      id: courtBookings.id,
      organizationId: courtBookings.organizationId,
      ownerPersonId: courtBookings.personId,
      status: courtBookings.status,
      paymentMode: courtBookings.paymentMode,
      startsAt: courtBookings.startsAt,
      endsAt: courtBookings.endsAt,
      totalMinor: courtBookings.totalAmountMinor,
      currency: courtBookings.currency,
      venueName: venues.name,
      timeZone: venues.timezone,
      courtName: courts.name,
    })
    .from(courtBookings)
    .innerJoin(venues, eq(venues.id, courtBookings.venueId))
    .innerJoin(courts, eq(courts.id, courtBookings.courtId))
    .where(eq(courtBookings.id, bookingId));
  if (!booking) return undefined;
  const [terms, settlement, participants, match] = await Promise.all([
    database.query.sharedBookingTerms.findFirst({
      where: eq(sharedBookingTerms.bookingId, bookingId),
    }),
    database.query.sharedBookingSettlements.findFirst({
      where: eq(sharedBookingSettlements.bookingId, bookingId),
    }),
    database
      .select({
        id: courtBookingParticipants.id,
        personId: courtBookingParticipants.personId,
        invitedName: courtBookingParticipants.invitedName,
        inviteToken: courtBookingParticipants.inviteToken,
        role: courtBookingParticipants.role,
        status: courtBookingParticipants.status,
        shareMinor: courtBookingParticipants.shareAmountMinor,
        paidAt: courtBookingParticipants.paidAt,
        displayName: people.displayName,
        isMinor: people.isMinor,
      })
      .from(courtBookingParticipants)
      .leftJoin(people, eq(people.id, courtBookingParticipants.personId))
      .where(eq(courtBookingParticipants.bookingId, bookingId))
      .orderBy(asc(courtBookingParticipants.createdAt)),
    database.query.pickupSessions.findFirst({
      where: eq(pickupSessions.courtBookingId, bookingId),
    }),
  ]);
  return { booking, terms, settlement, participants, match };
}

type Facts = NonNullable<Awaited<ReturnType<typeof loadFacts>>>;

function shareState(
  facts: Facts,
  participant: Facts["participants"][number],
): ShareState {
  if (participant.status === "paid") return "paid";
  if (participant.status === "declined") return "removed";
  const covered = facts.settlement?.covered.some(
    (share) => share.participantId === participant.id,
  );
  if (covered && facts.settlement?.status === "charged") return "covered";
  if (participant.status === "payment-pending") return "paying";
  return "unpaid";
}

function build(input: {
  readonly facts: Facts;
  readonly viewerPersonId?: string;
  readonly money: MoneyVisibility;
  readonly now: Date;
}) {
  const { facts, money, now } = input;
  const { booking, terms, settlement } = facts;
  const viewer = facts.participants.find(
    (row) => row.personId && row.personId === input.viewerPersonId,
  );
  const viewerIsOwner = booking.ownerPersonId === input.viewerPersonId;
  const shares = facts.participants.map((row) => {
    const state = shareState(facts, row);
    const name = row.displayName ?? row.invitedName ?? "Invited player";
    return {
      participantId: row.id,
      displayName: row.isMinor ? juniorDisplayName(name) : name,
      owner: row.role === "organizer",
      isViewer: Boolean(viewer && viewer.id === row.id),
      state: money.paidState ? state : undefined,
      shareMinor: money.amounts ? row.shareMinor : undefined,
      paidAt: money.paidState ? row.paidAt?.toISOString() : undefined,
    };
  });
  const open = facts.participants.filter((row) =>
    ["unpaid", "paying"].includes(shareState(facts, row)),
  );
  const unpaidMinor = open
    .filter((row) => row.role !== "organizer")
    .reduce((total, row) => total + row.shareMinor, 0);
  const paidMinor = facts.participants
    .filter((row) => row.status === "paid")
    .reduce((total, row) => total + row.shareMinor, 0);
  const deadline = terms?.shareDeadlineAt;
  const afterDeadline = Boolean(deadline && deadline <= now);
  const deadlineWords = deadline
    ? formatVenueDateTime(deadline, booking.timeZone)
    : undefined;
  const cash = (amountMinor: number) =>
    formatMoneyMinor(amountMinor, booking.currency);
  const unpaidCount = open.filter((row) => row.role !== "organizer").length;
  let whatHappensNext: string;
  if (!terms) {
    whatHappensNext =
      booking.paymentMode === "split"
        ? "This booking was made before shared payment changed: it is confirmed once every share is paid, and paid shares are refunded if it is not."
        : "Paid in full by the owner.";
  } else if (booking.status !== "confirmed") {
    whatHappensNext =
      booking.status === "held"
        ? "Waiting for the owner's own payment. The court is confirmed as soon as it lands."
        : "This booking is no longer active.";
  } else if (settlement) {
    whatHappensNext = money.amounts
      ? settlementMoneyLine(settlement)
      : settlement.status === "nothing-due" || settlement.status === "cleared"
        ? "Every share was paid."
        : "The time to pay shares has passed.";
  } else if (unpaidCount === 0) {
    whatHappensNext = "Every share is paid. Nothing more will be charged.";
  } else if (viewerIsOwner) {
    whatHappensNext = `${unpaidCount} ${unpaidCount === 1 ? "share is" : "shares are"} unpaid. At ${deadlineWords} you are charged ${cash(unpaidMinor)} for ${unpaidCount === 1 ? "it" : "them"}, unless ${unpaidCount === 1 ? "it is" : "they are"} paid first.`;
  } else if (
    viewer &&
    ["unpaid", "paying"].includes(shareState(facts, viewer))
  ) {
    whatHappensNext = `Pay your ${cash(viewer.shareMinor)} by ${deadlineWords}. After that the owner is charged your share.`;
  } else {
    whatHappensNext = `Shares can be paid until ${deadlineWords}. After that the owner is charged any that are unpaid.`;
  }
  const viewerState = viewer ? shareState(facts, viewer) : undefined;
  const payable =
    Boolean(terms) &&
    booking.status === "confirmed" &&
    Boolean(terms && now <= terms.latePayUntil);
  const owes =
    viewerIsOwner &&
    settlement &&
    ["action-required", "owed"].includes(settlement.status);
  const nextAction = owes
    ? {
        kind: "pay-balance" as const,
        label: `Pay ${cash(settlement.amountMinor)} now`,
        amountMinor: settlement.amountMinor,
      }
    : viewer &&
        !viewerIsOwner &&
        payable &&
        viewerState &&
        ["unpaid", "paying", "covered"].includes(viewerState) &&
        viewer.shareMinor > 0
      ? {
          kind: "pay-share" as const,
          label: `Pay my share · ${cash(viewer.shareMinor)}`,
          amountMinor: viewer.shareMinor,
          inviteToken: viewer.inviteToken,
        }
      : viewerIsOwner &&
          terms &&
          !afterDeadline &&
          booking.status === "confirmed" &&
          unpaidCount > 0 &&
          !terms.nudgedAt
        ? {
            kind: "nudge" as const,
            label: `Nudge ${unpaidCount} unpaid ${unpaidCount === 1 ? "player" : "players"}`,
          }
        : viewerIsOwner &&
            booking.status === "confirmed" &&
            booking.startsAt > now
          ? { kind: "invite" as const, label: "Invite players" }
          : { kind: "none" as const, label: "" };
  return {
    bookingId: booking.id,
    venueName: booking.venueName,
    courtName: booking.courtName,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    timeZone: booking.timeZone,
    bookingStatus: booking.status,
    rule: terms
      ? ("owner-guarantee" as const)
      : booking.paymentMode === "split"
        ? ("legacy-split" as const)
        : ("full" as const),
    viewerRole: viewerIsOwner
      ? ("owner" as const)
      : viewer
        ? ("player" as const)
        : ("staff" as const),
    currency: booking.currency,
    shares,
    paidCount: money.paidState
      ? facts.participants.filter((row) => row.status === "paid").length
      : undefined,
    unpaidCount: money.paidState ? unpaidCount : undefined,
    totalMinor: money.amounts ? booking.totalMinor : undefined,
    paidMinor: money.amounts ? paidMinor : undefined,
    unpaidMinor: money.amounts ? unpaidMinor : undefined,
    shareDeadlineAt: deadline?.toISOString(),
    latePayUntil: terms?.latePayUntil.toISOString(),
    afterDeadline,
    ownerGuarantee:
      terms && (viewerIsOwner || money.amounts)
        ? {
            consentText: terms.consentText,
            capMinor: terms.capMinor,
            acceptedAt: terms.acceptedAt.toISOString(),
          }
        : undefined,
    settlement:
      settlement && money.paidState
        ? {
            status: settlement.status as
              | "charging"
              | "charged"
              | "nothing-due"
              | "action-required"
              | "owed"
              | "cleared"
              | "waived",
            amountMinor: money.amounts ? settlement.amountMinor : undefined,
            chargedMinor: money.amounts ? settlement.chargedMinor : undefined,
            graceEndsAt: settlement.graceEndsAt?.toISOString(),
            waiveReason: money.amounts
              ? (settlement.waiveReason ?? undefined)
              : undefined,
          }
        : undefined,
    whatHappensNext,
    nextAction,
    canNudge: nextAction.kind === "nudge",
    openedToPublic: Boolean(terms?.openedToPublicAt),
    match: facts.match
      ? {
          pickupSessionId: facts.match.id,
          slug: `pickup-${facts.match.id}`,
          title: facts.match.title,
          visibility: facts.match.visibility,
        }
      : undefined,
  };
}

export type SharedBookingStatus = ReturnType<typeof build>;

const FULL: MoneyVisibility = { amounts: true, paidState: true };

/** A player's own view: the owner or anyone on the booking. */
export async function loadMySharedBooking(input: {
  readonly personId: string;
  readonly bookingId: string;
  readonly now: Date;
}): Promise<SharedBookingStatus> {
  const facts = await loadFacts(input.bookingId);
  const onBooking =
    facts &&
    (facts.booking.ownerPersonId === input.personId ||
      facts.participants.some((row) => row.personId === input.personId));
  if (!facts || !onBooking) {
    throw new SharedBookingError("NOT_FOUND", "Booking was not found.");
  }
  if (
    facts.settlement &&
    !["charged", "nothing-due", "waived", "cleared"].includes(
      facts.settlement.status,
    )
  ) {
    // Bring a settlement up to date before showing it (idempotent).
    await reconcileSettlement({ bookingId: input.bookingId, now: input.now });
    const fresh = await loadFacts(input.bookingId);
    if (fresh) {
      return build({
        facts: fresh,
        viewerPersonId: input.personId,
        money: FULL,
        now: input.now,
      });
    }
  }
  return build({
    facts,
    viewerPersonId: input.personId,
    money: FULL,
    now: input.now,
  });
}

/** The shared bookings a person is on that still need something, soonest first. */
export async function listMySharedBookings(input: {
  readonly personId: string;
  readonly now: Date;
}): Promise<readonly SharedBookingStatus[]> {
  const database = getDatabase();
  const since = new Date(input.now.getTime() - 10 * 24 * 3_600_000);
  const mine = await database
    .select({ bookingId: courtBookingParticipants.bookingId })
    .from(courtBookingParticipants)
    .innerJoin(
      sharedBookingTerms,
      eq(sharedBookingTerms.bookingId, courtBookingParticipants.bookingId),
    )
    .innerJoin(
      courtBookings,
      eq(courtBookings.id, courtBookingParticipants.bookingId),
    )
    .where(
      and(
        eq(courtBookingParticipants.personId, input.personId),
        inArray(courtBookings.status, ["held", "confirmed"]),
        gte(courtBookings.endsAt, since),
      ),
    )
    .orderBy(asc(courtBookings.startsAt))
    .limit(20);
  const views: SharedBookingStatus[] = [];
  for (const { bookingId } of mine) {
    const facts = await loadFacts(bookingId);
    if (!facts) continue;
    const view = build({
      facts,
      viewerPersonId: input.personId,
      money: FULL,
      now: input.now,
    });
    const settled =
      view.settlement &&
      ["charged", "nothing-due", "waived", "cleared"].includes(
        view.settlement.status,
      );
    // Past bookings stay listed only while they still ask something.
    if (
      new Date(view.endsAt) > input.now ||
      !settled ||
      view.nextAction.kind !== "none"
    ) {
      views.push(view);
    }
  }
  return views;
}

/** Club staff: one booking, with money only for those who may see it. */
export async function loadOperatorSharedBooking(input: {
  readonly organizationId: string;
  readonly bookingId: string;
  readonly money: MoneyVisibility;
  readonly now: Date;
}): Promise<SharedBookingStatus> {
  const facts = await loadFacts(input.bookingId);
  if (!facts || facts.booking.organizationId !== input.organizationId) {
    throw new SharedBookingError("NOT_FOUND", "Booking was not found.");
  }
  return build({ facts, money: input.money, now: input.now });
}

/**
 * Club staff: shared bookings in a window (the schedule's day, or "tonight"
 * for Ask Duna's "who still owes?"), each with its split state.
 */
export async function listOperatorSharedBookings(input: {
  readonly organizationId: string;
  readonly from: Date;
  readonly to: Date;
  readonly money: MoneyVisibility;
  readonly now: Date;
}): Promise<readonly SharedBookingStatus[]> {
  const rows = await getDatabase()
    .select({ bookingId: sharedBookingTerms.bookingId })
    .from(sharedBookingTerms)
    .innerJoin(
      courtBookings,
      eq(courtBookings.id, sharedBookingTerms.bookingId),
    )
    .where(
      and(
        eq(sharedBookingTerms.organizationId, input.organizationId),
        inArray(courtBookings.status, ["held", "confirmed"]),
        gte(courtBookings.startsAt, input.from),
        lt(courtBookings.startsAt, input.to),
      ),
    )
    .orderBy(asc(courtBookings.startsAt))
    .limit(100);
  const views: SharedBookingStatus[] = [];
  for (const { bookingId } of rows) {
    const facts = await loadFacts(bookingId);
    if (facts) views.push(build({ facts, money: input.money, now: input.now }));
  }
  return views;
}

/** The club's balance-owed list. Callers require `payments:read`. */
export async function listBalancesOwed(input: {
  readonly organizationId: string;
  readonly includeResolved?: boolean;
}) {
  const database = getDatabase();
  const rows = await database
    .select({
      bookingId: sharedBookingSettlements.bookingId,
      status: sharedBookingSettlements.status,
      amountMinor: sharedBookingSettlements.amountMinor,
      currency: sharedBookingSettlements.currency,
      graceEndsAt: sharedBookingSettlements.graceEndsAt,
      owedAt: sharedBookingSettlements.owedAt,
      waiveReason: sharedBookingSettlements.waiveReason,
      resolvedAt: sharedBookingSettlements.resolvedAt,
      covered: sharedBookingSettlements.covered,
      ownerPersonId: sharedBookingSettlements.ownerPersonId,
      ownerName: people.displayName,
      startsAt: courtBookings.startsAt,
      venueName: venues.name,
      timeZone: venues.timezone,
      courtName: courts.name,
    })
    .from(sharedBookingSettlements)
    .innerJoin(people, eq(people.id, sharedBookingSettlements.ownerPersonId))
    .innerJoin(
      courtBookings,
      eq(courtBookings.id, sharedBookingSettlements.bookingId),
    )
    .innerJoin(venues, eq(venues.id, courtBookings.venueId))
    .innerJoin(courts, eq(courts.id, courtBookings.courtId))
    .where(
      and(
        eq(sharedBookingSettlements.organizationId, input.organizationId),
        input.includeResolved
          ? or(
              inArray(sharedBookingSettlements.status, [
                "owed",
                "action-required",
                "waived",
              ]),
            )
          : inArray(sharedBookingSettlements.status, [
              "owed",
              "action-required",
            ]),
      ),
    )
    .orderBy(desc(sharedBookingSettlements.createdAt))
    .limit(200);
  return rows.map((row) => ({
    bookingId: row.bookingId,
    status: row.status as "owed" | "action-required" | "waived",
    amountMinor: row.amountMinor,
    currency: row.currency,
    ownerPersonId: row.ownerPersonId,
    ownerName: row.ownerName,
    unpaidShares: row.covered.length,
    bookingStartsAt: row.startsAt.toISOString(),
    venueName: row.venueName,
    courtName: row.courtName,
    timeZone: row.timeZone,
    graceEndsAt: row.graceEndsAt?.toISOString(),
    owedAt: row.owedAt?.toISOString(),
    waiveReason: row.waiveReason ?? undefined,
    resolvedAt: row.resolvedAt?.toISOString(),
  }));
}

/** A match screen's extra state: the court rule and join requests. */
export async function loadMatchStatus(input: {
  readonly personId: string;
  readonly pickupSessionId: string;
  readonly now: Date;
}) {
  const [court, joinRequests] = await Promise.all([
    openMatchCourtView({
      pickupSessionId: input.pickupSessionId,
      now: input.now,
    }),
    listJoinRequests({
      personId: input.personId,
      pickupSessionId: input.pickupSessionId,
      now: input.now,
    }),
  ]);
  const toDecide = joinRequests.find((request) => request.mayDecide);
  const own = joinRequests.find((request) => request.viewerIsRequester);
  const database = getDatabase();
  const [pickup] = await database
    .select({
      costMinor: pickupSessions.costMinor,
      currency: pickupSessions.currency,
    })
    .from(pickupSessions)
    .where(eq(pickupSessions.id, input.pickupSessionId));
  const [place] = await database
    .select({ status: pickupParticipants.status })
    .from(pickupParticipants)
    .where(
      and(
        eq(pickupParticipants.pickupSessionId, input.pickupSessionId),
        eq(pickupParticipants.personId, input.personId),
        inArray(pickupParticipants.status, ["confirmed", "checked-in"]),
      ),
    );
  return {
    pickupSessionId: input.pickupSessionId,
    /** Whether the viewer holds a confirmed place, and what a place costs. */
    viewerHasPlace: Boolean(place),
    placePriceMinor: pickup?.costMinor,
    currency: pickup?.currency,
    court,
    joinRequests,
    nextAction: toDecide
      ? {
          kind: "decide-request" as const,
          label: `Answer ${toDecide.requester.displayName}'s request`,
          joinRequestId: toDecide.id,
        }
      : own?.status === "approved"
        ? { kind: "confirm-place" as const, label: "Confirm your place" }
        : court &&
            court.state !== "locked" &&
            court.state !== "cancelled" &&
            court.playersNeeded > 0
          ? {
              kind: "invite" as const,
              label: `Invite ${court.playersNeeded} more`,
            }
          : { kind: "none" as const, label: "" },
  };
}
