/**
 * Shared court bookings, join requests and open-match court state (SPLIT):
 * the words and the order the Player screens show. Pure; tested in
 * `shared-booking-model.test.ts`.
 *
 * The server decides every amount, deadline and rule. This file only turns
 * what it sent into words: a countdown to an instant the server gave, a
 * share's state as a word with an icon, which booking needs the person
 * first. Nothing here computes a share, a deadline or who may do what.
 */
import {
  formatMoneyMinor,
  formatVenueClock,
  formatVenueDateTime,
  JOIN_REQUEST_NOTE_MAX,
  sharedBookingRules,
} from "@duna/core";
import type { GlyphName } from "@duna/ui/native";
import type { DunaApiClient } from "../../../mobile-api";

type SharedApi = DunaApiClient["player"]["sharedBookings"];
export type SharedBooking = Awaited<ReturnType<SharedApi["booking"]["query"]>>;
export type SharedShare = SharedBooking["shares"][number];
export type MatchStatus = Awaited<ReturnType<SharedApi["match"]["query"]>>;
export type MatchCourt = NonNullable<MatchStatus["court"]>;
export type JoinRequest = Awaited<
  ReturnType<SharedApi["joinRequests"]["query"]>
>[number];
export type SharedNotice = Awaited<
  ReturnType<SharedApi["notices"]["query"]>
>[number];

export type ChipTone = "neutral" | "ok" | "warn";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * The time left until an instant the server gave, in words. Only a
 * countdown: the instant is never moved or derived. Pure.
 */
export function countdownWords(deadlineAt: string, nowMs: number): string {
  const left = new Date(deadlineAt).getTime() - nowMs;
  if (!Number.isFinite(left)) return "";
  if (left <= 0) return "Deadline passed";
  if (left < MINUTE) return "Under a minute left";
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / HOUR);
  const minutes = Math.floor((left % HOUR) / MINUTE);
  if (days > 0) return `${days} d ${hours} h left`;
  if (hours > 0) return `${hours} h ${minutes} min left`;
  return `${minutes} min left`;
}

/** How often a countdown needs to tick to stay true. Pure. */
export function countdownTickMs(deadlineAt: string, nowMs: number): number {
  const left = new Date(deadlineAt).getTime() - nowMs;
  return left > 0 && left < HOUR ? 1_000 : 30_000;
}

/** "Sat, Dec 5, 9:00 PM PST": the exact time in the venue's zone. Pure. */
export function venueTime(instant: string, timeZone: string): string {
  return formatVenueDateTime(new Date(instant), timeZone);
}

/** "Sat, Dec 5, 6:00 PM PST to 7:30 PM". Pure. */
export function bookingWhen(booking: {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timeZone: string;
}): string {
  return `${venueTime(booking.startsAt, booking.timeZone)} to ${formatVenueClock(new Date(booking.endsAt), booking.timeZone)}`;
}

const ACTION_ORDER: Readonly<
  Record<SharedBooking["nextAction"]["kind"], number>
> = {
  "pay-balance": 0,
  "pay-share": 1,
  nudge: 2,
  invite: 3,
  none: 4,
};

/**
 * Most urgent first: what the person must pay, then what they can chase,
 * then the nearest deadline, then the nearest game. Pure.
 */
export function byUrgency(
  bookings: readonly SharedBooking[],
): readonly SharedBooking[] {
  const instant = (value: string | undefined) =>
    value ? new Date(value).getTime() : Number.POSITIVE_INFINITY;
  return [...bookings].sort(
    (a, b) =>
      ACTION_ORDER[a.nextAction.kind] - ACTION_ORDER[b.nextAction.kind] ||
      instant(a.shareDeadlineAt) - instant(b.shareDeadlineAt) ||
      instant(a.startsAt) - instant(b.startsAt),
  );
}

export interface ShareRow {
  readonly key: string;
  readonly name: string;
  /** Absent when the server did not say (never guessed). */
  readonly state?: { readonly word: string; readonly icon: GlyphName };
  readonly tone: ChipTone;
  /** Absent when the server sent no amount (never shown as zero). */
  readonly amount?: string;
  readonly label: string;
}

const SHARE_STATE: Readonly<
  Record<
    NonNullable<SharedShare["state"]>,
    { readonly word: string; readonly icon: GlyphName; readonly tone: ChipTone }
  >
> = {
  paid: { word: "Paid", icon: "success", tone: "ok" },
  unpaid: { word: "Not paid yet", icon: "schedule", tone: "warn" },
  paying: { word: "Paying now", icon: "pay", tone: "neutral" },
  removed: { word: "Removed", icon: "close", tone: "neutral" },
  covered: { word: "Covered by the booker", icon: "verified", tone: "neutral" },
};

/** One person's share as a row: a name, a word with an icon, an amount. Pure. */
export function shareRow(share: SharedShare, currency: string): ShareRow {
  const state = share.state ? SHARE_STATE[share.state] : undefined;
  const name = share.isViewer
    ? `${share.displayName} (you)`
    : share.owner
      ? `${share.displayName} (booked it)`
      : share.displayName;
  const amount =
    share.shareMinor === undefined
      ? undefined
      : formatMoneyMinor(share.shareMinor, currency);
  return {
    key: share.participantId,
    name,
    ...(state ? { state: { word: state.word, icon: state.icon } } : {}),
    tone: state?.tone ?? "neutral",
    ...(amount ? { amount } : {}),
    label: [name, state?.word, amount].filter(Boolean).join(", "),
  };
}

/** "2 of 4 paid", only when the server sent both counts. Pure. */
export function paidTally(booking: SharedBooking): string | undefined {
  if (booking.paidCount === undefined || booking.unpaidCount === undefined)
    return undefined;
  return `${booking.paidCount} of ${booking.paidCount + booking.unpaidCount} paid`;
}

/**
 * The shares the owner sees a Remove control beside. The server decides
 * whether a removal is allowed and answers in words when it is not. Pure.
 */
export function removableShares(
  booking: SharedBooking,
): readonly SharedShare[] {
  if (booking.viewerRole !== "owner") return [];
  return booking.shares.filter(
    (share) => !share.owner && !share.isViewer && share.state === "unpaid",
  );
}

/**
 * What the owner confirms before removing a player who has not paid: the
 * share (when the server sent its amount) stays with the owner and is
 * charged at the deadline the server gave. Pure.
 */
export function removeWords(
  booking: Pick<SharedBooking, "currency" | "shareDeadlineAt" | "timeZone">,
  share: Pick<SharedShare, "displayName" | "shareMinor">,
): { readonly title: string; readonly body: string } {
  const amount =
    share.shareMinor === undefined
      ? undefined
      : formatMoneyMinor(share.shareMinor, booking.currency);
  const theirs = amount ? `Their ${amount} share` : "Their share";
  return {
    title: `Remove ${share.displayName}?`,
    body: booking.shareDeadlineAt
      ? `${theirs} stays with you and is charged at ${venueTime(booking.shareDeadlineAt, booking.timeZone)} if nobody pays it.`
      : `${theirs} stays with you if nobody pays it.`,
  };
}

/**
 * Whether the booking screen offers "Open this match to the public": the
 * owner of a confirmed booking whose match is not public yet. (The server
 * decides and refuses in words otherwise.) Pure.
 */
export function canOpenToPublic(booking: SharedBooking): boolean {
  return (
    booking.viewerRole === "owner" &&
    booking.bookingStatus === "confirmed" &&
    booking.match !== undefined &&
    booking.match.visibility !== "public" &&
    !booking.openedToPublic
  );
}

/**
 * One of Duna's own open-match rules, as question and answer, for a
 * confirmation sheet: `held` (when a court is held and released) or
 * `public` (a private court opened to the public stays booked). The words
 * are `sharedBookingRules()`'s; none is written here. Pure.
 */
export function openMatchRule(
  which: "held" | "public",
): { readonly question: string; readonly answer: string } | undefined {
  const questions =
    sharedBookingRules().find((section) => section.id === "open-matches")
      ?.questions ?? [];
  const pattern =
    which === "held" ? /held, and when is it released/i : /to the public/i;
  return questions.find((entry) => pattern.test(entry.question));
}

/** The primary button's words: the server's label, with its amount. Pure. */
export function actionLabel(booking: SharedBooking): string {
  const { label, amountMinor } = booking.nextAction;
  if (amountMinor === undefined) return label;
  const amount = formatMoneyMinor(amountMinor, booking.currency);
  return label.includes(amount) ? label : `${label} · ${amount}`;
}

/** The server's words for a refusal, or a fallback that still helps. Pure. */
export function serverMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message.trim()
    ? reason.message
    : fallback;
}

/**
 * A refused join the server says may be asked for instead (its
 * `canRequestToJoin`). Read from the error as sent; never inferred from the
 * message. Pure.
 */
export function canRequestToJoin(reason: unknown): boolean {
  const error = reason as
    | {
        readonly data?: Record<string, unknown> | null;
        readonly shape?: { readonly data?: Record<string, unknown> } | null;
        readonly cause?: unknown;
      }
    | null
    | undefined;
  const places = [
    error?.data,
    error?.data?.details,
    error?.data?.cause,
    error?.shape?.data,
    error?.cause,
    (error?.cause as { readonly details?: unknown } | undefined)?.details,
  ];
  return places.some(
    (place) =>
      typeof place === "object" &&
      place !== null &&
      (place as { readonly canRequestToJoin?: unknown }).canRequestToJoin ===
        true,
  );
}

/** A note to the host: trimmed, at most the server's limit. Pure. */
export function requestNote(text: string): string | undefined {
  const note = text.trim().slice(0, JOIN_REQUEST_NOTE_MAX);
  return note.length > 0 ? note : undefined;
}

export function noteCount(text: string): string {
  return `${text.length} of ${JOIN_REQUEST_NOTE_MAX}`;
}

const COURT_STATE: Readonly<
  Record<
    MatchCourt["state"],
    { readonly word: string; readonly icon: GlyphName; readonly tone: ChipTone }
  >
> = {
  "not-held": { word: "No court yet", icon: "court", tone: "neutral" },
  held: { word: "Court held", icon: "schedule", tone: "ok" },
  released: { word: "Court released", icon: "alert", tone: "warn" },
  locked: { word: "Court locked in", icon: "success", tone: "ok" },
  cancelled: { word: "Cancelled", icon: "close", tone: "neutral" },
};

export interface CourtFacts {
  readonly chip: (typeof COURT_STATE)[MatchCourt["state"]];
  /** The server's own sentence. */
  readonly line: string;
  readonly players: string;
  /** "Held until Sat, Dec 5, 9:00 PM PST", when the server sent a time. */
  readonly heldUntil?: string;
  /** The auto-cancel time, when the match is at risk. */
  readonly cancels?: string;
  readonly label: string;
}

/** The court of an open match, as the server described it. Pure. */
export function courtFacts(court: MatchCourt): CourtFacts {
  const chip = COURT_STATE[court.state];
  const players =
    court.playersNeeded > 0
      ? `${court.confirmedPlayers} of ${court.requiredPlayers} players in · ${court.playersNeeded} needed`
      : `${court.confirmedPlayers} of ${court.requiredPlayers} players in`;
  const heldUntil =
    court.state === "held" && court.holdUntil
      ? `Held until ${venueTime(court.holdUntil, court.timeZone)}`
      : undefined;
  const cancels =
    court.cancelAt && court.state !== "locked" && court.state !== "cancelled"
      ? `Cancels automatically ${venueTime(court.cancelAt, court.timeZone)} ${
          court.cancelReason === "no-court"
            ? "if no court is held"
            : "if it is not full"
        }`
      : undefined;
  return {
    chip,
    line: court.line,
    players,
    ...(heldUntil ? { heldUntil } : {}),
    ...(cancels ? { cancels } : {}),
    label: [chip.word, court.courtName, court.line, players, heldUntil, cancels]
      .filter(Boolean)
      .join(". "),
  };
}

/**
 * A match nobody is in yet (made a moment ago: no players, no court held):
 * what its screen says above "Pay your place". Nobody in means the person
 * looking is not in either; once anyone has paid, the court card and the
 * match's own page take over. Absent for every other match. Pure.
 */
export function newMatchWords(
  court: MatchCourt | undefined,
): string | undefined {
  if (
    !court ||
    court.origin !== "open" ||
    court.state !== "not-held" ||
    court.confirmedPlayers !== 0
  )
    return undefined;
  return `Nobody is in yet. Every player pays a place to join, you included; it takes ${court.requiredPlayers} players.`;
}

/** A join request for the person looking at it. Pure. */
export function requestView(request: JoinRequest): {
  readonly title: string;
  readonly meta: string;
  readonly status: { readonly word: string; readonly tone: ChipTone };
  readonly outcome: "approved" | "declined" | "closed" | "waiting";
} {
  const name = request.viewerIsRequester
    ? "Your request"
    : request.requester.displayName;
  const rating = `Sand Rating ${request.rating.toFixed(2)}`;
  const range = request.ratingRange
    ? `match is ${request.ratingRange[0].toFixed(2)} to ${request.ratingRange[1].toFixed(2)}`
    : undefined;
  const outcome =
    request.status === "approved"
      ? "approved"
      : request.status === "declined"
        ? "declined"
        : request.status === "requested"
          ? "waiting"
          : "closed";
  const status =
    outcome === "approved"
      ? { word: "Approved", tone: "ok" as const }
      : outcome === "declined"
        ? { word: "Not this time", tone: "neutral" as const }
        : outcome === "closed"
          ? {
              word: request.status === "expired" ? "Expired" : "Withdrawn",
              tone: "neutral" as const,
            }
          : { word: request.tally, tone: "warn" as const };
  return {
    title: `${name} · ${request.matchTitle}`,
    meta: [rating, range].filter(Boolean).join(" · "),
    status,
    outcome,
  };
}

/** Requests the person may still answer come first, newest first. Pure. */
export function orderRequests(
  requests: readonly JoinRequest[],
): readonly JoinRequest[] {
  return [...requests].sort(
    (a, b) =>
      Number(b.mayDecide) - Number(a.mayDecide) ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * A push about a shared booking (`data.type === "duna.shared-booking"`):
 * the link it opens. Pure.
 */
export function sharedBookingPushLink(data: unknown): string | undefined {
  const fields = data as
    { readonly type?: unknown; readonly deepLink?: unknown } | null | undefined;
  if (fields?.type !== "duna.shared-booking") return undefined;
  return typeof fields.deepLink === "string" &&
    fields.deepLink.startsWith("duna://")
    ? fields.deepLink
    : undefined;
}

/** Unread first, then newest. Pure. */
export function orderNotices(
  notices: readonly SharedNotice[],
): readonly SharedNotice[] {
  return [...notices].sort(
    (a, b) =>
      Number(a.read) - Number(b.read) ||
      new Date(b.at).getTime() - new Date(a.at).getTime(),
  );
}

export function unreadNoticeIds(
  notices: readonly SharedNotice[],
): readonly string[] {
  return notices.filter((notice) => !notice.read).map((notice) => notice.id);
}
