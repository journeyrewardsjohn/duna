/**
 * Reach: whether the person has an event today or live, for the card at the
 * top of Play and in Find's results. Pure.
 */
import type { BookingSummary, EventSummary } from "@duna/core";

export interface LiveEventReach {
  /** What `eventDay` opens with: the event's link name, else its id. */
  readonly target: string;
  readonly title: string;
  readonly venueName: string;
  readonly live: boolean;
  /** A junior the day belongs to (the person booked for them). */
  readonly personId?: string;
  readonly personName?: string;
  readonly startsAt: string;
  readonly timezone?: string;
}

const COMPETITION: ReadonlySet<string> = new Set(["tournament", "league"]);

function dayKey(ms: number, timezone?: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(ms));
}

/** Whether `now` falls on a day the event runs, in the event's timezone. */
export function runsToday(
  startsAt: string,
  endsAt: string,
  nowMs: number,
  timezone?: string,
): boolean {
  const today = dayKey(nowMs, timezone);
  return (
    dayKey(Date.parse(startsAt), timezone) <= today &&
    today <= dayKey(Date.parse(endsAt), timezone)
  );
}

/**
 * The person's event that is live or today: a tournament or league they are
 * entered in (or entered a junior in). Live first, then the earliest start.
 */
export function liveEventReach(input: {
  readonly bookings: readonly BookingSummary[];
  readonly events: readonly EventSummary[];
  readonly playerId: string;
  readonly nowMs: number;
}): LiveEventReach | null {
  const found: LiveEventReach[] = [];
  for (const booking of input.bookings) {
    if (!COMPETITION.has(booking.kind) || booking.status === "waitlisted")
      continue;
    const target = booking.sessionSlug ?? booking.sessionId;
    if (!target) continue;
    const event = input.events.find(
      (candidate) =>
        candidate.id === booking.sessionId ||
        candidate.slug === booking.sessionSlug,
    );
    const timezone = booking.venueTimezone ?? event?.timezone;
    const live = event?.live === true;
    if (
      !live &&
      !runsToday(booking.startsAt, booking.endsAt, input.nowMs, timezone)
    )
      continue;
    const people = (booking.participants ?? []).filter(
      (participant) => participant.status !== "cancelled",
    );
    const mine = people.some(
      (participant) => participant.personId === input.playerId,
    );
    const junior = !mine && people.length > 0 ? people[0] : undefined;
    found.push({
      target,
      title: booking.title,
      venueName: booking.venueName,
      live,
      startsAt: booking.startsAt,
      ...(timezone ? { timezone } : {}),
      ...(junior
        ? { personId: junior.personId, personName: junior.displayName }
        : {}),
    });
  }
  found.sort(
    (a, b) =>
      Number(b.live) - Number(a.live) ||
      Date.parse(a.startsAt) - Date.parse(b.startsAt),
  );
  return found[0] ?? null;
}

/** Whether a Find result is an event with a live day to open. */
export function isLiveEvent(
  event: Pick<EventSummary, "kind" | "live">,
): boolean {
  return COMPETITION.has(event.kind) && event.live === true;
}

/** A Find result that is a live event: the link name its day opens with. */
export function liveEventTarget(result: {
  readonly live: boolean;
  readonly title: string;
  readonly item?: { readonly kind: string; readonly href: string };
}): { readonly target: string; readonly title: string } | null {
  if (!result.live || !result.item) return null;
  if (!COMPETITION.has(result.item.kind)) return null;
  const slug = /^\/events\/([^/?#]+)/.exec(result.item.href)?.[1];
  if (!slug) return null;
  try {
    return { target: decodeURIComponent(slug), title: result.title };
  } catch {
    return { target: slug, title: result.title };
  }
}
