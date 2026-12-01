/**
 * A pro tournament as a Duna Live event (M-TOUR). Pure: the screens and the
 * tests read the same views.
 *
 * Everything is derived from what the app already reads (`public.proEvent`).
 * A field the tour did not publish is absent from the view, never a
 * placeholder: no "0-0", no invented court, no "advances" line (the tour's
 * format is not in the data). The results are the tour's own published
 * results, so each view carries when Duna last heard from them, and a feed
 * that has gone quiet stops saying "Live".
 */
import type {
  BracketMatchData,
  BracketRoundData,
  PoolRow,
  StatusTone,
} from "@duna/ui/native";

export interface TourPlayer {
  readonly name: string;
}

export interface TourTeam {
  readonly key: string;
  readonly label: string;
  readonly players: readonly TourPlayer[];
  readonly seed?: number;
  readonly countryCode?: string;
}

export interface TourWatchOption {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly url?: string;
  readonly channelName?: string;
}

export interface TourMatch {
  readonly id: string;
  readonly roundLabel: string;
  readonly playedAt?: string;
  readonly scheduledAt?: string;
  readonly time?: string;
  readonly court?: string;
  readonly timezone?: string;
  readonly teamA: TourTeam;
  readonly teamB: TourTeam;
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  readonly winnerSide?: "A" | "B";
  readonly status: "scheduled" | "live" | "completed";
  readonly watchOptions: readonly TourWatchOption[];
}

export interface TourStanding {
  readonly team: TourTeam;
  readonly wins: number;
  readonly losses: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
}

export interface TourTeamEntry {
  readonly externalTeamId: string;
  readonly label: string;
  readonly seed?: number;
  readonly countryCode?: string;
  readonly players: readonly TourPlayer[];
}

/** The part of a pro event the screens read (the API's event is assignable). */
export interface TourEvent {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly location?: string | null;
  readonly countryCode?: string;
  readonly category?: string | null;
  /** Whose results these are; `preview` is Duna's own example. */
  readonly source: "fivb" | "avp" | "preview";
  readonly genderCategory: string;
  readonly startsOn?: string | null;
  readonly endsOn?: string | null;
  readonly status: string;
  readonly live: boolean;
  readonly teamCount: number;
  readonly matchCount: number;
  readonly lastSyncedAt?: string;
  /** The tour's own page for the event. */
  readonly sourceUrl?: string | null;
  readonly editorial: {
    readonly timezone?: string;
    readonly summary?: string;
    readonly venueName?: string;
    readonly venueAddress?: string;
    readonly venue?: {
      readonly formattedAddress?: string;
      readonly addressLine1?: string;
      readonly addressLine2?: string;
      readonly locality?: string;
      readonly administrativeArea?: string;
      readonly postalCode?: string;
      readonly countryCode?: string;
      readonly googlePlaceId?: string;
      readonly latitude?: number;
      readonly longitude?: number;
    };
    readonly ticketUrl?: string;
    readonly media?: readonly {
      readonly kind: string;
      readonly url: string;
      readonly alt?: string;
      readonly posterUrl?: string;
      readonly featured?: boolean;
    }[];
  };
  readonly watchOptions?: readonly TourWatchOption[];
  /** The field for "who wins it": one entry a team still in the draw. */
  readonly winnerPrediction?: {
    readonly entries: readonly {
      readonly externalTeamId: string;
      readonly label: string;
      readonly countryCode?: string;
      readonly seed?: number;
    }[];
  };
  /** The same event's other division. */
  readonly sibling?: { readonly name: string; readonly slug: string };
  readonly teamEntries: readonly TourTeamEntry[];
  readonly podium: {
    readonly champion?: TourTeam;
    readonly runnerUp?: TourTeam;
    readonly thirdPlace?: TourTeam;
  };
  readonly pools: readonly {
    readonly name: string;
    readonly completedMatches: number;
    readonly matchCount: number;
    readonly standings: readonly TourStanding[];
  }[];
  readonly liveStandings: readonly TourStanding[];
  readonly bracket: readonly {
    readonly key: string;
    readonly label: string;
    readonly matches: readonly TourMatch[];
  }[];
  readonly matches: readonly TourMatch[];
}

/* ---------- Freshness ---------- */

/** A live event whose results are older than this is "delayed", not "live". */
export const TOUR_STALE_LIVE_MS = 10 * 60_000;
/** Outside play, results a day old are still said to be a day old. */
export const TOUR_STALE_IDLE_MS = 24 * 60 * 60_000;

export interface TourFreshness {
  /** The results are older than they should be for what the event is doing. */
  readonly stale: boolean;
  /** No update time at all. */
  readonly missing: boolean;
  /** "Updated 2 min ago" or "Last updated 10:32 AM". */
  readonly updated: string;
  /** The whole source line a screen shows. */
  readonly text: string;
}

function clock(iso: string, timezone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  }
}

function dayOf(iso: string, timezone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function dayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

/**
 * How old the tour's results are, in words. `now` and the phone's own time
 * zone are used for the clock: it is the reader's "10:32 AM".
 */
export function tourFreshness(
  event: Pick<TourEvent, "lastSyncedAt" | "live">,
  now: number,
): TourFreshness {
  const source =
    "Results are the tour's published results, not an official broadcast.";
  const at = event.lastSyncedAt ? Date.parse(event.lastSyncedAt) : Number.NaN;
  if (!Number.isFinite(at)) {
    return {
      stale: true,
      missing: true,
      updated: "No update time",
      text: `Duna has no update time for these results, so they may be out of date. ${source}`,
    };
  }
  const age = Math.max(0, now - at);
  const stale = age > (event.live ? TOUR_STALE_LIVE_MS : TOUR_STALE_IDLE_MS);
  const minutes = Math.floor(age / 60_000);
  const sameDay =
    dayOf(new Date(at).toISOString()) === dayOf(new Date(now).toISOString());
  const time = sameDay
    ? clock(new Date(at).toISOString())
    : `${dayLabel(dayOf(new Date(at).toISOString()))}, ${clock(new Date(at).toISOString())}`;
  if (stale) {
    return {
      stale: true,
      missing: false,
      updated: `Last updated ${time}`,
      text: event.live
        ? `The tour's results have not reached Duna since ${time}. Scores here may be behind. ${source}`
        : `Last updated ${time}. ${source}`,
    };
  }
  const updated =
    minutes < 1
      ? "Updated just now"
      : minutes < 60
        ? `Updated ${minutes} min ago`
        : `Updated ${time}`;
  return {
    stale: false,
    missing: false,
    updated,
    text: `${updated}. ${source}`,
  };
}

/* ---------- A match ---------- */

export interface TourSide {
  readonly key: string;
  readonly name: string;
  readonly players: readonly string[];
  readonly seed?: number;
  readonly countryCode?: string;
  readonly won: boolean;
  /** Its points in each set played. */
  readonly sets: readonly number[];
  /** Sets won so far; absent before a set has been scored. */
  readonly setsWon?: number;
  /** A named team (not "TBD"): it has a path. */
  readonly known: boolean;
}

export interface TourMatchView {
  readonly id: string;
  readonly title: string;
  /** "Semifinal · Court 2". */
  readonly line: string;
  /** "4:30 PM" (event time), when the tour published one. */
  readonly time?: string;
  /** "Sat, Dec 5": the day it is played. */
  readonly day?: string;
  readonly status: { readonly tone: StatusTone; readonly text: string };
  readonly state: "scheduled" | "live" | "completed";
  readonly sides: readonly [TourSide, TourSide];
  /** One sentence for VoiceOver. */
  readonly sentence: string;
}

export function knownTeam(team: TourTeam): boolean {
  const label = team.label.trim().toLowerCase();
  return label !== "" && label !== "tbd" && label !== "bye";
}

function matchInstant(match: TourMatch): string | undefined {
  return match.scheduledAt ?? match.playedAt;
}

export function tourMatchView(
  match: TourMatch,
  options: { readonly timezone?: string; readonly stale?: boolean } = {},
): TourMatchView {
  const timezone = match.timezone ?? options.timezone;
  const side = (which: "A" | "B"): TourSide => {
    const team = which === "A" ? match.teamA : match.teamB;
    const key = which === "A" ? "a" : "b";
    const other = which === "A" ? "b" : "a";
    const sets = match.sets.map((set) => set[key]);
    return {
      key: team.key,
      // A side nobody has reached yet is said in words, not as "TBD".
      name: knownTeam(team) ? team.label : "To be decided",
      players: team.players.map((player) => player.name),
      ...(team.seed !== undefined ? { seed: team.seed } : {}),
      ...(team.countryCode ? { countryCode: team.countryCode } : {}),
      won: match.winnerSide === which,
      sets,
      ...(match.sets.length
        ? {
            setsWon: match.sets.filter(
              (set, index) =>
                set[key] > set[other] &&
                // The set in play is not won yet.
                (match.status === "completed" || index < match.sets.length - 1),
            ).length,
          }
        : {}),
      known: knownTeam(team),
    };
  };
  const sides = [side("A"), side("B")] as const;
  const instant = matchInstant(match);
  const time = instant ? clock(instant, timezone) : undefined;
  const day = instant ? dayLabel(dayOf(instant, timezone)) : undefined;
  const status: TourMatchView["status"] =
    match.status === "live"
      ? options.stale
        ? { tone: "warn", text: "Results delayed" }
        : { tone: "live", text: "Live" }
      : match.status === "completed"
        ? { tone: "ok", text: "Final" }
        : { tone: "neutral", text: time ?? "Time to be announced" };
  const line = [match.roundLabel, match.court].filter(Boolean).join(" · ");
  const score = match.sets.length
    ? match.sets.map((set) => `${set.a} to ${set.b}`).join(", ")
    : null;
  const won = sides.find((entry) => entry.won);
  return {
    id: match.id,
    title: `${sides[0].name} v ${sides[1].name}`,
    line,
    ...(time ? { time } : {}),
    ...(day ? { day } : {}),
    status,
    state: match.status,
    sides,
    sentence: [
      `${sides[0].name} against ${sides[1].name}`,
      line,
      status.text,
      score,
      won ? `${won.name} won` : null,
      match.status === "scheduled" ? day : null,
    ]
      .filter(Boolean)
      .join(". "),
  };
}

/* ---------- The event ---------- */

/** Matches in play now. Empty when the feed is stale: nothing is "now" then. */
export function onCourtNow(
  event: Pick<TourEvent, "matches">,
  stale: boolean,
): readonly TourMatch[] {
  if (stale) return [];
  return event.matches.filter((match) => match.status === "live");
}

export interface TourDay {
  /** "2026-12-05", or "unscheduled". */
  readonly key: string;
  readonly label: string;
  readonly matches: readonly TourMatch[];
}

function byInstant(a: TourMatch, b: TourMatch): number {
  return (matchInstant(a) ?? "9999").localeCompare(matchInstant(b) ?? "9999");
}

/** The order of play, a day at a time; matches with no time come last. */
export function orderOfPlay(
  event: Pick<TourEvent, "matches" | "editorial">,
): readonly TourDay[] {
  const days = new Map<string, TourMatch[]>();
  const unscheduled: TourMatch[] = [];
  for (const match of event.matches) {
    const instant = matchInstant(match);
    if (!instant) {
      unscheduled.push(match);
      continue;
    }
    const key = dayOf(instant, match.timezone ?? event.editorial.timezone);
    days.set(key, [...(days.get(key) ?? []), match]);
  }
  const ordered: TourDay[] = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, matches]) => ({
      key,
      label: dayLabel(key),
      matches: [...matches].sort(byInstant),
    }));
  if (unscheduled.length)
    ordered.push({
      key: "unscheduled",
      label: "Time to be announced",
      matches: unscheduled,
    });
  return ordered;
}

/** The day to open on: today, else the next day with play, else the last. */
export function defaultDay(
  days: readonly TourDay[],
  now: number,
  timezone?: string,
): string | undefined {
  const today = dayOf(new Date(now).toISOString(), timezone);
  const dated = days.filter((day) => day.key !== "unscheduled");
  return (
    dated.find((day) => day.key === today)?.key ??
    dated.find((day) => day.key > today)?.key ??
    dated.at(-1)?.key ??
    days[0]?.key
  );
}

/** Finished matches, the latest first. */
export function tourResults(
  event: Pick<TourEvent, "matches">,
): readonly TourMatch[] {
  return event.matches
    .filter((match) => match.status === "completed")
    .sort((a, b) => byInstant(b, a));
}

function bracketMatch(
  match: TourMatch,
  options: {
    readonly timezone?: string;
    readonly stale: boolean;
    readonly followed?: string;
  },
): BracketMatchData {
  const view = tourMatchView(match, options);
  const tbd = !view.sides[0].known && !view.sides[1].known;
  const status: BracketMatchData["status"] = tbd
    ? "tbd"
    : match.status === "live" && !options.stale
      ? "live"
      : match.status === "completed"
        ? "final"
        : "scheduled";
  const team = (side: TourSide) => ({
    name: side.known ? side.name : "To be decided",
    ...(side.setsWon !== undefined && match.status !== "scheduled"
      ? { score: side.setsWon }
      : {}),
    ...(side.won ? { winner: true } : {}),
    ...(options.followed && side.key === options.followed
      ? { followed: true }
      : {}),
  });
  const meta = [match.court, match.status === "scheduled" ? view.time : null]
    .filter(Boolean)
    .join(", ");
  return {
    id: match.id,
    status,
    teams: [team(view.sides[0]), team(view.sides[1])],
    ...(meta ? { meta } : {}),
    ...(match.status === "live"
      ? {
          note: options.stale
            ? "Results delayed"
            : `Set ${Math.max(1, match.sets.length)}`,
        }
      : {}),
  };
}

/** The bracket for the Duna Live bracket part, one round at a time. */
export function tourBracket(
  event: Pick<TourEvent, "bracket" | "editorial">,
  options: { readonly stale: boolean; readonly followed?: string },
): readonly BracketRoundData[] {
  return event.bracket.map((round) => ({
    id: round.key,
    name: round.label,
    matches: round.matches.map((match) =>
      bracketMatch(match, {
        timezone: event.editorial.timezone,
        stale: options.stale,
        followed: options.followed,
      }),
    ),
  }));
}

export interface TourPool {
  readonly id: string;
  readonly caption: string;
  /** "3 of 6 played". */
  readonly progress: string;
  readonly rows: readonly PoolRow[];
}

function poolRows(
  standings: readonly TourStanding[],
  followed?: string,
): readonly PoolRow[] {
  return standings
    .filter((standing) => knownTeam(standing.team))
    .map((standing) => ({
      id: standing.team.key,
      team: standing.team.label,
      wins: standing.wins,
      losses: standing.losses,
      diff: standing.pointsFor - standing.pointsAgainst,
      ...(followed && standing.team.key === followed ? { followed: true } : {}),
    }));
}

/** Pools for the Duna Live pool part. A pool with no named team is left out. */
export function tourPools(
  event: Pick<TourEvent, "pools">,
  followed?: string,
): readonly TourPool[] {
  return event.pools
    .map((pool) => ({
      id: pool.name,
      caption: /pool/i.test(pool.name) ? pool.name : `Pool ${pool.name}`,
      progress: `${pool.completedMatches} of ${pool.matchCount} played`,
      rows: poolRows(pool.standings, followed),
    }))
    .filter((pool) => pool.rows.length > 0);
}

/* ---------- A team's path ---------- */

export interface TourPath {
  readonly team: TourTeam;
  /** Every match of the team, in playing order. */
  readonly matches: readonly TourMatch[];
  readonly live?: TourMatch;
  readonly next?: TourMatch;
  /** "3 won, 1 lost"; absent before the team has finished a match. */
  readonly record?: string;
  /** "Champion", "Runner-up", "Third place": only what the results fix. */
  readonly finish?: string;
  /** Its pool and its row there. */
  readonly pool?: {
    readonly caption: string;
    readonly rows: readonly PoolRow[];
  };
}

/** Every named team that has a match, by key. */
export function tourTeams(
  event: Pick<TourEvent, "matches">,
): ReadonlyMap<string, TourTeam> {
  const teams = new Map<string, TourTeam>();
  for (const match of event.matches) {
    for (const team of [match.teamA, match.teamB]) {
      if (knownTeam(team) && !teams.has(team.key)) teams.set(team.key, team);
    }
  }
  return teams;
}

export function tourPath(
  event: Pick<TourEvent, "matches" | "pools" | "podium">,
  teamKey: string,
  stale: boolean,
): TourPath | undefined {
  const team = tourTeams(event).get(teamKey);
  if (!team) return undefined;
  const matches = event.matches
    .filter(
      (match) => match.teamA.key === teamKey || match.teamB.key === teamKey,
    )
    .sort(byInstant);
  const finished = matches.filter((match) => match.status === "completed");
  const wins = finished.filter(
    (match) =>
      (match.winnerSide === "A" && match.teamA.key === teamKey) ||
      (match.winnerSide === "B" && match.teamB.key === teamKey),
  ).length;
  const decided = finished.filter((match) => match.winnerSide).length;
  const live = stale
    ? undefined
    : matches.find((match) => match.status === "live");
  const next = matches.find((match) => match.status === "scheduled");
  const finish =
    event.podium.champion?.key === teamKey
      ? "Champion"
      : event.podium.runnerUp?.key === teamKey
        ? "Runner-up"
        : event.podium.thirdPlace?.key === teamKey
          ? "Third place"
          : undefined;
  const pool = event.pools.find((candidate) =>
    candidate.standings.some((standing) => standing.team.key === teamKey),
  );
  const rows = pool ? poolRows(pool.standings, teamKey) : [];
  return {
    team,
    matches,
    ...(live ? { live } : {}),
    ...(next ? { next } : {}),
    ...(decided > 0 ? { record: `${wins} won, ${decided - wins} lost` } : {}),
    ...(finish ? { finish } : {}),
    ...(pool && rows.length
      ? {
          pool: {
            caption: /pool/i.test(pool.name) ? pool.name : `Pool ${pool.name}`,
            rows,
          },
        }
      : {}),
  };
}

/* ---------- Find a player or a team ---------- */

/** As Find a player: from two letters. */
export const TOUR_SEARCH_MIN = 2;
export const TOUR_SEARCH_LIMIT = 20;

export interface TourSearchResult extends TourFieldTeam {
  readonly status: { readonly tone: StatusTone; readonly text: string };
}

function fold(value: string): string {
  return value
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLocaleLowerCase("en-US")
    .trim();
}

function labelKey(label: string): string {
  return fold(label)
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Where a team is right now, from its matches. */
export function teamStatus(
  matches: readonly TourMatch[],
  options: { readonly timezone?: string; readonly stale: boolean },
): TourSearchResult["status"] {
  const live = options.stale
    ? undefined
    : matches.find((match) => match.status === "live");
  if (live)
    return {
      tone: "live",
      text: live.court ? `Playing now, ${live.court}` : "Playing now",
    };
  const next = [...matches]
    .sort(byInstant)
    .find((match) => match.status === "scheduled");
  if (next) {
    const view = tourMatchView(next, options);
    return {
      tone: "neutral",
      text:
        [view.day, view.time, next.court].filter(Boolean).join(", ") ||
        "Next match to be announced",
    };
  }
  if (matches.some((match) => match.status === "completed"))
    return { tone: "neutral", text: "No match left to play" };
  return { tone: "neutral", text: "No match yet" };
}

export interface TourFieldTeam {
  /** The team's key when it has a match (so it has a path). */
  readonly key?: string;
  readonly label: string;
  readonly players: readonly string[];
  readonly seed?: number;
  readonly countryCode?: string;
}

/**
 * The field: the entry list, each entry joined to its team in the draw by
 * name, then any team that has a match but no entry. Seeds first.
 */
export function tourField(
  event: Pick<TourEvent, "matches" | "teamEntries">,
): readonly TourFieldTeam[] {
  const withMatches = tourTeams(event);
  const byLabel = new Map<string, TourTeam>();
  for (const team of withMatches.values())
    byLabel.set(labelKey(team.label), team);
  const field = new Map<string, TourFieldTeam>();
  for (const entry of event.teamEntries) {
    const team =
      byLabel.get(labelKey(entry.label)) ??
      byLabel.get(
        labelKey(entry.players.map((player) => player.name).join(" / ")),
      );
    field.set(team?.key ?? `entry:${entry.externalTeamId}`, {
      ...(team ? { key: team.key } : {}),
      label: entry.label,
      players: entry.players.map((player) => player.name),
      ...(entry.seed !== undefined ? { seed: entry.seed } : {}),
      ...(entry.countryCode ? { countryCode: entry.countryCode } : {}),
    });
  }
  for (const team of withMatches.values()) {
    if (field.has(team.key)) continue;
    field.set(team.key, {
      key: team.key,
      label: team.label,
      players: team.players.map((player) => player.name),
      ...(team.seed !== undefined ? { seed: team.seed } : {}),
      ...(team.countryCode ? { countryCode: team.countryCode } : {}),
    });
  }
  return [...field.values()].sort(
    (a, b) =>
      (a.seed ?? Number.MAX_SAFE_INTEGER) -
        (b.seed ?? Number.MAX_SAFE_INTEGER) || a.label.localeCompare(b.label),
  );
}

/**
 * Teams and players of the event whose first name, last name or team name
 * starts with the query. Pro players are public figures on a published
 * entry list, so a surname matches (unlike a junior in a Duna event).
 */
export function searchTour(
  event: Pick<TourEvent, "matches" | "teamEntries" | "editorial">,
  query: string,
  stale: boolean,
): readonly TourSearchResult[] {
  const needle = fold(query);
  if (needle.length < TOUR_SEARCH_MIN) return [];
  const matches = (candidate: TourFieldTeam) =>
    fold(candidate.label).startsWith(needle) ||
    [candidate.label, ...candidate.players].some((name) =>
      fold(name)
        .split(/[^\p{L}\p{N}]+/u)
        .some((word) => word.startsWith(needle)),
    );
  return tourField(event)
    .filter(matches)
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(0, TOUR_SEARCH_LIMIT)
    .map((candidate) => ({
      ...candidate,
      status: teamStatus(
        candidate.key
          ? event.matches.filter(
              (match) =>
                match.teamA.key === candidate.key ||
                match.teamB.key === candidate.key,
            )
          : [],
        { timezone: event.editorial.timezone, stale },
      ),
    }));
}

/* ---------- Tabs ---------- */

export type TourTab =
  "today" | "draw" | "schedule" | "teams" | "picks" | "about";

export const TOUR_TAB_LABELS: Record<TourTab, string> = {
  today: "Today",
  draw: "Draw",
  schedule: "Schedule",
  teams: "Teams",
  picks: "My picks",
  about: "About",
};

/** The tabs an event has: only the ones with something in them. */
export function tourTabs(
  event: Pick<
    TourEvent,
    "matches" | "bracket" | "pools" | "teamEntries" | "liveStandings"
  >,
  options: { readonly picks: boolean },
): readonly TourTab[] {
  const tabs: TourTab[] = ["today"];
  if (event.bracket.length > 0 || event.pools.length > 0) tabs.push("draw");
  if (event.matches.length > 0) tabs.push("schedule");
  if (event.teamEntries.length > 0 || event.liveStandings.length > 0)
    tabs.push("teams");
  if (options.picks) tabs.push("picks");
  tabs.push("about");
  return tabs;
}
