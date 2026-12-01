/**
 * The competition engine: one pure function from a division's draw, matches
 * and results to its resolved state.
 *
 * `resolveCompetition` answers, for any format the draw generators produce:
 * - the pool tables (always through `computeStandings`) and who advances;
 * - the teams of every later match once its sources are decided (a winner, a
 *   loser, a pool finishing place), and so what has to be written back;
 * - for any team, its path: the next match and where a win or a loss sends
 *   it, down to a final place.
 *
 * Nothing here is a prediction. A path says only what the format fixes; a
 * pool position says what is already certain and what still depends on other
 * results. Running it twice on its own output changes nothing.
 */
import type { BracketMatch, CompetitionSource } from "./brackets";
import {
  computeStandings,
  type PointAwards,
  type StandingMatch,
  type StandingRow,
  type Tiebreaker,
} from "./standings";

export interface CompetitionResult {
  readonly winnerTeamId: string;
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  /** The team that forfeited, when the match was not played out. */
  readonly forfeitBy?: string;
}

export interface CompetitionHeat {
  readonly participantTeamIds: readonly string[];
  readonly advanceCount: number;
  /** Finishing order, best first, once the heat is closed. */
  readonly ranking?: readonly string[];
}

export interface CompetitionMatch {
  readonly id: string;
  readonly bracket: BracketMatch["bracket"];
  readonly round: number;
  readonly position: number;
  readonly sideA: CompetitionSource;
  readonly sideB: CompetitionSource;
  readonly ifNecessary?: boolean;
  readonly label?: string;
  /** The teams written on the match today. */
  readonly teamAId?: string;
  readonly teamBId?: string;
  /**
   * `decided` needs a `result`. `live` covers warm-up and play in progress:
   * its teams can no longer be changed.
   */
  readonly state: "scheduled" | "live" | "decided" | "cancelled";
  readonly result?: CompetitionResult;
  readonly courtId?: string;
  readonly scheduledAt?: string;
  /** King / Queen of the Beach team heat. */
  readonly heat?: CompetitionHeat;
  /**
   * "Let it stand": the match was played (or is in play) with the teams
   * written on it and a director kept that after an earlier result was
   * corrected. Its teams are a fact; its sources are no longer read.
   */
  readonly standsAsPlayed?: boolean;
}

export interface PoolRule {
  /** How many teams of each pool go on to the bracket. */
  readonly advancePerPool: number;
  readonly awards: PointAwards;
  readonly tiebreakers: readonly Tiebreaker[];
  readonly coinFlipSeed: string;
}

/** Pools are ranked by matches won; ties by the list below, in order. */
export const matchWinAwards: PointAwards = {
  win: 1,
  loss: 0,
  decidingSetWin: 0,
  decidingSetLoss: 0,
  forfeitPenalty: 0,
  bye: 0,
};

export const defaultPoolTiebreakers: readonly Tiebreaker[] = [
  "head-to-head",
  "set-ratio",
  "point-ratio",
  "points-for",
  "fewest-forfeits",
  "coin-flip",
];

export interface CompetitionInput {
  readonly teams: readonly { readonly id: string; readonly seed: number }[];
  /** Pool key to team ids. Empty for a draw without pools. */
  readonly pools?: Readonly<Record<string, readonly string[]>>;
  readonly matches: readonly CompetitionMatch[];
  readonly rule: PoolRule;
  /**
   * A round robin (one table, no bracket after it): every team is ranked in
   * one pool named `all`.
   */
  readonly singleTable?: boolean;
}

export type Slot =
  | { readonly kind: "team"; readonly teamId: string }
  | { readonly kind: "bye" }
  | { readonly kind: "pending"; readonly source: CompetitionSource };

export type ResolvedMatchStatus =
  | "waiting"
  | "ready"
  | "live"
  | "decided"
  | "walkover"
  | "empty"
  | "not-needed"
  | "cancelled";

export interface ResolvedMatch {
  readonly id: string;
  readonly bracket: BracketMatch["bracket"];
  readonly round: number;
  readonly position: number;
  readonly label?: string;
  readonly slotA: Slot;
  readonly slotB: Slot;
  readonly status: ResolvedMatchStatus;
  readonly winnerTeamId?: string;
  readonly loserTeamId?: string;
  readonly courtId?: string;
  readonly scheduledAt?: string;
  readonly pool?: string;
}

export interface TeamAssignment {
  readonly matchId: string;
  readonly teamAId: string | null;
  readonly teamBId: string | null;
}

export interface ResolutionConflict {
  readonly matchId: string;
  /** The match already started or finished with other teams. */
  readonly reason: "started" | "decided";
  readonly expectedTeamAId: string | null;
  readonly expectedTeamBId: string | null;
}

export type PoolStanding = "advances" | "out" | "open";

export interface ResolvedPool {
  readonly key: string;
  readonly teamIds: readonly string[];
  readonly standings: readonly StandingRow[];
  readonly played: number;
  readonly total: number;
  readonly complete: boolean;
  readonly advanceCount: number;
  /** Per team: the best and worst place still possible, and what is certain. */
  readonly outlook: Readonly<
    Record<
      string,
      {
        readonly rank: number;
        readonly bestRank: number;
        readonly worstRank: number;
        readonly standing: PoolStanding;
        readonly remainingMatchIds: readonly string[];
      }
    >
  >;
}

export type PathOutcome =
  | {
      readonly kind: "match";
      readonly matchId: string;
      /** Set when the team gets one or more byes on the way there. */
      readonly byes: number;
    }
  | { readonly kind: "champion" }
  | {
      readonly kind: "place";
      readonly place: number;
      /** Other teams share this place (for example both losing semi-finalists). */
      readonly tied: boolean;
    }
  | {
      /** A heat: the team is out, somewhere in this range of places. */
      readonly kind: "place-range";
      readonly from: number;
      readonly to: number;
    }
  | { readonly kind: "pool-out"; readonly pool: string; readonly rank: number }
  /** Advances, but the next match does not exist in the draw yet. */
  | { readonly kind: "advances" };

export interface MatchBranches {
  readonly matchId: string;
  readonly ifWin: PathOutcome;
  readonly ifLose: PathOutcome;
}

export interface HeatBranches {
  readonly matchId: string;
  readonly advanceCount: number;
  readonly field: number;
  readonly ifAdvance: PathOutcome;
  readonly ifNot: PathOutcome;
}

export interface TeamPath {
  readonly teamId: string;
  readonly status:
    | "pool-play"
    | "playing"
    | "waiting"
    | "eliminated"
    | "finished"
    | "champion";
  /** Final place, once certain. */
  readonly place?: number;
  readonly placeTied?: boolean;
  /** Matches already decided, oldest first. */
  readonly playedMatchIds: readonly string[];
  /** Matches the team is in that are not decided, in plan order. */
  readonly upcomingMatchIds: readonly string[];
  /** The next bracket match and where each result sends the team. */
  readonly next?: MatchBranches;
  readonly heat?: HeatBranches;
  readonly pool?: {
    readonly key: string;
    readonly rank: number;
    readonly bestRank: number;
    readonly worstRank: number;
    readonly standing: PoolStanding;
    readonly complete: boolean;
    readonly remainingMatchIds: readonly string[];
    /** Where each finishing place that is still possible leads. */
    readonly byRank: readonly {
      readonly rank: number;
      readonly outcome: PathOutcome;
    }[];
  };
}

export interface ResolvedCompetition {
  readonly pools: readonly ResolvedPool[];
  readonly matches: readonly ResolvedMatch[];
  /** What to write so every match holds the teams its sources decided. */
  readonly assignments: readonly TeamAssignment[];
  /** Matches that started or finished with teams the results no longer support. */
  readonly conflicts: readonly ResolutionConflict[];
  readonly paths: Readonly<Record<string, TeamPath>>;
  /** For any match with two teams: where a win and a loss send each side. */
  readonly branches: Readonly<Record<string, MatchBranches>>;
  readonly championTeamId?: string;
}

type Tri =
  | { readonly kind: "team"; readonly teamId: string }
  | { readonly kind: "bye" }
  | { readonly kind: "pending" };

const SINGLE_TABLE = "all";

function planOrder(left: CompetitionMatch, right: CompetitionMatch): number {
  const stage = (match: CompetitionMatch) =>
    match.bracket === "pool"
      ? 0
      : match.bracket === "winners"
        ? 1
        : match.bracket === "losers"
          ? 2
          : match.bracket === "consolation"
            ? 3
            : 4;
  return (
    Number(stage(left) === 4) - Number(stage(right) === 4) ||
    Number(stage(left) !== 0) - Number(stage(right) !== 0) ||
    left.round - right.round ||
    stage(left) - stage(right) ||
    left.position - right.position ||
    left.id.localeCompare(right.id)
  );
}

export function resolveCompetition(
  input: CompetitionInput,
): ResolvedCompetition {
  const matches = [...input.matches].sort(planOrder);
  const byId = new Map(matches.map((match) => [match.id, match]));
  const teamBySeed = new Map(input.teams.map((team) => [team.seed, team.id]));
  const knownTeams = new Set(input.teams.map((team) => team.id));
  const poolEntries = input.singleTable
    ? ([[SINGLE_TABLE, input.teams.map((team) => team.id)]] as const)
    : Object.entries(input.pools ?? {}).filter(([, teamIds]) =>
        teamIds.every((teamId) => knownTeams.has(teamId)),
      );
  const poolOfTeam = new Map<string, string>();
  for (const [key, teamIds] of poolEntries) {
    for (const teamId of teamIds) poolOfTeam.set(teamId, key);
  }
  const poolOfMatch = (match: CompetitionMatch): string | undefined => {
    if (match.bracket !== "pool" || match.heat) return undefined;
    const a = match.teamAId ? poolOfTeam.get(match.teamAId) : undefined;
    const b = match.teamBId ? poolOfTeam.get(match.teamBId) : undefined;
    return a && a === b ? a : undefined;
  };

  // Pools: tables, completeness and what is already certain.
  const advanceCount = input.singleTable
    ? 0
    : Math.max(0, input.rule.advancePerPool);
  const pools: ResolvedPool[] = poolEntries.map(([key, teamIds]) => {
    const poolMatches = matches.filter(
      (match) => poolOfMatch(match) === key && match.state !== "cancelled",
    );
    const decided = poolMatches.filter(
      (match) => match.state === "decided" && match.result,
    );
    const standings = computeStandings({
      teamIds,
      matches: decided.map((match): StandingMatch => ({
        id: match.id,
        teamAId: match.teamAId as string,
        teamBId: match.teamBId as string,
        sets: match.result!.sets,
        winnerTeamId: match.result!.winnerTeamId,
        ...(match.result!.forfeitBy
          ? { forfeitBy: match.result!.forfeitBy }
          : {}),
      })),
      awards: input.rule.awards,
      tiebreakers: input.rule.tiebreakers,
      coinFlipSeed: `${input.rule.coinFlipSeed}:${key}`,
    });
    const complete =
      poolMatches.length > 0 && decided.length === poolMatches.length;
    const awards = input.rule.awards;
    const best = Math.max(awards.win, awards.win + awards.decidingSetWin);
    const worst = Math.min(
      awards.loss,
      awards.loss + awards.forfeitPenalty,
      awards.loss + awards.decidingSetLoss,
    );
    const remaining = new Map<string, string[]>(
      teamIds.map((teamId) => [teamId, []]),
    );
    for (const match of poolMatches) {
      if (match.state === "decided" && match.result) continue;
      for (const teamId of [match.teamAId, match.teamBId]) {
        if (teamId) remaining.get(teamId)?.push(match.id);
      }
    }
    const bounds = new Map(
      standings.map((row) => {
        const left = remaining.get(row.teamId)?.length ?? 0;
        return [
          row.teamId,
          {
            min: row.tablePoints + left * worst,
            max: row.tablePoints + left * best,
          },
        ] as const;
      }),
    );
    const outlook = Object.fromEntries(
      standings.map((row) => {
        const mine = bounds.get(row.teamId)!;
        let bestRank = row.rank;
        let worstRank = row.rank;
        if (!complete) {
          bestRank = 1;
          worstRank = 1;
          for (const other of standings) {
            if (other.teamId === row.teamId) continue;
            const theirs = bounds.get(other.teamId)!;
            if (theirs.min > mine.max) bestRank += 1;
            // A tie on table points is counted against the team: tie-breaks
            // turn on scores nobody can know yet.
            if (theirs.max >= mine.min) worstRank += 1;
          }
        }
        const standing: PoolStanding =
          advanceCount === 0
            ? "open"
            : worstRank <= advanceCount
              ? "advances"
              : bestRank > advanceCount
                ? "out"
                : "open";
        return [
          row.teamId,
          {
            rank: row.rank,
            bestRank,
            worstRank,
            standing,
            remainingMatchIds: remaining.get(row.teamId) ?? [],
          },
        ] as const;
      }),
    );
    return {
      key,
      teamIds,
      standings,
      played: decided.length,
      total: poolMatches.length,
      complete,
      advanceCount,
      outlook,
    };
  });
  const poolByKey = new Map(pools.map((pool) => [pool.key, pool]));

  // Who feeds whom.
  const winnerTo = new Map<string, CompetitionMatch>();
  const loserTo = new Map<string, CompetitionMatch>();
  const poolRankTo = new Map<string, CompetitionMatch>();
  for (const match of matches) {
    for (const side of [match.sideA, match.sideB]) {
      if (side.kind === "winner" && !match.ifNecessary) {
        winnerTo.set(side.matchId, match);
      } else if (side.kind === "loser" && !match.ifNecessary) {
        loserTo.set(side.matchId, match);
      } else if (side.kind === "pool-rank") {
        poolRankTo.set(`${side.pool}:${side.rank}`, match);
      }
    }
  }
  /** The "if necessary" reset that follows a championship match. */
  const resetOf = new Map<string, CompetitionMatch>();
  for (const match of matches) {
    if (!match.ifNecessary) continue;
    const source =
      match.sideA.kind === "winner" || match.sideA.kind === "loser"
        ? match.sideA.matchId
        : undefined;
    if (source) resetOf.set(source, match);
  }

  // Static shape: which matches can ever hold two teams.
  const staticReal = new Map<string, number>();
  const staticSide = (side: CompetitionSource, seen: Set<string>): boolean => {
    switch (side.kind) {
      case "seed":
        return teamBySeed.has(side.seed);
      case "bye":
        return false;
      case "pool-rank": {
        const pool = poolByKey.get(side.pool);
        return Boolean(pool && side.rank <= pool.teamIds.length);
      }
      case "winner":
        return staticCount(side.matchId, seen) >= 1;
      case "loser":
        return staticCount(side.matchId, seen) === 2;
    }
  };
  function staticCount(matchId: string, seen: Set<string>): number {
    const cached = staticReal.get(matchId);
    if (cached !== undefined) return cached;
    const match = byId.get(matchId);
    if (!match || seen.has(matchId)) return 0;
    seen.add(matchId);
    const count = match.heat
      ? 2
      : Number(staticSide(match.sideA, seen)) +
        Number(staticSide(match.sideB, seen));
    seen.delete(matchId);
    staticReal.set(matchId, count);
    return count;
  }
  for (const match of matches) staticCount(match.id, new Set());
  const isReal = (match: CompetitionMatch) => staticReal.get(match.id) === 2;

  // Dynamic resolution.
  const standsAsPlayed = (match: CompetitionMatch) =>
    match.standsAsPlayed === true &&
    (match.state === "live" || match.state === "decided");
  // A match that stood as played pins the flow of what fed it: the team
  // that went on as "winner of M" keeps going on as that, whatever M's
  // corrected result says, and M's other team keeps the loser's road. The
  // correction is then a score correction only: nobody is seated twice and
  // nobody is left without a seat. (M still shows its corrected result.)
  const flowWinner = new Map<string, string>();
  const flowLoser = new Map<string, string>();
  const poolSeats = new Map<string, Map<number, string>>();
  for (const match of matches) {
    if (!standsAsPlayed(match)) continue;
    for (const [side, teamId] of [
      [match.sideA, match.teamAId],
      [match.sideB, match.teamBId],
    ] as const) {
      if (!teamId) continue;
      if (side.kind === "winner" || side.kind === "loser") {
        const source = byId.get(side.matchId);
        if (!source || (source.teamAId !== teamId && source.teamBId !== teamId))
          continue;
        const other =
          source.teamAId === teamId ? source.teamBId : source.teamAId;
        const [mine, theirs] =
          side.kind === "winner"
            ? [flowWinner, flowLoser]
            : [flowLoser, flowWinner];
        mine.set(source.id, teamId);
        if (other) theirs.set(source.id, other);
      } else if (side.kind === "pool-rank") {
        const seats = poolSeats.get(side.pool) ?? new Map<number, string>();
        seats.set(side.rank, teamId);
        poolSeats.set(side.pool, seats);
      }
    }
  }
  /** A complete pool's finishing order as the bracket reads it. */
  const flowOrders = new Map<string, readonly string[]>();
  const flowOrderOf = (pool: ResolvedPool): readonly string[] => {
    const cached = flowOrders.get(pool.key);
    if (cached) return cached;
    const order = pool.standings.map((row) => row.teamId);
    for (const [rank, teamId] of poolSeats.get(pool.key) ?? []) {
      const index = order.indexOf(teamId);
      if (index < 0 || index === rank - 1 || rank > order.length) continue;
      [order[index], order[rank - 1]] = [order[rank - 1]!, order[index]!];
    }
    flowOrders.set(pool.key, order);
    return order;
  };
  const outcomes = new Map<string, { winner: Tri; loser: Tri }>();
  const slots = new Map<string, { a: Slot; b: Slot }>();
  const pending: Tri = { kind: "pending" };
  const bye: Tri = { kind: "bye" };
  const slotOf = (side: CompetitionSource, seen: Set<string>): Slot => {
    switch (side.kind) {
      case "seed": {
        const teamId = teamBySeed.get(side.seed);
        return teamId ? { kind: "team", teamId } : { kind: "bye" };
      }
      case "bye":
        return { kind: "bye" };
      case "pool-rank": {
        const pool = poolByKey.get(side.pool);
        if (!pool || side.rank > pool.teamIds.length) return { kind: "bye" };
        const teamId = pool.complete
          ? flowOrderOf(pool)[side.rank - 1]
          : undefined;
        return teamId
          ? { kind: "team", teamId }
          : { kind: "pending", source: side };
      }
      case "winner":
      case "loser": {
        const outcome = outcomeOf(side.matchId, seen);
        const value = side.kind === "winner" ? outcome.winner : outcome.loser;
        return value.kind === "pending"
          ? { kind: "pending", source: side }
          : value;
      }
    }
  };
  function slotsOf(match: CompetitionMatch, seen: Set<string>) {
    const cached = slots.get(match.id);
    if (cached) return cached;
    const written = (teamId: string | undefined): Slot =>
      teamId ? { kind: "team", teamId } : { kind: "bye" };
    const value = standsAsPlayed(match)
      ? { a: written(match.teamAId), b: written(match.teamBId) }
      : {
          a: slotOf(match.sideA, seen),
          b: slotOf(match.sideB, seen),
        };
    slots.set(match.id, value);
    return value;
  }
  function outcomeOf(
    matchId: string,
    seen: Set<string>,
  ): { winner: Tri; loser: Tri } {
    const cached = outcomes.get(matchId);
    if (cached) return cached;
    const match = byId.get(matchId);
    if (!match || seen.has(matchId)) return { winner: bye, loser: bye };
    seen.add(matchId);
    const { a, b } = slotsOf(match, seen);
    seen.delete(matchId);
    let value: { winner: Tri; loser: Tri };
    if (match.state === "decided" && match.result) {
      // What happened is a fact: the teams that played, not the slots.
      const teamA = match.teamAId ?? (a.kind === "team" ? a.teamId : undefined);
      const teamB = match.teamBId ?? (b.kind === "team" ? b.teamId : undefined);
      const winner = flowWinner.get(match.id) ?? match.result.winnerTeamId;
      const loser =
        flowLoser.get(match.id) ?? (winner === teamA ? teamB : teamA);
      value = {
        winner: { kind: "team", teamId: winner },
        loser: loser ? { kind: "team", teamId: loser } : bye,
      };
    } else if (a.kind === "bye" && b.kind === "bye") {
      value = { winner: bye, loser: bye };
    } else if (a.kind === "bye" || b.kind === "bye") {
      const other = a.kind === "bye" ? b : a;
      value = {
        winner: other.kind === "team" ? other : pending,
        loser: bye,
      };
    } else {
      value = { winner: pending, loser: pending };
    }
    outcomes.set(matchId, value);
    return value;
  }

  const resolved: ResolvedMatch[] = [];
  const assignments: TeamAssignment[] = [];
  const conflicts: ResolutionConflict[] = [];
  const statusOf = new Map<string, ResolvedMatchStatus>();
  for (const match of matches) {
    const base = {
      id: match.id,
      bracket: match.bracket,
      round: match.round,
      position: match.position,
      ...(match.label ? { label: match.label } : {}),
      ...(match.courtId ? { courtId: match.courtId } : {}),
      ...(match.scheduledAt ? { scheduledAt: match.scheduledAt } : {}),
    };
    if (match.heat) {
      const ranking = match.heat.ranking;
      const status: ResolvedMatchStatus =
        match.state === "decided"
          ? "decided"
          : match.state === "cancelled"
            ? "cancelled"
            : match.state === "live"
              ? "live"
              : match.heat.participantTeamIds.length >= 2
                ? "ready"
                : "waiting";
      statusOf.set(match.id, status);
      resolved.push({
        ...base,
        slotA: { kind: "bye" },
        slotB: { kind: "bye" },
        status,
        ...(ranking?.[0] ? { winnerTeamId: ranking[0] } : {}),
      });
      continue;
    }
    const { a, b } = slotsOf(match, new Set());
    let status: ResolvedMatchStatus;
    const reset = match.ifNecessary;
    const source =
      reset && (match.sideA.kind === "winner" || match.sideA.kind === "loser")
        ? byId.get(match.sideA.matchId)
        : undefined;
    let notNeeded = false;
    if (reset && source?.state === "decided" && source.result) {
      // Needed only when the team that came through the losers' side won.
      const sourceSlots = slotsOf(source, new Set());
      const upper =
        source.teamAId ??
        (sourceSlots.a.kind === "team" ? sourceSlots.a.teamId : undefined);
      notNeeded = source.result.winnerTeamId === upper;
    }
    if (match.state === "cancelled") status = "cancelled";
    else if (match.state === "decided" && match.result) status = "decided";
    else if (notNeeded) status = "not-needed";
    else if (match.state === "live") status = "live";
    else if (a.kind === "pending" || b.kind === "pending") status = "waiting";
    else if (a.kind === "bye" && b.kind === "bye") status = "empty";
    else if (a.kind === "bye" || b.kind === "bye") status = "walkover";
    else status = "ready";
    statusOf.set(match.id, status);
    const expectedA =
      status === "not-needed" ? null : a.kind === "team" ? a.teamId : null;
    const expectedB =
      status === "not-needed" ? null : b.kind === "team" ? b.teamId : null;
    const pool = poolOfMatch(match);
    // The result as recorded, not the flow a standing match pinned.
    const wonBy = status === "decided" ? match.result?.winnerTeamId : undefined;
    const playedA = match.teamAId ?? (a.kind === "team" ? a.teamId : undefined);
    const playedB = match.teamBId ?? (b.kind === "team" ? b.teamId : undefined);
    const lostBy = wonBy ? (wonBy === playedA ? playedB : playedA) : undefined;
    resolved.push({
      ...base,
      slotA: status === "not-needed" ? { kind: "bye" } : a,
      slotB: status === "not-needed" ? { kind: "bye" } : b,
      status,
      ...(wonBy ? { winnerTeamId: wonBy } : {}),
      ...(lostBy ? { loserTeamId: lostBy } : {}),
      ...(pool ? { pool } : {}),
    });
    const currentA = match.teamAId ?? null;
    const currentB = match.teamBId ?? null;
    if (currentA === expectedA && currentB === expectedB) continue;
    if (match.state === "live" || match.state === "decided") {
      conflicts.push({
        matchId: match.id,
        reason: match.state === "live" ? "started" : "decided",
        expectedTeamAId: expectedA,
        expectedTeamBId: expectedB,
      });
      continue;
    }
    if (match.state === "cancelled") continue;
    assignments.push({
      matchId: match.id,
      teamAId: expectedA,
      teamBId: expectedB,
    });
  }
  const resolvedById = new Map(resolved.map((match) => [match.id, match]));

  // Places.
  const mainFinal = (() => {
    const terminal = matches.filter(
      (match) =>
        !match.heat &&
        match.bracket !== "pool" &&
        match.bracket !== "consolation" &&
        !winnerTo.has(match.id) &&
        !match.ifNecessary &&
        isReal(match),
    );
    return terminal.sort(
      (left, right) =>
        Number(right.bracket === "final") - Number(left.bracket === "final") ||
        right.round - left.round,
    )[0];
  })();
  const distance = new Map<string, number>();
  const distanceOf = (match: CompetitionMatch): number | undefined => {
    if (distance.has(match.id)) return distance.get(match.id);
    let value: number | undefined;
    if (mainFinal && match.id === mainFinal.id) value = 0;
    else {
      const next = winnerTo.get(match.id);
      const onward = next ? distanceOf(next) : undefined;
      value =
        onward === undefined
          ? undefined
          : onward + (next && isReal(next) ? 1 : 0);
    }
    if (value !== undefined) distance.set(match.id, value);
    return value;
  };
  /** The real match a loser plays next, skipping walkovers; none if they are out. */
  const followLoser = (match: CompetitionMatch) => {
    let next = loserTo.get(match.id);
    let byes = 0;
    while (next && !isReal(next)) {
      byes += 1;
      next = winnerTo.get(next.id);
    }
    return next ? { match: next, byes } : undefined;
  };
  const followWinner = (match: CompetitionMatch) => {
    let next = winnerTo.get(match.id);
    let byes = 0;
    while (next && !isReal(next)) {
      byes += 1;
      next = winnerTo.get(next.id);
    }
    return next ? { match: next, byes } : undefined;
  };
  const isPlacementMatch = (match: CompetitionMatch) =>
    isReal(match) &&
    !match.heat &&
    match.bracket !== "pool" &&
    !winnerTo.has(match.id) &&
    !match.ifNecessary &&
    match.id !== mainFinal?.id;
  /** Distance of a placement match: that of the matches whose losers meet in it. */
  const placementDistance = (match: CompetitionMatch): number | undefined => {
    const values = [match.sideA, match.sideB].flatMap((side) => {
      if (side.kind !== "loser" && side.kind !== "winner") return [];
      const source = byId.get(side.matchId);
      const value = source ? distanceOf(source) : undefined;
      return value === undefined ? [] : [value];
    });
    return values.length ? Math.min(...values) : undefined;
  };
  const groupSize = new Map<number, number>();
  const groupOnlyPlacement = new Map<number, boolean>();
  const eliminationDistance = new Map<string, number>();
  for (const match of matches) {
    if (!isReal(match) || match.heat || match.bracket === "pool") continue;
    if (match.id === mainFinal?.id || match.ifNecessary) continue;
    if (isPlacementMatch(match)) {
      const value = placementDistance(match);
      if (value === undefined) continue;
      eliminationDistance.set(match.id, value);
      groupSize.set(value, (groupSize.get(value) ?? 0) + 2);
      if (!groupOnlyPlacement.has(value)) groupOnlyPlacement.set(value, true);
      continue;
    }
    if (followLoser(match)) continue;
    const value = distanceOf(match);
    if (value === undefined) continue;
    eliminationDistance.set(match.id, value);
    groupSize.set(value, (groupSize.get(value) ?? 0) + 1);
    groupOnlyPlacement.set(value, false);
  }
  const basePlace = (value: number): number => {
    let place = 3;
    for (const [other, size] of groupSize) if (other < value) place += size;
    return place;
  };
  const losePlace = (match: CompetitionMatch): PathOutcome | undefined => {
    const value = eliminationDistance.get(match.id);
    if (value === undefined) return undefined;
    const size = groupSize.get(value) ?? 1;
    if (isPlacementMatch(match)) {
      return size === 2
        ? { kind: "place", place: basePlace(value) + 1, tied: false }
        : { kind: "place", place: basePlace(value), tied: true };
    }
    return { kind: "place", place: basePlace(value), tied: size > 1 };
  };
  const winPlace = (match: CompetitionMatch): PathOutcome | undefined => {
    const value = eliminationDistance.get(match.id);
    if (value === undefined || !isPlacementMatch(match)) return undefined;
    return {
      kind: "place",
      place: basePlace(value),
      tied: (groupSize.get(value) ?? 2) > 2,
    };
  };

  const toMatch = (target: {
    match: CompetitionMatch;
    byes: number;
  }): PathOutcome => ({
    kind: "match",
    matchId: target.match.id,
    byes: target.byes,
  });
  /** Where the team on `side` goes after winning or losing `match`. */
  const branch = (
    match: CompetitionMatch,
    side: "a" | "b",
    result: "win" | "lose",
  ): PathOutcome => {
    const reset = resetOf.get(match.id);
    if (reset) {
      // The upper side is champion with one win; the lower side must win twice.
      if (side === "a") {
        return result === "win"
          ? { kind: "champion" }
          : { kind: "match", matchId: reset.id, byes: 0 };
      }
      return result === "win"
        ? { kind: "match", matchId: reset.id, byes: 0 }
        : { kind: "place", place: 2, tied: false };
    }
    if (match.ifNecessary || match.id === mainFinal?.id) {
      return result === "win"
        ? { kind: "champion" }
        : { kind: "place", place: 2, tied: false };
    }
    if (result === "win") {
      const next = followWinner(match);
      if (next) return toMatch(next);
      return winPlace(match) ?? { kind: "advances" };
    }
    const next = followLoser(match);
    if (next) return toMatch(next);
    return losePlace(match) ?? { kind: "place", place: 2, tied: true };
  };

  const branches: Record<string, MatchBranches> = {};
  const sideOf = (
    match: ResolvedMatch,
    teamId: string,
  ): "a" | "b" | undefined =>
    match.slotA.kind === "team" && match.slotA.teamId === teamId
      ? "a"
      : match.slotB.kind === "team" && match.slotB.teamId === teamId
        ? "b"
        : undefined;

  // Paths.
  const paths: Record<string, TeamPath> = {};
  let championTeamId: string | undefined;
  if (mainFinal) {
    const reset = resetOf.get(mainFinal.id);
    const finalState = resolvedById.get(mainFinal.id);
    const resetState = reset ? resolvedById.get(reset.id) : undefined;
    if (resetState?.status === "decided") {
      championTeamId = resetState.winnerTeamId;
    } else if (
      finalState?.status === "decided" &&
      (!reset || resetState?.status === "not-needed")
    ) {
      championTeamId = finalState.winnerTeamId;
    }
  }
  const heats = matches.filter((match) => match.heat);
  for (const team of input.teams) {
    const teamId = team.id;
    const played: string[] = [];
    const upcoming: string[] = [];
    let current: ResolvedMatch | undefined;
    let lastDecided: ResolvedMatch | undefined;
    for (const match of matches) {
      const state = resolvedById.get(match.id)!;
      if (match.heat) continue;
      const side = sideOf(state, teamId);
      const wrote =
        match.teamAId === teamId || match.teamBId === teamId ? true : false;
      if (state.status === "decided") {
        if (wrote || side) {
          played.push(match.id);
          lastDecided = state;
        }
        continue;
      }
      if (!side) continue;
      if (state.status === "ready" || state.status === "live") {
        upcoming.push(match.id);
        if (match.bracket !== "pool" && !current) current = state;
      } else if (state.status === "waiting" && match.bracket !== "pool") {
        upcoming.push(match.id);
        if (!current) current = state;
      }
    }
    const poolKey = poolOfTeam.get(teamId);
    const pool = poolKey ? poolByKey.get(poolKey) : undefined;
    const outlook = pool?.outlook[teamId];
    let next: MatchBranches | undefined;
    if (current) {
      const match = byId.get(current.id)!;
      const side = sideOf(current, teamId)!;
      next = {
        matchId: current.id,
        ifWin: branch(match, side, "win"),
        ifLose: branch(match, side, "lose"),
      };
    }
    // The heat the team is in now, if any.
    const heatMatch = heats.find(
      (match) =>
        match.state !== "decided" &&
        match.state !== "cancelled" &&
        match.heat!.participantTeamIds.includes(teamId),
    );
    let heat: HeatBranches | undefined;
    if (heatMatch) {
      const laterHeats = heats.filter((match) => match.round > heatMatch.round);
      const nextHeat = laterHeats[0];
      const field = heatMatch.heat!.participantTeamIds.length;
      const through = Math.min(heatMatch.heat!.advanceCount, field);
      upcoming.push(heatMatch.id);
      heat = {
        matchId: heatMatch.id,
        advanceCount: nextHeat ? through : 1,
        field,
        ifAdvance: nextHeat
          ? { kind: "match", matchId: nextHeat.id, byes: 0 }
          : { kind: "champion" },
        ifNot: nextHeat
          ? { kind: "place-range", from: through + 1, to: field }
          : { kind: "place-range", from: 2, to: field },
      };
    }
    let lastHeat: CompetitionMatch | undefined;
    for (const match of heats) {
      if (
        match.state === "decided" &&
        match.heat!.participantTeamIds.includes(teamId)
      ) {
        played.push(match.id);
        lastHeat = match;
      }
    }

    let status: TeamPath["status"];
    let place: number | undefined;
    let placeTied: boolean | undefined;
    if (championTeamId === teamId) {
      status = "champion";
      place = 1;
      placeTied = false;
    } else if (current || heat) {
      status = "playing";
    } else if (
      pool &&
      !pool.complete &&
      (outlook?.remainingMatchIds.length ?? 0) > 0
    ) {
      status = "pool-play";
    } else if (pool && !pool.complete) {
      status = "waiting";
    } else if (lastHeat) {
      const ranking = lastHeat.heat!.ranking ?? [];
      const index = ranking.indexOf(teamId);
      const isLast = !heats.some((match) => match.round > lastHeat!.round);
      if (isLast && index === 0) {
        status = "champion";
        place = 1;
        placeTied = false;
        championTeamId = teamId;
      } else if (isLast || index >= lastHeat.heat!.advanceCount) {
        status = "eliminated";
        if (index >= 0) {
          place = index + 1;
          placeTied = false;
        }
      } else {
        status = "waiting";
      }
    } else if (
      lastDecided &&
      lastDecided.bracket !== "pool" &&
      byId.get(lastDecided.id)
    ) {
      const match = byId.get(lastDecided.id)!;
      const won = lastDecided.winnerTeamId === teamId;
      const side =
        match.teamAId === teamId ? "a" : match.teamBId === teamId ? "b" : "a";
      let outcome = branch(match, side, won ? "win" : "lose");
      if (won && outcome.kind === "match") {
        // The next match stood as played without this team (a result
        // corrected after play): the team finishes where a loss here ends.
        const target = byId.get(outcome.matchId);
        if (
          target &&
          standsAsPlayed(target) &&
          target.teamAId !== teamId &&
          target.teamBId !== teamId
        ) {
          outcome = branch(match, side, "lose");
        }
      }
      if (outcome.kind === "place") {
        status = won ? "finished" : "eliminated";
        place = outcome.place;
        placeTied = outcome.tied;
      } else if (outcome.kind === "champion") {
        status = "champion";
        place = 1;
        placeTied = false;
      } else {
        status = "waiting";
      }
    } else if (pool?.complete && outlook) {
      const target = poolRankTo.get(`${pool.key}:${outlook.rank}`);
      if (advanceCount > 0 && outlook.rank <= advanceCount) {
        status = "waiting";
        if (!target && !matches.some((match) => match.bracket !== "pool")) {
          status = "finished";
        }
      } else if (advanceCount > 0) {
        status = "eliminated";
      } else {
        status = "finished";
        place = outlook.rank;
        placeTied = false;
      }
    } else {
      status = "waiting";
    }

    const byRank =
      pool && outlook
        ? Array.from(
            { length: outlook.worstRank - outlook.bestRank + 1 },
            (_, index) => {
              const rank = outlook.bestRank + index;
              const target = poolRankTo.get(`${pool.key}:${rank}`);
              let outcome: PathOutcome;
              if (advanceCount === 0) {
                outcome = { kind: "place", place: rank, tied: false };
              } else if (rank > advanceCount) {
                outcome = { kind: "pool-out", pool: pool.key, rank };
              } else if (!target) {
                outcome = { kind: "advances" };
              } else if (isReal(target)) {
                outcome = { kind: "match", matchId: target.id, byes: 0 };
              } else {
                const onward = followWinner(target);
                outcome = onward
                  ? {
                      kind: "match",
                      matchId: onward.match.id,
                      byes: onward.byes + 1,
                    }
                  : { kind: "advances" };
              }
              return { rank, outcome };
            },
          )
        : [];
    paths[teamId] = {
      teamId,
      status,
      ...(place !== undefined ? { place } : {}),
      ...(placeTied !== undefined ? { placeTied } : {}),
      playedMatchIds: played,
      upcomingMatchIds: upcoming,
      ...(next ? { next } : {}),
      ...(heat ? { heat } : {}),
      ...(pool && outlook
        ? {
            pool: {
              key: pool.key,
              rank: outlook.rank,
              bestRank: outlook.bestRank,
              worstRank: outlook.worstRank,
              standing: outlook.standing,
              complete: pool.complete,
              remainingMatchIds: outlook.remainingMatchIds,
              byRank,
            },
          }
        : {}),
    };
  }
  // Branches for every bracket match that can hold two teams, by side A.
  for (const match of matches) {
    if (match.heat || match.bracket === "pool" || !isReal(match)) continue;
    branches[match.id] = {
      matchId: match.id,
      ifWin: branch(match, "a", "win"),
      ifLose: branch(match, "a", "lose"),
    };
  }
  return {
    pools,
    matches: resolved,
    assignments,
    conflicts,
    paths,
    branches,
    ...(championTeamId ? { championTeamId } : {}),
  };
}

/** Applies a resolution's assignments, as the database write would. */
export function applyAssignments(
  matches: readonly CompetitionMatch[],
  assignments: readonly TeamAssignment[],
): readonly CompetitionMatch[] {
  const byMatch = new Map(assignments.map((entry) => [entry.matchId, entry]));
  return matches.map((match) => {
    const entry = byMatch.get(match.id);
    if (!entry) return match;
    return {
      ...match,
      teamAId: entry.teamAId ?? undefined,
      teamBId: entry.teamBId ?? undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// Courts: the on-deck queue and the "next free court" proposal.
// ---------------------------------------------------------------------------

export interface DeskMatch {
  readonly id: string;
  /** Teams (or, in a heat, every team in it). Empty when not known yet. */
  readonly teamIds: readonly string[];
  /** `ready`: teams known, not started. `on-court`: called, warming up or live. */
  readonly state: "waiting" | "ready" | "on-court" | "decided" | "cancelled";
  readonly courtId?: string;
  readonly scheduledAt?: string;
  /** Position in the day's plan when two matches share a time. */
  readonly order: number;
  /** A director's hold: the match keeps its place but is not offered a court. */
  readonly heldUntil?: string;
}

export interface QueueEntry {
  readonly matchId: string;
  readonly position: number;
  /** Both teams are known and neither is on a court or ahead in the queue. */
  readonly free: boolean;
  readonly waitingOn?: {
    readonly reason: "team-on-court" | "team-ahead-in-queue" | "held";
    readonly matchId?: string;
  };
}

function deskOrder(left: DeskMatch, right: DeskMatch): number {
  const time = (match: DeskMatch) =>
    match.scheduledAt ? Date.parse(match.scheduledAt) : Number.MAX_SAFE_INTEGER;
  return (
    time(left) - time(right) ||
    left.order - right.order ||
    left.id.localeCompare(right.id)
  );
}

/**
 * Matches waiting for a court, in plan order. A match is `free` when its
 * teams are known and none of them is on a court or in an earlier free match.
 */
export function deriveOnDeckQueue(input: {
  readonly matches: readonly DeskMatch[];
  readonly now?: string;
}): readonly QueueEntry[] {
  const busy = new Map<string, string>();
  for (const match of input.matches) {
    if (match.state !== "on-court") continue;
    for (const teamId of match.teamIds) busy.set(teamId, match.id);
  }
  const ahead = new Map<string, string>();
  const now = input.now ? Date.parse(input.now) : undefined;
  return input.matches
    .filter((match) => match.state === "ready")
    .sort(deskOrder)
    .map((match, index): QueueEntry => {
      const held =
        match.heldUntil !== undefined &&
        (now === undefined || Date.parse(match.heldUntil) > now);
      const onCourt = match.teamIds.find((teamId) => busy.has(teamId));
      const queued = match.teamIds.find((teamId) => ahead.has(teamId));
      const waitingOn: QueueEntry["waitingOn"] = held
        ? { reason: "held" }
        : onCourt
          ? { reason: "team-on-court", matchId: busy.get(onCourt)! }
          : queued
            ? { reason: "team-ahead-in-queue", matchId: ahead.get(queued)! }
            : undefined;
      // A held match still keeps its teams out of later matches.
      for (const teamId of match.teamIds) {
        if (!ahead.has(teamId)) ahead.set(teamId, match.id);
      }
      return {
        matchId: match.id,
        position: index + 1,
        free: !waitingOn,
        ...(waitingOn ? { waitingOn } : {}),
      };
    });
}

export interface CourtProposal {
  readonly matchId: string;
  readonly courtId: string;
  /** `planned`: the court the plan already gave this match. */
  readonly reason: "planned" | "next-in-queue";
}

/**
 * For every court with nothing on it, the match to send there next. A match
 * planned for a free court goes to that court; otherwise the first free match
 * in the queue whose own planned court is not free takes it. A proposal only:
 * the caller decides whether anything is applied.
 */
export function proposeCourtAssignments(input: {
  readonly matches: readonly DeskMatch[];
  /** Courts in display order. */
  readonly courtIds: readonly string[];
  readonly now?: string;
}): readonly CourtProposal[] {
  const occupied = new Set(
    input.matches
      .filter((match) => match.state === "on-court" && match.courtId)
      .map((match) => match.courtId as string),
  );
  const freeCourts = input.courtIds.filter((courtId) => !occupied.has(courtId));
  const queue = deriveOnDeckQueue(input).filter((entry) => entry.free);
  const byId = new Map(input.matches.map((match) => [match.id, match]));
  const taken = new Set<string>();
  const proposals: CourtProposal[] = [];
  const remaining: string[] = [];
  for (const courtId of freeCourts) {
    const planned = queue.find(
      (entry) =>
        !taken.has(entry.matchId) &&
        byId.get(entry.matchId)?.courtId === courtId,
    );
    if (planned) {
      taken.add(planned.matchId);
      proposals.push({ matchId: planned.matchId, courtId, reason: "planned" });
    } else {
      remaining.push(courtId);
    }
  }
  const free = new Set(freeCourts);
  for (const courtId of remaining) {
    const next = queue.find((entry) => {
      if (taken.has(entry.matchId)) return false;
      const plannedCourt = byId.get(entry.matchId)?.courtId;
      // A match whose own court is free was offered that court above.
      return !plannedCourt || !free.has(plannedCourt);
    });
    if (!next) continue;
    taken.add(next.matchId);
    proposals.push({ matchId: next.matchId, courtId, reason: "next-in-queue" });
  }
  return proposals;
}

/**
 * How many matches are still to finish on a court before `matchId` plays
 * there (0: it is next or on court). Undefined when it has no court.
 */
export function matchesAheadOnCourt(
  matches: readonly DeskMatch[],
  matchId: string,
): number | undefined {
  const target = matches.find((match) => match.id === matchId);
  if (!target?.courtId) return undefined;
  const sameCourt = matches
    .filter(
      (match) =>
        match.courtId === target.courtId &&
        (match.state === "ready" ||
          match.state === "on-court" ||
          match.state === "waiting"),
    )
    .sort(
      (left, right) =>
        Number(right.state === "on-court") -
          Number(left.state === "on-court") || deskOrder(left, right),
    );
  const index = sameCourt.findIndex((match) => match.id === matchId);
  return index < 0 ? undefined : index;
}
