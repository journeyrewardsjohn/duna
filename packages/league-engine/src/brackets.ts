export interface SeededTeam {
  readonly id: string;
  readonly seed: number;
  readonly name: string;
}

export type BracketSource =
  | { readonly kind: "seed"; readonly seed: number }
  | { readonly kind: "winner"; readonly matchId: string }
  | { readonly kind: "loser"; readonly matchId: string }
  | { readonly kind: "bye" };

/** The team that finishes `rank` (1 = first) in pool `pool`. */
export interface PoolRankSource {
  readonly kind: "pool-rank";
  readonly pool: string;
  readonly rank: number;
}

/** A bracket side once a draw has a bracket after its pools. */
export type CompetitionSource = BracketSource | PoolRankSource;

/** A bracket match whose sides may wait on a pool's finishing order. */
export interface PlayoffMatch extends Omit<BracketMatch, "sideA" | "sideB"> {
  readonly sideA: CompetitionSource;
  readonly sideB: CompetitionSource;
}

export interface BracketMatch {
  readonly id: string;
  readonly bracket: "winners" | "losers" | "final" | "pool" | "consolation";
  readonly round: number;
  readonly position: number;
  readonly sideA: BracketSource;
  readonly sideB: BracketSource;
  readonly ifNecessary?: boolean;
  readonly label?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface Bracket {
  readonly id: string;
  readonly version: number;
  readonly format:
    | "single-elimination"
    | "double-elimination-true-reset"
    | "double-elimination-modified"
    | "double-elimination-crossover"
    | "round-robin"
    | "pool-play"
    | "kob-individual-rotation"
    | "kob-team-progressive";
  readonly teams: readonly SeededTeam[];
  readonly matches: readonly BracketMatch[];
  readonly rounds: number;
}

function validateTeams(teams: readonly SeededTeam[]): readonly SeededTeam[] {
  if (teams.length < 2) throw new Error("At least two teams are required");
  const ids = new Set<string>();
  const seeds = new Set<number>();
  for (const team of teams) {
    if (ids.has(team.id)) throw new Error(`Duplicate team id: ${team.id}`);
    if (seeds.has(team.seed)) throw new Error(`Duplicate seed: ${team.seed}`);
    ids.add(team.id);
    seeds.add(team.seed);
  }
  return [...teams].sort((a, b) => a.seed - b.seed);
}

function nextPowerOfTwo(value: number): number {
  return 2 ** Math.ceil(Math.log2(value));
}

function bracketSeedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const nextSize = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, nextSize - seed]);
  }
  return order;
}

export function generateSingleElimination(input: {
  readonly id: string;
  readonly teams: readonly SeededTeam[];
  readonly version?: number;
  readonly thirdPlace?: boolean;
  readonly consolation?: boolean;
}): Bracket {
  const teams = validateTeams(input.teams);
  const size = nextPowerOfTwo(teams.length);
  const rounds = Math.log2(size);
  const seeded = new Set(teams.map((team) => team.seed));
  const order = bracketSeedOrder(size);
  const firstRound: BracketMatch[] = [];
  for (let index = 0; index < size; index += 2) {
    const seedA = order[index] ?? 0;
    const seedB = order[index + 1] ?? 0;
    firstRound.push({
      id: `${input.id}-w-r1-m${index / 2 + 1}`,
      bracket: "winners",
      round: 1,
      position: index / 2 + 1,
      sideA: seeded.has(seedA)
        ? { kind: "seed", seed: seedA }
        : { kind: "bye" },
      sideB: seeded.has(seedB)
        ? { kind: "seed", seed: seedB }
        : { kind: "bye" },
    });
  }
  const matches: BracketMatch[] = [...firstRound];
  let previous = firstRound;
  for (let round = 2; round <= rounds; round += 1) {
    const current: BracketMatch[] = [];
    for (let index = 0; index < previous.length; index += 2) {
      const left = previous[index];
      const right = previous[index + 1];
      if (!left || !right) throw new Error("Invalid bracket topology");
      current.push({
        id: `${input.id}-w-r${round}-m${index / 2 + 1}`,
        bracket: "winners",
        round,
        position: index / 2 + 1,
        sideA: { kind: "winner", matchId: left.id },
        sideB: { kind: "winner", matchId: right.id },
        label: round === rounds ? "Championship" : undefined,
      });
    }
    matches.push(...current);
    previous = current;
  }
  if (input.thirdPlace && rounds > 1) {
    const semifinals = matches.filter(
      (match) => match.bracket === "winners" && match.round === rounds - 1,
    );
    if (semifinals.length === 2) {
      matches.push({
        id: `${input.id}-third-place`,
        bracket: "consolation",
        round: rounds,
        position: 1,
        sideA: { kind: "loser", matchId: semifinals[0]?.id ?? "" },
        sideB: { kind: "loser", matchId: semifinals[1]?.id ?? "" },
        label: "Third place",
      });
    }
  }
  if (input.consolation) {
    for (const match of firstRound) {
      matches.push({
        id: `${match.id}-consolation`,
        bracket: "consolation",
        round: 1,
        position: match.position,
        sideA: { kind: "loser", matchId: match.id },
        sideB: { kind: "bye" },
        label: "Consolation",
      });
    }
  }
  return {
    id: input.id,
    version: input.version ?? 1,
    format: "single-elimination",
    teams,
    matches,
    rounds,
  };
}

export function generateDoubleElimination(input: {
  readonly id: string;
  readonly teams: readonly SeededTeam[];
  readonly variant: "true-reset" | "modified" | "crossover";
  readonly version?: number;
}): Bracket {
  const winners = generateSingleElimination({
    id: input.id,
    teams: input.teams,
    version: input.version,
  });
  const winnerMatches = winners.matches.filter(
    (match) => match.bracket === "winners",
  );
  const matches: BracketMatch[] = [...winnerMatches];
  let losersRound = 1;
  let previousLosers: BracketMatch[] = [];
  const losersRoundOf = (sources: readonly BracketSource[][]) => {
    const current: BracketMatch[] = sources.map(([sideA, sideB], index) => ({
      id: `${input.id}-l-r${losersRound}-m${index + 1}`,
      bracket: "losers",
      round: losersRound,
      position: index + 1,
      sideA: sideA ?? { kind: "bye" },
      sideB: sideB ?? { kind: "bye" },
    }));
    matches.push(...current);
    previousLosers = current;
    losersRound += 1;
  };
  const survivors = (): BracketSource[] =>
    previousLosers.map((match) => ({ kind: "winner", matchId: match.id }));
  const pairs = (sources: readonly BracketSource[]): BracketSource[][] => {
    const result: BracketSource[][] = [];
    for (let index = 0; index < sources.length; index += 2) {
      result.push(sources.slice(index, index + 2));
    }
    return result;
  };
  // Every winners' round drops its losers to the contenders' side, the
  // winners' final included: a team is out only after two losses. Survivors
  // first play down to the number of teams dropping in, then meet them.
  for (let winnerRound = 1; winnerRound <= winners.rounds; winnerRound += 1) {
    const dropped: BracketSource[] = winnerMatches
      .filter((match) => match.round === winnerRound)
      .map((match) => ({ kind: "loser", matchId: match.id }));
    if (winnerRound === 1) {
      if (dropped.length > 1) losersRoundOf(pairs(dropped));
      else if (dropped.length === 1) losersRoundOf([[dropped[0]!]]);
      continue;
    }
    while (previousLosers.length > dropped.length) {
      losersRoundOf(pairs(survivors()));
    }
    const alive = survivors();
    // Reversed, so a team does not immediately meet the side it lost to.
    const incoming = winnerRound % 2 === 0 ? [...dropped].reverse() : dropped;
    losersRoundOf(
      Array.from(
        { length: Math.max(alive.length, incoming.length) },
        (_, index) =>
          [alive[index], incoming[index]].filter(
            (side): side is BracketSource => Boolean(side),
          ),
      ),
    );
  }
  while (previousLosers.length > 1) losersRoundOf(pairs(survivors()));
  const winnersFinal = winnerMatches.find(
    (match) => match.round === winners.rounds,
  );
  const losersFinal = previousLosers[0];
  if (!winnersFinal || !losersFinal) {
    throw new Error("Unable to construct finals");
  }
  const championship: BracketMatch = {
    id: `${input.id}-championship`,
    bracket: "final",
    round: winners.rounds + 1,
    position: 1,
    sideA: { kind: "winner", matchId: winnersFinal.id },
    sideB: { kind: "winner", matchId: losersFinal.id },
    label:
      input.variant === "crossover" ? "Crossover championship" : "Championship",
  };
  matches.push(championship);
  if (input.variant === "true-reset") {
    matches.push({
      id: `${input.id}-championship-reset`,
      bracket: "final",
      round: winners.rounds + 2,
      position: 1,
      sideA: { kind: "winner", matchId: championship.id },
      sideB: { kind: "loser", matchId: championship.id },
      ifNecessary: true,
      label: "Championship reset",
    });
  }
  return {
    id: input.id,
    version: input.version ?? 1,
    format: `double-elimination-${input.variant}`,
    teams: winners.teams,
    matches,
    rounds: winners.rounds + (input.variant === "true-reset" ? 2 : 1),
  };
}

export function generateRoundRobin(input: {
  readonly id: string;
  readonly teams: readonly SeededTeam[];
  readonly version?: number;
}): Bracket {
  const teams = [...validateTeams(input.teams)];
  if (teams.length % 2 === 1) {
    teams.push({ id: "__bye__", seed: Number.MAX_SAFE_INTEGER, name: "Bye" });
  }
  const rotating = [...teams];
  const matches: BracketMatch[] = [];
  const rounds = rotating.length - 1;
  for (let round = 1; round <= rounds; round += 1) {
    for (let index = 0; index < rotating.length / 2; index += 1) {
      const a = rotating[index];
      const b = rotating[rotating.length - 1 - index];
      if (a && b && a.id !== "__bye__" && b.id !== "__bye__") {
        matches.push({
          id: `${input.id}-rr-r${round}-m${index + 1}`,
          bracket: "pool",
          round,
          position: index + 1,
          sideA: { kind: "seed", seed: a.seed },
          sideB: { kind: "seed", seed: b.seed },
        });
      }
    }
    const fixed = rotating[0];
    const rest = rotating.slice(1);
    const last = rest.pop();
    if (!fixed || !last) throw new Error("Invalid round-robin rotation");
    rotating.splice(0, rotating.length, fixed, last, ...rest);
  }
  return {
    id: input.id,
    version: input.version ?? 1,
    format: "round-robin",
    teams: validateTeams(input.teams),
    matches,
    rounds,
  };
}

export function generatePoolPlay(input: {
  readonly id: string;
  readonly teams: readonly SeededTeam[];
  readonly poolCount: number;
  readonly version?: number;
}): Bracket & { readonly pools: Readonly<Record<string, readonly string[]>> } {
  const teams = validateTeams(input.teams);
  if (
    !Number.isSafeInteger(input.poolCount) ||
    input.poolCount < 1 ||
    input.poolCount > teams.length
  ) {
    throw new Error("poolCount must be a valid positive integer");
  }
  const pools: Record<string, SeededTeam[]> = {};
  for (let index = 0; index < teams.length; index += 1) {
    const cycle = Math.floor(index / input.poolCount);
    const offset = index % input.poolCount;
    const poolIndex = cycle % 2 === 0 ? offset : input.poolCount - 1 - offset;
    const key = String.fromCharCode(65 + poolIndex);
    (pools[key] ??= []).push(teams[index] as SeededTeam);
  }
  const matches: BracketMatch[] = [];
  let rounds = 0;
  for (const [key, poolTeams] of Object.entries(pools)) {
    if (poolTeams.length < 2) continue;
    const poolBracket = generateRoundRobin({
      id: `${input.id}-pool-${key}`,
      teams: poolTeams,
    });
    matches.push(...poolBracket.matches);
    rounds = Math.max(rounds, poolBracket.rounds);
  }
  return {
    id: input.id,
    version: input.version ?? 1,
    format: "pool-play",
    teams,
    matches,
    rounds,
    pools: Object.fromEntries(
      Object.entries(pools).map(([key, value]) => [
        key,
        value.map((team) => team.id),
      ]),
    ),
  };
}

export type PlayoffFormat =
  | "single-elimination"
  | "double-elimination-true-reset"
  | "double-elimination-modified"
  | "double-elimination-crossover";

/**
 * The bracket the top `advancePerPool` teams of every pool play after pool
 * play. Each first-round side is a `pool-rank` source, resolved once that
 * pool is complete. Pool winners take the top seeds in pool order; the next
 * rank is placed so a pool winner opens against another pool's qualifier and
 * two teams from one pool sit in opposite halves (pools are paired A/B, C/D;
 * with an odd number of pools the next pool along is used).
 */
export function generatePoolPlayoff(input: {
  readonly id: string;
  readonly poolKeys: readonly string[];
  readonly advancePerPool: number;
  readonly format: PlayoffFormat;
  readonly thirdPlace?: boolean;
}): {
  readonly matches: readonly PlayoffMatch[];
  readonly rounds: number;
  readonly qualifiers: readonly {
    readonly seed: number;
    readonly pool: string;
    readonly rank: number;
  }[];
} {
  const pools = [...input.poolKeys];
  const perPool = Math.max(0, Math.trunc(input.advancePerPool));
  const count = pools.length * perPool;
  if (count < 2) return { matches: [], rounds: 0, qualifiers: [] };
  const partner = (index: number) =>
    pools.length === 1
      ? 0
      : pools.length % 2 === 0
        ? index ^ 1
        : (index + 1) % pools.length;
  const qualifiers: { seed: number; pool: string; rank: number }[] = [];
  for (let rank = 1; rank <= perPool; rank += 1) {
    for (let index = 0; index < pools.length; index += 1) {
      const straight = rank % 2 === 1;
      qualifiers.push({
        seed: straight
          ? (rank - 1) * pools.length + index + 1
          : rank * pools.length - index,
        pool: pools[straight ? index : partner(index)] as string,
        rank,
      });
    }
  }
  qualifiers.sort((left, right) => left.seed - right.seed);
  const virtual: SeededTeam[] = qualifiers.map((qualifier) => ({
    id: `${input.id}-q${qualifier.seed}`,
    seed: qualifier.seed,
    name: `${qualifier.pool}${qualifier.rank}`,
  }));
  const playoffId = `${input.id}-playoff`;
  const generated =
    input.format === "single-elimination" || count < 3
      ? generateSingleElimination({
          id: playoffId,
          teams: virtual,
          thirdPlace: input.thirdPlace,
        })
      : generateDoubleElimination({
          id: playoffId,
          teams: virtual,
          variant:
            input.format === "double-elimination-true-reset"
              ? "true-reset"
              : input.format === "double-elimination-modified"
                ? "modified"
                : "crossover",
        });
  const bySeed = new Map(qualifiers.map((q) => [q.seed, q]));
  const source = (side: BracketSource): CompetitionSource => {
    if (side.kind !== "seed") return side;
    const qualifier = bySeed.get(side.seed);
    return qualifier
      ? { kind: "pool-rank", pool: qualifier.pool, rank: qualifier.rank }
      : { kind: "bye" };
  };
  return {
    matches: generated.matches.map((match) => ({
      ...match,
      sideA: source(match.sideA),
      sideB: source(match.sideB),
    })),
    rounds: generated.rounds,
    qualifiers,
  };
}
