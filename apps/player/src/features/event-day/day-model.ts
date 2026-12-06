/**
 * The event day as the screen shows it, built from the API's answers
 * (`player.live.eventDay` and `public.live.snapshot`). Pure: no React, no
 * clock, no storage. The answer comes first (which court, when, against
 * whom), then the day in order, what the format fixes next, the pool and the
 * bracket. Nothing here predicts a result.
 */
import type {
  BracketMatchData,
  BracketRoundData,
  PoolRow,
  StatusTone,
} from "@duna/ui/native";
import type {
  DayEntry,
  EventSnapshot,
  LiveMatchCard,
  LiveOutcome,
  LivePath,
  PublicPlayerDay,
  SnapshotDivision,
} from "./types";

/**
 * A day as either read gives it: my own (`player.live.eventDay`, with the
 * teams I follow) or anyone's public one (`public.live.eventPlayerDay`).
 */
export type PlayerEventDay = PublicPlayerDay & {
  readonly followedTeamIds?: readonly string[];
};

type Side = LiveMatchCard["sideA"];
type BaseOutcome = LiveOutcome["outcome"];

const FINISHED: ReadonlySet<LiveMatchCard["state"]> = new Set([
  "decided",
  "walkover",
  "not-needed",
  "cancelled",
]);
/** Still to be played on a court (a reported score is no longer in the way). */
const AHEAD: ReadonlySet<LiveMatchCard["state"]> = new Set([
  "ready",
  "called",
  "live",
  "stopped",
]);

/** Who the day belongs to, for the words: you, or the junior by first name. */
export interface DayVoice {
  readonly self: boolean;
  readonly name: string;
}

export function voiceOf(personName: string, self: boolean): DayVoice {
  return { self, name: personName.trim().split(/\s+/)[0] || "Your player" };
}

const subject = (voice: DayVoice) => (voice.self ? "You" : voice.name);
const verb = (voice: DayVoice, you: string, they: string) =>
  voice.self ? you : they;

export function ordinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return `${value}th`;
  const unit = value % 10;
  return `${value}${unit === 1 ? "st" : unit === 2 ? "nd" : unit === 3 ? "rd" : "th"}`;
}

/** "10:40 AM" in the event's timezone. */
export function clockText(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));
}

/** "10:40": the day's rows carry the hour without AM or PM. */
export function shortClock(iso: string, timezone: string): string {
  return clockText(iso, timezone).replace(/\s?[AP]M$/i, "");
}

/** "Court 7" is court 7; "Centre Court" keeps its name. */
export function courtNumber(name: string): number | string {
  const found = /^court\s+(\d+)$/i.exec(name.trim());
  return found ? Number(found[1]) : name;
}

export function sideName(side: Side): string {
  return side.team?.name ?? side.awaiting ?? "Bye";
}

function teamIdsOf(match: LiveMatchCard): readonly string[] {
  return [match.sideA.team?.id, match.sideB.team?.id].filter(
    (id): id is string => Boolean(id),
  );
}

/** The other side of a match, seen from one team. */
export function opponentSide(match: LiveMatchCard, teamId?: string): Side {
  if (teamId && match.sideB.team?.id === teamId) return match.sideA;
  return match.sideB;
}

/** A finished score from one team's side: "Won 21, 17" or "Lost 19-21, 18-21". */
export function resultText(
  match: LiveMatchCard,
  teamId?: string,
): { readonly text: string; readonly won: boolean } | null {
  const score = match.score;
  if (!score) return null;
  const mineFirst = !teamId || match.sideA.team?.id === teamId;
  const won = score.winnerTeamId
    ? score.winnerTeamId === (teamId ?? match.sideA.team?.id)
    : false;
  if (score.forfeit) return { text: won ? "Won by forfeit" : "Forfeit", won };
  const sets = score.sets.map(([a, b]) => (mineFirst ? [a, b] : [b, a]));
  if (!sets.length) return { text: won ? "Won" : "Lost", won };
  const points =
    sets.length === 1
      ? `${sets[0]![0]}, ${sets[0]![1]}`
      : sets.map(([mine, theirs]) => `${mine}-${theirs}`).join(", ");
  return { text: `${won ? "Won" : "Lost"} ${points}`, won };
}

/* ---------- The answer ---------- */

export type DayAnswer =
  | {
      readonly kind: "court";
      readonly matchId: string;
      /** The court's number ("7") when it has one; else its whole name. */
      readonly court: number | string;
      readonly courtName: string;
      readonly time?: string;
      readonly opponent: string;
      readonly state: "next" | "called" | "live";
      readonly round: string;
      /** "Delayed 15 min, now 10:55 AM": a director moved it back. */
      readonly delayed?: string;
    }
  | {
      readonly kind: "no-court";
      readonly matchId: string;
      readonly time?: string;
      readonly opponent: string;
      readonly round: string;
      readonly delayed?: string;
    }
  | { readonly kind: "done"; readonly headline: string; readonly line: string }
  | { readonly kind: "watching" };

/**
 * "Delayed 15 min, now 10:55 AM": a match a director moved back that has not
 * started. The minutes and the new time are the server's; nothing is added up
 * here. Null once it is called, in play or over.
 */
export function delayText(
  match: Pick<LiveMatchCard, "state" | "delayedMinutes" | "scheduledAt">,
  timezone: string,
): string | null {
  if (!match.delayedMinutes) return null;
  if (match.state !== "ready" && match.state !== "waiting") return null;
  const now = match.scheduledAt
    ? `, now ${clockText(match.scheduledAt, timezone)}`
    : "";
  return `Delayed ${match.delayedMinutes} min${now}`;
}

function roundLine(match: LiveMatchCard): string {
  return match.pool ? `Pool ${match.pool}` : match.label;
}

function doneAnswer(
  day: PlayerEventDay,
  voice: DayVoice,
): Extract<DayAnswer, { kind: "done" }> {
  const path = day.entries.find((entry) => entry.path)?.path;
  const who = subject(voice);
  if (path?.status === "champion")
    return {
      kind: "done",
      headline: "Champions",
      line: `${who} won the ${day.entries[0]?.division.name ?? "division"}.`,
    };
  if (path?.place)
    return {
      kind: "done",
      headline: "Finished",
      line: `${who} finished ${ordinal(path.place)}${path.placeTied ? ", shared" : ""}.`,
    };
  if (!day.entries.some((entry) => entry.matches.length))
    return {
      kind: "done",
      headline: "No matches yet",
      line: "Matches appear here when the draw is published.",
    };
  return {
    kind: "done",
    headline: "Nothing to play right now",
    line: `${who} ${verb(voice, "have", "has")} no match waiting. The next one shows here as soon as it is set.`,
  };
}

export function dayAnswer(
  day: PlayerEventDay | undefined,
  voice: DayVoice,
): DayAnswer {
  if (!day) return { kind: "watching" };
  const next = day.next;
  if (!next) return doneAnswer(day, voice);
  const teamId = teamOfMatch(day.entries, next.id);
  // A heat (King / Queen of the Beach) is played against its whole field.
  const opponent = next.heat
    ? `the ${next.heat.teams.length} in ${next.label}`
    : sideName(opponentSide(next, teamId));
  const time = next.scheduledAt
    ? clockText(next.scheduledAt, day.event.timezone)
    : undefined;
  const delayed = delayText(next, day.event.timezone);
  if (!next.court)
    return {
      kind: "no-court",
      matchId: next.id,
      opponent,
      round: roundLine(next),
      ...(time ? { time } : {}),
      ...(delayed ? { delayed } : {}),
    };
  return {
    kind: "court",
    matchId: next.id,
    court: courtNumber(next.court.name),
    courtName: next.court.name,
    opponent,
    state:
      next.state === "live"
        ? "live"
        : next.state === "called"
          ? "called"
          : "next",
    round: roundLine(next),
    ...(time ? { time } : {}),
    ...(delayed ? { delayed } : {}),
  };
}

/* ---------- Before the event is live ---------- */

type EventRef = PlayerEventDay["event"];

/**
 * The club published the schedule and has not gone live yet: courts and
 * times are shown, nothing is in play and nobody keeps score.
 */
export function beforeLive(event: Pick<EventRef, "phase"> | undefined) {
  return event?.phase === "upcoming";
}

const dayKey = (iso: string, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));

/**
 * "Schedule published 4:10 PM. Courts can still change." The weekday is
 * added when it was published on another day than the first match, so the
 * time is never read as today's.
 */
export function publishedText(
  event: Pick<EventRef, "phase" | "schedulePublishedAt" | "timezone">,
  firstMatchAt?: string,
): string | null {
  if (!event.schedulePublishedAt || !beforeLive(event)) return null;
  const at = event.schedulePublishedAt;
  const otherDay =
    firstMatchAt !== undefined &&
    dayKey(at, event.timezone) !== dayKey(firstMatchAt, event.timezone);
  const day = otherDay
    ? `${new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        timeZone: event.timezone,
      }).format(new Date(at))} `
    : "";
  return `Schedule published ${day}${clockText(at, event.timezone)}. Courts can still change.`;
}

/**
 * The words over the answer: "Next match", "Called to court", "On court
 * now", or before the event is live "Your first match".
 */
export function answerLabel(
  answer: DayAnswer,
  voice: DayVoice,
  before: boolean,
): string | null {
  if (answer.kind !== "court" && answer.kind !== "no-court") return null;
  if (before)
    return voice.self ? "Your first match" : `${voice.name}'s first match`;
  if (answer.kind === "no-court") return "Next match";
  return answer.state === "live"
    ? "On court now"
    : answer.state === "called"
      ? "Called to court"
      : "Next match";
}

/** The team a match belongs to, from the day's entries. */
export function teamOfMatch(
  entries: readonly DayEntry[],
  matchId: string,
): string | undefined {
  return entries.find((entry) =>
    entry.matches.some((match) => match.id === matchId),
  )?.team?.id;
}

/** Every match of the event, from the snapshot. */
export function allMatches(
  snapshot: EventSnapshot | undefined,
): LiveMatchCard[] {
  return snapshot?.divisions.flatMap((division) => division.matches) ?? [];
}

/**
 * How many matches are still to be played on the court before this one.
 * Unknown (no snapshot, no time) is `undefined`: the screen then says
 * nothing rather than guess.
 */
export function matchesAhead(
  snapshot: EventSnapshot | undefined,
  match: LiveMatchCard,
): number | undefined {
  if (!snapshot || !match.court || !match.scheduledAt) return undefined;
  const mine = Date.parse(match.scheduledAt);
  return allMatches(snapshot).filter(
    (other) =>
      other.id !== match.id &&
      other.court?.id === match.court!.id &&
      AHEAD.has(other.state) &&
      (other.state === "live" ||
        (other.scheduledAt !== undefined &&
          Date.parse(other.scheduledAt) < mine)),
  ).length;
}

/** "You're up in 2 matches": the line under the answer. */
export function upText(
  match: LiveMatchCard,
  ahead: number | undefined,
  voice: DayVoice,
): string | null {
  const who = voice.self ? "You're" : `${voice.name} is`;
  if (match.state === "live") return `${who} on court now`;
  if (match.state === "called")
    return voice.self
      ? "You've been called. Go to the court now."
      : `${voice.name} has been called to the court.`;
  if (ahead === undefined) return null;
  if (ahead === 0) return `${who} up next on this court`;
  if (ahead === 1) return `${who} up after the match on court now`;
  return `${who} up in ${ahead} matches`;
}

/* ---------- The court map ---------- */

export interface CourtsView {
  readonly courts: readonly (number | string)[];
  readonly mine?: number | string;
  readonly live: readonly (number | string)[];
}

export function courtsView(
  snapshot: EventSnapshot | undefined,
  mineName?: string,
): CourtsView | null {
  if (!snapshot?.courts.length) return null;
  return {
    courts: snapshot.courts.map((entry) => courtNumber(entry.court.name)),
    live: snapshot.courts
      .filter((entry) => entry.now?.state === "live")
      .map((entry) => courtNumber(entry.court.name)),
    ...(mineName ? { mine: courtNumber(mineName) } : {}),
  };
}

/* ---------- The day in order ---------- */

export interface DayRow {
  readonly id: string;
  readonly time: string;
  readonly title: string;
  readonly detail: string;
  readonly status: { readonly tone: StatusTone; readonly text: string };
  readonly state: "done" | "now" | "upcoming";
  /** "Corrected 2:14 PM": the club corrected this result (M-LIVE-2). */
  readonly corrected?: string;
}

function rowStatus(
  match: LiveMatchCard,
  teamId: string | undefined,
  isNext: boolean,
  before: boolean,
): DayRow["status"] {
  switch (match.state) {
    case "live":
      return { tone: "live", text: "Live" };
    case "called":
      return { tone: "warn", text: "Called" };
    case "stopped":
      return { tone: "warn", text: "Stopped" };
    case "result-pending":
      return { tone: "warn", text: "Score to confirm" };
    case "disputed":
      return { tone: "warn", text: "Score disputed" };
    case "walkover":
      return { tone: "neutral", text: "Bye" };
    case "not-needed":
      return { tone: "neutral", text: "Not needed" };
    case "cancelled":
      return { tone: "neutral", text: "Cancelled" };
    case "decided": {
      const result = resultText(match, teamId);
      return result
        ? { tone: result.won ? "ok" : "neutral", text: result.text }
        : { tone: "neutral", text: "Final" };
    }
    default:
      if (match.delayedMinutes)
        return { tone: "warn", text: `Delayed ${match.delayedMinutes} min` };
      return {
        tone: "neutral",
        text: isNext ? (before ? "First match" : "Up next") : "Later",
      };
  }
}

export function dayRows(day: PlayerEventDay): DayRow[] {
  const before = beforeLive(day.event);
  const seen = new Set<string>();
  const rows: { row: DayRow; at: number; order: number }[] = [];
  let order = 0;
  for (const entry of day.entries) {
    for (const match of entry.matches) {
      if (seen.has(match.id)) continue;
      seen.add(match.id);
      const isNext = day.next?.id === match.id;
      const place = [match.court?.name, roundLine(match)]
        .filter(Boolean)
        .join(", ");
      // A delay is said with its new time; the chip carries the minutes.
      const late = delayText(match, day.event.timezone);
      const where = late ? `${place} · ${late}` : place;
      rows.push({
        at: match.scheduledAt
          ? Date.parse(match.scheduledAt)
          : Number.POSITIVE_INFINITY,
        order: (order += 1),
        row: {
          id: match.id,
          time: match.scheduledAt
            ? shortClock(match.scheduledAt, day.event.timezone)
            : "Later",
          title: match.heat
            ? match.label
            : sideName(opponentSide(match, entry.team?.id)),
          detail: match.corrected
            ? [
                where,
                `Corrected ${clockText(match.corrected.at, day.event.timezone)}`,
                match.corrected.afterPlay
                  ? "Result corrected after play"
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : where,
          ...(match.corrected
            ? {
                corrected: `Corrected ${clockText(match.corrected.at, day.event.timezone)}`,
              }
            : {}),
          status: rowStatus(match, entry.team?.id, isNext, before),
          state: FINISHED.has(match.state)
            ? "done"
            : isNext
              ? "now"
              : "upcoming",
        },
      });
    }
  }
  return rows
    .sort((a, b) => a.at - b.at || a.order - b.order)
    .map((entry) => entry.row);
}

/* ---------- What happens next ---------- */

export interface Branch {
  readonly id: string;
  readonly condition: string;
  readonly outcome: string;
  readonly detail?: string;
  readonly then?: string;
  readonly lead: boolean;
}

function outcomeWords(outcome: BaseOutcome): string {
  switch (outcome.kind) {
    case "match":
      return outcome.match.label;
    case "champion":
      return "Champions";
    case "place":
      return `${ordinal(outcome.place)} place${outcome.tied ? ", shared" : ""}`;
    case "place-range":
      return `${ordinal(outcome.from)} to ${ordinal(outcome.to)} place`;
    case "pool-out":
      return `Out, ${ordinal(outcome.rank)} in Pool ${outcome.pool}`;
    case "advances":
      return "Through to the next round";
  }
}

function outcomeDetail(
  outcome: BaseOutcome,
  timezone: string,
): string | undefined {
  if (outcome.kind === "advances")
    return "The next match is not in the draw yet.";
  if (outcome.kind !== "match") return undefined;
  const parts = [
    outcome.match.court?.name,
    outcome.match.scheduledAt
      ? clockText(outcome.match.scheduledAt, timezone)
      : undefined,
    outcome.match.opponent
      ? `against ${sideName(outcome.match.opponent)}`
      : undefined,
  ].filter(Boolean);
  const byes =
    outcome.byes > 0
      ? `After ${outcome.byes === 1 ? "a bye" : `${outcome.byes} byes`}.`
      : "";
  const where = parts.length ? `${parts.join(", ")}.` : "";
  return [where, byes].filter(Boolean).join(" ") || undefined;
}

function thenWords(outcome: LiveOutcome): string | undefined {
  if (!outcome.then) return undefined;
  return `Win that: ${outcomeWords(outcome.then.ifWin).toLowerCase()}. Lose: ${outcomeWords(outcome.then.ifLose).toLowerCase()}.`;
}

function branch(
  id: string,
  condition: string,
  outcome: LiveOutcome,
  timezone: string,
  lead: boolean,
): Branch {
  const detail = outcomeDetail(outcome.outcome, timezone);
  const then = thenWords(outcome);
  return {
    id,
    condition,
    outcome: outcomeWords(outcome.outcome),
    lead,
    ...(detail ? { detail } : {}),
    ...(then ? { then } : {}),
  };
}

export interface NextView {
  /** One sentence above the branches ("2nd in Pool B. It depends on other results."). */
  readonly summary?: string;
  readonly branches: readonly Branch[];
}

/** What the format fixes next for one entry. No odds, no "likely". */
export function nextView(
  path: LivePath | undefined,
  timezone: string,
  voice: DayVoice,
  nextMatchTime?: string,
): NextView | null {
  if (!path) return null;
  const who = subject(voice);
  const at = nextMatchTime ? ` at ${nextMatchTime}` : "";
  if (path.next) {
    return {
      branches: [
        branch(
          "win",
          `If ${who.toLowerCase() === "you" ? "you win" : `${who} wins`}${at}`,
          path.next.ifWin,
          timezone,
          true,
        ),
        branch(
          "lose",
          `If ${who.toLowerCase() === "you" ? "you lose" : `${who} loses`}${at}`,
          path.next.ifLose,
          timezone,
          false,
        ),
      ],
    };
  }
  if (path.heat) {
    return {
      summary: `The top ${path.heat.advanceCount} of ${path.heat.field} go through.`,
      branches: [
        branch(
          "advance",
          `If ${voice.self ? "you finish" : `${who} finishes`} in the top ${path.heat.advanceCount}`,
          path.heat.ifAdvance,
          timezone,
          true,
        ),
        branch("not", "If not", path.heat.ifNot, timezone, false),
      ],
    };
  }
  if (path.pool) {
    const pool = path.pool;
    const standing =
      pool.standing === "advances"
        ? `${who} ${verb(voice, "advance", "advances")} whatever the other results are.`
        : pool.standing === "out"
          ? `${who} cannot advance from here.`
          : pool.complete
            ? ""
            : "It depends on the other results.";
    const range =
      pool.bestRank === pool.worstRank || pool.complete
        ? ""
        : ` Best ${ordinal(pool.bestRank)}, worst ${ordinal(pool.worstRank)}.`;
    return {
      summary:
        `${ordinal(pool.rank)} in Pool ${pool.key}${pool.complete ? ", final" : " now"}.${range} ${standing}`.trim(),
      branches: pool.byRank.map((entry, index) =>
        branch(
          `rank-${entry.rank}`,
          `If ${voice.self ? "you finish" : `${who} finishes`} ${ordinal(entry.rank)}`,
          entry.outcome,
          timezone,
          index === 0,
        ),
      ),
    };
  }
  return null;
}

/* ---------- Pool ---------- */

export interface PoolView {
  readonly caption: string;
  readonly rows: readonly PoolRow[];
  readonly advance: number;
  readonly note: string;
}

export function poolView(
  division: SnapshotDivision | undefined,
  poolKey: string | undefined,
  teamId: string | undefined,
): PoolView | null {
  const pool = division?.pools.find((candidate) => candidate.key === poolKey);
  if (!pool) return null;
  return {
    caption: `Pool ${pool.key}${pool.complete ? ", final standings" : ""}`,
    advance: pool.advanceCount,
    rows: pool.rows.map((row) => ({
      id: row.team.id,
      team: row.team.name,
      wins: row.wins,
      losses: row.losses,
      diff: row.pointsFor - row.pointsAgainst,
      followed: row.team.id === teamId,
    })),
    note: pool.advanceCount
      ? `The top ${pool.advanceCount} advance. ${pool.played} of ${pool.total} matches played.`
      : `${pool.played} of ${pool.total} matches played.`,
  };
}

/* ---------- Bracket ---------- */

function setsWon(sets: readonly (readonly [number, number])[], index: 0 | 1) {
  return sets.filter((set) => set[index] > set[index === 0 ? 1 : 0]).length;
}

export function bracketMatch(
  match: LiveMatchCard,
  followed: ReadonlySet<string>,
  timezone: string,
): BracketMatchData {
  const final = match.state === "decided" || match.state === "walkover";
  const live = match.state === "live";
  const status: BracketMatchData["status"] = live
    ? "live"
    : final
      ? "final"
      : match.sideA.team && match.sideB.team
        ? "scheduled"
        : "tbd";
  const sets = match.score?.sets ?? [];
  const score = (index: 0 | 1): number | undefined => {
    if (!sets.length) return undefined;
    if (live || sets.length === 1) return sets.at(-1)![index];
    return setsWon(sets, index);
  };
  const team = (side: Side, index: 0 | 1) => {
    const points = score(index);
    return {
      name: sideName(side),
      ...(points === undefined ? {} : { score: points }),
      ...(final && side.team?.id && match.score?.winnerTeamId === side.team.id
        ? { winner: true }
        : {}),
      ...(side.team?.id && followed.has(side.team.id)
        ? { followed: true }
        : {}),
    };
  };
  const meta = [
    match.court?.name,
    match.scheduledAt && !final
      ? clockText(match.scheduledAt, timezone)
      : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  const note = live
    ? `Set ${Math.max(1, sets.length)}`
    : final
      ? match.score?.forfeit
        ? "Forfeit"
        : "Final"
      : match.state === "called"
        ? "Called"
        : undefined;
  return {
    id: match.id,
    status,
    teams: [team(match.sideA, 0), team(match.sideB, 1)],
    ...(meta ? { meta } : {}),
    ...(note ? { note } : {}),
  };
}

function roundName(
  bracket: LiveMatchCard["bracket"],
  round: number,
  rounds: number,
): string {
  if (bracket === "final") return "Final";
  if (bracket === "losers") return `Contenders ${round}`;
  if (bracket === "consolation") return `Consolation ${round}`;
  const fromEnd = rounds - round;
  if (fromEnd === 0) return "Final";
  if (fromEnd === 1) return "Semifinals";
  if (fromEnd === 2) return "Quarterfinals";
  return `Round ${round}`;
}

const BRACKET_ORDER: Record<LiveMatchCard["bracket"], number> = {
  pool: 0,
  winners: 1,
  losers: 2,
  consolation: 3,
  final: 4,
};

export interface BracketView {
  readonly label: string;
  /** The followed team's matches, in order: "my path". */
  readonly path: readonly BracketMatchData[];
  readonly rounds: readonly BracketRoundData[];
}

/** The elimination part of a division, as "my path" and rounds. */
export function bracketView(
  division: SnapshotDivision | undefined,
  followed: ReadonlySet<string>,
  timezone: string,
): BracketView | null {
  const matches = (division?.matches ?? []).filter(
    (match) => match.bracket !== "pool" && !match.heat,
  );
  if (!division || !matches.length) return null;
  const winnersRounds = Math.max(
    0,
    ...matches
      .filter((match) => match.bracket === "winners")
      .map((match) => match.round),
  );
  const groups = new Map<
    string,
    { bracket: LiveMatchCard["bracket"]; round: number; items: LiveMatchCard[] }
  >();
  for (const match of matches) {
    const key = `${match.bracket}:${match.round}`;
    const group = groups.get(key) ?? {
      bracket: match.bracket,
      round: match.round,
      items: [],
    };
    group.items.push(match);
    groups.set(key, group);
  }
  const rounds = [...groups.entries()]
    .sort(
      ([, a], [, b]) =>
        BRACKET_ORDER[a.bracket] - BRACKET_ORDER[b.bracket] ||
        a.round - b.round,
    )
    .map(([key, group]) => ({
      id: key,
      name: roundName(group.bracket, group.round, winnersRounds),
      matches: group.items
        .sort((a, b) => a.position - b.position)
        .map((match) => bracketMatch(match, followed, timezone)),
    }));
  const path = matches
    .filter((match) => teamIdsOf(match).some((id) => followed.has(id)))
    .sort(
      (a, b) =>
        BRACKET_ORDER[a.bracket] - BRACKET_ORDER[b.bracket] ||
        a.round - b.round,
    )
    .map((match) => bracketMatch(match, followed, timezone));
  return { label: `${division.name} bracket`, path, rounds };
}

/* ---------- A court change ---------- */

export interface CourtChange {
  readonly matchId: string;
  readonly from?: string;
  readonly to: string;
  /** Seen happening on this screen (the number turns over); else already moved. */
  readonly fresh: boolean;
}

/** How long a move that happened before the screen opened is still said. */
export const COURT_CHANGE_NOTICE_MS = 15 * 60_000;

/**
 * A court move worth saying: the next match's court differs from the one
 * this screen was showing, or the API says it was moved a short while ago.
 */
export function detectCourtChange(
  previous: LiveMatchCard | undefined,
  next: LiveMatchCard | undefined,
  nowMs: number,
): CourtChange | null {
  if (!next?.court) return null;
  if (previous && previous.id === next.id) {
    if (!previous.court || previous.court.id === next.court.id) return null;
    return {
      matchId: next.id,
      from: previous.court.name,
      to: next.court.name,
      fresh: true,
    };
  }
  if (previous) return null;
  const moved = next.courtChange;
  if (
    !moved?.to ||
    moved.to.id !== next.court.id ||
    !moved.from ||
    nowMs - Date.parse(moved.at) > COURT_CHANGE_NOTICE_MS
  )
    return null;
  return {
    matchId: next.id,
    from: moved.from.name,
    to: next.court.name,
    fresh: false,
  };
}

/** "Court changed: 7 to 9" (the board's words). */
export function courtChangeText(change: CourtChange): string {
  const short = (name: string) => String(courtNumber(name));
  return change.from
    ? `Court changed: ${short(change.from)} to ${short(change.to)}`
    : `Court set: ${short(change.to)}`;
}

/* ---------- The whole screen ---------- */

export interface EntryView {
  readonly id: string;
  readonly division: string;
  readonly teamName?: string;
  readonly next: NextView | null;
  readonly pool: PoolView | null;
  readonly bracket: BracketView | null;
}

export interface EventDayView {
  readonly title: string;
  /** "Golden Hour Open, Pool B". */
  readonly line: string;
  readonly live: boolean;
  /** The schedule is out and the event has not gone live: no live chrome. */
  readonly before: boolean;
  /** "Schedule published 4:10 PM. Courts can still change." */
  readonly published: string | null;
  /** The club shows courts to players only, and this reader is not one. */
  readonly courtsHidden: boolean;
  /** "Your first match", "Next match", "On court now". */
  readonly label: string | null;
  readonly answer: DayAnswer;
  readonly up: string | null;
  readonly courts: CourtsView | null;
  readonly rows: readonly DayRow[];
  readonly entries: readonly EntryView[];
  readonly nextMatch?: LiveMatchCard;
}

export function eventDayView(input: {
  readonly day?: PlayerEventDay;
  readonly snapshot?: EventSnapshot;
  readonly self: boolean;
}): EventDayView | null {
  const { day, snapshot, self } = input;
  const event = day?.event ?? snapshot?.event;
  if (!event) return null;
  const voice = voiceOf(day?.person.name ?? "", self);
  const answer = dayAnswer(day, voice);
  const next = day?.next;
  const followed = new Set<string>([
    ...(day?.entries.flatMap((entry) => (entry.team ? [entry.team.id] : [])) ??
      []),
    ...(day?.followedTeamIds ?? []),
  ]);
  const entries: EntryView[] = day
    ? day.entries.map((entry) => {
        const division = snapshot?.divisions.find(
          (candidate) => candidate.id === entry.division.id,
        );
        const poolKey =
          entry.path?.pool?.key ??
          entry.matches.find((match) => match.pool)?.pool;
        return {
          id: entry.division.id,
          division: entry.division.name,
          ...(entry.team ? { teamName: entry.team.name } : {}),
          next: nextView(
            entry.path,
            event.timezone,
            voice,
            entry.next?.scheduledAt
              ? clockText(entry.next.scheduledAt, event.timezone)
              : undefined,
          ),
          pool: poolView(division, poolKey, entry.team?.id),
          bracket: bracketView(division, followed, event.timezone),
        };
      })
    : (snapshot?.divisions ?? []).map((division) => ({
        id: division.id,
        division: division.name,
        next: null,
        pool: null,
        bracket: bracketView(division, followed, event.timezone),
      }));
  const round =
    answer.kind === "court" || answer.kind === "no-court" ? answer.round : "";
  const before = beforeLive(event);
  return {
    title: event.title,
    line: [event.title, round].filter(Boolean).join(", "),
    live: event.status === "live" && !before,
    before,
    published: publishedText(event, next?.scheduledAt),
    courtsHidden: event.courtsShown === false,
    label: answerLabel(answer, voice, before),
    answer,
    // Before the event is live nothing is in play: no "up in 2 matches".
    up:
      next && !before
        ? upText(next, matchesAhead(snapshot, next), voice)
        : null,
    courts: courtsView(snapshot, next?.court?.name),
    rows: day ? dayRows(day) : [],
    entries,
    ...(next ? { nextMatch: next } : {}),
  };
}
