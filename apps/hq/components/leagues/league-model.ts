import type {
  LeagueFixture,
  LeagueSeasonDetail,
  LeagueSeasonSummary,
} from "@duna/api";
import { formatMoney } from "@duna/core";

/**
 * League seasons in HQ: the words for each state and action. The server
 * decides what is possible (`detail.actions`); these only name it.
 */
export type SeasonStatus = LeagueSeasonSummary["status"];
export type SeasonAction = LeagueSeasonDetail["actions"][number]["action"];
type Tone =
  "neutral" | "positive" | "warning" | "danger" | "live" | "attention" | "info";

export const statusCopy: Readonly<
  Record<SeasonStatus, { label: string; tone: Tone }>
> = {
  draft: { label: "Draft", tone: "neutral" },
  "registration-open": { label: "Registration open", tone: "positive" },
  "registration-closed": { label: "Registration closed", tone: "info" },
  scheduled: { label: "Schedule published", tone: "info" },
  // Live means play is in progress: Solar only for a running season.
  "in-season": { label: "In season", tone: "live" },
  playoffs: { label: "Playoffs", tone: "live" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export function statusLine(
  season: Pick<LeagueSeasonSummary, "status" | "currentWeek" | "weeks">,
) {
  if (season.status === "in-season") {
    return `Week ${season.currentWeek} of ${season.weeks}`;
  }
  return statusCopy[season.status].label;
}

export interface ActionCopy {
  readonly label: string;
  /** Sends a notice to players, so it is confirmed first. */
  readonly notifies?: string;
  readonly primary?: boolean;
  readonly destructive?: boolean;
}

export const actionCopy: Readonly<Record<SeasonAction, ActionCopy>> = {
  "open-registration": { label: "Open registration", primary: true },
  "close-registration": { label: "Close registration" },
  "reopen-registration": { label: "Reopen registration" },
  "publish-schedule": {
    label: "Publish schedule",
    primary: true,
    notifies: "Every player on a team gets their schedule.",
  },
  "start-season": { label: "Start the season", primary: true },
  "advance-week": { label: "Move to next week", primary: true },
  "start-playoffs": {
    label: "Start the playoffs",
    primary: true,
    notifies: "Players on playoff teams are told their match is set.",
  },
  complete: { label: "Complete the season", primary: true },
  cancel: {
    label: "Cancel season",
    destructive: true,
    notifies: "Every player is told, and paid entries are refunded.",
  },
};

/** Actions offered in each state, in the order a club meets them. */
export function visibleActions(
  detail: Pick<LeagueSeasonDetail, "actions" | "status">,
) {
  return detail.actions.filter((entry) => {
    if (entry.action === "cancel") {
      return detail.status !== "completed" && detail.status !== "cancelled";
    }
    return entry.allowed || primaryFor(detail.status).includes(entry.action);
  });
}

/** The next step for a state, shown (disabled with its reason) even when blocked. */
function primaryFor(status: SeasonStatus): readonly SeasonAction[] {
  switch (status) {
    case "draft":
      return ["open-registration"];
    case "registration-open":
      return ["close-registration"];
    case "registration-closed":
      return ["publish-schedule"];
    case "scheduled":
      return ["start-season"];
    case "in-season":
      return ["advance-week", "start-playoffs", "complete"];
    case "playoffs":
      return ["complete"];
    default:
      return [];
  }
}

export function priceLine(
  season: Pick<LeagueSeasonSummary, "priceMinor" | "currency" | "priceBasis">,
) {
  if (season.priceMinor <= 0) return "Free";
  return `${formatMoney(season.priceMinor, season.currency)} per ${season.priceBasis}`;
}

const weekdayNames = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
];

export function nightsLine(nights: LeagueSeasonSummary["nights"]) {
  return nights
    .map(
      (night) =>
        `${weekdayNames[night.weekday]} ${night.startsAt}–${night.endsAt}`,
    )
    .join(", ");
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

export const fixtureStatusCopy: Readonly<
  Record<LeagueFixture["status"], { label: string; tone: Tone }>
> = {
  scheduled: { label: "To play", tone: "neutral" },
  reported: { label: "Reported", tone: "attention" },
  disputed: { label: "Disputed", tone: "warning" },
  final: { label: "Final", tone: "positive" },
  bye: { label: "Bye", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function scoreLine(
  fixture: Pick<LeagueFixture, "sets" | "forfeitTeamId" | "status">,
) {
  if (fixture.forfeitTeamId) return "Forfeit";
  if (fixture.sets.length === 0) return "";
  return fixture.sets.map((set) => `${set.a}–${set.b}`).join(", ");
}

/** "21-15, 18-21, 15-12" → sets; undefined when it does not read. */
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
