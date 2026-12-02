/**
 * The solo private offer (owner decision, 30 November 2026): a group lesson
 * that would be called off at the lock because only ONE player booked may
 * run as a private lesson instead, when that player agrees to pay the
 * club's private price. Pure: callers pass the rule, the lock, the clock and
 * the booking facts; the API applies the outcome.
 *
 * - The offer opens `opensMinutesBeforeLock` before the lock (or when the
 *   player becomes the only one booked inside that window) and closes at
 *   the lock.
 * - A second player booking before the lock makes it a normal group again:
 *   any acceptance lapses and nothing extra is charged.
 * - At the lock: accepted = the session runs and the booking settles at the
 *   private price; declined or no answer = the usual call-off.
 */
import type { ParticipationDecisionOutcome } from "./state";
import type {
  ParticipationPolicy,
  ParticipationSoloPrivateOffer,
} from "./rules";

export const SOLO_PRIVATE_OFFER_STATUSES = [
  /** The window has not opened yet. */
  "not-open",
  /** The only booked player may answer now. */
  "open",
  /** The only booked player said yes; it runs as a private at the lock. */
  "accepted",
  /** The only booked player said no; the usual call-off at the lock. */
  "declined",
  /** The only booking cannot take the offer (not paid with credits). */
  "unavailable",
  /** Nobody to ask: no one, or more than one player, is booked (or it runs anyway). */
  "not-needed",
  /** Decided: the session runs as a private lesson. */
  "private",
  /** Decided: the session was called off and credits returned. */
  "called-off",
  /** Decided any other way (the group ran, or the club cancelled). */
  "closed",
] as const;
export type SoloPrivateOfferStatus =
  (typeof SOLO_PRIVATE_OFFER_STATUSES)[number];

export type SoloPrivateOfferAnswer = "accepted" | "declined";

/** What a booking stores about the offer (`details.soloPrivateOffer`). */
export interface SoloPrivateOfferRecord {
  readonly answer?: SoloPrivateOfferAnswer;
  readonly answeredAt?: string;
  readonly answeredByPersonId?: string;
  readonly lapsedAt?: string;
  /** Set when the session ran as a private and the booking was settled. */
  readonly ranPrivateAt?: string;
  readonly privateCredits?: number;
  readonly extraCredits?: number;
  readonly supplementOrderId?: string;
}

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

/** Leniently reads `details.soloPrivateOffer` from a booking. */
export function readSoloPrivateOfferRecord(
  value: unknown,
): SoloPrivateOfferRecord | undefined {
  const input = record(value);
  if (!input) return undefined;
  const text = (key: string) =>
    typeof input[key] === "string" ? (input[key] as string) : undefined;
  const count = (key: string) =>
    typeof input[key] === "number" && Number.isSafeInteger(input[key])
      ? (input[key] as number)
      : undefined;
  const answer =
    input.answer === "accepted" || input.answer === "declined"
      ? input.answer
      : undefined;
  const result: Record<string, unknown> = {
    answer,
    answeredAt: text("answeredAt"),
    answeredByPersonId: text("answeredByPersonId"),
    lapsedAt: text("lapsedAt"),
    ranPrivateAt: text("ranPrivateAt"),
    privateCredits: count("privateCredits"),
    extraCredits: count("extraCredits"),
    supplementOrderId: text("supplementOrderId"),
  };
  for (const key of Object.keys(result)) {
    if (result[key] === undefined) delete result[key];
  }
  return result as SoloPrivateOfferRecord;
}

/** When the offer opens for a session: the lock minus the club's window. */
export function soloPrivateOfferOpensAt(
  lockAt: Date,
  offer: Pick<ParticipationSoloPrivateOffer, "opensMinutesBeforeLock">,
): Date {
  return new Date(lockAt.getTime() - offer.opensMinutesBeforeLock * 60_000);
}

export interface SoloPrivateOfferFacts {
  readonly rule: {
    readonly minParticipants: number;
    readonly minimumPolicy: ParticipationPolicy;
    readonly soloPrivateOffer?: ParticipationSoloPrivateOffer;
  };
  /** The lock (with any extension). */
  readonly lockAt: Date;
  readonly now: Date;
  /** Set once the group has been decided. */
  readonly outcome?: ParticipationDecisionOutcome | null;
  /** An operator pressed "Run anyway": it runs whatever the numbers. */
  readonly forcedRun?: boolean;
  /** Confirmed places in the session (group bookings count their quantity). */
  readonly confirmedPlaces: number;
  /** Session view only: the session already ran as a private. */
  readonly ranPrivate?: boolean;
  /**
   * The booking being looked at (omit for the session's own view). The
   * answer and the private result belong to it.
   */
  readonly booking?: {
    readonly confirmed: boolean;
    readonly quantity: number;
    /** Paid with credits: the only way the private can be settled. */
    readonly paidWithCredits: boolean;
    /** Credits it already holds (what it reserved at booking). */
    readonly heldCredits: number;
    readonly record?: SoloPrivateOfferRecord;
  };
}

export interface SoloPrivateOfferView {
  readonly status: SoloPrivateOfferStatus;
  readonly privateCredits: number;
  readonly opensAt: string;
  /** The lock: the last moment to answer. */
  readonly answerBy: string;
  /** Present for a booking: what it already holds and what accepting adds. */
  readonly heldCredits?: number;
  readonly extraCredits?: number;
  /** The booking may answer (accept or decline) right now. */
  readonly canAnswer: boolean;
  readonly answer?: SoloPrivateOfferAnswer;
  readonly answeredAt?: string;
}

/** True when the rule offers a private to a sole player at all. */
export function ruleHasSoloPrivateOffer(
  rule: SoloPrivateOfferFacts["rule"],
): rule is SoloPrivateOfferFacts["rule"] & {
  readonly soloPrivateOffer: ParticipationSoloPrivateOffer;
} {
  return (
    rule.soloPrivateOffer !== undefined &&
    rule.minimumPolicy === "cancel" &&
    rule.minParticipants >= 2
  );
}

/**
 * The one state function for the offer. For a session (no `booking`) it says
 * whether the offer exists and whether a sole player could answer now; for a
 * booking it adds that booking's answer, the credits and `canAnswer`.
 */
export function soloPrivateOfferView(
  facts: SoloPrivateOfferFacts,
): SoloPrivateOfferView | undefined {
  if (!ruleHasSoloPrivateOffer(facts.rule)) return undefined;
  const offer = facts.rule.soloPrivateOffer;
  const opensAt = soloPrivateOfferOpensAt(facts.lockAt, offer);
  const booking = facts.booking;
  const base = {
    privateCredits: offer.privateCredits,
    opensAt: opensAt.toISOString(),
    answerBy: facts.lockAt.toISOString(),
    ...(booking
      ? {
          heldCredits: booking.heldCredits,
          extraCredits: Math.max(0, offer.privateCredits - booking.heldCredits),
        }
      : {}),
  };
  const answered = booking?.record?.answer
    ? {
        answer: booking.record.answer,
        ...(booking.record.answeredAt
          ? { answeredAt: booking.record.answeredAt }
          : {}),
      }
    : {};
  if (facts.outcome) {
    const ran = booking
      ? booking.record?.ranPrivateAt !== undefined
      : facts.ranPrivate === true;
    const status: SoloPrivateOfferStatus = ran
      ? "private"
      : facts.outcome === "cancel-under-minimum"
        ? "called-off"
        : "closed";
    return { ...base, ...answered, status, canAnswer: false };
  }
  const sole = facts.confirmedPlaces === 1;
  const isTheSoleBooking =
    !booking || (booking.confirmed && booking.quantity === 1);
  if (facts.forcedRun || !sole || !isTheSoleBooking) {
    return { ...base, status: "not-needed", canAnswer: false };
  }
  if (facts.now < opensAt) {
    return { ...base, status: "not-open", canAnswer: false };
  }
  const beforeLock = facts.now < facts.lockAt;
  if (!booking) {
    return {
      ...base,
      status: beforeLock ? "open" : "closed",
      canAnswer: false,
    };
  }
  if (!booking.paidWithCredits || booking.heldCredits > offer.privateCredits) {
    return { ...base, status: "unavailable", canAnswer: false };
  }
  return {
    ...base,
    ...answered,
    status: booking.record?.answer ?? "open",
    canAnswer: beforeLock,
  };
}

export type SoloPrivateLockDecision =
  /** Run as a private: charge the difference, then settle at the private price. */
  | {
      readonly kind: "run-private";
      readonly privateCredits: number;
      readonly extraCredits: number;
    }
  /** Nothing changes: the minimum rule decides (call-off or run). */
  | { readonly kind: "default" };

/**
 * At the lock: the session runs as a private only when the rule offers it,
 * the rule would otherwise call it off, exactly one place is booked, and
 * that booking accepted and can be settled with credits. Everything else
 * leaves the usual decision exactly as it was.
 */
export function soloPrivateLockDecision(input: {
  readonly rule: SoloPrivateOfferFacts["rule"];
  readonly confirmedPlaces: number;
  readonly forcedRun?: boolean;
  /** The session had already started when it was decided. */
  readonly late?: boolean;
  readonly booking?: NonNullable<SoloPrivateOfferFacts["booking"]>;
}): SoloPrivateLockDecision {
  if (!ruleHasSoloPrivateOffer(input.rule)) return { kind: "default" };
  const offer = input.rule.soloPrivateOffer;
  const booking = input.booking;
  if (
    input.forcedRun ||
    input.late ||
    input.confirmedPlaces !== 1 ||
    input.confirmedPlaces >= input.rule.minParticipants ||
    !booking ||
    !booking.confirmed ||
    booking.quantity !== 1 ||
    !booking.paidWithCredits ||
    booking.heldCredits > offer.privateCredits ||
    booking.record?.answer !== "accepted"
  ) {
    return { kind: "default" };
  }
  return {
    kind: "run-private",
    privateCredits: offer.privateCredits,
    extraCredits: offer.privateCredits - booking.heldCredits,
  };
}
