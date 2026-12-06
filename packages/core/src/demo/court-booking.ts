/**
 * Demo fixtures: booking a court at the demo club, paying for it in full or
 * sharing the cost, and an invited player's own pay screen. Served when no
 * database is configured (CI, Playwright, layout work), so the whole court
 * checkout can be walked with no payment provider: nothing here charges
 * anyone, and every result says so in its charge line.
 *
 * Bookings made here live in this process's memory only.
 */
import { demoOrganization, demoPlayer } from "../demo";
import { formatMoneyMinor } from "../shared-bookings";
import {
  demoAddSharedBooking,
  demoMySharedBooking,
  demoShareParticipantId,
  demoSharedIds,
  demoSharedPaymentOffer,
} from "./shared-bookings";

const TZ = "America/Los_Angeles";
const CURRENCY = "USD" as const;
const HOUR_RATE_MINOR = 4800;
const RATE_UNIT_MINUTES = 60;
const FIRST_START_HOUR = 8;
const LAST_END_MINUTE = 21 * 60 + 30;
const NOTICE_MINUTES = 30;
/** The line every demo charge carries, so no surface mistakes it for money. */
export const DEMO_CHARGE_LABEL = "Demo: no real charge";

const id = (suffix: string) =>
  `5c000000-0000-4000-8000-${suffix.padStart(12, "0")}`;

export const demoCourtIds = {
  /** The demo club's bookable venue: `/app/venues/<venue>`. */
  venue: id("1"),
  courts: [id("11"), id("12"), id("13")],
  ratePlan: id("21"),
} as const;

const policy = {
  title: "Beach Elite cancellation policy",
  markdown:
    "Cancel at least 24 hours before the start for a full refund. Inside 24 hours the court is still yours and the booking is not refunded.",
  refundBeforeHours: 24,
  requireFullScroll: false,
};

const courts = demoCourtIds.courts.map((courtId, index) => ({
  id: courtId,
  name: `Court ${index + 1}`,
  surface: "Sand",
  lit: true,
  capacity: 4,
  bookingPolicy: "public",
  minimumDurationMinutes: 60,
  maximumDurationMinutes: 90,
  // The first is the default length.
  durationOptionsMinutes: [90, 60],
  bookingIncrementMinutes: 60,
  minimumNoticeMinutes: NOTICE_MINUTES,
  maximumAdvanceDays: 14,
  cancellationPolicy: policy,
  pricing: {
    name: "Court hire",
    currency: CURRENCY,
    baseAmountMinor: HOUR_RATE_MINOR,
    rateUnitMinutes: RATE_UNIT_MINUTES,
  },
}));

interface DemoParticipant {
  readonly id: string;
  readonly displayName: string;
  readonly role: string;
  readonly status: "invited" | "paid";
  readonly shareAmountMinor: number;
  readonly inviteToken: string;
}

interface DemoCourtBooking {
  readonly bookingId: string;
  readonly courtName: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly paymentMode: "full" | "split";
  readonly totalMinor: number;
  readonly payNowMinor: number;
  readonly participants: readonly DemoParticipant[];
}

const state = {
  bookings: new Map<string, DemoCourtBooking>(),
  /** A repeated request (same idempotency key) gets the same booking. */
  byKey: new Map<string, string>(),
  byToken: new Map<string, { bookingId: string; participantId: string }>(),
};

/** Tests reset the walk-through state. */
export function resetDemoCourtBooking(): void {
  state.bookings.clear();
  state.byKey.clear();
  state.byToken.clear();
}

function zoneOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const part = (type: string) =>
    Number(parts.find((candidate) => candidate.type === type)?.value ?? 0);
  const wall = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
  );
  return Math.round((wall - at.getTime()) / 60_000);
}

/** The instant of a wall time (`YYYY-MM-DDTHH:mm`) at the demo venue. */
function venueInstant(local: string): Date {
  const guess = new Date(`${local}:00.000Z`);
  const first = new Date(guess.getTime() - zoneOffsetMinutes(guess) * 60_000);
  return new Date(guess.getTime() - zoneOffsetMinutes(first) * 60_000);
}

const two = (value: number) => String(value).padStart(2, "0");
const wallTime = (date: string, minute: number) =>
  `${date}T${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
const priceMinor = (durationMinutes: number) =>
  Math.round((HOUR_RATE_MINOR * durationMinutes) / RATE_UNIT_MINUTES);

export function demoCourtBookingInventory(venueId: string) {
  if (venueId !== demoCourtIds.venue) return undefined;
  return {
    venue: {
      id: demoCourtIds.venue,
      name: "Beach Elite",
      description:
        "Three lit sand courts a block from the pier, open every day.",
      city: "Hermosa Beach",
      region: "CA",
      timezone: TZ,
      organizationName: demoOrganization.name,
      organizationId: demoOrganization.id,
      organizationSlug: demoOrganization.slug,
      paymentsReady: true,
      capacity: 12,
      amenities: ["Lights", "Showers", "Parking"],
      latitude: 33.8622,
      longitude: -118.4009,
      address: "1 Pier Avenue, Hermosa Beach, CA",
    },
    courts,
  };
}

/**
 * The free starts on a day: hourly from 8:00 AM, one court in a few already
 * taken (the same ones each time), nothing inside the notice period.
 */
export function demoCourtAvailability(
  input: {
    readonly venueId: string;
    readonly date: string;
    readonly durationMinutes: number;
  },
  now: Date,
) {
  if (input.venueId !== demoCourtIds.venue) return undefined;
  const day = Number(input.date.slice(8, 10));
  const earliest = now.getTime() + NOTICE_MINUTES * 60_000;
  const slots = courts.flatMap((court, courtIndex) => {
    const rows = [];
    for (
      let minute = FIRST_START_HOUR * 60;
      minute + input.durationMinutes <= LAST_END_MINUTE;
      minute += 60
    ) {
      if ((day + courtIndex * 2 + minute / 60) % 5 === 0) continue;
      const localStartsAt = wallTime(input.date, minute);
      const startsAt = venueInstant(localStartsAt);
      if (startsAt.getTime() < earliest) continue;
      rows.push({
        courtId: court.id,
        courtName: court.name,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(
          startsAt.getTime() + input.durationMinutes * 60_000,
        ).toISOString(),
        localStartsAt,
        localEndsAt: wallTime(input.date, minute + input.durationMinutes),
        durationMinutes: input.durationMinutes,
        price: {
          amountMinor: priceMinor(input.durationMinutes),
          currency: CURRENCY,
        },
        daylightStatus: "daylight" as const,
      });
    }
    return rows;
  });
  return {
    venueId: demoCourtIds.venue,
    date: input.date,
    durationMinutes: input.durationMinutes,
    timezone: TZ,
    generatedAt: now.toISOString(),
    excludedAfterDarkCount: 0,
    slots,
    openMatches: [],
  };
}

export interface DemoCourtQuoteInput {
  readonly courtId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly paymentMode: "full" | "split";
  readonly participants: readonly {
    readonly name?: string | undefined;
    readonly email?: string | undefined;
    readonly phoneE164?: string | undefined;
  }[];
}

/** The price, the shares and the shared-payment terms for a court and time. */
export function demoCourtCheckoutQuote(input: DemoCourtQuoteInput) {
  const court = courts.find((candidate) => candidate.id === input.courtId);
  if (!court) return undefined;
  const totalMinor = priceMinor(input.durationMinutes);
  const shareCount =
    input.paymentMode === "split" ? input.participants.length + 1 : 1;
  const participantShareMinor = Math.floor(totalMinor / shareCount);
  const organizerShareMinor = participantShareMinor + (totalMinor % shareCount);
  const startsAt = venueInstant(input.localStartsAt);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  return {
    subtotalMinor: totalMinor,
    feeTotalMinor: 0,
    totalMinor,
    payNowMinor:
      input.paymentMode === "split" ? organizerShareMinor : totalMinor,
    organizerShareMinor,
    participantShareMinor,
    shareCount,
    currency: CURRENCY,
    rateUnitMinutes: RATE_UNIT_MINUTES,
    ratePlanId: demoCourtIds.ratePlan,
    ratePlanName: court.pricing.name,
    priceKind: "base" as const,
    memberRateApplied: false,
    dunaPlusApplied: false,
    sharedPayment: demoSharedPaymentOffer({
      totalMinor,
      ownerShareMinor: organizerShareMinor,
      currency: CURRENCY,
      endsAt,
      timeZone: TZ,
    }),
  };
}

const demoCharge = (amountMinor: number) => ({
  lines: [{ label: DEMO_CHARGE_LABEL, amountMinor }],
  taxMinor: 0,
  totalMinor: amountMinor,
  currency: CURRENCY,
});

function checkoutResult(booking: DemoCourtBooking) {
  return {
    mode: "free" as const,
    bookingId: booking.bookingId,
    bookingStatus: "confirmed" as const,
    paymentMode: booking.paymentMode,
    checkoutSessionId: `demo_court_${booking.bookingId}`,
    charge: demoCharge(booking.payNowMinor),
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    alternatives: [],
    pricing: {
      subtotalMinor: booking.totalMinor,
      feeTotalMinor: 0,
      totalMinor: booking.totalMinor,
      payNowMinor: booking.payNowMinor,
      currency: CURRENCY,
      rateUnitMinutes: RATE_UNIT_MINUTES,
    },
    policy,
    ...(booking.participants.length > 0
      ? { participants: booking.participants }
      : {}),
  };
}

/** Why the demo checkout refused, in the server's own words. */
export interface DemoCourtRefusal {
  readonly ok: false;
  readonly code:
    | "NOT_FOUND"
    | "SHARED_PAYMENT_NOT_OFFERED"
    | "SHARED_PAYMENT_CONSENT_REQUIRED";
  readonly message: string;
}

/**
 * Book the court in demo mode: the same consent rule as the server (shared
 * payment must be offered, and the owner must have agreed to exactly the
 * quoted cap), then a confirmed booking at once. No payment provider is
 * involved and nothing is charged.
 */
export function demoStartCourtCheckout(
  input: DemoCourtQuoteInput & {
    readonly ownerGuarantee?:
      { readonly accepted: boolean; readonly capMinor: number } | undefined;
    readonly idempotencyKey: string;
  },
):
  | { readonly ok: true; readonly result: ReturnType<typeof checkoutResult> }
  | DemoCourtRefusal {
  const replay = state.bookings.get(
    state.byKey.get(input.idempotencyKey) ?? "",
  );
  if (replay) return { ok: true, result: checkoutResult(replay) };
  const quote = demoCourtCheckoutQuote(input);
  const court = courts.find((candidate) => candidate.id === input.courtId);
  if (!quote || !court) {
    return { ok: false, code: "NOT_FOUND", message: "Court not found." };
  }
  const shared = input.paymentMode === "split" && quote.totalMinor > 0;
  if (shared) {
    if (!quote.sharedPayment.offered) {
      return {
        ok: false,
        code: "SHARED_PAYMENT_NOT_OFFERED",
        message:
          "This club does not offer shared payment. Nothing was charged. You can pay for the court in full instead.",
      };
    }
    if (!input.ownerGuarantee?.accepted) {
      return {
        ok: false,
        code: "SHARED_PAYMENT_CONSENT_REQUIRED",
        message:
          "To share the cost, agree to cover any share that is still unpaid two hours after the booking ends. Nothing was charged. You can pay in full instead.",
      };
    }
    if (input.ownerGuarantee.capMinor !== quote.sharedPayment.capMinor) {
      return {
        ok: false,
        code: "SHARED_PAYMENT_CONSENT_REQUIRED",
        message: `The most you could be charged for unpaid shares is now ${formatMoneyMinor(quote.sharedPayment.capMinor, CURRENCY)}. Nothing was charged. Review and confirm again.`,
      };
    }
  }
  const sequence = String(state.bookings.size + 1);
  const bookingId = id(`a${sequence}`);
  const startsAt = venueInstant(input.localStartsAt);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  const names = input.participants.map(
    (player) =>
      player.name ?? player.email ?? player.phoneE164 ?? "Invited player",
  );
  const participants =
    input.paymentMode === "split"
      ? names.map((displayName, index) => ({
          id: demoShareParticipantId(bookingId, String(index + 2)),
          displayName,
          role: "player",
          status: "invited" as const,
          shareAmountMinor: quote.participantShareMinor,
          inviteToken: id(`d${sequence}${two(index + 2)}`),
        }))
      : [];
  const booking: DemoCourtBooking = {
    bookingId,
    courtName: court.name,
    startsAt,
    endsAt,
    paymentMode: input.paymentMode,
    totalMinor: quote.totalMinor,
    payNowMinor: quote.payNowMinor,
    participants,
  };
  state.bookings.set(bookingId, booking);
  state.byKey.set(input.idempotencyKey, bookingId);
  for (const participant of participants) {
    state.byToken.set(participant.inviteToken, {
      bookingId,
      participantId: participant.id,
    });
  }
  if (shared) {
    demoAddSharedBooking({
      bookingId,
      courtName: court.name,
      startsAt,
      endsAt,
      shareMinor: quote.participantShareMinor,
      totalMinor: quote.totalMinor,
      capMinor: quote.sharedPayment.capMinor,
      players: names,
    });
  }
  return { ok: true, result: checkoutResult(booking) };
}

/** An invitation's pay screen: a booking made here, or the demo's own. */
export function demoCourtBookingInvite(inviteToken: string, now: Date) {
  const made = state.byToken.get(inviteToken);
  if (made) {
    const booking = state.bookings.get(made.bookingId)!;
    const participant = booking.participants.find(
      (candidate) => candidate.id === made.participantId,
    )!;
    const status = demoMySharedBooking(booking.bookingId, now);
    return {
      bookingId: booking.bookingId,
      inviteToken,
      venueName: status.venueName,
      courtName: booking.courtName,
      organizerName: demoPlayer.displayName,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      timezone: TZ,
      bookingStatus: "confirmed" as const,
      participant,
      policy,
      currency: CURRENCY,
      available: true,
      sharedPayment: {
        shareDeadlineAt: status.shareDeadlineAt,
        latePayUntil: status.latePayUntil,
        afterDeadline: status.afterDeadline,
      },
    };
  }
  if (inviteToken !== demoSharedIds.inviteToken) return undefined;
  // The demo's shared booking the player still owes a share for: payable
  // after the game too, until the late-payment window ends.
  const status = demoMySharedBooking(demoSharedIds.playerBooking, now);
  const mine = status.shares.find((share) => share.isViewer)!;
  const owner = status.shares.find((share) => share.owner);
  return {
    bookingId: status.bookingId,
    inviteToken,
    venueName: status.venueName,
    courtName: status.courtName,
    organizerName: owner?.displayName ?? "The booking owner",
    startsAt: status.startsAt,
    endsAt: status.endsAt,
    timezone: status.timeZone,
    bookingStatus: "confirmed" as const,
    participant: {
      id: mine.participantId,
      displayName: demoPlayer.displayName,
      role: "player",
      status: mine.state === "paid" ? ("paid" as const) : ("invited" as const),
      shareAmountMinor: mine.shareMinor ?? 0,
    },
    policy,
    currency: CURRENCY,
    available: mine.state !== "paid",
    sharedPayment: {
      shareDeadlineAt: status.shareDeadlineAt,
      latePayUntil: status.latePayUntil,
      afterDeadline: status.afterDeadline,
    },
  };
}

/**
 * An invited player pays their share in demo mode: a success at once, with
 * no payment provider and no charge. The fixtures' paid state is unchanged,
 * so the screen can be walked again.
 */
export function demoStartParticipantShareCheckout(
  inviteToken: string,
  now: Date,
) {
  const invite = demoCourtBookingInvite(inviteToken, now);
  if (!invite) return undefined;
  return {
    mode: "free" as const,
    bookingId: invite.bookingId,
    bookingStatus: "confirmed" as const,
    paymentMode: "split" as const,
    checkoutSessionId: `demo_share_${inviteToken}`,
    charge: demoCharge(invite.participant.shareAmountMinor),
    startsAt: invite.startsAt,
    endsAt: invite.endsAt,
    alternatives: [],
    policy,
  };
}

/** Where a demo checkout stands: confirmed at once, other shares still open. */
export function demoCourtCheckoutStatus(checkoutSessionId: string, now: Date) {
  if (checkoutSessionId.startsWith("demo_share_")) {
    const invite = demoCourtBookingInvite(
      checkoutSessionId.slice("demo_share_".length),
      now,
    );
    if (!invite) return undefined;
    return {
      bookingId: invite.bookingId,
      bookingStatus: "confirmed" as const,
      orderStatus: "paid" as const,
      complete: false,
      sharePaid: true,
      awaitingParticipants: true,
      fundedAmountMinor: invite.participant.shareAmountMinor,
      paymentMode: "split" as const,
    };
  }
  const booking = state.bookings.get(
    checkoutSessionId.slice("demo_court_".length),
  );
  if (!checkoutSessionId.startsWith("demo_court_") || !booking) {
    return undefined;
  }
  const split = booking.paymentMode === "split";
  return {
    bookingId: booking.bookingId,
    bookingStatus: "confirmed" as const,
    orderStatus: "paid" as const,
    complete: !split,
    sharePaid: true,
    awaitingParticipants: split,
    fundedAmountMinor: booking.payNowMinor,
    totalAmountMinor: booking.totalMinor,
    paymentMode: booking.paymentMode,
    ...(split ? { participants: booking.participants } : {}),
  };
}
