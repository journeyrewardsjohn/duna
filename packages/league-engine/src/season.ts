/**
 * League seasons: the pure rules behind a club's season (docs/product/leagues.md).
 *
 * - The lifecycle: which action moves a season to which state, and what must
 *   be true first. The server replays these; no surface decides them.
 * - The weekly schedule: a round robin across weeks, nights and courts, with
 *   byes, never two matches on one court at once and never one team twice at
 *   the same time.
 * - Results: the same report / confirm / dispute rules Duna uses for match
 *   results, and an operator entry that is always final.
 * - Season standings across weeks, and playoff seeding into the existing
 *   single-elimination bracket.
 *
 * No clocks, network or database here: callers pass `now` and facts.
 */
import {
  generateSingleElimination,
  type Bracket,
  type BracketSource,
} from "./brackets";
import { matchWinAwards } from "./competition";
import {
  computeStandings,
  type StandingMatch,
  type StandingRow,
  type Tiebreaker,
} from "./standings";

// ---------------------------------------------------------------------------
// Lifecycle

export const leagueSeasonStatuses = [
  "draft",
  "registration-open",
  "registration-closed",
  "scheduled",
  "in-season",
  "playoffs",
  "completed",
  "cancelled",
] as const;
export type LeagueSeasonStatus = (typeof leagueSeasonStatuses)[number];

export const leagueSeasonActions = [
  "open-registration",
  "close-registration",
  "reopen-registration",
  "publish-schedule",
  "start-season",
  "advance-week",
  "start-playoffs",
  "complete",
  "cancel",
] as const;
export type LeagueSeasonAction = (typeof leagueSeasonActions)[number];

/** What the server knows about a season when an action is asked for. */
export interface LeagueSeasonFacts {
  readonly status: LeagueSeasonStatus;
  readonly weeks: number;
  /** 0 before the season starts; 1..weeks while it runs. */
  readonly currentWeek: number;
  readonly nights: number;
  readonly courts: number;
  /** Registered (not waitlisted, not withdrawn) teams per division. */
  readonly divisions: readonly {
    readonly id: string;
    readonly teams: number;
  }[];
  /** Individual sign-ups confirmed but not yet placed on a team. */
  readonly unplacedPlayers: number;
  readonly playoffsConfigured: boolean;
  /** Regular-season fixtures still scheduled, reported or disputed, by week. */
  readonly openFixturesByWeek: Readonly<Record<number, number>>;
  /** Playoff fixtures still to play or confirm. */
  readonly openPlayoffFixtures: number;
  /** Divisions whose playoff champion is decided. */
  readonly decidedPlayoffDivisions: number;
}

export type LeagueTransition =
  | {
      readonly ok: true;
      readonly to: LeagueSeasonStatus;
      readonly currentWeek: number;
    }
  | { readonly ok: false; readonly reason: string };

const terminal: readonly LeagueSeasonStatus[] = ["completed", "cancelled"];

function refuse(reason: string): LeagueTransition {
  return { ok: false, reason };
}

function openThroughWeek(facts: LeagueSeasonFacts, week: number): number {
  let open = 0;
  for (const [key, count] of Object.entries(facts.openFixturesByWeek)) {
    if (Number(key) <= week) open += count;
  }
  return open;
}

/**
 * Decide one action. Every refusal names the thing to do first, so HQ can
 * show it next to the disabled control.
 */
export function planSeasonTransition(
  facts: LeagueSeasonFacts,
  action: LeagueSeasonAction,
): LeagueTransition {
  const at = facts.status;
  const week = facts.currentWeek;
  switch (action) {
    case "open-registration":
      if (at !== "draft") return refuse("Registration opens from a draft.");
      if (facts.divisions.length === 0) return refuse("Add a division first.");
      if (facts.weeks < 1) return refuse("Set the number of weeks first.");
      if (facts.nights < 1) return refuse("Add a league night first.");
      if (facts.courts < 1) return refuse("Add at least one court first.");
      return { ok: true, to: "registration-open", currentWeek: 0 };
    case "close-registration":
      if (at !== "registration-open") {
        return refuse("Registration is not open.");
      }
      return { ok: true, to: "registration-closed", currentWeek: 0 };
    case "reopen-registration":
      if (at !== "registration-closed") {
        return refuse("Only closed registration can be reopened.");
      }
      return { ok: true, to: "registration-open", currentWeek: 0 };
    case "publish-schedule": {
      if (at !== "registration-closed") {
        return refuse("Close registration before publishing the schedule.");
      }
      if (facts.unplacedPlayers > 0) {
        return refuse(
          `Place ${facts.unplacedPlayers} signed-up ${facts.unplacedPlayers === 1 ? "player" : "players"} on a team first.`,
        );
      }
      const short = facts.divisions.filter((division) => division.teams < 2);
      if (facts.divisions.length === 0 || short.length > 0) {
        return refuse("Every division needs at least two teams.");
      }
      return { ok: true, to: "scheduled", currentWeek: 0 };
    }
    case "start-season":
      if (at !== "scheduled") {
        return refuse("Publish the schedule before starting the season.");
      }
      return { ok: true, to: "in-season", currentWeek: 1 };
    case "advance-week": {
      if (at !== "in-season") return refuse("The season is not running.");
      if (week >= facts.weeks) {
        return refuse(
          facts.playoffsConfigured
            ? "This is the last week: start the playoffs."
            : "This is the last week: complete the season.",
        );
      }
      const open = openThroughWeek(facts, week);
      if (open > 0) {
        return refuse(
          `Enter or confirm ${open} ${open === 1 ? "result" : "results"} from this week first.`,
        );
      }
      return { ok: true, to: "in-season", currentWeek: week + 1 };
    }
    case "start-playoffs": {
      if (at !== "in-season") return refuse("The season is not running.");
      if (!facts.playoffsConfigured) {
        return refuse("This season has no playoffs.");
      }
      if (week < facts.weeks) {
        return refuse(`Finish week ${facts.weeks} first.`);
      }
      const open = openThroughWeek(facts, facts.weeks);
      if (open > 0) {
        return refuse(
          `Enter or confirm ${open} regular-season ${open === 1 ? "result" : "results"} first.`,
        );
      }
      return { ok: true, to: "playoffs", currentWeek: week };
    }
    case "complete": {
      if (at === "in-season") {
        if (facts.playoffsConfigured) {
          return refuse("Play the playoffs to finish this season.");
        }
        if (week < facts.weeks)
          return refuse(`Finish week ${facts.weeks} first.`);
        const open = openThroughWeek(facts, facts.weeks);
        if (open > 0) {
          return refuse(
            `Enter or confirm ${open} ${open === 1 ? "result" : "results"} first.`,
          );
        }
        return { ok: true, to: "completed", currentWeek: week };
      }
      if (at === "playoffs") {
        if (facts.openPlayoffFixtures > 0) {
          return refuse(
            `Enter or confirm ${facts.openPlayoffFixtures} playoff ${facts.openPlayoffFixtures === 1 ? "result" : "results"} first.`,
          );
        }
        if (facts.decidedPlayoffDivisions < facts.divisions.length) {
          return refuse("Every division needs a champion first.");
        }
        return { ok: true, to: "completed", currentWeek: week };
      }
      return refuse("Only a running season can be completed.");
    }
    case "cancel":
      if (terminal.includes(at)) return refuse("This season has ended.");
      return { ok: true, to: "cancelled", currentWeek: week };
  }
}

/** Every action with whether it is possible now, for a lifecycle control. */
export function availableSeasonActions(facts: LeagueSeasonFacts): readonly {
  readonly action: LeagueSeasonAction;
  readonly allowed: boolean;
  readonly reason?: string;
}[] {
  return leagueSeasonActions.map((action) => {
    const plan = planSeasonTransition(facts, action);
    return plan.ok
      ? { action, allowed: true }
      : { action, allowed: false, reason: plan.reason };
  });
}

/**
 * The actions that take a fresh draft to `target`, in order. A demo stage
 * control (or a test) replays these through the real service instead of
 * writing a state directly.
 */
export function seasonPathTo(
  target: Exclude<LeagueSeasonStatus, "draft">,
  input: {
    readonly weeks: number;
    readonly throughWeek?: number;
    /** The season has playoffs: completing it goes through them. */
    readonly playoffs?: boolean;
  },
): readonly LeagueSeasonAction[] {
  const toSchedule: LeagueSeasonAction[] = [
    "open-registration",
    "close-registration",
    "publish-schedule",
  ];
  const advances = (through: number): LeagueSeasonAction[] =>
    Array.from({ length: Math.max(0, through - 1) }, () => "advance-week");
  switch (target) {
    case "registration-open":
      return ["open-registration"];
    case "registration-closed":
      return ["open-registration", "close-registration"];
    case "scheduled":
      return toSchedule;
    case "in-season":
      return [
        ...toSchedule,
        "start-season",
        ...advances(Math.min(input.throughWeek ?? 1, input.weeks)),
      ];
    case "playoffs":
      return [
        ...toSchedule,
        "start-season",
        ...advances(input.weeks),
        "start-playoffs",
      ];
    case "completed":
      return [
        ...toSchedule,
        "start-season",
        ...advances(input.weeks),
        ...(input.playoffs ? (["start-playoffs"] as const) : []),
        "complete",
      ];
    case "cancelled":
      return ["open-registration", "cancel"];
  }
}

// ---------------------------------------------------------------------------
// Dates (local calendar dates, no time zones)

/** `YYYY-MM-DD` plus whole days. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday for a `YYYY-MM-DD` date. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Schedule

export interface LeagueNight {
  /** 0 = Sunday … 6 = Saturday. */
  readonly weekday: number;
  /** Local `HH:MM`. */
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface LeagueScheduleInput {
  /** The season's first week starts on this local date. */
  readonly startsOn: string;
  readonly weeks: number;
  readonly nights: readonly LeagueNight[];
  /** Court keys in the order they are filled. */
  readonly courts: readonly string[];
  readonly matchMinutes: number;
  /** Rounds of the round robin played each week (usually 1). */
  readonly roundsPerWeek: number;
  readonly divisions: readonly {
    readonly id: string;
    /** In seed order. */
    readonly teamIds: readonly string[];
  }[];
}

export interface LeagueScheduledMatch {
  readonly divisionId: string;
  readonly week: number;
  readonly round: number;
  readonly teamAId: string;
  readonly teamBId: string;
  /** Local date and time. */
  readonly date: string;
  readonly time: string;
  readonly court: string;
}

export interface LeagueScheduledBye {
  readonly divisionId: string;
  readonly week: number;
  readonly round: number;
  readonly teamId: string;
}

export interface LeagueSchedule {
  readonly weeks: readonly { readonly week: number; readonly date: string }[];
  readonly matches: readonly LeagueScheduledMatch[];
  readonly byes: readonly LeagueScheduledBye[];
}

export class LeagueScheduleError extends Error {}

/**
 * Circle-method rounds for one division. With an odd number of teams one
 * team sits out each round; over a full cycle every team sits out once.
 */
export function roundRobinRounds(teamIds: readonly string[]): readonly {
  readonly pairs: readonly (readonly [string, string])[];
  readonly bye?: string;
}[] {
  if (teamIds.length < 2) return [];
  const slots: (string | null)[] = [...teamIds];
  if (slots.length % 2 === 1) slots.push(null);
  const rounds: { pairs: (readonly [string, string])[]; bye?: string }[] = [];
  for (let round = 0; round < slots.length - 1; round += 1) {
    const pairs: (readonly [string, string])[] = [];
    let bye: string | undefined;
    for (let index = 0; index < slots.length / 2; index += 1) {
      const a = slots[index] ?? null;
      const b = slots[slots.length - 1 - index] ?? null;
      if (a && b) {
        // Alternate sides so no team is always listed first.
        pairs.push(round % 2 === 0 ? [a, b] : [b, a]);
      } else {
        bye = a ?? b ?? undefined;
      }
    }
    rounds.push({ pairs, bye });
    const fixed = slots[0] ?? null;
    const rest = slots.slice(1);
    const last = rest.pop() ?? null;
    slots.splice(0, slots.length, fixed, last, ...rest);
  }
  return rounds;
}

/**
 * Generate the whole regular season. Rounds repeat (sides swapped) when the
 * season has more weeks than one round robin needs. Matches fill each
 * week's nights court by court, time slot by time slot; a team is never
 * booked twice in one slot and a court never holds two matches.
 */
export function generateLeagueSchedule(
  input: LeagueScheduleInput,
): LeagueSchedule {
  if (input.weeks < 1) throw new LeagueScheduleError("Add at least one week.");
  if (input.nights.length === 0) {
    throw new LeagueScheduleError("Add a league night.");
  }
  if (input.courts.length === 0) {
    throw new LeagueScheduleError("Add at least one court.");
  }
  if (input.matchMinutes < 10) {
    throw new LeagueScheduleError("A match needs at least ten minutes.");
  }
  const roundsPerWeek = Math.max(1, Math.floor(input.roundsPerWeek));
  const weeks: { week: number; date: string }[] = [];
  const matches: LeagueScheduledMatch[] = [];
  const byes: LeagueScheduledBye[] = [];
  const cycles = input.divisions.map((division) => ({
    id: division.id,
    rounds: roundRobinRounds(division.teamIds),
  }));
  for (let week = 1; week <= input.weeks; week += 1) {
    const weekStart = addDays(input.startsOn, (week - 1) * 7);
    const slots = input.nights
      .map((night) => ({
        night,
        date: addDays(
          weekStart,
          (night.weekday - weekdayOf(weekStart) + 7) % 7,
        ),
      }))
      .sort(
        (left, right) =>
          left.date.localeCompare(right.date) ||
          left.night.startsAt.localeCompare(right.night.startsAt),
      )
      .flatMap(({ night, date }) => {
        const times: { date: string; time: string }[] = [];
        const end = minutesOf(night.endsAt);
        for (
          let start = minutesOf(night.startsAt);
          start + input.matchMinutes <= end;
          start += input.matchMinutes
        ) {
          times.push({ date, time: timeOf(start) });
        }
        return times;
      });
    weeks.push({ week, date: slots[0]?.date ?? weekStart });
    const pending: Omit<LeagueScheduledMatch, "date" | "time" | "court">[] = [];
    for (let slot = 0; slot < roundsPerWeek; slot += 1) {
      const globalRound = (week - 1) * roundsPerWeek + slot;
      for (const cycle of cycles) {
        if (cycle.rounds.length === 0) continue;
        const round = cycle.rounds[globalRound % cycle.rounds.length]!;
        const swap = Math.floor(globalRound / cycle.rounds.length) % 2 === 1;
        for (const [a, b] of round.pairs) {
          pending.push({
            divisionId: cycle.id,
            week,
            round: globalRound + 1,
            teamAId: swap ? b : a,
            teamBId: swap ? a : b,
          });
        }
        if (round.bye) {
          byes.push({
            divisionId: cycle.id,
            week,
            round: globalRound + 1,
            teamId: round.bye,
          });
        }
      }
    }
    const busy = new Set<string>();
    const used = new Set<string>();
    for (const match of pending) {
      let placed = false;
      for (const slot of slots) {
        const key = `${slot.date} ${slot.time}`;
        if (
          busy.has(`${key}|${match.teamAId}`) ||
          busy.has(`${key}|${match.teamBId}`)
        ) {
          continue;
        }
        const court = input.courts.find((name) => !used.has(`${key}|${name}`));
        if (!court) continue;
        used.add(`${key}|${court}`);
        busy.add(`${key}|${match.teamAId}`);
        busy.add(`${key}|${match.teamBId}`);
        matches.push({ ...match, date: slot.date, time: slot.time, court });
        placed = true;
        break;
      }
      if (!placed) {
        const capacity = slots.length * input.courts.length;
        throw new LeagueScheduleError(
          `Week ${week} needs ${pending.length} matches but the nights and courts hold ${capacity}. Add a court, a night or shorter matches.`,
        );
      }
    }
  }
  return { weeks, matches, byes };
}

// ---------------------------------------------------------------------------
// Results

export const leagueFixtureStatuses = [
  "scheduled",
  "reported",
  "disputed",
  "final",
  "bye",
  "cancelled",
] as const;
export type LeagueFixtureStatus = (typeof leagueFixtureStatuses)[number];

/** Still needs a result: blocks moving to the next week. */
export function isOpenFixture(status: LeagueFixtureStatus): boolean {
  return (
    status === "scheduled" || status === "reported" || status === "disputed"
  );
}

export interface LeagueSet {
  readonly a: number;
  readonly b: number;
}

/** An undisputed player report becomes final after this long. */
export const LEAGUE_AUTO_ACCEPT_MINUTES = 30;

export interface LeagueFixtureState {
  readonly status: LeagueFixtureStatus;
  readonly teamAId: string | null;
  readonly teamBId: string | null;
  readonly reportedByTeamId?: string | null;
  readonly reportedAt?: Date | null;
}

export type LeagueResultCommand =
  | {
      readonly kind: "report";
      readonly byTeamId: string;
      readonly sets: readonly LeagueSet[];
    }
  | { readonly kind: "confirm"; readonly byTeamId: string }
  | {
      readonly kind: "dispute";
      readonly byTeamId: string;
      readonly reason: string;
    }
  | {
      readonly kind: "enter";
      readonly sets: readonly LeagueSet[];
      /** A forfeit: the other team wins with no sets. */
      readonly forfeitTeamId?: string;
    }
  | { readonly kind: "auto-accept"; readonly now: Date };

export type LeagueResultDecision =
  | {
      readonly ok: true;
      readonly status: LeagueFixtureStatus;
      readonly winnerTeamId?: string;
      readonly source?: "players" | "operator" | "auto-accept";
    }
  | { readonly ok: false; readonly reason: string };

/** The winner by sets, or a reason the score cannot stand. */
export function winnerFromSets(
  sets: readonly LeagueSet[],
): { readonly side: "a" | "b" } | { readonly reason: string } {
  if (sets.length === 0 || sets.length > 5) {
    return { reason: "Enter between one and five sets." };
  }
  let a = 0;
  let b = 0;
  for (const set of sets) {
    if (
      !Number.isInteger(set.a) ||
      !Number.isInteger(set.b) ||
      set.a < 0 ||
      set.b < 0 ||
      set.a > 99 ||
      set.b > 99
    ) {
      return { reason: "Set scores are whole numbers from 0 to 99." };
    }
    if (set.a === set.b) return { reason: "A set cannot end level." };
    if (set.a > set.b) a += 1;
    else b += 1;
  }
  if (a === b) return { reason: "The sets must produce a winner." };
  return { side: a > b ? "a" : "b" };
}

function sideTeam(state: LeagueFixtureState, side: "a" | "b"): string {
  return (side === "a" ? state.teamAId : state.teamBId) ?? "";
}

/**
 * The match-result rules (docs/state-machines/competition/
 * result-confirmation-and-corrections.md) for a league fixture.
 */
export function decideLeagueResult(
  state: LeagueFixtureState,
  command: LeagueResultCommand,
): LeagueResultDecision {
  if (state.status === "bye" || state.status === "cancelled") {
    return { ok: false, reason: "This fixture has no result to enter." };
  }
  if (!state.teamAId || !state.teamBId) {
    return { ok: false, reason: "Both teams must be known first." };
  }
  const sides = [state.teamAId, state.teamBId];
  switch (command.kind) {
    case "report": {
      if (state.status !== "scheduled") {
        return {
          ok: false,
          reason:
            state.status === "disputed"
              ? "This result is disputed: the club will settle it."
              : "A result is already in for this match.",
        };
      }
      if (!sides.includes(command.byTeamId)) {
        return { ok: false, reason: "Only the two teams can report a result." };
      }
      const winner = winnerFromSets(command.sets);
      if ("reason" in winner) return { ok: false, reason: winner.reason };
      return {
        ok: true,
        status: "reported",
        winnerTeamId: sideTeam(state, winner.side),
      };
    }
    case "confirm":
    case "dispute": {
      if (state.status !== "reported") {
        return { ok: false, reason: "There is no reported result to answer." };
      }
      if (!sides.includes(command.byTeamId)) {
        return { ok: false, reason: "Only the two teams can answer a result." };
      }
      if (command.byTeamId === state.reportedByTeamId) {
        return {
          ok: false,
          reason: "The other team confirms or disputes a reported result.",
        };
      }
      if (command.kind === "dispute") {
        if (command.reason.trim().length < 5) {
          return {
            ok: false,
            reason: "Say what is wrong (at least five characters).",
          };
        }
        return { ok: true, status: "disputed" };
      }
      return { ok: true, status: "final", source: "players" };
    }
    case "enter": {
      if (command.forfeitTeamId) {
        if (!sides.includes(command.forfeitTeamId)) {
          return {
            ok: false,
            reason: "The forfeiting team must be in this match.",
          };
        }
        return {
          ok: true,
          status: "final",
          source: "operator",
          winnerTeamId: sides.find((id) => id !== command.forfeitTeamId),
        };
      }
      const winner = winnerFromSets(command.sets);
      if ("reason" in winner) return { ok: false, reason: winner.reason };
      return {
        ok: true,
        status: "final",
        source: "operator",
        winnerTeamId: sideTeam(state, winner.side),
      };
    }
    case "auto-accept": {
      if (state.status !== "reported" || !state.reportedAt) {
        return { ok: false, reason: "There is no reported result to accept." };
      }
      const age = command.now.getTime() - state.reportedAt.getTime();
      if (age < LEAGUE_AUTO_ACCEPT_MINUTES * 60_000) {
        return {
          ok: false,
          reason: "The other team still has time to answer.",
        };
      }
      return { ok: true, status: "final", source: "auto-accept" };
    }
  }
}

// ---------------------------------------------------------------------------
// Standings

export interface LeagueResult {
  readonly id: string;
  readonly teamAId: string;
  readonly teamBId: string;
  readonly sets: readonly LeagueSet[];
  readonly winnerTeamId?: string | null;
  readonly forfeitTeamId?: string | null;
}

export const defaultLeagueTiebreakers: readonly Tiebreaker[] = [
  "head-to-head",
  "set-ratio",
  "point-ratio",
  "fewest-forfeits",
  "coin-flip",
];

/**
 * Season standings from every final regular-season result, across all
 * weeks: ranked by match wins, then the season's tiebreakers. A bye is not a
 * match and earns nothing.
 */
export function computeSeasonStandings(input: {
  readonly teamIds: readonly string[];
  readonly results: readonly LeagueResult[];
  readonly tiebreakers?: readonly Tiebreaker[];
  readonly seed: string;
}): readonly StandingRow[] {
  const matches: StandingMatch[] = input.results.map((result) => ({
    id: result.id,
    teamAId: result.teamAId,
    teamBId: result.teamBId,
    sets: result.sets,
    winnerTeamId: result.winnerTeamId ?? undefined,
    forfeitBy: result.forfeitTeamId ?? undefined,
  }));
  return computeStandings({
    teamIds: input.teamIds,
    matches,
    awards: matchWinAwards,
    tiebreakers: input.tiebreakers?.length
      ? input.tiebreakers
      : defaultLeagueTiebreakers,
    coinFlipSeed: input.seed,
  });
}

// ---------------------------------------------------------------------------
// Playoffs

/** Top `teams` of the standings into a single-elimination bracket. */
export function seedLeaguePlayoffs(input: {
  readonly bracketId: string;
  readonly standings: readonly StandingRow[];
  readonly names: Readonly<Record<string, string>>;
  readonly teams: number;
  readonly thirdPlace?: boolean;
}): Bracket {
  const count = Math.min(input.teams, input.standings.length);
  if (count < 2) {
    throw new LeagueScheduleError("Playoffs need at least two teams.");
  }
  return generateSingleElimination({
    id: input.bracketId,
    teams: input.standings.slice(0, count).map((row) => ({
      id: row.teamId,
      seed: row.rank,
      name: input.names[row.teamId] ?? row.teamId,
    })),
    thirdPlace: input.thirdPlace,
  });
}

export interface PlayoffSides {
  readonly teamAId: string | null;
  readonly teamBId: string | null;
  /** One side is a bye: the other team goes through without playing. */
  readonly bye: boolean;
}

/**
 * Who plays in each bracket match given the winners so far. A first-round
 * match against a bye is decided at once (the team advances).
 */
export function resolvePlayoffBracket(
  bracket: Bracket,
  winners: Readonly<Record<string, string>>,
): {
  readonly sides: Readonly<Record<string, PlayoffSides>>;
  readonly winners: Readonly<Record<string, string>>;
  readonly champion?: string;
  readonly runnerUp?: string;
  readonly third?: string;
} {
  const bySeed = new Map(bracket.teams.map((team) => [team.seed, team.id]));
  const decided: Record<string, string> = { ...winners };
  const losers: Record<string, string> = {};
  const sides: Record<string, PlayoffSides> = {};
  const ordered = [...bracket.matches].sort(
    (left, right) => left.round - right.round || left.position - right.position,
  );
  const resolve = (source: BracketSource): string | null | "bye" => {
    switch (source.kind) {
      case "seed":
        return bySeed.get(source.seed) ?? "bye";
      case "bye":
        return "bye";
      case "winner":
        return decided[source.matchId] ?? null;
      case "loser":
        return losers[source.matchId] ?? null;
    }
  };
  for (const match of ordered) {
    const a = resolve(match.sideA);
    const b = resolve(match.sideB);
    const bye = a === "bye" || b === "bye";
    sides[match.id] = {
      teamAId: a === "bye" ? null : a,
      teamBId: b === "bye" ? null : b,
      bye,
    };
    if (bye) {
      const through = a === "bye" ? b : a;
      if (through && through !== "bye") decided[match.id] = through;
      continue;
    }
    const winner = decided[match.id];
    if (winner && a && b) losers[match.id] = winner === a ? b : a;
  }
  const final = ordered.filter((match) => match.bracket === "winners").at(-1);
  const third = ordered.find((match) => match.label === "Third place");
  return {
    sides,
    winners: decided,
    champion: final ? decided[final.id] : undefined,
    runnerUp: final ? losers[final.id] : undefined,
    third: third ? decided[third.id] : undefined,
  };
}

// ---------------------------------------------------------------------------
// Teams formed from individual sign-ups

/**
 * Balance individual sign-ups into teams: the earliest sign-ups that fill
 * whole teams are placed (later ones wait for more players), then a snake
 * draft by rating spreads them (unrated players last, in sign-up order).
 */
export function formLeagueTeams(input: {
  readonly players: readonly {
    readonly personId: string;
    readonly rating?: number | null;
  }[];
  readonly teamSize: number;
}): {
  readonly teams: readonly (readonly string[])[];
  readonly unplaced: readonly string[];
} {
  const size = Math.max(1, Math.floor(input.teamSize));
  const count = Math.floor(input.players.length / size);
  const placed = input.players
    .slice(0, count * size)
    .map((player, index) => ({ ...player, index }))
    .sort((left, right) => {
      const a = left.rating ?? Number.NEGATIVE_INFINITY;
      const b = right.rating ?? Number.NEGATIVE_INFINITY;
      return b - a || left.index - right.index;
    });
  const teams: string[][] = Array.from({ length: count }, () => []);
  placed.forEach((player, index) => {
    const pass = Math.floor(index / count);
    const position = index % count;
    const team = pass % 2 === 0 ? position : count - 1 - position;
    teams[team]!.push(player.personId);
  });
  return {
    teams,
    unplaced: input.players
      .slice(count * size)
      .map((player) => player.personId),
  };
}
