import type { LeaguePublicSeason } from "@duna/api";
import { formatMoney } from "@duna/core";
import { dateLine, nightTimes } from "./league-words";

export { nightTimes };

/**
 * What a season's join page says, worked out from the season alone. Every
 * line is a fact the club set or the engine computes; nothing here invents a
 * promise (no "guaranteed" counts where byes can happen, no refund policy
 * beyond what Duna itself does).
 */
type Season = LeaguePublicSeason;

const DAY = 86_400_000;

function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const wall = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
  );
  return Math.round((wall - at.getTime()) / 60_000);
}

/** A venue's wall-clock date and time as an instant. */
export function venueInstant(
  date: string,
  time: string,
  timeZone: string,
): number {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(year!, month! - 1, day!, hour!, minute!);
  let guess = wall - zoneOffsetMinutes(new Date(wall), timeZone) * 60_000;
  guess = wall - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  return guess;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);
}

/** The first night's first serve. */
export function firstNightAt(season: Season): number {
  return venueInstant(
    season.startsOn,
    season.nights[0]?.startsAt ?? "00:00",
    season.timezone,
  );
}

/** The date of the last regular-season night. */
export function lastNightOn(season: Season): string {
  return addDays(season.startsOn, (Math.max(season.weeks, 1) - 1) * 7);
}

export type Deadline =
  | { readonly kind: "closes"; readonly at: number }
  | { readonly kind: "starts"; readonly at: number };

/**
 * What the countdown counts to: the registration deadline while places are
 * open and it is ahead, otherwise the first night while the season has not
 * started. Nothing once play has begun.
 */
export function deadlineOf(season: Season, now: number): Deadline | null {
  const closes = season.registration.closesAt
    ? Date.parse(season.registration.closesAt)
    : null;
  if (season.registration.open && closes !== null && closes > now) {
    return { kind: "closes", at: closes };
  }
  const starts = firstNightAt(season);
  if (
    ["registration-open", "registration-closed", "scheduled"].includes(
      season.status,
    ) &&
    starts > now
  ) {
    return { kind: "starts", at: starts };
  }
  return null;
}

/** "Wed, Dec 24 at 11:59 PM MST", in the venue's time zone. */
export function venueMoment(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  }).format(new Date(at));
}

const weekdayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** "Wednesdays" / "Tuesdays and Thursdays". */
export function nightDays(season: Season): string {
  const days = [...new Set(season.nights.map((night) => night.weekday))].map(
    (day) => `${weekdayNames[day]}s`,
  );
  return days.length > 1
    ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}`
    : (days[0] ?? "");
}

/** "Best of three to 21" / "One set to 21". */
export function matchFormatLine(season: Season): string {
  const { sets, pointsTo } = season.play.matchFormat;
  return sets === 3 ? `Best of three to ${pointsTo}` : `One set to ${pointsTo}`;
}

/** "2s", "4s", "Singles". */
export function teamSizeWord(size: number): string {
  if (size === 1) return "Singles";
  return `${size}s`;
}

/**
 * What one player pays for one night, rounded to the cent: the number that
 * makes a league's value obvious. Undefined when the season is free.
 */
export function perPlayerNight(season: Season): string | undefined {
  if (season.priceMinor <= 0 || season.weeks <= 0) return undefined;
  const players =
    season.priceBasis === "team" ? Math.max(season.teamSize, 1) : 1;
  const minor = Math.round(season.priceMinor / players / season.weeks);
  return formatMoney(minor, season.currency);
}

/** The headline price, without its basis: "$120", or "Free". */
export function priceFigure(season: Season): string {
  if (season.priceMinor <= 0) return "Free";
  const whole = season.priceMinor % 100 === 0;
  return whole
    ? new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: season.currency,
        maximumFractionDigits: 0,
      }).format(season.priceMinor / 100)
    : formatMoney(season.priceMinor, season.currency);
}

export interface DivisionSpots {
  readonly id: string;
  readonly name: string;
  readonly teams: number;
  readonly maxTeams: number | null;
  readonly left: number | null;
  readonly waitlisted: number;
  readonly line: string;
}

/** Each division's places, in words. Never a "0 of 0". */
export function divisionSpots(season: Season): DivisionSpots[] {
  return season.divisions.map((division) => {
    const max = division.maxTeams ?? null;
    const left = max === null ? null : Math.max(max - division.teams, 0);
    const line =
      max === null
        ? division.teams === 0
          ? "Open entry: be the first team in"
          : `${division.teams} ${division.teams === 1 ? "team" : "teams"} in, open entry`
        : left === 0
          ? `Full: ${max} teams. New teams join the waitlist`
          : `${left} of ${max} ${left === 1 ? "place" : "places"} left`;
    return {
      id: division.id,
      name: division.name,
      teams: division.teams,
      maxTeams: max,
      left,
      waitlisted: division.waitlisted ?? 0,
      line,
    };
  });
}

/** The fewest places left in any capped division, for the rail's one line. */
export function fewestPlacesLeft(season: Season): number | null {
  const capped = divisionSpots(season).filter((spot) => spot.left !== null);
  if (capped.length === 0) return null;
  return Math.min(...capped.map((spot) => spot.left!));
}

export interface TimelineStep {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly state: "done" | "now" | "next";
}

const order = [
  "registration-open",
  "registration-closed",
  "scheduled",
  "in-season",
  "playoffs",
  "completed",
] as const;

/** How the season runs, from signing up to the champions. */
export function seasonTimeline(season: Season, now: number): TimelineStep[] {
  const at = Math.max(
    order.indexOf(season.status as (typeof order)[number]),
    0,
  );
  const closes = season.registration.closesAt
    ? Date.parse(season.registration.closesAt)
    : null;
  const closed = at >= 1 || (closes !== null && closes <= now);
  const state = (done: boolean, current: boolean): TimelineStep["state"] =>
    done ? "done" : current ? "now" : "next";
  const steps: TimelineStep[] = [
    {
      id: "register",
      title: closed ? "Registration" : "Registration is open",
      detail:
        closes !== null
          ? `Places close ${venueMoment(closes, season.timezone)}`
          : "Open until the club closes it",
      state: state(closed, !closed),
    },
    {
      id: "schedule",
      title: "The schedule goes out",
      detail:
        "Once teams are in, every match, time and court lands in your Duna app",
      state: state(at >= 2, closed && at < 2),
    },
    {
      id: "week-one",
      title: "Week one",
      detail: `${dateLine(season.startsOn)}, ${nightTimes(season.nights[0]!)}`,
      state: state(at >= 3, at === 2),
    },
    {
      id: "last-week",
      title: `Week ${season.weeks}`,
      detail: `${dateLine(lastNightOn(season))}: the regular season ends`,
      state: state(at >= 4, at === 3),
    },
    {
      id: "finish",
      title: season.playoff ? "Playoffs" : "Champions",
      detail: season.playoff
        ? `Top ${season.playoff.teams} of each division play for the title${season.playoff.thirdPlace ? ", with a third-place match" : ""}`
        : "First on the table takes the title",
      state: state(at >= 5, at === 4),
    },
  ];
  return steps;
}

export interface Question {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

/** The questions a player asks before joining, answered from the season. */
export function seasonQuestions(season: Season): Question[] {
  const { play } = season;
  const roster =
    play.rosterMax > season.teamSize
      ? ` A roster can carry ${play.rosterMin} to ${play.rosterMax} players, so a spare can share the nights.`
      : "";
  return [
    season.format === "fixed-teams"
      ? {
          id: "team",
          question: "Do I need a team?",
          answer: `A captain enters a team of ${season.teamSize} and shares its code; teammates join with the code.${roster}${play.subsAllowed ? " No partner yet? Join the sub list and captains can pick you up." : ""}`,
        }
      : {
          id: "team",
          question: "Do I need a team?",
          answer: `No. Sign up on your own and the club places you on a team of ${season.teamSize}.${roster}`,
        },
    {
      id: "night",
      question: "What does a night look like?",
      answer: `${play.roundsPerWeek === 1 ? "One match" : `${play.roundsPerWeek} matches`} a night in ${play.matchMinutes}-minute slots, ${matchFormatLine(season).toLowerCase()}${season.courts.length > 0 ? `, on ${season.courts.join(", ")}` : ""}. With an odd number of teams one team has a bye each week.`,
    },
    {
      id: "miss",
      question: "What if I can't make a week?",
      answer: play.subsAllowed
        ? `Your captain asks for a sub from the league's sub list${play.subApprovalRequired ? " and the club approves them" : ""}, all on Duna.`
        : "This season does not use subs, so let your captain know as early as you can.",
    },
    {
      id: "scores",
      question: "How are scores kept?",
      answer:
        "After each match one team reports the score on Duna and the other confirms it (an unchallenged score stands after 30 minutes). The table updates straight away, and the club settles any dispute.",
    },
    {
      id: "weather",
      question: "What if the weather turns?",
      answer:
        "If the club calls a rainout, every match moves back one week and everyone playing gets a notice and a push.",
    },
    {
      id: "closed",
      question: "What happens when places run out?",
      answer:
        "New teams and players go on the waitlist, and the club can offer a place if one opens. If the club cancels the season, paid entries are refunded.",
    },
  ];
}
