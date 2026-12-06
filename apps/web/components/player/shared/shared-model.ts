/**
 * Shared court bookings, join requests and open-match courts on the player
 * web app: the pure parts. Nothing here decides a rule, an amount or a
 * deadline: those arrive from the server (`player.sharedBookings.*`). This
 * file only orders what was sent, names a state in words and turns a given
 * instant into a countdown. Tested in `shared-model.test.ts`.
 */
import type {
  JoinRequestOutput,
  MatchStatusOutput,
  SharedBookingStatusOutput,
  SharedNoticeOutput,
} from "@duna/api";

export type SharedBooking = SharedBookingStatusOutput;
export type JoinRequest = JoinRequestOutput;
export type SharedNotice = SharedNoticeOutput;
export type Share = SharedBooking["shares"][number];
export type ShareState = NonNullable<Share["state"]>;

/** What needs the person soonest comes first. */
const ACTION_RANK: Readonly<
  Record<SharedBooking["nextAction"]["kind"], number>
> = {
  "pay-balance": 0,
  "pay-share": 1,
  nudge: 2,
  invite: 3,
  none: 4,
};

/** Most urgent first: by the action asked for, then by the nearest deadline. */
export function byUrgency(
  bookings: readonly SharedBooking[],
): readonly SharedBooking[] {
  const deadline = (booking: SharedBooking) =>
    Date.parse(
      booking.settlement?.graceEndsAt ??
        booking.shareDeadlineAt ??
        booking.endsAt,
    );
  return [...bookings].sort(
    (a, b) =>
      ACTION_RANK[a.nextAction.kind] - ACTION_RANK[b.nextAction.kind] ||
      deadline(a) - deadline(b),
  );
}

export interface ShareStateWords {
  readonly label: string;
  readonly icon: "check" | "clock" | "close" | "info";
  readonly tone: "positive" | "attention" | "neutral";
}

const SHARE_WORDS: Readonly<Record<ShareState, ShareStateWords>> = {
  paid: { label: "Paid", icon: "check", tone: "positive" },
  unpaid: { label: "Not paid yet", icon: "clock", tone: "attention" },
  paying: { label: "Paying now", icon: "clock", tone: "attention" },
  covered: { label: "Covered by the owner", icon: "info", tone: "neutral" },
  removed: { label: "Removed", icon: "close", tone: "neutral" },
};

/** A share's state as a small icon and a word; absent when the server sent none. */
export function shareStateWords(
  state: Share["state"],
): ShareStateWords | undefined {
  return state ? SHARE_WORDS[state] : undefined;
}

/**
 * The time left to a given instant, in words that stay short: "2 d 4 h",
 * "3 h 12 min", "12 min 05 s", then "Time is up". A countdown to the
 * server's instant only; it never moves the instant.
 */
export function countdownWords(untilMs: number, nowMs: number): string {
  const left = Math.floor((untilMs - nowMs) / 1_000);
  if (!Number.isFinite(left) || left <= 0) return "Time is up";
  const days = Math.floor(left / 86_400);
  const hours = Math.floor((left % 86_400) / 3_600);
  const minutes = Math.floor((left % 3_600) / 60);
  const seconds = left % 60;
  if (days > 0) return `${days} d ${hours} h left`;
  if (hours > 0) return `${hours} h ${minutes} min left`;
  return `${minutes} min ${String(seconds).padStart(2, "0")} s left`;
}

/** How often a countdown needs to redraw: each second in the last hour. */
export function countdownTickMs(untilMs: number, nowMs: number): number {
  return untilMs - nowMs <= 3_600_000 ? 1_000 : 30_000;
}

/** The instant a card counts down to, and what it is called. */
export function countdownTarget(
  booking: SharedBooking,
): { readonly at: string; readonly label: string } | undefined {
  const owes =
    booking.settlement?.status === "action-required" ||
    booking.settlement?.status === "owed";
  if (owes && booking.settlement?.graceEndsAt) {
    return { at: booking.settlement.graceEndsAt, label: "Pay by" };
  }
  if (booking.settlement) return undefined;
  if (booking.afterDeadline) {
    return booking.latePayUntil
      ? { at: booking.latePayUntil, label: "Late payment open until" }
      : undefined;
  }
  return booking.shareDeadlineAt
    ? { at: booking.shareDeadlineAt, label: "Shares are due" }
    : undefined;
}

/**
 * The pickup session a match conversation belongs to: its context is
 * `{ type: "match", id: "pickup-<pickupSessionId>" }`. Undefined for every
 * other conversation.
 */
export function matchConversationSessionId(
  context: { readonly type: string; readonly id: string } | undefined,
): string | undefined {
  const id =
    context?.type === "match" && context.id.startsWith("pickup-")
      ? context.id.slice("pickup-".length)
      : undefined;
  return id &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ? id
    : undefined;
}

export interface AnchoredRequests {
  /** Requests to show right after a message, by that message's id. */
  readonly after: ReadonlyMap<string, readonly JoinRequest[]>;
  /** Requests whose message is not on screen: shown after the last one. */
  readonly atEnd: readonly JoinRequest[];
}

/**
 * Where each request card sits in its match's conversation: after the
 * system message that announced it (`messageId`), or at the end when that
 * message is not among those loaded. Only requests of this conversation.
 */
export function anchorRequests(
  requests: readonly JoinRequest[],
  conversationId: string,
  messageIds: readonly string[],
): AnchoredRequests {
  const known = new Set(messageIds);
  const after = new Map<string, JoinRequest[]>();
  const atEnd: JoinRequest[] = [];
  for (const request of requests) {
    if (request.conversationId !== conversationId) continue;
    if (request.messageId && known.has(request.messageId)) {
      const list = after.get(request.messageId) ?? [];
      list.push(request);
      after.set(request.messageId, list);
    } else {
      atEnd.push(request);
    }
  }
  return { after, atEnd };
}

/** The address of a request's (or a notice's) own match conversation. */
export function conversationHref(conversationId: string): string {
  return `/app/messages?thread=${encodeURIComponent(conversationId)}`;
}

/**
 * "Pay your place": the one action on an open match at a club court whose
 * places are paid, while nobody is in it yet or the server says the viewer
 * has a place to confirm. Everyone pays the same place price through the
 * match checkout. Undefined for every other match.
 */
export function matchPlaceAction(
  status: MatchStatusOutput,
  event: {
    readonly slug: string;
    readonly price: { readonly amountMinor: number };
  },
): { readonly label: string; readonly href: string } | undefined {
  const court = status.court;
  if (!court || court.origin !== "open" || event.price.amountMinor <= 0) {
    return undefined;
  }
  if (court.state === "locked" || court.state === "cancelled") {
    return undefined;
  }
  return court.confirmedPlayers === 0 ||
    status.nextAction.kind === "confirm-place"
    ? {
        label: "Pay your place",
        href: `/app/checkout/${encodeURIComponent(event.slug)}`,
      }
    : undefined;
}

/** A request's state in a word, for the requester and for those deciding. */
export function requestStateWords(request: JoinRequest): {
  readonly label: string;
  readonly tone: "ok" | "warn" | "neutral";
} {
  switch (request.status) {
    case "approved":
      return { label: "Approved", tone: "ok" };
    case "declined":
      return { label: "Declined", tone: "neutral" };
    case "expired":
      return { label: "Expired", tone: "neutral" };
    case "cancelled":
      return { label: "Withdrawn", tone: "neutral" };
    default:
      return { label: "Waiting for an answer", tone: "warn" };
  }
}

/** "3.0 to 4.0", as the server sent the range. */
export function ratingRangeWords(
  range: JoinRequest["ratingRange"],
): string | undefined {
  if (!range) return undefined;
  return `${range[0].toFixed(1)} to ${range[1].toFixed(1)}`;
}

/**
 * Where a notice opens on the web. The server's `deepLink` is the native
 * address; the web one is built from the ids it sent beside it.
 */
export function noticeHref(notice: SharedNotice): string {
  // A request sits in its match's own conversation; without one (the owner
  // is alone, or a junior is in the match) it is on the match itself.
  if (notice.conversationId) return conversationHref(notice.conversationId);
  if (notice.pickupSessionId) {
    return `/events/pickup-${notice.pickupSessionId}`;
  }
  return notice.bookingId
    ? `/app/play#shared-${notice.bookingId}`
    : "/app/play";
}

/** "5 min ago", "3 h ago", then the date; for the Updates list. */
export function agoWords(at: string, nowMs: number): string {
  const minutes = Math.floor((nowMs - Date.parse(at)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(at));
}
