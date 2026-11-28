/**
 * Report periods in the club's own time zone (H-REPORTS). A month starts at
 * midnight on the 1st where the club is, not in UTC; a week starts on
 * Monday. Pure: the caller passes `now`.
 */
import {
  addDays,
  type CivilDate,
  weekdayOf,
  zonedParts,
  zonedTimeToInstant,
} from "@duna/tideline-core";
import type { ReportsPeriod, ReportsPeriodKey } from "../../contracts/reports";

const DAY_MS = 86_400_000;

function midnight(date: CivilDate, timeZone: string): number {
  return zonedTimeToInstant(date, 0, timeZone);
}

function today(nowMs: number, timeZone: string): CivilDate {
  const parts = zonedParts(nowMs, timeZone);
  return { year: parts.year, month: parts.month, day: parts.day };
}

function firstOfMonth(date: CivilDate, monthsBack = 0): CivilDate {
  const index = date.year * 12 + (date.month - 1) - monthsBack;
  return { year: Math.floor(index / 12), month: (index % 12) + 1, day: 1 };
}

/** The Monday on or before `date`. */
export function mondayOf(date: CivilDate): CivilDate {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

function monthLabel(date: CivilDate, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone,
  }).format(midnight({ ...date, day: 15 }, timeZone));
}

export const REPORTS_PERIOD_LABELS: Readonly<Record<ReportsPeriodKey, string>> =
  {
    "this-week": "This week",
    "this-month": "This month",
    "last-month": "Last month",
    "last-90-days": "Last 90 days",
  };

/** The period's bounds (end exclusive) and the one before it, same length. */
export function reportPeriod(
  key: ReportsPeriodKey,
  now: Date,
  timeZone: string,
): ReportsPeriod {
  const nowMs = now.getTime();
  const day = today(nowMs, timeZone);
  let start: number;
  let end: number;
  let previousStart: number;
  let label: string;
  switch (key) {
    case "this-week": {
      const monday = mondayOf(day);
      start = midnight(monday, timeZone);
      end = midnight(addDays(monday, 7), timeZone);
      previousStart = midnight(addDays(monday, -7), timeZone);
      label = REPORTS_PERIOD_LABELS[key];
      break;
    }
    case "this-month": {
      const first = firstOfMonth(day);
      start = midnight(first, timeZone);
      end = midnight(firstOfMonth(day, -1), timeZone);
      previousStart = midnight(firstOfMonth(day, 1), timeZone);
      label = monthLabel(first, timeZone);
      break;
    }
    case "last-month": {
      const first = firstOfMonth(day, 1);
      start = midnight(first, timeZone);
      end = midnight(firstOfMonth(day), timeZone);
      previousStart = midnight(firstOfMonth(day, 2), timeZone);
      label = monthLabel(first, timeZone);
      break;
    }
    case "last-90-days": {
      const tomorrow = addDays(day, 1);
      end = midnight(tomorrow, timeZone);
      start = midnight(addDays(tomorrow, -90), timeZone);
      previousStart = midnight(addDays(tomorrow, -180), timeZone);
      label = REPORTS_PERIOD_LABELS[key];
      break;
    }
  }
  return {
    key,
    label,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    previousStartsAt: new Date(previousStart).toISOString(),
    previousEndsAt: new Date(start).toISOString(),
    toDate: nowMs < end,
    timeZone,
  };
}

/** Each week (Monday midnight, club time) that overlaps the period. */
export function weeksOf(period: ReportsPeriod): string[] {
  const start = Date.parse(period.startsAt);
  const end = Date.parse(period.endsAt);
  const weeks: string[] = [];
  let monday = mondayOf(today(start, period.timeZone));
  for (let guard = 0; guard < 60; guard += 1) {
    const at = midnight(monday, period.timeZone);
    if (at >= end) break;
    weeks.push(new Date(at).toISOString());
    monday = addDays(monday, 7);
  }
  return weeks;
}

/** The week (from `weeksOf`) an instant falls in. */
export function weekOf(instantMs: number, timeZone: string): string {
  return new Date(
    midnight(mondayOf(today(instantMs, timeZone)), timeZone),
  ).toISOString();
}

export function daysBetween(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / DAY_MS));
}
