/**
 * Find: the pure parts of the search bar (Where · When · What). No React, no
 * browser, so they are tested directly. Spec: docs/design/tideline-find.md.
 */
import {
  addDays,
  compareDates,
  daysBetween,
  formatIsoDate,
  type IsoDate,
  weekdayOf,
} from "../calendar/date-utils";

/** A piece of a suggestion's title: `match` is the part that was typed. */
export interface HighlightPart {
  text: string;
  match: boolean;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Splits `text` around the first place `query` appears (accents and case
 * ignored), so a list can set the typed part apart. No query or no match
 * returns the text as one plain part.
 */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const needle = fold(query.trim());
  if (!needle) return [{ text, match: false }];
  const at = fold(text).indexOf(needle);
  if (at < 0) return [{ text, match: false }];
  const end = at + needle.length;
  return [
    { text: text.slice(0, at), match: false },
    { text: text.slice(at, end), match: true },
    { text: text.slice(end), match: false },
  ].filter((part) => part.text.length > 0);
}

/**
 * How well a suggestion matches: 4 the name starts with the text, 3 a word in
 * the name does, 2 the name contains it, 1 a word of the area does, 0 none.
 * Lists sort by this, then by their own weight (for example games this week).
 */
export function matchScore(
  name: string,
  query: string,
  area: string = "",
): number {
  const needle = fold(query.trim());
  if (!needle) return 0;
  const n = fold(name);
  if (n.startsWith(needle)) return 4;
  if (n.split(/[\s\-–]+/).some((word) => word.startsWith(needle))) return 3;
  if (n.includes(needle)) return 2;
  if (
    fold(area)
      .split(/[\s,]+/)
      .some((word) => word.startsWith(needle))
  )
    return 1;
  return 0;
}

/** Ranks items by `matchScore`, then `weight` (higher first); drops misses. */
export function rankMatches<Item>(
  items: readonly Item[],
  query: string,
  read: (item: Item) => { name: string; area?: string; weight?: number },
  limit = Number.POSITIVE_INFINITY,
): Item[] {
  return items
    .map((item) => {
      const fields = read(item);
      return {
        item,
        score: matchScore(fields.name, query, fields.area),
        weight: fields.weight ?? 0,
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.weight - a.weight)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** Moves the active option with the arrow keys; -1 means none. */
export function stepActive(
  active: number,
  count: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
): number {
  if (count === 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return Math.min(count - 1, active + 1);
  return Math.max(0, active - 1);
}

/** A chosen span of days. `end` equals `start` for one day. */
export interface DaySpan {
  start: IsoDate;
  end: IsoDate;
}

/** A span being chosen: the end is unset between the two taps. */
export interface DraftSpan {
  start: IsoDate | null;
  end: IsoDate | null;
}

export const emptySpan: DraftSpan = { start: null, end: null };

/**
 * One tap on a day. The first tap (or a tap before the start, or any tap
 * after a finished span) starts a new span; the next tap on or after the
 * start finishes it. A second tap on the start day makes a one-day span.
 */
export function tapDay(span: DraftSpan, day: IsoDate): DraftSpan {
  if (!span.start || span.end || compareDates(day, span.start) < 0) {
    return { start: day, end: null };
  }
  return { start: span.start, end: day };
}

/** The span to draw: a finished span, or the start and the day pointed at. */
export function previewSpan(
  span: DraftSpan,
  pointing: IsoDate | null,
): DaySpan | null {
  if (!span.start) return null;
  if (span.end) return { start: span.start, end: span.end };
  if (pointing && compareDates(pointing, span.start) > 0) {
    return { start: span.start, end: pointing };
  }
  return { start: span.start, end: span.start };
}

/** Where a day sits in a span, for drawing the band. */
export type DayPlace = "none" | "single" | "start" | "middle" | "end";

export function dayPlace(day: IsoDate, span: DaySpan | null): DayPlace {
  if (!span) return "none";
  const fromStart = compareDates(day, span.start);
  const toEnd = compareDates(day, span.end);
  if (fromStart < 0 || toEnd > 0) return "none";
  if (span.start === span.end) return "single";
  if (fromStart === 0) return "start";
  if (toEnd === 0) return "end";
  return "middle";
}

/** The quick picks every When panel offers, in order. */
export type WhenPreset = "today" | "tonight" | "weekend" | "week" | "any";

export interface WhenPresetSpan {
  id: WhenPreset;
  label: string;
  /** `null` for Any time. */
  span: DaySpan | null;
  /** Tonight narrows to evening. */
  daypart?: "evening";
}

/**
 * The quick picks for `today`: Today, Tonight (evening), This weekend (the
 * coming Saturday and Sunday, or the rest of it), Next 7 days and Any time.
 */
export function whenPresets(today: IsoDate): WhenPresetSpan[] {
  const weekday = weekdayOf(today);
  const saturday =
    weekday === 6
      ? today
      : weekday === 0
        ? addDays(today, -1)
        : addDays(today, 6 - weekday);
  const weekendStart = weekday === 0 ? today : saturday;
  return [
    { id: "today", label: "Today", span: { start: today, end: today } },
    {
      id: "tonight",
      label: "Tonight",
      span: { start: today, end: today },
      daypart: "evening",
    },
    {
      id: "weekend",
      label: "This weekend",
      span: { start: weekendStart, end: addDays(saturday, 1) },
    },
    {
      id: "week",
      label: "Next 7 days",
      span: { start: today, end: addDays(today, 6) },
    },
    { id: "any", label: "Any time", span: null },
  ];
}

/** "Thu, Dec 17" for one day; "Dec 19–20" or "Dec 30 – Jan 2" for a span. */
export function spanLabel(span: DaySpan, locale = "en-US"): string {
  if (span.start === span.end) {
    return formatIsoDate(span.start, locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }
  const [sy, sm] = span.start.split("-");
  const [ey, em] = span.end.split("-");
  const endDay = Number(span.end.slice(8));
  if (sy === ey && sm === em) {
    return `${formatIsoDate(span.start, locale, { month: "short", day: "numeric" })}–${endDay}`;
  }
  return `${formatIsoDate(span.start, locale, { month: "short", day: "numeric" })} – ${formatIsoDate(span.end, locale, { month: "short", day: "numeric" })}`;
}

/** Days in a span, counting both ends. */
export function spanDays(span: DaySpan): number {
  return daysBetween(span.start, span.end) + 1;
}

/** The busyness marks a day can carry: none, some, lots, busiest. */
export type DayMarks = 0 | 1 | 2 | 3;

/** Turns a count of games on a day into marks, relative to the busiest day. */
export function marksFor(count: number, busiest: number): DayMarks {
  if (count <= 0 || busiest <= 0) return 0;
  const share = count / busiest;
  if (share > 2 / 3) return 3;
  if (share > 1 / 3) return 2;
  return 1;
}
