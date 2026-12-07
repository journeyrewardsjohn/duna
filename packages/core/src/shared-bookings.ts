/**
 * Shared court bookings, join requests and open-match court holds: the rules
 * as pure functions (docs/product/shared-bookings.md is the contract).
 *
 * Nothing here reads a clock or a database. Every surface (API jobs, the
 * player apps, Pro, HQ, the public FAQ and Ask Duna) reads the same
 * defaults, timers and words from this file, so a rule is stated once.
 */

/** Defaults a club may change in HQ (Settings → Shared bookings). */
export interface SharedBookingSettings {
  /** Whether a private booking may be paid in shares at all. */
  readonly sharedPaymentEnabled: boolean;
  /** Hours the owner has to pay after an automatic charge fails. */
  readonly graceHours: number;
  /** Open match with half its players: the court is held until this many hours before the start. */
  readonly halfHoldHours: number;
  /** Open match one player short: the court is held until this many hours before the start. */
  readonly lastSeatHoldHours: number;
  /** Open match still not full this many hours before the start: cancelled and refunded. */
  readonly autoCancelHours: number;
}

export const SHARED_BOOKING_DEFAULTS: SharedBookingSettings = {
  sharedPaymentEnabled: true,
  graceHours: 48,
  halfHoldHours: 12,
  lastSeatHoldHours: 4,
  autoCancelHours: 1,
};

/** Fixed by Duna, the same at every club. */
export const SHARE_DEADLINE_HOURS_AFTER_END = 2;
/** A share may still be paid this many days after the deadline; the owner is refunded it. */
export const LATE_SHARE_WINDOW_DAYS = 7;
export const FINAL_REMINDER_MINUTES_BEFORE_DEADLINE = 30;
export const BEFORE_START_REMINDER_MINUTES = 60;
/** Reminders are not sent between these venue-local hours, except the final one. */
export const QUIET_HOURS = { startHour: 21, endHour: 8 } as const;

export const SHARED_BOOKING_SETTING_LIMITS = {
  graceHours: { min: 1, max: 168 },
  halfHoldHours: { min: 2, max: 72 },
  lastSeatHoldHours: { min: 1, max: 48 },
  autoCancelHours: { min: 1, max: 24 },
} as const;

export function normalizeSharedBookingSettings(
  value: Partial<SharedBookingSettings> | null | undefined,
): SharedBookingSettings {
  const clamp = (
    candidate: number | undefined,
    limits: { readonly min: number; readonly max: number },
    fallback: number,
  ) =>
    typeof candidate === "number" && Number.isFinite(candidate)
      ? Math.min(limits.max, Math.max(limits.min, Math.round(candidate)))
      : fallback;
  const defaults = SHARED_BOOKING_DEFAULTS;
  const lastSeatHoldHours = clamp(
    value?.lastSeatHoldHours,
    SHARED_BOOKING_SETTING_LIMITS.lastSeatHoldHours,
    defaults.lastSeatHoldHours,
  );
  const autoCancelHours = Math.min(
    lastSeatHoldHours,
    clamp(
      value?.autoCancelHours,
      SHARED_BOOKING_SETTING_LIMITS.autoCancelHours,
      defaults.autoCancelHours,
    ),
  );
  return {
    sharedPaymentEnabled:
      value?.sharedPaymentEnabled ?? defaults.sharedPaymentEnabled,
    graceHours: clamp(
      value?.graceHours,
      SHARED_BOOKING_SETTING_LIMITS.graceHours,
      defaults.graceHours,
    ),
    // Half the players never holds the court for less time than one short.
    halfHoldHours: Math.max(
      lastSeatHoldHours,
      clamp(
        value?.halfHoldHours,
        SHARED_BOOKING_SETTING_LIMITS.halfHoldHours,
        defaults.halfHoldHours,
      ),
    ),
    lastSeatHoldHours,
    autoCancelHours,
  };
}

const HOUR = 60 * 60_000;
const MINUTE = 60_000;

// ---------------------------------------------------------------------------
// A. Shared payment: the deadline, the cap, the reminders
// ---------------------------------------------------------------------------

/** Shares may be paid until two hours after the booking's scheduled end. */
export function shareDeadline(endsAt: Date): Date {
  return new Date(endsAt.getTime() + SHARE_DEADLINE_HOURS_AFTER_END * HOUR);
}

export function lateShareWindowEnd(deadline: Date): Date {
  return new Date(deadline.getTime() + LATE_SHARE_WINDOW_DAYS * 24 * HOUR);
}

/**
 * The most the owner can ever be charged automatically, all in: every share
 * that is not their own plus the sales tax estimated on them at booking.
 * Stored with the booking when they agree. If the tax later turns out higher
 * than estimated, nothing is charged automatically: the owner is asked to
 * pay instead.
 */
export function ownerGuaranteeCapMinor(input: {
  readonly totalMinor: number;
  readonly ownerShareMinor: number;
  readonly estimatedTaxMinor?: number;
}): number {
  return (
    Math.max(0, input.totalMinor - input.ownerShareMinor) +
    Math.max(0, input.estimatedTaxMinor ?? 0)
  );
}

/** Whether an automatic charge of this size is inside what the owner agreed to. */
export function withinOwnerCap(input: {
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly capMinor: number;
}): boolean {
  return input.amountMinor + Math.max(0, input.taxMinor) <= input.capMinor;
}

export interface ShareToSettle {
  readonly participantId: string;
  readonly shareMinor: number;
  readonly paid: boolean;
}

/**
 * What the owner is charged at the deadline: the shares nobody paid, never
 * more than the cap they agreed to. `overCap` is true when the unpaid
 * shares add up to more than the cap, which the caller treats as a defect
 * to report (the charge is still held to the cap).
 */
export function settlementAmount(input: {
  readonly shares: readonly ShareToSettle[];
  readonly capMinor: number;
}): {
  readonly amountMinor: number;
  readonly unpaid: readonly ShareToSettle[];
  readonly overCap: boolean;
} {
  const unpaid = input.shares.filter(
    (share) => !share.paid && share.shareMinor > 0,
  );
  const due = unpaid.reduce((total, share) => total + share.shareMinor, 0);
  return {
    amountMinor: Math.min(due, Math.max(0, input.capMinor)),
    unpaid,
    overCap: due > input.capMinor,
  };
}

/**
 * After the owner was charged: what goes back to them because covered
 * players paid late. The owner's net charge always equals the shares that
 * are still unpaid.
 */
export function ownerRefundDueMinor(input: {
  readonly chargedMinor: number;
  readonly refundedMinor: number;
  readonly stillUnpaidCoveredMinor: number;
}): number {
  return Math.max(
    0,
    input.chargedMinor - input.refundedMinor - input.stillUnpaidCoveredMinor,
  );
}

export type ShareReminderKind =
  "invited" | "day-of" | "before-start" | "ended" | "final";

export interface ShareReminder {
  readonly kind: ShareReminderKind;
  readonly at: Date;
}

/** Hour and minute of an instant in a time zone. */
export function localClock(
  instant: Date,
  timeZone: string,
): { readonly hour: number; readonly minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { hour: value("hour"), minute: value("minute") };
}

export function inQuietHours(instant: Date, timeZone: string): boolean {
  const { hour } = localClock(instant, timeZone);
  return hour >= QUIET_HOURS.startHour || hour < QUIET_HOURS.endHour;
}

/**
 * The reminders one unpaid player gets, in order:
 *
 * 1. `invited`: when they are invited (at once).
 * 2. `day-of`: 9:00 AM venue time on the day of the booking; when the
 *    booking starts before 11:00 AM, 6:00 PM the evening before instead.
 * 3. `before-start`: one hour before the start.
 * 4. `ended`: when the booking ends.
 * 5. `final`: 30 minutes before the deadline.
 *
 * A reminder whose moment had already passed when the player was invited is
 * dropped, as is one that falls in quiet hours (9 PM to 8 AM venue time) or
 * within 30 minutes of the one before it. The final reminder is always
 * sent. Never more than these five.
 */
export function shareReminderSchedule(input: {
  readonly invitedAt: Date;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly timeZone: string;
}): readonly ShareReminder[] {
  const deadline = shareDeadline(input.endsAt);
  const start = localClock(input.startsAt, input.timeZone);
  const minutesIntoDay = start.hour * 60 + start.minute;
  const localMidnight = input.startsAt.getTime() - minutesIntoDay * MINUTE;
  const dayOf =
    minutesIntoDay < 11 * 60
      ? new Date(localMidnight - 6 * HOUR)
      : new Date(localMidnight + 9 * HOUR);
  const candidates: ShareReminder[] = [
    { kind: "invited", at: input.invitedAt },
    { kind: "day-of", at: dayOf },
    {
      kind: "before-start",
      at: new Date(
        input.startsAt.getTime() - BEFORE_START_REMINDER_MINUTES * MINUTE,
      ),
    },
    { kind: "ended", at: input.endsAt },
    {
      kind: "final",
      at: new Date(
        deadline.getTime() - FINAL_REMINDER_MINUTES_BEFORE_DEADLINE * MINUTE,
      ),
    },
  ];
  const kept: ShareReminder[] = [];
  for (const candidate of candidates) {
    if (candidate.kind === "invited") {
      kept.push(candidate);
      continue;
    }
    if (candidate.kind === "final") {
      kept.push({
        kind: "final",
        at: candidate.at > input.invitedAt ? candidate.at : input.invitedAt,
      });
      continue;
    }
    const previous = kept[kept.length - 1]!;
    if (candidate.at.getTime() - previous.at.getTime() < 30 * MINUTE) continue;
    if (inQuietHours(candidate.at, input.timeZone)) continue;
    kept.push(candidate);
  }
  return kept;
}

/** "9:00 PM" style time and "Sat, Dec 5" style date in the venue's zone. */
export function formatVenueClock(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(instant);
}

export function formatVenueDateTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(instant);
}

export function formatMoneyMinor(amountMinor: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}

/**
 * The words the owner agrees to at checkout. Stored with the booking exactly
 * as shown and repeated on the receipt.
 */
export function ownerGuaranteeConsentText(input: {
  readonly capMinor: number;
  readonly currency: string;
  readonly deadline: Date;
  readonly timeZone: string;
}): string {
  const cap = formatMoneyMinor(input.capMinor, input.currency);
  const when = formatVenueDateTime(input.deadline, input.timeZone);
  return `I am paying my own share now. The players I invite each have until ${when} (two hours after the booking ends) to pay theirs. Any share still unpaid then will be charged to my saved payment method automatically, at most ${cap} in total, including any sales tax. If a player pays late, that share is refunded to me.`;
}

// ---------------------------------------------------------------------------
// B. Requests to join outside a match's Duna Rating range
// ---------------------------------------------------------------------------

export type JoinRequestVote = "approve" | "decline";
export type JoinRequestOutcome = "approved" | "declined" | "pending";

export const JOIN_REQUEST_PLAYER_VOTES_NEEDED = 2;
export const JOIN_REQUEST_NOTE_MAX = 140;

/**
 * The owner alone decides, or any two confirmed players other than the
 * requester who agree. The first decision reached wins.
 */
export function joinRequestOutcome(input: {
  readonly ownerPersonId: string;
  readonly requesterPersonId: string;
  readonly confirmedPersonIds: readonly string[];
  /** In the order they were cast. */
  readonly votes: readonly {
    readonly personId: string;
    readonly vote: JoinRequestVote;
  }[];
}): {
  readonly outcome: JoinRequestOutcome;
  readonly decidedBy?: "owner" | "players";
  readonly approvals: number;
  readonly declines: number;
} {
  const confirmed = new Set(input.confirmedPersonIds);
  const seen = new Set<string>();
  let approvals = 0;
  let declines = 0;
  for (const vote of input.votes) {
    if (vote.personId === input.requesterPersonId) continue;
    if (seen.has(vote.personId)) continue;
    seen.add(vote.personId);
    if (vote.personId === input.ownerPersonId) {
      return {
        outcome: vote.vote === "approve" ? "approved" : "declined",
        decidedBy: "owner",
        approvals,
        declines,
      };
    }
    if (!confirmed.has(vote.personId)) continue;
    if (vote.vote === "approve") approvals += 1;
    else declines += 1;
    if (approvals >= JOIN_REQUEST_PLAYER_VOTES_NEEDED) {
      return { outcome: "approved", decidedBy: "players", approvals, declines };
    }
    if (declines >= JOIN_REQUEST_PLAYER_VOTES_NEEDED) {
      return { outcome: "declined", decidedBy: "players", approvals, declines };
    }
  }
  return { outcome: "pending", approvals, declines };
}

export function mayVoteOnJoinRequest(input: {
  readonly voterPersonId: string;
  readonly ownerPersonId: string;
  readonly requesterPersonId: string;
  readonly confirmedPersonIds: readonly string[];
}): boolean {
  if (input.voterPersonId === input.requesterPersonId) return false;
  return (
    input.voterPersonId === input.ownerPersonId ||
    input.confirmedPersonIds.includes(input.voterPersonId)
  );
}

export function outsideRatingRange(input: {
  readonly rating: number;
  readonly minimum: number | null | undefined;
  readonly maximum: number | null | undefined;
}): boolean {
  return (
    (typeof input.minimum === "number" && input.rating < input.minimum) ||
    (typeof input.maximum === "number" && input.rating > input.maximum)
  );
}

/** A junior is shown by first name and last initial. */
export function juniorDisplayName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "Player";
  return `${parts[0]} ${parts[parts.length - 1]!.charAt(0).toUpperCase()}.`;
}

// ---------------------------------------------------------------------------
// C. Open matches: when the court is held, released, locked or cancelled
// ---------------------------------------------------------------------------

const FORMAT_PLAYERS: Record<string, number> = {
  "2s": 4,
  "3s": 6,
  "4s": 8,
  "6s": 12,
  "king-queen": 4,
};

/** Players a format needs on court (two teams). */
export function requiredPlayersForFormat(
  format: string,
  fallbackCapacity?: number,
): number {
  return FORMAT_PLAYERS[format] ?? Math.max(2, fallbackCapacity ?? 4);
}

/**
 * Hours before the start until which a partly filled open match keeps its
 * court. With N players needed and k confirmed:
 *
 * - k = N: locked (no release time);
 * - k < N / 2 (so always with one player): not held;
 * - k = half (rounded up): `halfHoldHours` (12);
 * - k = N − 1: `lastSeatHoldHours` (4);
 * - in between: a straight line between those two, to the minute.
 *
 * Doubles (N = 4): 2 players → 12 h, 3 → 4 h. Fours (N = 8): 4 → 12 h,
 * 5 → 9 h 20, 6 → 6 h 40, 7 → 4 h. Sixes (N = 12): 6 → 12 h … 11 → 4 h.
 */
export function openMatchReleaseHours(input: {
  readonly required: number;
  readonly confirmed: number;
  readonly settings: Pick<
    SharedBookingSettings,
    "halfHoldHours" | "lastSeatHoldHours"
  >;
}): number | "locked" | "not-held" {
  const required = Math.max(2, Math.floor(input.required));
  const confirmed = Math.max(0, Math.floor(input.confirmed));
  if (confirmed >= required) return "locked";
  const half = Math.ceil(required / 2);
  if (confirmed < half || confirmed < 2) return "not-held";
  const lastSeat = required - 1;
  if (lastSeat <= half) {
    // Formats of two or three: the only partial count is "one short".
    return confirmed >= lastSeat
      ? input.settings.lastSeatHoldHours
      : input.settings.halfHoldHours;
  }
  const progress = (confirmed - half) / (lastSeat - half);
  const hours =
    input.settings.halfHoldHours -
    (input.settings.halfHoldHours - input.settings.lastSeatHoldHours) *
      progress;
  return Math.round(hours * 60) / 60;
}

export type OpenMatchCourtState =
  "not-held" | "held" | "released" | "locked" | "cancelled";

export type OpenMatchCancelReason = "not-full" | "no-court";

export interface OpenMatchCourtDecision {
  readonly state: OpenMatchCourtState;
  /** While held: the court is released at this time unless more players join. */
  readonly holdUntil?: Date;
  /** When not full: the match is cancelled at this time unless it fills. */
  readonly cancelAt?: Date;
  readonly cancelReason?: OpenMatchCancelReason;
  /** Players still needed to lock the court. */
  readonly playersNeeded: number;
  /** Players needed to hold (or re-take) a court right now, if that is possible. */
  readonly playersToHold?: number;
}

/**
 * The state an open match's court should be in at `now`. `everHeld`
 * distinguishes "released" (it had a court and lost it) from "not held".
 * `courtAvailable` says whether a court can be held or kept for the time.
 * A private booking opened to the public (`privateOrigin`) never frees its
 * court and is never cancelled by this rule.
 */
export function decideOpenMatchCourt(input: {
  readonly now: Date;
  readonly startsAt: Date;
  readonly required: number;
  readonly confirmed: number;
  readonly holdsCourt: boolean;
  readonly everHeld: boolean;
  readonly courtAvailable: boolean;
  readonly privateOrigin?: boolean;
  readonly settings: SharedBookingSettings;
}): OpenMatchCourtDecision {
  const required = Math.max(2, Math.floor(input.required));
  const playersNeeded = Math.max(0, required - input.confirmed);
  if (input.privateOrigin) {
    return { state: "locked", playersNeeded };
  }
  const cancelAt = new Date(
    input.startsAt.getTime() - input.settings.autoCancelHours * HOUR,
  );
  const release = openMatchReleaseHours({
    required,
    confirmed: input.confirmed,
    settings: input.settings,
  });
  if (release === "locked") {
    if (input.holdsCourt || input.courtAvailable) {
      return { state: "locked", playersNeeded: 0 };
    }
    // Full, but every court went to others while the hold had lapsed.
    return {
      state: "cancelled",
      cancelReason: "no-court",
      playersNeeded: 0,
    };
  }
  if (input.now >= cancelAt) {
    return { state: "cancelled", cancelReason: "not-full", playersNeeded };
  }
  if (!input.holdsCourt && !input.courtAvailable) {
    // Not holding and nothing left to hold: it can no longer be played.
    return { state: "cancelled", cancelReason: "no-court", playersNeeded };
  }
  const lapsedState: OpenMatchCourtState = input.everHeld
    ? "released"
    : "not-held";
  // The smallest count that would hold a court right now (often only a
  // full match once the release times have passed).
  let playersToHold = playersNeeded;
  for (let count = input.confirmed + 1; count < required; count += 1) {
    const hours = openMatchReleaseHours({
      required,
      confirmed: count,
      settings: input.settings,
    });
    if (
      typeof hours === "number" &&
      input.now.getTime() < input.startsAt.getTime() - hours * HOUR
    ) {
      playersToHold = count - input.confirmed;
      break;
    }
  }
  if (release !== "not-held") {
    const holdUntil = new Date(input.startsAt.getTime() - release * HOUR);
    if (input.now < holdUntil) {
      return { state: "held", holdUntil, cancelAt, playersNeeded };
    }
  }
  return { state: lapsedState, cancelAt, playersNeeded, playersToHold };
}

/** One line for a card: the court's state and what would change it. */
export function openMatchCourtLine(input: {
  readonly decision: OpenMatchCourtDecision;
  readonly timeZone: string;
}): string {
  const { decision } = input;
  const players = (count: number) =>
    `${count} more ${count === 1 ? "player" : "players"}`;
  switch (decision.state) {
    case "locked":
      return "Court locked and confirmed.";
    case "held":
      return `Court held until ${formatVenueDateTime(decision.holdUntil!, input.timeZone)}. ${players(decision.playersNeeded)} to lock it.`;
    case "released":
      return `Court released. ${players(decision.playersToHold ?? decision.playersNeeded)} to take one again, if one is free.`;
    case "not-held":
      return `No court held yet. ${players(decision.playersToHold ?? decision.playersNeeded)} to hold one.`;
    case "cancelled":
      return decision.cancelReason === "no-court"
        ? "Cancelled: every court for this time was taken. Everyone is refunded in full."
        : "Cancelled: the match did not fill in time. Everyone is refunded in full.";
  }
}
