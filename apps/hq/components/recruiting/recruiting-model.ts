import type { RecruitingSearch } from "@duna/api";
import {
  countryName,
  RECRUITING_POSITIONS,
  RECRUITING_PROGRAMS,
  recruitingPositionLabel,
  recruitingStateLabel,
} from "@duna/core/recruiting";
import { feetInches } from "@duna/ui/tideline";

/** The class finishing high school this school year; the year turns on August 1. */
export function seniorClass(now: Date): number {
  return now.getUTCFullYear() + (now.getUTCMonth() >= 7 ? 1 : 0);
}
/** The classes a coach looks at: seniors to 8th grade. */
export function recruitingClasses(now: Date): readonly number[] {
  const first = seniorClass(now);
  return [0, 1, 2, 3, 4].map((step) => first + step);
}

type Params = Readonly<Record<string, string | readonly string[] | undefined>>;
const one = (value: Params[string]) =>
  (typeof value === "string" ? value : value?.[0]) ?? "";
const many = (value: Params[string]) => one(value).split(",").filter(Boolean);
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sorts = ["recent", "class", "height", "name"] as const;

/** A search as an address, so a coach can keep it or send it to an assistant. */
export function searchFromParams(params: Params): Partial<RecruitingSearch> {
  const program = RECRUITING_PROGRAMS.find(
    (item) => item.value === one(params.program),
  )?.value;
  const height = Number(one(params.height));
  const gpa = Number(one(params.gpa));
  const show = one(params.show);
  const sort = sorts.find((item) => item === one(params.sort));
  return {
    q: one(params.q).slice(0, 80),
    ...(program ? { program } : {}),
    gradYears: many(params.class)
      .map(Number)
      .filter((year) => Number.isInteger(year) && year >= 2020 && year <= 2045)
      .slice(0, 6),
    positions: many(params.position).flatMap(
      (value) =>
        RECRUITING_POSITIONS.find((item) => item.value === value)?.value ?? [],
    ),
    states: many(params.state)
      .filter((value) => value.length >= 2 && value.length <= 60)
      .slice(0, 12),
    countries: many(params.country)
      .filter((value) => /^[A-Z]{2}$/.test(value))
      .slice(0, 12),
    ...(height >= 1000 && height <= 2600
      ? { minHeightMm: Math.round(height) }
      : {}),
    ...(gpa > 0 && gpa <= 5 ? { minGpa: gpa } : {}),
    uncommittedOnly: one(params.uncommitted) === "1",
    interestedInUs: one(params.likes) === "1",
    withFilm: one(params.film) === "1",
    marked: show === "favorites",
    ...(uuid.test(show) ? { listId: show } : {}),
    ...(uuid.test(one(params.event)) ? { sessionId: one(params.event) } : {}),
    ...(sort ? { sort } : {}),
    page: Math.min(200, Math.max(0, Math.floor(Number(one(params.page)) || 0))),
  };
}

/** "Outside hitter · 6'1" · Touch 10'1" · 3.9 GPA". */
export function playerLine(player: {
  readonly positions: readonly string[];
  readonly heightMm?: number;
  readonly attackTouchMm?: number;
  readonly gpa?: number;
}): string {
  return [
    player.positions.map(recruitingPositionLabel).join(", "),
    player.heightMm ? feetInches(player.heightMm) : "",
    player.attackTouchMm ? `Touch ${feetInches(player.attackTouchMm)}` : "",
    player.gpa === undefined ? "" : `${player.gpa.toFixed(1)} GPA`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "California", or "Ontario, Canada" outside the United States. */
export const homeLine = ({
  state,
  country,
}: {
  readonly state?: string;
  readonly country?: string;
}): string =>
  [
    state ? recruitingStateLabel(state) : "",
    country && (country !== "US" || !state) ? countryName(country) : "",
  ]
    .filter(Boolean)
    .join(", ");

export const clubLine = (player: {
  readonly clubName?: string;
  readonly teamName?: string;
  readonly state?: string;
  readonly country?: string;
}): string =>
  [
    [player.clubName, player.teamName].filter(Boolean).join(" "),
    homeLine(player),
  ]
    .filter(Boolean)
    .join(" · ");

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
export { plural };

/** "Fri, Jan 16" in the event's own time zone. */
export function eventDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  }).format(new Date(iso));
}
/** "Jan 16 to 18", "Jan 31 to Feb 2", or one day. */
export function eventDays(start: string, end: string, timeZone: string) {
  const part = (iso: string, style: "long" | "day") =>
    new Intl.DateTimeFormat("en-US", {
      ...(style === "long" ? { month: "short" as const } : {}),
      day: "numeric",
      timeZone,
    }).format(new Date(iso));
  const from = part(start, "long");
  const to = part(end, "long");
  if (from === to) return from;
  return `${from} to ${from.split(" ")[0] === to.split(" ")[0] ? part(end, "day") : to}`;
}

/** What a coach may do at a tournament, in words. */
export const watchWords = {
  open: "You may watch",
  closed: "No watching then",
  check: "Check the calendar",
  unknown: "Rules not known",
} as const;
export const watchTone = {
  open: "positive",
  closed: "warning",
  check: "attention",
  unknown: "neutral",
} as const;
