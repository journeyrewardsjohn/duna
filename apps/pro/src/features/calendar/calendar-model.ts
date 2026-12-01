/**
 * The calendar's words and dates, pure: which days a view shows, which
 * entries fall on a day, what a row says and what a screen reader hears.
 * No React and no network, so the screen and the tests read the same rules.
 *
 * Money: a calendar entry carries no amount and nothing here derives one.
 * The row a person sees is built only from the fields named in `rowView`
 * (docs/product/money-visibility.md: a coach and a scorer see no club
 * money; the calendar shows none to anyone).
 */
import { addDays, parseIsoDate, toIsoDate } from "@duna/tideline-core";
import type { GlyphName } from "@duna/ui/native/icons";
import {
  calendarDateKey,
  formatCalendarTime,
} from "../../shared/calendar-time";
import { entryLabel } from "./calendar-format";
import type {
  CalendarResourceFilter,
  ProCalendarEntry,
} from "./calendar-types";

export type CalendarView = "agenda" | "week" | "month";

export const CALENDAR_VIEWS: readonly {
  readonly value: CalendarView;
  readonly label: string;
}[] = [
  { value: "agenda", label: "Agenda" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

export const RESOURCE_FILTERS: readonly {
  readonly value: CalendarResourceFilter;
  readonly label: string;
}[] = [
  { value: "all", label: "Everything" },
  { value: "courts", label: "By court" },
  { value: "coaches", label: "By coach" },
];

/** The hours a one-time block can start at, as minutes after midnight. */
export const BLOCK_START_MINUTES: readonly number[] = [
  6, 8, 10, 12, 14, 16, 18, 20,
].map((hour) => hour * 60);
export const BLOCK_DURATIONS: readonly number[] = [30, 60, 90, 120];
/** A recurring block applies for this many days from the chosen day. */
export const RECURRING_DAYS = 90;

/** An ISO date moved by whole days ("2026-12-01", 7 → "2026-12-08"). */
export function shiftDate(date: string, days: number): string {
  const civil = parseIsoDate(date);
  return civil ? toIsoDate(addDays(civil, days)) : date;
}

function weekday(date: string): number {
  const civil = parseIsoDate(date);
  return civil
    ? new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay()
    : 0;
}

/** The seven days (Sunday first) of the week a date is in. */
export function weekOf(date: string): string[] {
  const start = shiftDate(date, -weekday(date));
  return Array.from({ length: 7 }, (_, index) => shiftDate(start, index));
}

export interface MonthCell {
  readonly date: string;
  readonly day: number;
  /** False for the days of the months before and after that fill a week. */
  readonly inMonth: boolean;
}

/** The weeks (Sunday first) that cover the month a date is in. */
export function monthWeeks(date: string): MonthCell[][] {
  const civil = parseIsoDate(date);
  if (!civil) return [];
  const first = toIsoDate({ ...civil, day: 1 });
  const weeks: MonthCell[][] = [];
  let cursor = shiftDate(first, -weekday(first));
  for (let week = 0; week < 6; week += 1) {
    const cells = Array.from({ length: 7 }, (_, index) => {
      const day = shiftDate(cursor, index);
      const at = parseIsoDate(day)!;
      return {
        date: day,
        day: at.day,
        inMonth: at.month === civil.month && at.year === civil.year,
      };
    });
    if (week > 0 && !cells.some((cell) => cell.inMonth)) break;
    weeks.push(cells);
    cursor = shiftDate(cursor, 7);
  }
  return weeks;
}

/** The same day of the month before or after (the last day when it is shorter). */
export function shiftMonth(date: string, months: number): string {
  const civil = parseIsoDate(date);
  if (!civil) return date;
  const target = new Date(Date.UTC(civil.year, civil.month - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return toIsoDate({
    year: target.getUTCFullYear(),
    month: target.getUTCMonth() + 1,
    day: Math.min(civil.day, last),
  });
}

/** Earlier or later by one step of the view: a day's week, or a month. */
export function stepDate(
  date: string,
  view: CalendarView,
  direction: -1 | 1,
): string {
  return view === "month"
    ? shiftMonth(date, direction)
    : shiftDate(date, 7 * direction);
}

function format(date: string, options: Intl.DateTimeFormatOptions): string {
  const civil = parseIsoDate(date);
  if (!civil) return date;
  return new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(civil.year, civil.month - 1, civil.day, 12)));
}

/** "Tuesday, December 1". */
export function longDate(date: string): string {
  return format(date, { weekday: "long", month: "long", day: "numeric" });
}

/** "December 1, 2026". */
export function fullDate(date: string): string {
  return format(date, { month: "long", day: "numeric", year: "numeric" });
}

/** "December 2026". */
export function monthTitle(date: string): string {
  return format(date, { month: "long", year: "numeric" });
}

/** Everything / only what has a court / only what has a coach. */
export function filterEntries(
  entries: readonly ProCalendarEntry[],
  filter: CalendarResourceFilter,
): ProCalendarEntry[] {
  return entries.filter((entry) =>
    filter === "courts"
      ? Boolean(entry.courtId)
      : filter === "coaches"
        ? Boolean(entry.coachPersonId)
        : true,
  );
}

/** One day's entries in the club's time zone, earliest first. */
export function entriesOn(
  entries: readonly ProCalendarEntry[],
  date: string,
  timezone: string,
): ProCalendarEntry[] {
  return entries
    .filter(
      (entry) => calendarDateKey(new Date(entry.startsAt), timezone) === date,
    )
    .sort(
      (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
    );
}

/** How many entries start on each day, by ISO date. */
export function countsByDay(
  entries: readonly ProCalendarEntry[],
  timezone: string,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const key = calendarDateKey(new Date(entry.startsAt), timezone);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** "3 on the calendar", "nothing scheduled". */
export function dayCountWords(count: number): string {
  return count === 0
    ? "nothing scheduled"
    : count === 1
      ? "1 on the calendar"
      : `${count} on the calendar`;
}

export function isBlock(entry: Pick<ProCalendarEntry, "sourceType">): boolean {
  return (
    entry.sourceType === "operator-block" || entry.sourceType === "busy-block"
  );
}

/** "4 of 8 coming", "4 coming", "Open": never "0/0". */
export function comingWords(
  entry: Pick<ProCalendarEntry, "participantCount" | "capacity">,
): string {
  if (entry.capacity > 0)
    return `${entry.participantCount} of ${entry.capacity} coming`;
  return entry.participantCount > 0
    ? `${entry.participantCount} coming`
    : "Open";
}

function sentence(value: string): string {
  return value ? value[0]!.toUpperCase() + value.slice(1) : value;
}

/** A status the server sent as a slug, in words ("payment-pending" → "Payment pending"). */
export function statusWords(status: string): string {
  return sentence(status.replaceAll(/[-_]+/g, " ").trim());
}

export function entryIcon(
  entry: Pick<ProCalendarEntry, "sourceType" | "status">,
): GlyphName {
  if (entry.sourceType === "operator-block") return "block";
  if (entry.sourceType === "busy-block") return "clock";
  if (entry.sourceType === "booking") return "court";
  if (entry.sourceType === "pickup") return "ball";
  return "schedule";
}

export interface WeatherPoint {
  readonly startsAt: string;
  readonly icon?: string;
  readonly temperatureC?: number;
}

/** The forecast point nearest a start time. */
export function nearestWeather<T extends WeatherPoint>(
  hourly: readonly T[] | undefined,
  startsAt: string,
): T | undefined {
  if (!hourly?.length) return undefined;
  const at = Date.parse(startsAt);
  return hourly.reduce((best, point) =>
    Math.abs(Date.parse(point.startsAt) - at) <
    Math.abs(Date.parse(best.startsAt) - at)
      ? point
      : best,
  );
}

/** The forecast as a mark with words: "Clear, 72°" (never a mark alone). */
export function weatherView(point: WeatherPoint | undefined): {
  readonly glyph: GlyphName | null;
  readonly words: string;
} | null {
  if (!point) return null;
  const sky: readonly [GlyphName | null, string] =
    point.icon === "clear" || point.icon === "mostly-clear"
      ? ["full-sun", "Clear"]
      : point.icon === "partly-cloudy"
        ? ["full-sun", "Partly cloudy"]
        : point.icon === "rain" || point.icon === "drizzle"
          ? ["rain", "Rain"]
          : point.icon === "storm"
            ? ["lightning", "Storm"]
            : point.icon === "snow"
              ? [null, "Snow"]
              : point.icon === "fog"
                ? [null, "Fog"]
                : [null, "Cloudy"];
  const degrees =
    point.temperatureC === undefined
      ? ""
      : `${Math.round((point.temperatureC * 9) / 5 + 32)}°`;
  return {
    glyph: sky[0],
    words: [sky[1], degrees].filter(Boolean).join(", "),
  };
}

export interface CalendarRow {
  readonly id: string;
  readonly icon: GlyphName;
  readonly start: string;
  readonly end: string;
  /** "Clinic", "Blocked time". */
  readonly kind: string;
  readonly title: string;
  /** "Court 2 · Coach Sam · 4 of 8 coming". */
  readonly meta: string;
  readonly blocked: boolean;
  /** A session opens its own screen; the rest open the details sheet. */
  readonly opens: "session" | "details";
  /** Everything a screen reader hears for the row. */
  readonly spoken: string;
}

/**
 * What one calendar row says. Built from these fields only: the time, the
 * kind, the title, the place, the coach and the count of people. No amount
 * is read from the entry, whatever else the answer carried.
 */
export function rowView(
  entry: ProCalendarEntry,
  timezone: string,
  weather?: WeatherPoint,
): CalendarRow {
  const blocked = isBlock(entry);
  const start = formatCalendarTime(entry.startsAt, timezone);
  const end = formatCalendarTime(entry.endsAt, timezone);
  const kind = sentence(entryLabel(entry));
  const meta = [
    entry.courtName ?? entry.venueName,
    entry.coachName,
    blocked ? statusWords(entry.status) : comingWords(entry),
  ]
    .filter(Boolean)
    .join(" · ");
  const forecast = blocked ? null : weatherView(weather);
  return {
    id: entry.id,
    icon: entryIcon(entry),
    start,
    end,
    kind,
    title: entry.title,
    meta,
    blocked,
    opens: entry.sourceType === "session" ? "session" : "details",
    spoken: [
      `${start} to ${end}`,
      kind,
      entry.title,
      meta.replaceAll(" · ", ", "),
      forecast?.words,
    ]
      .filter(Boolean)
      .join(". "),
  };
}

/** "12:00 PM – 3:00 PM" from minutes after midnight. */
export function minuteRange(startsAtMinute: number, endsAtMinute: number) {
  const clock = (minute: number) =>
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2026, 0, 1, 0, minute)));
  return `${clock(startsAtMinute)} – ${clock(endsAtMinute)}`;
}

/** The note saved with a block when the person wrote none. */
export function blockReason(
  typed: string,
  mode: "blocked" | "maintenance",
): string {
  return (
    typed.trim() ||
    (mode === "maintenance"
      ? "Facility maintenance window."
      : "Blocked by the organization.")
  );
}
