import type { LeagueFixture, LeagueSeasonSummary } from "@duna/api";
import { formatMoney } from "@duna/core";

/** The words a player sees for a season and its matches. */
type Tone =
  "neutral" | "positive" | "warning" | "danger" | "live" | "attention" | "info";

export const seasonStatusWords: Readonly<
  Record<LeagueSeasonSummary["status"], { label: string; tone: Tone }>
> = {
  draft: { label: "Coming soon", tone: "neutral" },
  "registration-open": { label: "Registration open", tone: "positive" },
  "registration-closed": { label: "Waitlist only", tone: "info" },
  scheduled: { label: "Starts soon", tone: "info" },
  // Solar only for a season in play.
  "in-season": { label: "In season", tone: "live" },
  playoffs: { label: "Playoffs", tone: "live" },
  completed: { label: "Finished", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export function seasonStatusLine(
  season: Pick<LeagueSeasonSummary, "status" | "currentWeek" | "weeks">,
) {
  return season.status === "in-season"
    ? `Week ${season.currentWeek} of ${season.weeks}`
    : seasonStatusWords[season.status].label;
}

const weekdays = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
];

/** "6:30–9:30 PM" from a night's 24-hour wall times. */
export function nightTimes(night: {
  readonly startsAt: string;
  readonly endsAt: string;
}): string {
  const label = (time: string) => {
    const [hour, minute] = time.split(":").map(Number);
    const twelve = ((hour! + 11) % 12) + 1;
    return {
      text: minute ? `${twelve}:${time.slice(3)}` : `${twelve}`,
      half: hour! >= 12 ? "PM" : "AM",
    };
  };
  const from = label(night.startsAt);
  const to = label(night.endsAt);
  return from.half === to.half
    ? `${from.text}–${to.text} ${to.half}`
    : `${from.text} ${from.half}–${to.text} ${to.half}`;
}

export function nightsLine(nights: LeagueSeasonSummary["nights"]) {
  return nights
    .map((night) => `${weekdays[night.weekday]} ${nightTimes(night)}`)
    .join(", ");
}

export function priceLine(
  season: Pick<LeagueSeasonSummary, "priceMinor" | "currency" | "priceBasis">,
) {
  return season.priceMinor <= 0
    ? "Free"
    : `${formatMoney(season.priceMinor, season.currency)} per ${season.priceBasis}`;
}

export function dateLine(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

export function timeLine(iso: string | null, timeZone: string) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

export const fixtureWords: Readonly<
  Record<LeagueFixture["status"], { label: string; tone: Tone }>
> = {
  scheduled: { label: "To play", tone: "neutral" },
  reported: { label: "Waiting to confirm", tone: "attention" },
  disputed: { label: "Disputed", tone: "warning" },
  final: { label: "Final", tone: "positive" },
  bye: { label: "Bye", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function scoreLine(
  fixture: Pick<LeagueFixture, "sets" | "forfeitTeamId">,
) {
  if (fixture.forfeitTeamId) return "Forfeit";
  return fixture.sets.map((set) => `${set.a}–${set.b}`).join(", ");
}

/** "21-15, 18-21" → sets; undefined when it does not read. */
export function parseSets(
  text: string,
): { a: number; b: number }[] | undefined {
  const parts = text
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 5) return undefined;
  const sets = parts.map((part) => {
    const match = /^(\d{1,2})\s*[-–:]\s*(\d{1,2})$/.exec(part);
    return match ? { a: Number(match[1]), b: Number(match[2]) } : undefined;
  });
  return sets.every(Boolean) ? (sets as { a: number; b: number }[]) : undefined;
}
