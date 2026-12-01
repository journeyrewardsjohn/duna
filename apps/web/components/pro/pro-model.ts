import type { PredictionMarketView, PublicProEvent } from "@duna/api";
import { buildViewerPredictionSummary } from "@/lib/prediction-position";

/**
 * Pure helpers for the Pro Tour event, match and AVP pages: dates, round
 * order, the placeholder test for a team that is not known yet, statistic
 * formatting and the one row shape every match list draws. Nothing here
 * invents a value: a missing number is "—", never zero.
 */

export type ProEventMatch = PublicProEvent["matches"][number];
export type ProEventTeam = ProEventMatch["teamA"];
export type ProMatchStatus = "scheduled" | "live" | "completed";

export interface RowPlayer {
  readonly name: string;
  readonly publicPath?: string;
  readonly handle?: string;
}

export interface RowTeam {
  readonly label: string;
  readonly countryCode?: string;
}

/** A crowd market's prices on a match row, as the server sent them. */
export interface RowMarket {
  readonly yesLabel: string;
  readonly yesPriceBps: number;
  readonly noLabel: string;
  readonly noPriceBps: number;
  readonly participantCount: number;
  /** The viewer's committed credits, when they hold a position. */
  readonly mine?: number;
}

/** One match in a list: whatever feed it came from, drawn the same way. */
export interface RowMatch {
  readonly id: string;
  readonly href?: string;
  readonly status: ProMatchStatus;
  readonly round: string;
  readonly context?: string;
  readonly when?: string;
  readonly teams: readonly [RowTeam, RowTeam];
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  readonly winner?: "A" | "B";
  readonly currentSet?: number;
  readonly market?: RowMarket;
}

export function eventDates(start?: string, end?: string): string {
  if (!start) return "Dates to be announced";
  const format = (value: string, withYear: boolean) =>
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(new Date(`${value}T12:00:00Z`));
  if (!end || end === start) return format(start, true);
  return `${format(start, start.slice(0, 4) !== end.slice(0, 4))} – ${format(end, true)}`;
}

/** "Nov 28, 3:30 PM" in the match's own zone, or undefined. */
export function shortStamp(
  value: string | undefined,
  timeZone = "UTC",
): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

export function longDay(value: string, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(new Date(value));
}

/** Later rounds first: a final outranks a semifinal, pools sit near the end. */
export function roundRank(label: string): number {
  const normalized = label.toLowerCase();
  if (/final\s*(?:1st|first)|gold|championship|^final$/.test(normalized))
    return 8;
  if (/final\s*(?:3rd|third)|bronze|third[\s-]*place/.test(normalized))
    return 7;
  if (/semi|1\/2/.test(normalized)) return 6;
  if (/quarter|1\/4/.test(normalized)) return 5;
  if (/round\s*of\s*16|r16|1\/8/.test(normalized)) return 4;
  if (/round\s*of\s*32|r32|1\/16/.test(normalized)) return 3;
  if (/pool|group/.test(normalized)) return 2;
  if (/qualif|lucky loser/.test(normalized)) return 1;
  return 0;
}

const PLACEHOLDER = /\b(?:bye|loser|tbd|to be determined|unknown|winner)\b/i;

/** Two named players and no "Winner of…" placeholder. */
export function isConfirmedTeam(team: {
  readonly label: string;
  readonly players: readonly { readonly name: string }[];
}): boolean {
  return (
    team.players.length >= 2 &&
    !PLACEHOLDER.test(team.label) &&
    team.players.every(
      (player) =>
        player.name.trim().length > 1 && !PLACEHOLDER.test(player.name),
    )
  );
}

export function statisticValue(value: number | undefined, metric?: string) {
  if (value === undefined) return "—";
  return metric === "hittingEfficiency"
    ? `${value.toFixed(1)}%`
    : value.toFixed(2);
}

export function setsWon(
  sets: readonly { readonly a: number; readonly b: number }[],
  side: "A" | "B",
): number {
  return sets.filter((set) => (side === "A" ? set.a > set.b : set.b > set.a))
    .length;
}

export function percentage(priceBps: number): string {
  return `${(priceBps / 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

export function rowMarket(
  market: PredictionMarketView | undefined,
): RowMarket | undefined {
  if (!market) return undefined;
  const mine = buildViewerPredictionSummary(market)?.totalCommittedCredits;
  return {
    yesLabel: market.yesLabel,
    yesPriceBps: market.yesPriceBps,
    noLabel: market.noLabel,
    noPriceBps: market.noPriceBps,
    participantCount: market.participantCount,
    ...(mine ? { mine } : {}),
  };
}

/** A match of a professional event as a list row. */
export function eventMatchRow(
  match: ProEventMatch,
  options: {
    readonly context?: string;
    readonly market?: PredictionMarketView;
  } = {},
): RowMatch {
  return {
    id: match.id,
    href: match.canonicalPath,
    status: match.status,
    round: match.roundLabel,
    context: options.context,
    when: match.time ?? shortStamp(match.scheduledAt ?? match.playedAt),
    teams: [
      { label: match.teamA.label, countryCode: match.teamA.countryCode },
      { label: match.teamB.label, countryCode: match.teamB.countryCode },
    ],
    sets: match.sets,
    winner: match.winnerSide,
    currentSet: match.liveScore?.currentSetNo,
    market: rowMarket(options.market),
  };
}

/** Its state in words, for the row and the hero chip. */
export function statusWords(status: ProMatchStatus): string {
  return status === "live"
    ? "Live"
    : status === "completed"
      ? "Final"
      : "Upcoming";
}

/** A player's Duna page, when one exists. */
export function playerHref(player: RowPlayer): string | undefined {
  return (
    player.publicPath ??
    (player.handle ? `/players/${player.handle}` : undefined)
  );
}
