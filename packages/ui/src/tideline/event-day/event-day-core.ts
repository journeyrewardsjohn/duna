/**
 * Pure logic behind the Tideline 5 live parts (docs/design/tideline-5.md):
 * the six states every part carries, the number roll's spoken text, the
 * floating action's collapse rule, the court map's text equivalent, the
 * bracket's pairs and connectors, and pool standings with ties.
 *
 * No DOM and no React: the web components in this folder and the native ones
 * in `packages/ui/src/native/event-day` both render from it.
 */

/* ---------- The six states ---------- */

/**
 * What a live part is doing with its data. `ready` is the resting state;
 * the other six are the states the design names: loading, updating,
 * changed, saved, offline and failed.
 */
export type SyncState =
  "ready" | "loading" | "updating" | "changed" | "saved" | "offline" | "failed";

export const SYNC_STATES: readonly SyncState[] = [
  "ready",
  "loading",
  "updating",
  "changed",
  "saved",
  "offline",
  "failed",
];

export type StatusTone = "neutral" | "live" | "ok" | "warn";

export interface SyncNoteOptions {
  /** When the data on screen was last good, already formatted ("10:32 AM"). */
  readonly asOf?: string;
  /** What was saved, in words ("Score saved. Bracket updated."). */
  readonly savedText?: string;
  /** What could not be done, in words ("We couldn't reach the schedule."). */
  readonly failedText?: string;
  /** A reference support can look up. */
  readonly reference?: string;
}

export interface SyncNote {
  readonly tone: StatusTone;
  readonly text: string;
  /** Screen readers hear failures at once and everything else politely. */
  readonly urgent: boolean;
}

/**
 * The words a state is said in. Colour never carries a state alone, so every
 * state that shows anything has words. `ready`, `loading` and `changed` say
 * nothing here: loading is a skeleton and a change is shown where it happened.
 */
export function syncNote(
  state: SyncState,
  { asOf, savedText, failedText, reference }: SyncNoteOptions = {},
): SyncNote | null {
  switch (state) {
    case "updating":
      return { tone: "neutral", text: "Updating", urgent: false };
    case "saved":
      return { tone: "ok", text: savedText ?? "Saved", urgent: false };
    case "offline":
      return {
        tone: "warn",
        text: asOf
          ? `Offline. Showing ${asOf}`
          : "Offline. Showing the last update",
        urgent: false,
      };
    case "failed": {
      const text = failedText ?? "Could not load";
      return {
        tone: "warn",
        text: reference ? `${text} Reference ${reference}` : text,
        urgent: true,
      };
    }
    default:
      return null;
  }
}

/* ---------- NumberRoll ---------- */

export interface NumberRollTextOptions {
  /** Turns the value into the digits shown. */
  readonly format?: (value: number | string) => string;
  /** Words before the number: "Court" reads "Court 7". */
  readonly label?: string;
  /** Words after the number: "points" reads "18 points". */
  readonly unit?: string;
}

/** What a screen reader hears for a rolling number: the value with its words. */
export function numberRollText(
  value: number | string,
  { format = String, label, unit }: NumberRollTextOptions = {},
): string {
  return [label, format(value), unit]
    .filter((part) => part !== undefined && part !== "")
    .join(" ");
}

/* ---------- FloatingAction ---------- */

/** Pixels of scroll after which the floating action keeps only its icon. */
export const FLOATING_COLLAPSE_AT = 8;
/** The smallest floating target, in CSS pixels and in points. */
export const FLOATING_MIN_TARGET = 44;

/**
 * The floating action shows its label at the top of a page and collapses to
 * its icon once the page has scrolled. A controlled value wins.
 */
export function floatingLabelCollapsed(
  scrollTop: number,
  controlled?: boolean,
  threshold: number = FLOATING_COLLAPSE_AT,
): boolean {
  if (controlled !== undefined) return controlled;
  return scrollTop > threshold;
}

/* ---------- Skeleton timing ---------- */

/** A skeleton shows after this wait, so fast answers show none. */
export const SKELETON_DELAY_MS = 250;
/** Once shown, a skeleton holds at least this long, so it never flickers. */
export const SKELETON_HOLD_MS = 400;

/* ---------- CourtMap ---------- */

export interface CourtMapInput {
  /** How many courts (numbered from 1), or their names in venue order. */
  readonly courts: number | readonly (number | string)[];
  /** The viewer's court. */
  readonly mine?: number | string;
  /** Courts with a match in play. */
  readonly live?: readonly (number | string)[];
}

export interface CourtMapCell {
  readonly id: string;
  readonly label: string;
  readonly mine: boolean;
  readonly live: boolean;
}

export function courtMapCells({
  courts,
  mine,
  live = [],
}: CourtMapInput): CourtMapCell[] {
  const names =
    typeof courts === "number"
      ? Array.from({ length: Math.max(0, Math.floor(courts)) }, (_, i) => i + 1)
      : [...courts];
  const liveSet = new Set(live.map(String));
  return names.map((name) => {
    const id = String(name);
    return {
      id,
      label: id,
      mine: mine !== undefined && String(mine) === id,
      live: liveSet.has(id),
    };
  });
}

function listInWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The court map in one sentence, for screen readers and for anyone who
 * cannot see the grid: how many courts, which is theirs, which are in play.
 */
export function courtMapSummary(input: CourtMapInput): string {
  const cells = courtMapCells(input);
  const parts = [`${cells.length} ${cells.length === 1 ? "court" : "courts"}.`];
  const mine = cells.find((cell) => cell.mine);
  if (mine) {
    parts.push(
      `Your court is ${mine.label}${mine.live ? ", in play now" : ""}.`,
    );
  }
  const live = cells.filter((cell) => cell.live).map((cell) => cell.label);
  if (live.length === 0) parts.push("No courts in play.");
  else if (live.length === 1) parts.push(`Court ${live[0]} is in play.`);
  else parts.push(`Courts ${listInWords(live)} are in play.`);
  return parts.join(" ");
}

/* ---------- Bracket ---------- */

export type BracketMatchStatus = "scheduled" | "live" | "final" | "tbd";

export interface BracketTeam {
  /** A team name, or a placeholder such as "Winner of Court 3". */
  readonly name: string;
  readonly score?: number | string;
  readonly winner?: boolean;
  /** The team the viewer follows (their own, or one they searched for). */
  readonly followed?: boolean;
}

export interface BracketMatchData {
  readonly id: string;
  readonly status: BracketMatchStatus;
  readonly teams: readonly [BracketTeam, BracketTeam];
  /** Where and when: "Court 3, 3:30 PM". */
  readonly meta?: string;
  /** A short state in words: "Up next", "Set 2". */
  readonly note?: string;
  /**
   * The match's own page. When set, the whole match is a link to it, named
   * by the match's sentence.
   */
  readonly href?: string;
}

export interface BracketRoundData {
  readonly id: string;
  readonly name: string;
  readonly matches: readonly BracketMatchData[];
}

export interface BracketPair {
  readonly matches: readonly BracketMatchData[];
  /** The next-round match this pair feeds, when there is one. */
  readonly feeds?: string;
  /** The followed team has won through this pair, so its connector is drawn dark. */
  readonly won: boolean;
}

export interface BracketConnector {
  readonly from: readonly string[];
  readonly to: string;
  readonly won: boolean;
}

export interface BracketLayout {
  readonly rounds: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly pairs: readonly BracketPair[];
  }>;
  readonly connectors: readonly BracketConnector[];
}

/** True when the viewer's team plays in this match. */
export function matchFollowed(match: BracketMatchData): boolean {
  return match.teams.some((team) => team.followed);
}

function followedWon(match: BracketMatchData): boolean {
  return (
    match.status === "final" &&
    match.teams.some((team) => team.followed && team.winner)
  );
}

/**
 * Groups each round's matches into the pairs that meet in the next round and
 * lists the connectors to draw. Matches feed forward by position: matches
 * `2n` and `2n + 1` of a round meet in match `n` of the next. A round with no
 * next round, or a match with no partner, draws no connector.
 */
export function bracketLayout(
  rounds: readonly BracketRoundData[],
): BracketLayout {
  const connectors: BracketConnector[] = [];
  const laidOut = rounds.map((round, roundIndex) => {
    const next = rounds[roundIndex + 1];
    const pairs: BracketPair[] = [];
    for (let index = 0; index < round.matches.length; index += 2) {
      const matches = round.matches.slice(index, index + 2);
      const target = next?.matches[index / 2];
      const won = matches.some(followedWon);
      if (target) {
        connectors.push({
          from: matches.map((match) => match.id),
          to: target.id,
          won,
        });
      }
      pairs.push({ matches, feeds: target?.id, won: Boolean(target) && won });
    }
    return { id: round.id, name: round.name, pairs };
  });
  return { rounds: laidOut, connectors };
}

/**
 * The round a phone opens on in the one-round-at-a-time list: the round in
 * play, else the first round still to finish, else the last.
 */
export function defaultBracketRound(
  rounds: readonly BracketRoundData[],
): number {
  const live = rounds.findIndex((round) =>
    round.matches.some((match) => match.status === "live"),
  );
  if (live >= 0) return live;
  const open = rounds.findIndex((round) =>
    round.matches.some((match) => match.status !== "final"),
  );
  if (open >= 0) return open;
  return Math.max(0, rounds.length - 1);
}

const statusWords: Record<BracketMatchStatus, string> = {
  scheduled: "Not started",
  live: "Live",
  final: "Final",
  tbd: "Teams to be decided",
};

/** One sentence for a bracket match: teams, scores, state, where and when. */
export function bracketMatchLabel(
  match: BracketMatchData,
  roundName?: string,
): string {
  const teams = match.teams
    .map((team) => {
      const score = team.score === undefined ? "" : ` ${team.score}`;
      const won = match.status === "final" && team.winner ? ", won" : "";
      const yours = team.followed ? " (following)" : "";
      return `${team.name}${yours}${score}${won}`;
    })
    .join(" against ");
  return [
    roundName,
    teams,
    match.note
      ? `${statusWords[match.status]}, ${match.note}`
      : statusWords[match.status],
    match.meta,
  ]
    .filter(Boolean)
    .join(". ");
}

/* ---------- PoolTable ---------- */

export interface PoolRow {
  readonly id: string;
  readonly team: string;
  readonly wins: number;
  readonly losses: number;
  /** Points won minus points lost. */
  readonly diff: number;
  readonly followed?: boolean;
}

export interface PoolStanding extends PoolRow {
  /** 1 for first. Rows that are level share a rank. */
  readonly rank: number;
  readonly tied: boolean;
  /** "1", or "T2" for a shared place. */
  readonly rankLabel: string;
  /** In the top `advance` places. */
  readonly advances: boolean;
}

function poolLevel(a: PoolRow, b: PoolRow): boolean {
  return a.wins === b.wins && a.losses === b.losses && a.diff === b.diff;
}

/**
 * Orders a pool: most wins, then fewest losses, then best point difference.
 * Rows still level share a place (shown "T2") and are listed by name, so the
 * order on screen is stable and never implies a tie-break that has not
 * happened.
 */
export function poolStandings(
  rows: readonly PoolRow[],
  { advance = 0 }: { readonly advance?: number } = {},
): PoolStanding[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.wins - a.wins ||
      a.losses - b.losses ||
      b.diff - a.diff ||
      a.team.localeCompare(b.team),
  );
  const ranks: number[] = [];
  sorted.forEach((row, index) => {
    const previous = sorted[index - 1];
    ranks.push(
      previous && poolLevel(previous, row) ? ranks[index - 1]! : index + 1,
    );
  });
  return sorted.map((row, index) => {
    const rank = ranks[index]!;
    const tied = ranks.filter((value) => value === rank).length > 1;
    return {
      ...row,
      rank,
      tied,
      rankLabel: tied ? `T${rank}` : String(rank),
      advances: rank <= advance,
    };
  });
}

/** The rows whose place or record changed between two standings. */
export function poolChanges(
  previous: readonly PoolStanding[],
  next: readonly PoolStanding[],
): string[] {
  const before = new Map(
    previous.map((row, index) => [row.id, { row, index }]),
  );
  return next
    .filter((row, index) => {
      const was = before.get(row.id);
      if (!was) return false;
      return (
        was.index !== index ||
        was.row.rank !== row.rank ||
        !poolLevel(was.row, row)
      );
    })
    .map((row) => row.id);
}

/** A signed point difference: "+2", "0", "-5". */
export function formatDiff(diff: number): string {
  return diff > 0 ? `+${diff}` : String(diff);
}

/** One sentence for a pool row, for screen readers on a phone list. */
export function poolRowLabel(row: PoolStanding): string {
  const place = row.tied ? `Tied for place ${row.rank}` : `Place ${row.rank}`;
  const record = `${row.wins} ${row.wins === 1 ? "win" : "wins"}, ${row.losses} ${row.losses === 1 ? "loss" : "losses"}`;
  return [
    `${place}: ${row.team}${row.followed ? " (following)" : ""}`,
    record,
    `point difference ${formatDiff(row.diff)}`,
    row.advances ? "advances" : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/* ---------- ScoreStepper ---------- */

/** The next score after a step, kept inside the limits. */
export function stepScore(
  value: number,
  delta: number,
  {
    min = 0,
    max = Number.POSITIVE_INFINITY,
  }: { min?: number; max?: number } = {},
): number {
  return Math.min(max, Math.max(min, value + delta));
}
