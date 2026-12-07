/**
 * Book a court, one flow (M-P3; owner feedback 28 Nov, images 37 to 42): the
 * state machine. Pure; tested in `court-flow.test.ts`.
 *
 *   time ─(continue)─▶ players ─(continue)─▶ pay ─(pay)─▶ confirming ─▶ confirmed
 *    ▲  ◀────(back)────  │  ◀────(back)─────  │ ◀─(payment cancelled)─┘   │
 *    │                                         └◀─────(retry)───── failed ◀┘
 *
 * The rules the owner asked for:
 * - Nothing is asked twice. The venue, day, length, start time and court the
 *   person chose on the court-times screen arrive in `initialFlowState`; the
 *   flow opens on "Who's playing" and never shows a second time picker.
 * - Back keeps every choice: going back from paying to the roster, or from
 *   the roster to the time, changes the step and nothing else.
 * - Only a change that makes a choice impossible clears it: a new day or
 *   length clears the start time and court (they were for the old day); a
 *   new start time clears a court that is not open then. The roster, the way
 *   to pay and the policy acceptance survive.
 * - A person confirms every payment: `pay` is the only way into
 *   `confirming`, and only from the pay step with the policy accepted.
 * - Sharing the cost is a promise the booker makes: "I agree" to the
 *   server's own words (the cap and the deadline) is required to pay a
 *   split, and anything that changes those words (who is playing, the time,
 *   the court, the way to pay) asks for it again. The server decides whether
 *   the club offers sharing at all (`sharedChoice`).
 * - A third way beside paying in full and sharing: start an open match
 *   (`way: "open-match"`). Nobody books the court; every player, the host
 *   included, pays a place, and the server's quote says what a place costs
 *   and when the court is held, released and the match cancelled. Creating
 *   it is not a payment: the host pays their own place next, in the match's
 *   own checkout.
 */
import {
  formatMoneyMinor,
  SHARED_BOOKING_DEFAULTS,
  sharedBookingRules,
} from "@duna/core";
import type { BookingParticipant } from "../../courts/court-types";

export type CourtFlowStep =
  "time" | "players" | "pay" | "confirming" | "confirmed" | "failed";

export interface CourtSelection {
  readonly venueId: string;
  /** YYYY-MM-DD in the venue's zone. */
  readonly date: string;
  readonly durationMinutes: number;
  /** "YYYY-MM-DDTHH:mm" in the venue's zone, as availability gives it. */
  readonly localStartsAt?: string;
  readonly courtId?: string;
}

/** What happened to the person's money when a booking did not finish. */
export type MoneyOutcome =
  /** Stopped before the payment sheet completed: nothing was charged. */
  | "not-charged"
  /** The payment went through; Duna is still confirming the court. */
  | "received-pending"
  /** The payment went through and was refunded (the order says so). */
  | "refunded"
  /** The payment went through but the court could not be held. */
  | "received-unresolved";

export interface CourtFlowFailure {
  readonly message: string;
  readonly money: MoneyOutcome;
  readonly reference?: string;
}

export type MatchFormat = "2s" | "3s" | "4s" | "6s";

/** What the host chooses for an open match at a club court. */
export interface OpenMatchChoices {
  readonly format: MatchFormat;
  readonly matchType: "competitive" | "casual";
  /** As typed; empty means no limit on that side. */
  readonly ratingMinimum: string;
  readonly ratingMaximum: string;
}

export const MATCH_FORMATS: readonly {
  readonly value: MatchFormat;
  readonly label: string;
}[] = [
  { value: "2s", label: "Doubles" },
  { value: "3s", label: "Threes" },
  { value: "4s", label: "Fours" },
  { value: "6s", label: "Sixes" },
];

/** Steps of "Confirming reservation", tied to the checkout status. */
export type ConfirmingPhase = 0 | 1 | 2 | 3;

export interface CourtFlowState {
  readonly step: CourtFlowStep;
  readonly selection: CourtSelection;
  /** "host" creates a match others can see; "private" is just this group. */
  readonly intent: "private" | "host";
  /** Everyone but the booker (the booker is always first; see roster.ts). */
  readonly guests: readonly BookingParticipant[];
  readonly paymentMode: "full" | "split";
  /**
   * "court": the booker books the court (in full or shared). "open-match":
   * a public match where every player pays a place and no court is booked.
   */
  readonly way: "court" | "open-match";
  readonly openMatch: OpenMatchChoices;
  /** "I agree" to the shared-payment words shown for this exact quote. */
  readonly guaranteeAccepted: boolean;
  readonly policyAccepted: boolean;
  /** The whole policy was scrolled to the end (when the venue requires it). */
  readonly policyRead: boolean;
  /** Completed confirming steps: payment received, court secured, match + invites. */
  readonly phase: ConfirmingPhase;
  /** One key per pay attempt (reused if the same attempt is retried). */
  readonly attempt: number;
  readonly failure?: CourtFlowFailure;
  readonly bookingId?: string;
}

export type CourtFlowEvent =
  | { readonly type: "set-date"; readonly date: string }
  | { readonly type: "set-duration"; readonly durationMinutes: number }
  | {
      readonly type: "choose-time";
      readonly localStartsAt: string;
      /** Courts open at that start; a chosen court that is not open is cleared. */
      readonly openCourtIds: readonly string[];
    }
  | { readonly type: "choose-court"; readonly courtId: string }
  | { readonly type: "continue" }
  | { readonly type: "back" }
  | { readonly type: "set-intent"; readonly intent: "private" | "host" }
  | {
      readonly type: "set-guests";
      readonly guests: readonly BookingParticipant[];
    }
  | { readonly type: "set-payment-mode"; readonly mode: "full" | "split" }
  | { readonly type: "set-way"; readonly way: "court" | "open-match" }
  | {
      readonly type: "set-open-match";
      readonly choices: Partial<OpenMatchChoices>;
    }
  | { readonly type: "set-guarantee"; readonly accepted: boolean }
  | { readonly type: "accept-policy"; readonly read: boolean }
  | { readonly type: "decline-policy" }
  | { readonly type: "pay" }
  | { readonly type: "payment-cancelled" }
  | { readonly type: "progress"; readonly phase: ConfirmingPhase }
  | { readonly type: "confirmed"; readonly bookingId?: string }
  | { readonly type: "failed"; readonly failure: CourtFlowFailure }
  | { readonly type: "retry" };

export function initialFlowState(input: {
  readonly selection: CourtSelection;
  readonly intent?: "private" | "host";
}): CourtFlowState {
  const chosen = Boolean(
    input.selection.localStartsAt && input.selection.courtId,
  );
  return {
    // The time and court were chosen on the court-times screen: never ask again.
    step: chosen ? "players" : "time",
    selection: input.selection,
    intent: input.intent ?? "private",
    guests: [],
    paymentMode: "full",
    way: "court",
    openMatch: {
      format: "2s",
      matchType: "competitive",
      ratingMinimum: "",
      ratingMaximum: "",
    },
    guaranteeAccepted: false,
    policyAccepted: false,
    policyRead: false,
    phase: 0,
    attempt: 0,
  };
}

/** Whether "Continue" can move on from this step. Pure. */
export function canContinue(
  state: CourtFlowState,
  input: {
    readonly policyRequired?: boolean;
    readonly requireFullScroll?: boolean;
    /** The split needs the booker's "I agree" (see `guaranteeRequired`). */
    readonly guaranteeRequired?: boolean;
  } = {},
): boolean {
  switch (state.step) {
    case "time":
      return Boolean(state.selection.localStartsAt && state.selection.courtId);
    case "players":
      return state.paymentMode === "full" || state.guests.length > 0;
    case "pay":
      return (
        canContinue({ ...state, step: "players" }) &&
        (!input.guaranteeRequired || state.guaranteeAccepted) &&
        (!input.policyRequired ||
          (state.policyAccepted &&
            (!input.requireFullScroll || state.policyRead)))
      );
    default:
      return false;
  }
}

function withoutFailure(state: CourtFlowState): CourtFlowState {
  const next = { ...state };
  delete (next as { failure?: CourtFlowFailure }).failure;
  return next;
}

const BACK: Partial<Record<CourtFlowStep, CourtFlowStep>> = {
  players: "time",
  pay: "players",
};

export function courtFlowReducer(
  state: CourtFlowState,
  event: CourtFlowEvent,
): CourtFlowState {
  const busy = state.step === "confirming";
  switch (event.type) {
    case "set-date":
      if (busy || event.date === state.selection.date) return state;
      return {
        ...state,
        selection: {
          venueId: state.selection.venueId,
          date: event.date,
          durationMinutes: state.selection.durationMinutes,
        },
        guaranteeAccepted: false,
        policyAccepted: false,
        policyRead: false,
      };
    case "set-duration":
      if (busy || event.durationMinutes === state.selection.durationMinutes)
        return state;
      return {
        ...state,
        selection: {
          venueId: state.selection.venueId,
          date: state.selection.date,
          durationMinutes: event.durationMinutes,
        },
        guaranteeAccepted: false,
        policyAccepted: false,
        policyRead: false,
      };
    case "choose-time": {
      if (busy) return state;
      const keepCourt =
        state.selection.courtId !== undefined &&
        event.openCourtIds.includes(state.selection.courtId);
      const onlyCourt =
        event.openCourtIds.length === 1 ? event.openCourtIds[0] : undefined;
      const courtId = keepCourt ? state.selection.courtId : onlyCourt;
      return {
        ...state,
        // A new time moves the deadline in the words agreed to.
        guaranteeAccepted:
          state.guaranteeAccepted &&
          event.localStartsAt === state.selection.localStartsAt,
        selection: {
          venueId: state.selection.venueId,
          date: state.selection.date,
          durationMinutes: state.selection.durationMinutes,
          localStartsAt: event.localStartsAt,
          ...(courtId ? { courtId } : {}),
        },
      };
    }
    case "choose-court":
      if (busy) return state;
      if (state.selection.courtId === event.courtId) return state;
      // A different court can carry a different cancellation policy.
      return {
        ...state,
        selection: { ...state.selection, courtId: event.courtId },
        guaranteeAccepted: false,
        policyAccepted: false,
        policyRead: false,
      };
    case "continue":
      if (state.step === "time" && canContinue(state))
        return { ...state, step: "players" };
      if (state.step === "players" && canContinue(state))
        return { ...state, step: "pay" };
      return state;
    case "back": {
      const previous = BACK[state.step];
      return previous ? { ...state, step: previous } : state;
    }
    case "set-intent":
      if (busy) return state;
      return { ...state, intent: event.intent };
    case "set-guests":
      if (busy) return state;
      return {
        ...state,
        guests: event.guests,
        // Splitting needs someone to split with.
        paymentMode: event.guests.length === 0 ? "full" : state.paymentMode,
        // More or fewer shares change the cap in the words agreed to.
        guaranteeAccepted: false,
      };
    case "set-payment-mode":
      if (busy) return state;
      if (event.mode === "split" && state.guests.length === 0) return state;
      // Choosing how to pay for the court leaves the open match behind.
      if (event.mode === state.paymentMode)
        return state.way === "court" ? state : { ...state, way: "court" };
      return {
        ...state,
        way: "court",
        paymentMode: event.mode,
        guaranteeAccepted: false,
      };
    case "set-way":
      if (busy || event.way === state.way) return state;
      return { ...state, way: event.way };
    case "set-open-match":
      if (busy) return state;
      return { ...state, openMatch: { ...state.openMatch, ...event.choices } };
    case "set-guarantee":
      // Only while choosing: never while money moves, never for a full payment.
      if (busy || state.paymentMode !== "split") return state;
      return { ...state, guaranteeAccepted: event.accepted };
    case "accept-policy":
      return {
        ...state,
        policyAccepted: true,
        policyRead: state.policyRead || event.read,
      };
    case "decline-policy":
      return { ...state, policyAccepted: false };
    case "pay":
      // Single flight, and only from the pay step. An open match is created,
      // not paid for here: its places are paid in the match's own checkout.
      if (state.step !== "pay" || state.way === "open-match") return state;
      return withoutFailure({
        ...state,
        step: "confirming",
        phase: 0,
        attempt: state.attempt + 1,
      });
    case "payment-cancelled":
      // Nothing was charged: back to paying with every choice intact.
      if (!busy) return state;
      return { ...state, step: "pay", phase: 0 };
    case "progress":
      if (!busy) return state;
      return {
        ...state,
        phase: Math.max(state.phase, event.phase) as ConfirmingPhase,
      };
    case "confirmed":
      if (!busy) return state;
      return {
        ...state,
        step: "confirmed",
        phase: 3,
        ...(event.bookingId ? { bookingId: event.bookingId } : {}),
      };
    case "failed":
      if (!busy) return state;
      return { ...state, step: "failed", failure: event.failure };
    case "retry":
      if (state.step !== "failed") return state;
      return { ...state, step: "pay", phase: 0 };
  }
}

/** The status fields the confirming steps read (courtCheckoutStatus). */
export interface CheckoutStatusLike {
  readonly bookingStatus: string;
  readonly orderStatus?: string;
  readonly complete: boolean;
  readonly sharePaid: boolean;
  readonly awaitingParticipants: boolean;
  readonly match?: { readonly id: string };
}

/**
 * How many of the three steps are done for this status: payment received,
 * court secured, match and invitations. A private booking has no match, so
 * its third step is done when the court is (invitations go out with it).
 * Pure.
 */
export function confirmingPhase(
  status: CheckoutStatusLike,
  intent: "private" | "host",
): ConfirmingPhase {
  if (!status.sharePaid) return 0;
  const secured =
    status.complete ||
    status.awaitingParticipants ||
    status.bookingStatus === "confirmed";
  if (!secured) return 1;
  if (intent === "host" && !status.match) return 2;
  return 3;
}

/** The checkout has settled (done, or definitely not happening). Pure. */
export function checkoutSettled(
  status: CheckoutStatusLike,
  intent: "private" | "host",
): boolean {
  if (
    ["cancelled", "expired", "refunded"].includes(status.bookingStatus) ||
    ["failed", "cancelled", "refunded"].includes(status.orderStatus ?? "")
  )
    return true;
  return confirmingPhase(status, intent) === 3;
}

/** What happened to the money once polling stopped without success. Pure. */
export function moneyOutcome(
  status: CheckoutStatusLike | undefined,
): MoneyOutcome {
  if (!status) return "received-pending";
  if (
    status.orderStatus === "refunded" ||
    status.orderStatus === "partially-refunded"
  )
    return "refunded";
  if (status.orderStatus === "failed" || status.orderStatus === "cancelled")
    return status.sharePaid ? "received-unresolved" : "not-charged";
  if (["cancelled", "expired", "refunded"].includes(status.bookingStatus))
    return status.sharePaid ? "received-unresolved" : "not-charged";
  return status.sharePaid ? "received-pending" : "not-charged";
}

/** The plain words for each money outcome (never a promise the backend did not make). */
export const MONEY_WORDS: Readonly<Record<MoneyOutcome, string>> = {
  "not-charged": "Nothing was charged.",
  "received-pending":
    "Your payment went through. Duna is still confirming your court and will put it in Plans; you won't be charged twice.",
  refunded: "Your payment was refunded to the card you used.",
  "received-unresolved":
    "Your payment went through but the court couldn't be held. Contact the club or Duna support with the reference below so it can be returned.",
};

/** The server's shared-payment offer on a quote (`quote.sharedPayment`). */
export interface SharedPaymentOffer {
  readonly offered: boolean;
  readonly capMinor: number;
  readonly shareDeadlineAt: string;
  readonly consentText: string;
  readonly graceHours: number;
  readonly balanceOwedMinor: number;
}

/**
 * What the pay step shows about sharing, from the server's offer alone:
 * - `not-offered`: the club does not offer it; only "Pay everything".
 * - `balance-owed`: the booker owes this club a balance from an earlier
 *   shared booking; it is shown with a way to pay it.
 * - `offered`: the words to agree to, the cap and the deadline.
 * - `unknown`: the server sent no offer (the quote is still loading).
 * Pure.
 */
export type SharedChoice =
  | { readonly kind: "unknown" }
  | { readonly kind: "not-offered"; readonly balanceOwedMinor: number }
  | { readonly kind: "balance-owed"; readonly offer: SharedPaymentOffer }
  | { readonly kind: "offered"; readonly offer: SharedPaymentOffer };

export function sharedChoice(
  offer: SharedPaymentOffer | undefined,
): SharedChoice {
  if (!offer) return { kind: "unknown" };
  if (!offer.offered)
    return { kind: "not-offered", balanceOwedMinor: offer.balanceOwedMinor };
  if (offer.balanceOwedMinor > 0) return { kind: "balance-owed", offer };
  return { kind: "offered", offer };
}

/**
 * Whether paying needs "I agree": a split with something to pay, offered by
 * the club. (The server requires the same and refuses in words otherwise.)
 * Pure.
 */
export function guaranteeRequired(input: {
  readonly paymentMode: "full" | "split";
  readonly totalMinor: number | undefined;
  readonly offer: SharedPaymentOffer | undefined;
}): boolean {
  return (
    input.paymentMode === "split" &&
    (input.totalMinor ?? 0) > 0 &&
    Boolean(input.offer?.offered)
  );
}

/**
 * The cap as it is said wherever it shows: one all-in figure, "at most".
 * Pure.
 */
export function capWords(capMinor: number, currency: string): string {
  return `At most ${formatMoneyMinor(capMinor, currency)} in total, including any sales tax`;
}

/** What `startCourtCheckout` is sent as the booker's agreement. Pure. */
export function ownerGuaranteeInput(
  state: Pick<CourtFlowState, "paymentMode" | "guaranteeAccepted">,
  offer: SharedPaymentOffer | undefined,
): { readonly accepted: true; readonly capMinor: number } | undefined {
  if (state.paymentMode !== "split" || !state.guaranteeAccepted || !offer)
    return undefined;
  return { accepted: true, capMinor: offer.capMinor };
}

/** The server's quote for an open match (`sharedBookings.quoteOpenMatch`). */
export interface OpenMatchQuote {
  readonly placePriceMinor: number;
  readonly courtRateMinor: number;
  readonly currency: string;
  readonly requiredPlayers: number;
  readonly halfHoldHours: number;
  readonly lastSeatHoldHours: number;
  readonly autoCancelHours: number;
}

export type RatingRange =
  | {
      readonly ok: true;
      readonly minimum?: number;
      readonly maximum?: number;
    }
  | {
      readonly ok: false;
      readonly field: "minimum" | "maximum";
      readonly message: string;
    };

const RATING_LOW = 1;
const RATING_HIGH = 8;

/**
 * The optional Duna Rating range as typed: empty is no limit; otherwise a
 * number from 1 to 8, the lowest not above the highest. (The server checks
 * the same and refuses in words.) Pure.
 */
export function ratingRange(
  choices: Pick<OpenMatchChoices, "ratingMinimum" | "ratingMaximum">,
): RatingRange {
  const read = (text: string) => {
    const trimmed = text.trim().replace(",", ".");
    if (!trimmed) return undefined;
    return /^\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  };
  const minimum = read(choices.ratingMinimum);
  const maximum = read(choices.ratingMaximum);
  const outside = (value: number | undefined) =>
    value !== undefined &&
    (!Number.isFinite(value) || value < RATING_LOW || value > RATING_HIGH);
  const words = `A Duna Rating is a number from ${RATING_LOW} to ${RATING_HIGH}. Leave it empty for no limit.`;
  if (outside(minimum)) return { ok: false, field: "minimum", message: words };
  if (outside(maximum)) return { ok: false, field: "maximum", message: words };
  if (minimum !== undefined && maximum !== undefined && minimum > maximum)
    return {
      ok: false,
      field: "maximum",
      message: "The highest Duna Rating can't be below the lowest.",
    };
  return {
    ok: true,
    ...(minimum !== undefined ? { minimum } : {}),
    ...(maximum !== undefined ? { maximum } : {}),
  };
}

/** The slot an open match is quoted and created for. Pure. */
export function openMatchSlot(state: CourtFlowState):
  | {
      readonly courtId: string;
      readonly localStartsAt: string;
      readonly durationMinutes: number;
      readonly format: MatchFormat;
    }
  | undefined {
  const { courtId, localStartsAt, durationMinutes } = state.selection;
  if (!courtId || !localStartsAt) return undefined;
  return {
    courtId,
    localStartsAt: localStartsAt.slice(0, 16),
    durationMinutes,
    format: state.openMatch.format,
  };
}

/**
 * What `createOpenMatch` is sent: the slot, the host's choices and the place
 * price the host saw (a different price refuses the create). Absent until
 * there is a slot, a quote and a valid Duna Rating range. Pure.
 */
export function openMatchInput(
  state: CourtFlowState,
  quote: OpenMatchQuote | undefined,
  idempotencyKey: string,
) {
  const slot = openMatchSlot(state);
  const range = ratingRange(state.openMatch);
  if (state.way !== "open-match" || !slot || !quote || !range.ok)
    return undefined;
  return {
    ...slot,
    matchType: state.openMatch.matchType,
    ...(range.minimum !== undefined ? { ratingMinimum: range.minimum } : {}),
    ...(range.maximum !== undefined ? { ratingMaximum: range.maximum } : {}),
    expectedPlacePriceMinor: quote.placePriceMinor,
    idempotencyKey,
  };
}

/**
 * An open match's terms in words: the place price and players from the
 * quote, and Duna's own rule words (`sharedBookingRules`, section
 * `open-matches`) with the quote's hours: when a court is held, when it is
 * released and when the match is cancelled. No rule is written here. Pure.
 */
export function openMatchTerms(quote: OpenMatchQuote): {
  readonly place: string;
  readonly players: string;
  readonly rules: readonly {
    readonly question: string;
    readonly answer: string;
  }[];
} {
  const section = sharedBookingRules({
    ...SHARED_BOOKING_DEFAULTS,
    halfHoldHours: quote.halfHoldHours,
    lastSeatHoldHours: quote.lastSeatHoldHours,
    autoCancelHours: quote.autoCancelHours,
  }).find((entry) => entry.id === "open-matches");
  const questions = section?.questions ?? [];
  const cancelled = questions.find((entry) =>
    /cancelled\?$/i.test(entry.question),
  );
  return {
    place: formatMoneyMinor(quote.placePriceMinor, quote.currency),
    players: `${quote.requiredPlayers} players needed`,
    rules: [...questions.slice(0, 2), ...(cancelled ? [cancelled] : [])],
  };
}
