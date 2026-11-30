/**
 * Plans' data (M-P8), derived from the bookings the runtime already loads.
 * Pure and unit-tested (`plans-model.test.ts`).
 *
 * The next thing the player is doing comes first, with who they are playing
 * with (the signed-in player always among them: a booking they made shows
 * them in it), where, and until when they can cancel. The cancellation line
 * says only what the booking says: the API's `cancellationDeadline` is when
 * changes close; a booking with nothing paid is free to cancel until then,
 * and a paid one follows the organiser's refund policy (the booking sheet
 * shows it). With no deadline the line sends the player to the booking.
 */
import type { BookingSummary } from "@duna/core";
import { formatTimeRange, zonedParts } from "@duna/tideline-core";

export interface PlanPerson {
  readonly id: string;
  readonly name: string;
  readonly photoUrl?: string;
  /** The signed-in player. */
  readonly me: boolean;
}

export type PlanState = BookingSummary["status"];

export interface PlanItem {
  readonly bookingId: string;
  readonly title: string;
  /** "Today", "Tomorrow", "Sat, Nov 28". */
  readonly day: string;
  /** "3:45 – 5:15 PM" in the venue's time zone. */
  readonly timeRange: string;
  /** "South Bay Volleyball Club · Court 4". */
  readonly place: string;
  readonly state: PlanState;
  readonly stateLabel: string;
  /** Everyone on the booking, the signed-in player first. */
  readonly people: readonly PlanPerson[];
  /** Until when it can be cancelled, in words; see the module note. */
  readonly cancel: string;
  /** "Starts in 2h 05m", "On now", or for past plans "Played Nov 21". */
  readonly when: string;
  /** For the date tile: "SAT" and "28". */
  readonly weekday: string;
  readonly dayOfMonth: string;
  readonly startsAt: string;
  readonly past: boolean;
}

export interface PlansModel {
  readonly next: PlanItem | null;
  /** Upcoming after `next`, soonest first. */
  readonly upcoming: readonly PlanItem[];
  /** Ended, most recent first. */
  readonly past: readonly PlanItem[];
}

export interface PlansInput {
  readonly bookings: readonly BookingSummary[];
  readonly player: {
    readonly id: string;
    readonly displayName: string;
    readonly avatarUrl?: string;
  };
  readonly now: number;
  /** The device's time zone, for bookings without a venue time zone. */
  readonly timeZone: string;
  readonly locale?: string;
}

export const STATE_LABELS: Readonly<Record<PlanState, string>> = {
  confirmed: "Confirmed",
  waitlisted: "On the waitlist",
  "needs-action": "Needs you",
};

const DAY = 86_400_000;

function dayKey(at: number, timeZone: string): number {
  const parts = zonedParts(at, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

/** "Today", "Tomorrow", "Yesterday" or "Sat, Nov 28" in the venue's zone. Pure. */
export function planDay(
  at: number,
  now: number,
  timeZone: string,
  locale = "en-US",
): string {
  const difference = Math.round(
    (dayKey(at, timeZone) - dayKey(now, timeZone)) / DAY,
  );
  if (difference === 0) return "Today";
  if (difference === 1) return "Tomorrow";
  if (difference === -1) return "Yesterday";
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  }).format(new Date(at));
}

function clock(at: number, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(at));
}

/** Everyone on a booking, the signed-in player first and always there. Pure. */
export function planPeople(
  booking: BookingSummary,
  player: PlansInput["player"],
): PlanPerson[] {
  const listed: PlanPerson[] = booking.participants?.length
    ? booking.participants
        .filter(
          (participant) =>
            participant.attendanceStatus !== "cancelled" &&
            participant.status !== "cancelled",
        )
        .map((participant) => ({
          id: participant.personId,
          name: participant.displayName,
          ...(participant.avatarUrl ? { photoUrl: participant.avatarUrl } : {}),
          me: participant.personId === player.id,
        }))
    : booking.participantNames.map((name, index) => ({
        id: `${booking.id}:${index}`,
        name,
        me: name === player.displayName,
      }));
  const others = listed.filter(
    (person) => !person.me && person.name !== player.displayName,
  );
  const me: PlanPerson = {
    id: player.id,
    name: player.displayName,
    ...(player.avatarUrl ? { photoUrl: player.avatarUrl } : {}),
    me: true,
  };
  return [me, ...others];
}

/** Until when the booking can be cancelled, in words. Pure. */
export function cancelLine(
  booking: BookingSummary,
  now: number,
  timeZone: string,
  locale = "en-US",
): string {
  if (booking.canCancel === false) return "Cancellation has closed";
  if (!booking.cancellationDeadline)
    return "Cancellation terms are on the booking";
  const deadline = Date.parse(booking.cancellationDeadline);
  if (Number.isNaN(deadline)) return "Cancellation terms are on the booking";
  if (deadline <= now) return "Cancellation has closed";
  const when = `${planDay(deadline, now, timeZone, locale)}, ${clock(deadline, timeZone, locale)}`;
  const free =
    booking.paymentStatus === "free" ||
    (booking.paymentStatus === undefined && booking.amount.amountMinor === 0);
  return free
    ? `Free to cancel until ${when}`
    : `Cancel until ${when} · refunds follow the organiser's policy`;
}

function countdown(start: number, end: number, now: number): string {
  if (now >= start && now < end) return "On now";
  const minutes = Math.max(0, Math.round((start - now) / 60_000));
  if (minutes < 60) return `Starts in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return `Starts in ${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  const days = Math.round(hours / 24);
  return `In ${days} day${days === 1 ? "" : "s"}`;
}

function planItem(
  booking: BookingSummary,
  input: PlansInput,
  locale: string,
): PlanItem {
  const timeZone = booking.venueTimezone ?? input.timeZone;
  const start = Date.parse(booking.startsAt);
  const end = Date.parse(booking.endsAt);
  const past = end <= input.now;
  const day = planDay(start, input.now, timeZone, locale);
  return {
    bookingId: booking.id,
    title: booking.title,
    day,
    timeRange: formatTimeRange(start, end, { locale, timeZone }).text,
    place: [
      booking.organization?.name,
      booking.court?.name ?? booking.venueName,
    ]
      .filter(Boolean)
      .join(" · "),
    state: booking.status,
    stateLabel: STATE_LABELS[booking.status],
    people: planPeople(booking, input.player),
    cancel: past ? "" : cancelLine(booking, input.now, timeZone, locale),
    when: past ? `Played ${day}` : countdown(start, end, input.now),
    weekday: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone })
      .format(new Date(start))
      .toUpperCase(),
    dayOfMonth: new Intl.DateTimeFormat(locale, {
      day: "numeric",
      timeZone,
    }).format(new Date(start)),
    startsAt: booking.startsAt,
    past,
  };
}

/** Next, the rest coming up, and past plans. Pure. */
export function buildPlans(input: PlansInput): PlansModel {
  const locale = input.locale ?? "en-US";
  const items = input.bookings.map((booking) =>
    planItem(booking, input, locale),
  );
  const coming = items
    .filter((item) => !item.past)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const past = items
    .filter((item) => item.past)
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  return { next: coming[0] ?? null, upcoming: coming.slice(1), past };
}

/** "You, Theo and Elena" / "You, Theo and 2 more" / "Just you". Pure. */
export function peopleLine(people: readonly PlanPerson[]): string {
  const names = people.map((person) =>
    person.me ? "You" : (person.name.split(/\s+/)[0] ?? person.name),
  );
  if (names.length <= 1) return "Just you so far";
  if (names.length <= 3)
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}
