/**
 * Duna Live on the web (SITE-LIVE): the pure shaping between what the server
 * answers (`public.live.*`, `player.live.*`) and what the Tideline live parts
 * draw. Nothing here invents a fact: a name, a court or a place is shown
 * exactly as the server returned it, and what happens next is only what the
 * format guarantees. No React, no DOM.
 */
import type {
  LiveBaseOutcome,
  LiveEventDay,
  LiveEventPlayers,
  LiveMatchCard,
  LiveOutcome,
  LivePath,
  LivePlayerEventDay,
  LiveSnapshotAnswer,
} from "@duna/api";
import type {
  BracketMatchData,
  BracketRoundData,
  PoolRow,
  StatusTone,
} from "@duna/ui/tideline";

/** The event's live answer, without the poll's own `changed` and `version`. */
export type LiveSnapshot = Omit<
  Extract<LiveSnapshotAnswer, { changed: true }>,
  "changed" | "version"
>;
export type LiveDivisionView = LiveSnapshot["divisions"][number];
export type LivePoolView = LiveDivisionView["pools"][number];
export type LiveCourtView = LiveSnapshot["courts"][number];
export type LiveDay = LiveEventDay;
export type LivePlayerDay = LivePlayerEventDay;
export type LiveDayEntry = LiveDay["entries"][number];
export type LivePlayerHit = LiveEventPlayers["results"][number];

/** "10:40 AM" in the event's time zone (the same on the server and the client). */
export function clock(iso: string | undefined, timeZone: string): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(at);
}

const ORDINALS = ["1st", "2nd", "3rd"];
export const ordinal = (value: number) => ORDINALS[value - 1] ?? `${value}th`;

const IN_PLAY = new Set<LiveMatchCard["state"]>(["live", "stopped"]);
const OVER = new Set<LiveMatchCard["state"]>([
  "decided",
  "walkover",
  "not-needed",
  "cancelled",
]);

export const matchIsLive = (match: LiveMatchCard) => match.state === "live";
export const matchIsOver = (match: LiveMatchCard) => OVER.has(match.state);

export function sideName(side: LiveMatchCard["sideA"]): string {
  return side.team?.name ?? side.awaiting ?? "Bye";
}

/** The teams of a match: "A v B", or every team of a heat. */
export function matchTeams(match: LiveMatchCard): string {
  if (match.heat) return match.heat.teams.map((team) => team.name).join(", ");
  return `${sideName(match.sideA)} v ${sideName(match.sideB)}`;
}

/** "21–17, 21–19": the sets as played, team A first unless `flip`. */
export function setsWords(
  sets: readonly (readonly [number, number])[],
  flip = false,
): string {
  return sets.map(([a, b]) => (flip ? `${b}–${a}` : `${a}–${b}`)).join(", ");
}

function setsWon(sets: readonly (readonly [number, number])[]) {
  let a = 0;
  let b = 0;
  for (const [left, right] of sets) {
    if (left > right) a += 1;
    else if (right > left) b += 1;
  }
  return [a, b] as const;
}

/** Every match of the event, across divisions. */
export function allMatches(snapshot: LiveSnapshot): LiveMatchCard[] {
  return snapshot.divisions.flatMap((division) => division.matches);
}

/** The matches in play now, in court order. */
export function liveMatches(snapshot: LiveSnapshot): LiveMatchCard[] {
  return allMatches(snapshot)
    .filter(matchIsLive)
    .sort((left, right) =>
      (left.court?.name ?? "").localeCompare(
        right.court?.name ?? "",
        undefined,
        {
          numeric: true,
        },
      ),
    );
}

/** The state of a match that is not simply scheduled, in words. */
export function matchNote(match: LiveMatchCard): string | undefined {
  switch (match.state) {
    case "live":
      return match.score?.sets.length
        ? `Set ${match.score.sets.length}`
        : "Warm-up";
    case "stopped":
      return "Stopped";
    case "called":
      return "Called to court";
    case "result-pending":
      return PENDING_WORDS;
    case "disputed":
      return "Score in review";
    case "walkover":
      return "Walkover";
    case "not-needed":
      return "Not needed";
    case "cancelled":
      return "Cancelled";
    case "decided":
      return match.score?.forfeit
        ? "Forfeit"
        : match.score && match.score.sets.length > 1
          ? setsWords(match.score.sets)
          : undefined;
    default:
      return match.delayedMinutes
        ? `Delayed ${match.delayedMinutes} min`
        : undefined;
  }
}

/** A final score sent by a player or a member, not yet confirmed. */
export const PENDING_WORDS = "Result waiting for confirmation";

/**
 * Who keeps the score, in one line: the capacity, and the name exactly as
 * the server returned it (a junior is already "First L."; a person hidden
 * from event search has no name, so the capacity stands alone).
 */
export function scorekeeperLine(
  keeper: LiveMatchCard["scorekeeper"],
): string | undefined {
  if (!keeper) return undefined;
  const name = keeper.displayName?.trim();
  switch (keeper.capacity) {
    case "staff":
      return name ? `Scored by ${name} (staff)` : "Scored by staff";
    case "officiating_team":
      return name
        ? `Scored by ${name} (officiating team)`
        : "Scored by the officiating team";
    case "entrant":
      return name ? `Scored by ${name}` : "Scored by a player in the match";
    default:
      return name ? `Scored by ${name}` : "Scored by a Duna member";
  }
}

const CAPACITY_WORDS = {
  staff: "club staff",
  officiating_team: "the officiating team",
  entrant: "a player in the match",
  member: "a Duna member",
} as const;

/**
 * Why a person cannot keep score, in plain words. The server's own sentence
 * when it sent one; otherwise the same words from its refusal code. Whoever
 * holds the match is named only as the server names them.
 */
export function refusalWords(claim: {
  readonly refusal?: string;
  readonly message?: string;
  readonly heldBy?: LiveMatchCard["scorekeeper"];
}): string | undefined {
  if (claim.message) return claim.message;
  switch (claim.refusal) {
    case "taken": {
      const name = claim.heldBy?.displayName?.trim();
      if (name) return `${name} is keeping score of this match.`;
      return claim.heldBy
        ? `Someone else is keeping score of this match (${CAPACITY_WORDS[claim.heldBy.capacity]}).`
        : "Someone else is keeping score of this match.";
    }
    case "locked_to_staff":
      return "The club has locked this match: only club staff keep its score.";
    case "staff_only":
      return "At this event only club staff keep score.";
    case "entrants_and_officials_only":
      return "At this event the score is kept by the players in the match, the officiating team or club staff.";
    case "adult_required":
      return "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult. Juniors need an adult account to keep score here.";
    case "match_not_playable":
      return "This match cannot be scored now: the event must be live, and the match needs both teams and no result yet.";
    case "event_finished":
      return "This event is finished, so scoring is closed.";
    default:
      return undefined;
  }
}

/** Why a scorekeeper's turn ended, in plain words. */
export function endedWords(reason: string, staleMinutes = 3): string {
  switch (reason) {
    case "taken_over":
      return "The club took over scoring of this match. Points not sent from this device can only be put aside.";
    case "removed":
      return "The club ended your turn as scorekeeper. Points not sent from this device can only be put aside.";
    case "replaced_stale":
      return `Someone else is keeping score now: nothing was heard from this device for ${staleMinutes} minutes. Points not sent can only be put aside.`;
    case "locked_to_staff":
      return "The club has locked this match: only club staff keep its score. Points not sent can only be put aside.";
    case "match_ended":
      return "This match has its final score.";
    case "event_finished":
      return "This event is finished, so scoring is closed.";
    default:
      return "You stopped keeping score of this match.";
  }
}

/** The team serving, while the match is in play and the server says so. */
export function servingSide(match: LiveMatchCard): "A" | "B" | undefined {
  return match.state === "live" ? match.points?.serving : undefined;
}

/** "Fox / Bauer serving", or nothing when the data does not say. */
export function servingWords(match: LiveMatchCard): string | undefined {
  const side = servingSide(match);
  if (!side) return undefined;
  const team = side === "A" ? match.sideA.team : match.sideB.team;
  return team ? `${team.name} serving` : undefined;
}

/**
 * The small public mark of a corrected result: "Corrected 2:14 PM", or
 * "Result corrected after play" for a match kept after a correction. Never
 * the reason: the server does not send it and the page does not ask.
 */
export function correctedWords(
  match: Pick<LiveMatchCard, "corrected">,
  timeZone: string,
): string | undefined {
  if (!match.corrected) return undefined;
  if (match.corrected.afterPlay) return "Result corrected after play";
  const at = clock(match.corrected.at, timeZone);
  return at ? `Corrected ${at}` : "Corrected";
}

/** The match's public activity line in words. Never a name. */
export function activityWords(
  match: Pick<LiveMatchCard, "activity">,
  timeZone: string,
): string | undefined {
  const activity = match.activity;
  if (!activity) return undefined;
  const at = clock(activity.at, timeZone);
  const words = {
    "scorekeeper-started": "Scoring started",
    "scorekeeper-changed": "The scorekeeper changed",
    "scoring-taken-over": "The club took over scoring",
    "scorekeeper-removed": "The club removed the scorekeeper",
    "score-overridden": "The club set the score",
    "result-corrected": "The club corrected the result",
  }[activity.kind];
  return at ? `${words} at ${at}` : words;
}

/** The points of the set in play, oldest first, from the last points won. */
export function setTrail(
  points: readonly { readonly winner: "A" | "B" }[],
  set: { readonly a: number; readonly b: number } | undefined,
): readonly ("A" | "B")[] {
  if (!set) return [];
  const played = set.a + set.b;
  if (played === 0) return [];
  return points.slice(-Math.min(played, points.length)).map((p) => p.winner);
}

/** The trail as a sentence: "26 points this set. Last point: Fox / Bauer." */
export function trailWords(
  trail: readonly ("A" | "B")[],
  played: number,
  names: readonly [string, string],
): string {
  if (trail.length === 0) return "No points yet in this set.";
  const last = trail.at(-1) === "A" ? names[0] : names[1];
  let run = 0;
  for (let index = trail.length - 1; index >= 0; index -= 1) {
    if (trail[index] !== trail.at(-1)) break;
    run += 1;
  }
  return `${played} ${played === 1 ? "point" : "points"} this set. Last point: ${last}${run > 1 ? `, ${run} in a row` : ""}.`;
}

/** The address of a match's own page. */
export function matchHref(slug: string, matchId: string): string {
  return `/events/${slug}/matches/${matchId}`;
}

/**
 * What a correction changed for a team, in one sentence, from the team's
 * own matches as the server returns them. No reason is ever shown.
 */
export function correctionSentence(
  day: LiveDay,
  timeZone: string,
  who: "you" | "they" = "they",
): string | undefined {
  const rows = day.entries.flatMap((entry) =>
    entry.matches
      .filter((match) => match.corrected)
      .map((match) => ({ match, teamId: entry.team?.id })),
  );
  rows.sort(
    (left, right) =>
      Date.parse(right.match.corrected!.at) -
      Date.parse(left.match.corrected!.at),
  );
  const latest = rows[0];
  if (!latest) return undefined;
  const { match, teamId } = latest;
  const other = opponentOf(match, teamId);
  const against = other ? ` against ${sideName(other)}` : "";
  const possessive = who === "you" ? "Your" : "Their";
  if (match.corrected!.afterPlay) {
    return `${possessive} ${match.label.toLowerCase()}${against} keeps its result: an earlier result was corrected after it was played.`;
  }
  const at = clock(match.corrected!.at, timeZone);
  const sets = match.score?.sets ?? [];
  const flip = match.sideB.team?.id === teamId;
  const won = teamId !== undefined && match.score?.winnerTeamId === teamId;
  const stands =
    match.state === "decided" && teamId
      ? match.score?.forfeit
        ? ` It now stands as a ${won ? "win" : "loss"} by forfeit.`
        : sets.length
          ? ` It now stands as a ${won ? "win" : "loss"}, ${setsWords(sets, flip)}.`
          : ""
      : "";
  return `The club corrected ${possessive.toLowerCase()} result${against}${at ? ` at ${at}` : ""}.${stands}`;
}

/** "Court 3, 3:30 PM": only the parts the server sent. */
export function whereWhen(
  match: Pick<LiveMatchCard, "court" | "scheduledAt">,
  timeZone: string,
  withTime = true,
): string {
  return [match.court?.name, withTime ? clock(match.scheduledAt, timeZone) : ""]
    .filter(Boolean)
    .join(", ");
}

/**
 * One match as the bracket card draws it. With the event's `slug`, a match
 * whose two teams are known links to its own page.
 */
export function matchData(
  match: LiveMatchCard,
  timeZone: string,
  followed: ReadonlySet<string> = new Set(),
  slug?: string,
): BracketMatchData {
  const sets = match.score?.sets ?? [];
  const over = match.state === "decided" || match.state === "walkover";
  const inPlay = IN_PLAY.has(match.state);
  const known = Boolean(match.sideA.team && match.sideB.team);
  const won = setsWon(sets);
  const points = sets.at(-1);
  const score = (index: 0 | 1): number | undefined => {
    if (sets.length === 0) return undefined;
    if (inPlay) return points?.[index];
    if (!over) return undefined;
    return sets.length === 1 ? sets[0]![index] : won[index];
  };
  const team = (side: LiveMatchCard["sideA"], index: 0 | 1) => {
    const value = score(index);
    return {
      name: sideName(side),
      ...(value === undefined ? {} : { score: value }),
      ...(over && side.team && match.score?.winnerTeamId === side.team.id
        ? { winner: true }
        : {}),
      ...(side.team && followed.has(side.team.id) ? { followed: true } : {}),
    };
  };
  const meta = whereWhen(match, timeZone, !over && !inPlay);
  // The state in words, who serves while in play, and the corrected mark.
  const note =
    [matchNote(match), servingWords(match), correctedWords(match, timeZone)]
      .filter(Boolean)
      .join(" · ") || undefined;
  return {
    id: match.id,
    status:
      match.state === "live"
        ? "live"
        : over
          ? "final"
          : known
            ? "scheduled"
            : "tbd",
    teams: [team(match.sideA, 0), team(match.sideB, 1)],
    ...(meta ? { meta } : {}),
    ...(note ? { note } : {}),
    ...(slug && known ? { href: matchHref(slug, match.id) } : {}),
  };
}

/** "Quarter-finals" from "Quarter-final 2"; "Final" from "Championship". */
export function roundName(matches: readonly LiveMatchCard[]): string {
  const first = matches[0]?.label ?? "";
  const inRound = /\s*·\s*match\s+\d+$/i;
  const base = (
    inRound.test(first)
      ? first.replace(inRound, "")
      : first.replace(/\s+\d+$/, "")
  ).trim();
  if (/^championship$/i.test(base)) return "Final";
  if (!base) return `Round ${matches[0]?.round ?? 1}`;
  return matches.length > 1 && /final$/i.test(base) ? `${base}s` : base;
}

export interface BracketSection {
  readonly key: "winners" | "losers" | "final" | "consolation";
  readonly title: string;
  readonly rounds: BracketRoundData[];
  /** Rounds halve all the way, so the tree's connectors are true. */
  readonly tree: boolean;
}

const SECTION_TITLES = {
  winners: "Bracket",
  losers: "Contenders' side",
  final: "Final",
  consolation: "Consolation",
} as const;

/** The bracket matches of a division (not its pools), side by side. */
export function bracketSections(
  division: LiveDivisionView,
  timeZone: string,
  followed: ReadonlySet<string> = new Set(),
  /** The event's slug: each known match then links to its page. */
  slug?: string,
): BracketSection[] {
  const sections: BracketSection[] = [];
  for (const key of ["winners", "losers", "final", "consolation"] as const) {
    const matches = division.matches.filter(
      (match) =>
        match.bracket === key && match.state !== "not-needed" && !match.heat,
    );
    if (matches.length === 0) continue;
    const byRound = new Map<number, LiveMatchCard[]>();
    for (const match of matches) {
      byRound.set(match.round, [...(byRound.get(match.round) ?? []), match]);
    }
    const ordered = [...byRound.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, list]) =>
        [...list].sort((left, right) => left.position - right.position),
      );
    const rounds = ordered.map((list) => ({
      id: `${key}-${list[0]!.round}`,
      name: roundName(list),
      matches: list.map((match) => matchData(match, timeZone, followed, slug)),
    }));
    const tree =
      key === "winners" &&
      ordered.length > 1 &&
      ordered.every(
        (list, index) =>
          index === 0 || list.length * 2 === ordered[index - 1]!.length,
      );
    const hasFinalStage = division.matches.some(
      (match) => match.bracket === "final",
    );
    sections.push({
      key,
      title:
        key === "winners" && !hasFinalStage && matches.length === 1
          ? "Final"
          : SECTION_TITLES[key],
      rounds,
      tree,
    });
  }
  return sections;
}

/**
 * A team's way through the bracket: the matches it is in, then the matches
 * those feed while it keeps winning (by position, as the draw does). Nothing
 * is predicted: a later match still reads "Winner of ...".
 */
export function teamPathMatches(
  division: LiveDivisionView,
  teamId: string,
): LiveMatchCard[] {
  const bracket = division.matches.filter((match) => match.bracket !== "pool");
  const mine = bracket
    .filter(
      (match) =>
        match.sideA.team?.id === teamId || match.sideB.team?.id === teamId,
    )
    .sort((left, right) => left.round - right.round);
  const last = mine.at(-1);
  if (!last) return [];
  const lost = last.state === "decided" && last.score?.winnerTeamId !== teamId;
  const path = [...mine];
  if (!lost && last.bracket === "winners") {
    let round = last.round;
    let position = last.position;
    for (;;) {
      round += 1;
      position = Math.ceil(position / 2);
      const next = bracket.find(
        (match) =>
          match.bracket === "winners" &&
          match.round === round &&
          match.position === position,
      );
      if (!next) break;
      path.push(next);
    }
  }
  return path;
}

/** The division a team plays in, when the snapshot has it. */
export function divisionOfTeam(
  snapshot: LiveSnapshot,
  teamId: string,
): LiveDivisionView | undefined {
  return snapshot.divisions.find(
    (division) =>
      division.matches.some(
        (match) =>
          match.sideA.team?.id === teamId || match.sideB.team?.id === teamId,
      ) ||
      division.pools.some((pool) =>
        pool.rows.some((row) => row.team.id === teamId),
      ),
  );
}

/** A team's name as the server sent it, wherever it appears in the snapshot. */
export function teamNameOf(
  snapshot: LiveSnapshot,
  teamId: string,
): string | undefined {
  for (const division of snapshot.divisions) {
    for (const pool of division.pools) {
      const row = pool.rows.find((candidate) => candidate.team.id === teamId);
      if (row) return row.team.name;
    }
    for (const match of division.matches) {
      if (match.sideA.team?.id === teamId) return match.sideA.team.name;
      if (match.sideB.team?.id === teamId) return match.sideB.team.name;
    }
  }
  return undefined;
}

export function poolRows(
  pool: LivePoolView,
  followed: ReadonlySet<string> = new Set(),
): PoolRow[] {
  return pool.rows.map((row) => ({
    id: row.team.id,
    team: row.team.name,
    wins: row.wins,
    losses: row.losses,
    diff: row.pointsFor - row.pointsAgainst,
    ...(followed.has(row.team.id) ? { followed: true } : {}),
  }));
}

/** "2 of 6 played. The top 2 advance." */
export function poolNote(pool: LivePoolView): string {
  const played = pool.complete
    ? "Final standings."
    : `${pool.played} of ${pool.total} played.`;
  const advance =
    pool.advanceCount > 0
      ? ` The top ${pool.advanceCount} ${pool.advanceCount === 1 ? "advances" : "advance"}.`
      : "";
  return `${played}${advance}`;
}

/** The number in "Court 7", or the whole name when it is not numbered. */
export function courtLabel(name: string): string {
  return /^court\s+/i.test(name) ? name.replace(/^court\s+/i, "") : name;
}

/** Whether the public may see courts: the server sends none when it may not. */
export function courtsShown(snapshot: LiveSnapshot): boolean {
  return snapshot.courts.length > 0;
}

/**
 * How many matches are still to be played on a match's court before it: the
 * one in play and those planned earlier. Undefined without a court or time.
 */
export function matchesAhead(
  snapshot: LiveSnapshot,
  match: LiveMatchCard,
): number | undefined {
  if (!match.court || !match.scheduledAt) return undefined;
  const mine = Date.parse(match.scheduledAt);
  return allMatches(snapshot).filter(
    (other) =>
      other.id !== match.id &&
      other.court?.id === match.court!.id &&
      !matchIsOver(other) &&
      (matchIsLive(other) ||
        (other.scheduledAt !== undefined &&
          Date.parse(other.scheduledAt) < mine)),
  ).length;
}

/** "You're up now", "You're up next", "You're up in 2 matches". */
export function upInWords(ahead: number | undefined, subject = "You're") {
  if (ahead === undefined) return undefined;
  if (ahead === 0) return `${subject} up now`;
  if (ahead === 1) return `${subject} up next`;
  return `${subject} up in ${ahead} matches`;
}

/** The other team of a match, for a team on it. */
export function opponentOf(match: LiveMatchCard, teamId: string | undefined) {
  if (!teamId) return undefined;
  if (match.sideA.team?.id === teamId) return match.sideB;
  if (match.sideB.team?.id === teamId) return match.sideA;
  return undefined;
}

export interface DayRow {
  readonly id: string;
  readonly time: string;
  readonly title: string;
  readonly detail: string;
  readonly status: { readonly words: string; readonly tone: StatusTone };
  readonly state: "done" | "now" | "upcoming";
}

/** A person's or a team's matches in playing order, as the day timeline. */
export function dayRows(day: LiveDay, timeZone: string): DayRow[] {
  const rows = day.entries.flatMap((entry) =>
    entry.matches.map((match) => ({ match, teamId: entry.team?.id })),
  );
  rows.sort(
    (left, right) =>
      (Date.parse(left.match.scheduledAt ?? "") || Number.MAX_SAFE_INTEGER) -
      (Date.parse(right.match.scheduledAt ?? "") || Number.MAX_SAFE_INTEGER),
  );
  const nextId = day.next?.id;
  return rows
    .filter(({ match }) => match.state !== "not-needed")
    .map(({ match, teamId }) => {
      const other = opponentOf(match, teamId);
      const title = other && !match.heat ? sideName(other) : matchTeams(match);
      const detail = [
        [match.court?.name, match.label].filter(Boolean).join(", "),
        match.state === "live" ? scorekeeperLine(match.scorekeeper) : undefined,
        correctedWords(match, timeZone),
      ]
        .filter(Boolean)
        .join(" · ");
      const flip = match.sideB.team?.id === teamId;
      let status: DayRow["status"];
      let state: DayRow["state"] = "upcoming";
      if (match.state === "decided" || match.state === "walkover") {
        state = "done";
        const won = match.score?.winnerTeamId === teamId;
        const sets = match.score?.sets ?? [];
        const words =
          match.state === "walkover"
            ? "Walkover"
            : `${won ? "Won" : "Lost"}${match.score?.forfeit ? " by forfeit" : sets.length ? ` ${setsWords(sets, flip)}` : ""}`;
        status = { words, tone: won ? "ok" : "neutral" };
      } else if (match.state === "cancelled") {
        state = "done";
        status = { words: "Cancelled", tone: "neutral" };
      } else if (match.state === "live") {
        state = "now";
        status = {
          words: `Live, ${(matchNote(match) ?? "in play").toLowerCase()}`,
          tone: "live",
        };
      } else if (match.state === "called") {
        state = "now";
        status = { words: "Go to your court", tone: "warn" };
      } else if (
        match.state === "result-pending" ||
        match.state === "disputed" ||
        match.state === "stopped"
      ) {
        state = "now";
        status = { words: matchNote(match)!, tone: "warn" };
      } else if (match.id === nextId) {
        state = "now";
        status = { words: "Up next", tone: "neutral" };
      } else {
        status = {
          words: match.delayedMinutes
            ? `Delayed ${match.delayedMinutes} min`
            : "Later",
          tone: match.delayedMinutes ? "warn" : "neutral",
        };
      }
      return {
        id: match.id,
        time: clock(match.scheduledAt, timeZone) || "To be set",
        title,
        detail,
        status,
        state,
      };
    });
}

export interface Branch {
  readonly condition: string;
  readonly outcome: string;
  readonly detail?: string;
  readonly then?: string;
  readonly lead?: boolean;
}

function baseWords(outcome: LiveBaseOutcome): string {
  switch (outcome.kind) {
    case "match": {
      const opponent = outcome.match.opponent
        ? ` against ${sideName(outcome.match.opponent)}`
        : "";
      const byes =
        outcome.byes > 0
          ? ` after ${outcome.byes === 1 ? "a bye" : `${outcome.byes} byes`}`
          : "";
      return `${outcome.match.label}${opponent}${byes}`;
    }
    case "champion":
      return "Champions";
    case "place":
      return `${ordinal(outcome.place)} place${outcome.tied ? ", shared" : ""}`;
    case "place-range":
      return `${ordinal(outcome.from)} to ${ordinal(outcome.to)} place`;
    case "pool-out":
      return `Out after pool play, ${ordinal(outcome.rank)} in Pool ${outcome.pool}`;
    case "advances":
      return "Through to the next round";
  }
}

function branch(
  condition: string,
  outcome: LiveOutcome,
  timeZone: string,
  lead = false,
): Branch {
  const base = outcome.outcome;
  const detail =
    base.kind === "match" ? whereWhen(base.match, timeZone) : undefined;
  const then = outcome.then
    ? `A win there: ${lower(baseWords(outcome.then.ifWin))}. A loss: ${lower(baseWords(outcome.then.ifLose))}.`
    : undefined;
  return {
    condition,
    outcome: baseWords(base),
    ...(detail ? { detail } : {}),
    ...(then ? { then } : {}),
    ...(lead ? { lead: true } : {}),
  };
}

function lower(text: string): string {
  return /^(Champions|Out|Through)/.test(text)
    ? text[0]!.toLowerCase() + text.slice(1)
    : text;
}

export interface PathView {
  /** One sentence on where the team stands, only what is certain. */
  readonly summary?: string;
  readonly branches: readonly Branch[];
}

/**
 * What the format guarantees next for a team. `who` is "you" on a person's
 * own day and "they" on a public player page. No odds, no "likely".
 */
export function pathView(
  path: LivePath | undefined,
  timeZone: string,
  who: "you" | "they" = "they",
): PathView {
  if (!path) return { branches: [] };
  const subject = who === "you" ? "you" : "they";
  const Subject = who === "you" ? "You" : "They";
  const place =
    path.place !== undefined
      ? `${ordinal(path.place)} place${path.placeTied ? ", shared" : ""}`
      : undefined;
  if (path.status === "champion") {
    return { summary: "Champions.", branches: [] };
  }
  if (path.status === "eliminated" || path.status === "finished") {
    return {
      summary: place ? `Finished in ${place}.` : "Their event is finished.",
      branches: [],
    };
  }
  if (path.next) {
    return {
      branches: [
        branch(`If ${subject} win`, path.next.ifWin, timeZone, true),
        branch(`If ${subject} lose`, path.next.ifLose, timeZone),
      ],
    };
  }
  if (path.heat) {
    return {
      summary: `The top ${path.heat.advanceCount} of ${path.heat.field} go through.`,
      branches: [
        branch(
          `If ${subject} finish in the top ${path.heat.advanceCount}`,
          path.heat.ifAdvance,
          timeZone,
          true,
        ),
        branch(`If ${subject} do not`, path.heat.ifNot, timeZone),
      ],
    };
  }
  if (path.pool) {
    const pool = path.pool;
    const now = `${ordinal(pool.rank)} in Pool ${pool.key}${pool.complete ? "" : " now"}`;
    const summary =
      pool.standing === "advances"
        ? `${Subject} advance from Pool ${pool.key}, whatever the other results. ${now}.`
        : pool.standing === "out"
          ? `${Subject} cannot advance from Pool ${pool.key}. ${now}.`
          : `${now}. Whether ${subject} advance depends on results still to come.`;
    return {
      summary,
      branches: pool.byRank.map((entry) =>
        branch(
          `Finish ${ordinal(entry.rank)} in Pool ${pool.key}`,
          entry.outcome,
          timeZone,
          entry.rank === 1,
        ),
      ),
    };
  }
  return {
    summary:
      path.status === "waiting" ? "Waiting for the next match." : undefined,
    branches: [],
  };
}

/** A search result's state in words, with the court when the server sent one. */
export function hitStatus(
  hit: Pick<LivePlayerHit, "status">,
  timeZone: string,
): { readonly words: string; readonly tone: StatusTone } {
  const { status } = hit;
  const court = status.court?.name;
  const at = clock(status.scheduledAt, timeZone);
  switch (status.kind) {
    case "live":
      return {
        words: court ? `Playing now on ${court}` : "Playing now",
        tone: "live",
      };
    case "called":
      return {
        words: court ? `Called to ${court}` : "Called to court",
        tone: "warn",
      };
    case "next":
      return {
        words: ["Up next", court, at].filter(Boolean).join(", "),
        tone: "neutral",
      };
    case "waiting":
      return {
        words: [at ? `Plays at ${at}` : "Waiting", court]
          .filter(Boolean)
          .join(", "),
        tone: "neutral",
      };
    case "done":
      return {
        words: status.place
          ? `Finished ${ordinal(status.place)}`
          : "Finished for the day",
        tone: "neutral",
      };
    default:
      return { words: "No matches yet", tone: "neutral" };
  }
}

/** The address of a player's or a team's page. A team id is prefixed. */
export function subjectHref(
  slug: string,
  hit: Pick<LivePlayerHit, "kind" | "playerKey" | "team">,
): string {
  const id =
    hit.kind === "player" && hit.playerKey
      ? hit.playerKey
      : `team.${hit.team.id}`;
  return `/events/${slug}/players/${encodeURIComponent(id)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The subject a player page address names, or undefined when it names none. */
export function subjectOfId(
  id: string,
):
  | { readonly kind: "player"; readonly playerKey: string }
  | { readonly kind: "team"; readonly teamId: string }
  | undefined {
  if (id.startsWith("team.")) {
    const teamId = id.slice(5);
    return UUID.test(teamId) ? { kind: "team", teamId } : undefined;
  }
  return id.length >= 3 && id.length <= 80
    ? { kind: "player", playerKey: id }
    : undefined;
}

/** The court change to announce: only one made in the last 30 minutes. */
export function recentCourtChange(
  match: LiveMatchCard | undefined,
  now: number,
): string | undefined {
  const change = match?.courtChange;
  if (!change?.to) return undefined;
  const age = now - Date.parse(change.at);
  if (!(age >= 0 && age < 30 * 60_000)) return undefined;
  return change.from
    ? `Court changed: ${courtLabel(change.from.name)} to ${courtLabel(change.to.name)}`
    : `Court set: ${change.to.name}`;
}

/** Initials for a name the server sent ("Juno R." gives "JR"). Never a guess at a surname. */
export function initialsOf(name: string): string {
  return name
    .split(/[\s/]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}

export { UUID as UUID_PATTERN };
