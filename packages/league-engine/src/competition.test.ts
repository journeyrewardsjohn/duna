import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import {
  applyAssignments,
  defaultPoolTiebreakers,
  deriveOnDeckQueue,
  generateDoubleElimination,
  generatePoolPlay,
  generatePoolPlayoff,
  generateRoundRobin,
  generateSingleElimination,
  matchWinAwards,
  matchesAheadOnCourt,
  proposeCourtAssignments,
  resolveCompetition,
  type Bracket,
  type CompetitionInput,
  type CompetitionMatch,
  type DeskMatch,
  type PathOutcome,
  type PlayoffFormat,
  type PlayoffMatch,
  type ResolvedCompetition,
  type SeededTeam,
} from "./index";

// The property tests play whole tournaments many times over: roomy limits
// for a busy CI runner.
vi.setConfig({ testTimeout: 120_000 });

function teams(count: number): SeededTeam[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `t${String(index + 1).padStart(2, "0")}`,
    seed: index + 1,
    name: `Team ${index + 1}`,
  }));
}

const rule = (advancePerPool: number) => ({
  advancePerPool,
  awards: matchWinAwards,
  tiebreakers: defaultPoolTiebreakers,
  coinFlipSeed: "seed",
});

/** A draw as the database first holds it: seeded sides written, the rest empty. */
function fromDraw(
  field: readonly SeededTeam[],
  drawMatches: readonly PlayoffMatch[],
  options: {
    pools?: Readonly<Record<string, readonly string[]>>;
    advancePerPool?: number;
    singleTable?: boolean;
  } = {},
): CompetitionInput {
  const bySeed = new Map(field.map((team) => [team.seed, team.id]));
  return {
    teams: field,
    pools: options.pools,
    singleTable: options.singleTable,
    rule: rule(options.advancePerPool ?? 0),
    matches: drawMatches.map((match): CompetitionMatch => ({
      id: match.id,
      bracket: match.bracket,
      round: match.round,
      position: match.position,
      sideA: match.sideA,
      sideB: match.sideB,
      ifNecessary: match.ifNecessary,
      label: match.label,
      teamAId:
        match.sideA.kind === "seed" ? bySeed.get(match.sideA.seed) : undefined,
      teamBId:
        match.sideB.kind === "seed" ? bySeed.get(match.sideB.seed) : undefined,
      state: "scheduled",
    })),
  };
}

function poolDraw(
  count: number,
  poolCount: number,
  advancePerPool: number,
  format: PlayoffFormat,
): CompetitionInput {
  const field = teams(count);
  const pool = generatePoolPlay({ id: "d", teams: field, poolCount });
  const playoff = generatePoolPlayoff({
    id: "d",
    poolKeys: Object.keys(pool.pools),
    advancePerPool,
    format,
  });
  return fromDraw(field, [...pool.matches, ...playoff.matches], {
    pools: pool.pools,
    advancePerPool,
  });
}

/** A seeded pseudo-random stream, so every failure replays. */
function stream(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 1_000_000) / 1_000_000;
  };
}

function settle(input: CompetitionInput): {
  input: CompetitionInput;
  resolved: ResolvedCompetition;
} {
  const first = resolveCompetition(input);
  expect(first.conflicts).toEqual([]);
  const next = {
    ...input,
    matches: applyAssignments(input.matches, first.assignments),
  };
  const second = resolveCompetition(next);
  // Idempotent: a second run has nothing left to write.
  expect(second.assignments).toEqual([]);
  expect(second.conflicts).toEqual([]);
  expect(resolveCompetition(next)).toEqual(second);
  return { input: next, resolved: second };
}

function assertNobodyTwice(resolved: ResolvedCompetition) {
  const seen = new Map<string, string>();
  for (const match of resolved.matches) {
    if (match.bracket === "pool") continue;
    if (match.status !== "ready" && match.status !== "live") continue;
    for (const slot of [match.slotA, match.slotB]) {
      if (slot.kind !== "team") continue;
      expect(
        seen.get(slot.teamId),
        `${slot.teamId} is in ${seen.get(slot.teamId)} and ${match.id}`,
      ).toBeUndefined();
      seen.set(slot.teamId, match.id);
    }
  }
}

function assertPathsEnd(resolved: ResolvedCompetition, next: () => number) {
  const limit = resolved.matches.length + 2;
  for (const path of Object.values(resolved.paths)) {
    let outcome: PathOutcome | undefined = path.next
      ? next() < 0.5
        ? path.next.ifWin
        : path.next.ifLose
      : undefined;
    let steps = 0;
    while (outcome?.kind === "match") {
      steps += 1;
      expect(steps, `path of ${path.teamId} does not end`).toBeLessThan(limit);
      const branch: (typeof resolved.branches)[string] | undefined =
        resolved.branches[outcome.matchId];
      expect(branch, `no branches for ${outcome.matchId}`).toBeDefined();
      outcome = next() < 0.5 ? branch!.ifWin : branch!.ifLose;
    }
    if (path.next) {
      expect(["champion", "place", "advances"]).toContain(outcome?.kind);
    }
  }
}

/** Plays the whole draw at random, checking every claim as it goes. */
function playOut(start: CompetitionInput, seed: number) {
  const next = stream(seed);
  let { input, resolved } = settle(start);
  const certain = new Map<string, "advances" | "out">();
  for (let guard = 0; guard < 2_000; guard += 1) {
    assertNobodyTwice(resolved);
    assertPathsEnd(resolved, next);
    for (const pool of resolved.pools) {
      for (const [teamId, outlook] of Object.entries(pool.outlook)) {
        if (outlook.standing === "open") continue;
        const before = certain.get(teamId);
        // Once certain, it never changes.
        if (before) expect(outlook.standing).toBe(before);
        certain.set(teamId, outlook.standing);
        if (pool.complete && pool.advanceCount > 0) {
          expect(outlook.standing).toBe(
            outlook.rank <= pool.advanceCount ? "advances" : "out",
          );
        }
      }
    }
    const ready = resolved.matches.filter((match) => match.status === "ready");
    if (ready.length === 0) break;
    const pick = ready[Math.floor(next() * ready.length)]!;
    const a = (pick.slotA as { teamId: string }).teamId;
    const b = (pick.slotB as { teamId: string }).teamId;
    const aWins = next() < 0.5;
    const winner = aWins ? a : b;
    const loser = aWins ? b : a;
    const predictions = [winner, loser].map((teamId) => {
      const path = resolved.paths[teamId]!;
      return path.next?.matchId === pick.id ? path.next : undefined;
    });
    const three = next() < 0.3;
    const sets = three
      ? [
          { a: aWins ? 21 : 15, b: aWins ? 15 : 21 },
          { a: aWins ? 18 : 21, b: aWins ? 21 : 18 },
          { a: aWins ? 15 : 9, b: aWins ? 9 : 15 },
        ]
      : [
          { a: aWins ? 21 : 12, b: aWins ? 12 : 21 },
          { a: aWins ? 21 : 19, b: aWins ? 19 : 21 },
        ];
    ({ input, resolved } = settle({
      ...input,
      matches: input.matches.map((match) =>
        match.id === pick.id
          ? {
              ...match,
              state: "decided" as const,
              result: { winnerTeamId: winner, sets },
            }
          : match,
      ),
    }));
    // What the path said would happen is what happened.
    for (const [index, teamId] of [winner, loser].entries()) {
      const predicted = predictions[index];
      if (!predicted) continue;
      const said = index === 0 ? predicted.ifWin : predicted.ifLose;
      const now = resolved.paths[teamId]!;
      if (said.kind === "match") {
        expect(now.next?.matchId, `${teamId} after ${pick.id}`).toBe(
          said.matchId,
        );
      } else if (said.kind === "champion") {
        expect(now.status).toBe("champion");
      } else if (said.kind === "place") {
        expect(now.place).toBe(said.place);
        expect(["eliminated", "finished"]).toContain(now.status);
      }
    }
  }
  return { input, resolved };
}

function assertFinished(resolved: ResolvedCompetition, bracket: boolean) {
  const paths = Object.values(resolved.paths);
  for (const path of paths) {
    expect(
      ["champion", "eliminated", "finished"],
      `${path.teamId} is ${path.status}`,
    ).toContain(path.status);
    expect(path.next).toBeUndefined();
  }
  if (!bracket) return;
  expect(paths.filter((path) => path.status === "champion")).toHaveLength(1);
  expect(resolved.championTeamId).toBeDefined();
  expect(paths.filter((path) => path.place === 1)).toHaveLength(1);
  expect(paths.filter((path) => path.place === 2)).toHaveLength(1);
}

describe("single elimination", () => {
  it("resolves winners into the next round and says where each result leads", () => {
    const bracket = generateSingleElimination({ id: "se", teams: teams(8) });
    let { input, resolved } = settle(fromDraw(bracket.teams, bracket.matches));
    expect(resolved.paths.t01?.next).toEqual({
      matchId: "se-w-r1-m1",
      ifWin: { kind: "match", matchId: "se-w-r2-m1", byes: 0 },
      ifLose: { kind: "place", place: 5, tied: true },
    });
    ({ input, resolved } = settle({
      ...input,
      matches: input.matches.map((match) =>
        match.id === "se-w-r1-m1"
          ? {
              ...match,
              state: "decided",
              result: {
                winnerTeamId: "t08",
                sets: [
                  { a: 19, b: 21 },
                  { a: 17, b: 21 },
                ],
              },
            }
          : match,
      ),
    }));
    expect(
      resolved.matches.find((match) => match.id === "se-w-r2-m1")?.slotA,
    ).toEqual({ kind: "team", teamId: "t08" });
    expect(resolved.paths.t01).toMatchObject({
      status: "eliminated",
      place: 5,
      placeTied: true,
    });
    expect(resolved.paths.t08?.next).toMatchObject({
      matchId: "se-w-r2-m1",
      ifLose: { kind: "place", place: 3, tied: true },
    });
    expect(input.matches.find((m) => m.id === "se-w-r2-m1")?.teamAId).toBe(
      "t08",
    );
  });

  it("gives a top seed its bye and the third-place match its two places", () => {
    const bracket = generateSingleElimination({
      id: "se",
      teams: teams(6),
      thirdPlace: true,
    });
    const { resolved } = settle(fromDraw(bracket.teams, bracket.matches));
    // Seed 1 has no first-round opponent: it is already in the semi-final.
    expect(resolved.paths.t01?.next).toMatchObject({
      matchId: "se-w-r2-m1",
      ifWin: { kind: "match", matchId: "se-w-r3-m1" },
      ifLose: { kind: "match", matchId: "se-third-place" },
    });
    expect(resolved.branches["se-third-place"]).toEqual({
      matchId: "se-third-place",
      ifWin: { kind: "place", place: 3, tied: false },
      ifLose: { kind: "place", place: 4, tied: false },
    });
    expect(resolved.paths.t03?.next?.ifLose).toEqual({
      kind: "place",
      place: 5,
      tied: true,
    });
  });

  it("holds every claim through any results (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 24 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 1_000_000 }),
        (count, thirdPlace, seed) => {
          const bracket = generateSingleElimination({
            id: "se",
            teams: teams(count),
            thirdPlace,
          });
          const { resolved } = playOut(
            fromDraw(bracket.teams, bracket.matches),
            seed,
          );
          assertFinished(resolved, true);
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("double elimination", () => {
  it("sends a loser to the contenders' side and plays the reset only when needed", () => {
    const bracket = generateDoubleElimination({
      id: "de",
      teams: teams(4),
      variant: "true-reset",
    });
    let { input, resolved } = settle(fromDraw(bracket.teams, bracket.matches));
    expect(resolved.paths.t01?.next).toEqual({
      matchId: "de-w-r1-m1",
      ifWin: { kind: "match", matchId: "de-w-r2-m1", byes: 0 },
      ifLose: { kind: "match", matchId: "de-l-r1-m1", byes: 0 },
    });
    const decide = (matchId: string, winnerTeamId: string) => {
      ({ input, resolved } = settle({
        ...input,
        matches: input.matches.map((match) =>
          match.id === matchId
            ? {
                ...match,
                state: "decided",
                result: {
                  winnerTeamId,
                  sets: [
                    { a: 21, b: 10 },
                    { a: 21, b: 10 },
                  ],
                },
              }
            : match,
        ),
      }));
    };
    decide("de-w-r1-m1", "t01");
    decide("de-w-r1-m2", "t02");
    decide("de-w-r2-m1", "t01");
    decide("de-l-r1-m1", "t03");
    decide("de-l-r2-m1", "t02");
    // The unbeaten team needs one win; the other needs two.
    expect(resolved.paths.t01?.next).toEqual({
      matchId: "de-championship",
      ifWin: { kind: "champion" },
      ifLose: { kind: "match", matchId: "de-championship-reset", byes: 0 },
    });
    expect(resolved.paths.t02?.next).toEqual({
      matchId: "de-championship",
      ifWin: { kind: "match", matchId: "de-championship-reset", byes: 0 },
      ifLose: { kind: "place", place: 2, tied: false },
    });
    expect(resolved.paths.t03).toMatchObject({
      status: "eliminated",
      place: 3,
    });
    expect(resolved.paths.t04).toMatchObject({
      status: "eliminated",
      place: 4,
    });
    decide("de-championship", "t01");
    expect(
      resolved.matches.find((m) => m.id === "de-championship-reset")?.status,
    ).toBe("not-needed");
    expect(resolved.championTeamId).toBe("t01");
    expect(resolved.paths.t02).toMatchObject({
      status: "eliminated",
      place: 2,
    });
  });

  it("holds every claim through any results, all three variants (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 16 }),
        fc.constantFrom("true-reset", "modified", "crossover" as const),
        fc.integer({ min: 1, max: 1_000_000 }),
        (count, variant, seed) => {
          const bracket: Bracket = generateDoubleElimination({
            id: "de",
            teams: teams(count),
            variant: variant as "true-reset" | "modified" | "crossover",
          });
          const { input, resolved } = playOut(
            fromDraw(bracket.teams, bracket.matches),
            seed,
          );
          assertFinished(resolved, true);
          // Nobody is out before a second loss, the winners' finalist included.
          const losses = new Map<string, number>();
          for (const match of input.matches) {
            if (match.state !== "decided" || !match.result) continue;
            const loser =
              match.result.winnerTeamId === match.teamAId
                ? match.teamBId!
                : match.teamAId!;
            losses.set(loser, (losses.get(loser) ?? 0) + 1);
          }
          for (const path of Object.values(resolved.paths)) {
            const lost = losses.get(path.teamId) ?? 0;
            if (path.status === "champion") expect(lost).toBeLessThanOrEqual(1);
            else if (variant === "true-reset") expect(lost).toBe(2);
            // Without a reset the unbeaten finalist can finish second on one loss.
            else expect(lost).toBe(path.place === 2 ? Math.min(lost, 2) : 2);
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("pool play into a bracket", () => {
  it("keeps pool-mates apart and pairs a pool winner with another pool's runner-up", () => {
    const playoff = generatePoolPlayoff({
      id: "d",
      poolKeys: ["A", "B", "C", "D"],
      advancePerPool: 2,
      format: "single-elimination",
    });
    const first = playoff.matches
      .filter((match) => match.round === 1)
      .map((match) => [match.sideA, match.sideB]);
    expect(first).toEqual([
      [
        { kind: "pool-rank", pool: "A", rank: 1 },
        { kind: "pool-rank", pool: "B", rank: 2 },
      ],
      [
        { kind: "pool-rank", pool: "D", rank: 1 },
        { kind: "pool-rank", pool: "C", rank: 2 },
      ],
      [
        { kind: "pool-rank", pool: "B", rank: 1 },
        { kind: "pool-rank", pool: "A", rank: 2 },
      ],
      [
        { kind: "pool-rank", pool: "C", rank: 1 },
        { kind: "pool-rank", pool: "D", rank: 2 },
      ],
    ]);
  });

  it("says what is certain in a pool and what depends on other results", () => {
    const start = poolDraw(8, 2, 2, "single-elimination");
    let { input, resolved } = settle(start);
    const poolA = resolved.pools.find((pool) => pool.key === "A")!;
    expect(poolA.teamIds).toEqual(["t01", "t04", "t05", "t08"]);
    expect(resolved.paths.t01?.pool).toMatchObject({
      standing: "open",
      bestRank: 1,
      worstRank: 4,
    });
    expect(
      resolved.paths.t01?.pool?.byRank.map((entry) => entry.outcome),
    ).toEqual([
      { kind: "match", matchId: "d-playoff-w-r1-m1", byes: 0 },
      { kind: "match", matchId: "d-playoff-w-r1-m2", byes: 0 },
      { kind: "pool-out", pool: "A", rank: 3 },
      { kind: "pool-out", pool: "A", rank: 4 },
    ]);
    const win = (teamId: string, otherId: string) => {
      const match = input.matches.find(
        (candidate) =>
          candidate.bracket === "pool" &&
          candidate.state !== "decided" &&
          [candidate.teamAId, candidate.teamBId].includes(teamId) &&
          [candidate.teamAId, candidate.teamBId].includes(otherId),
      )!;
      const aWins = match.teamAId === teamId;
      ({ input, resolved } = settle({
        ...input,
        matches: input.matches.map((candidate) =>
          candidate.id === match.id
            ? {
                ...candidate,
                state: "decided",
                result: {
                  winnerTeamId: teamId,
                  sets: [
                    { a: aWins ? 21 : 14, b: aWins ? 14 : 21 },
                    { a: aWins ? 21 : 16, b: aWins ? 16 : 21 },
                  ],
                },
              }
            : candidate,
        ),
      }));
    };
    win("t01", "t04");
    win("t01", "t05");
    win("t01", "t08");
    // Three wins of three: first place is certain before the pool finishes.
    expect(resolved.paths.t01?.pool).toMatchObject({
      standing: "advances",
      complete: false,
    });
    // The bracket still waits: the place is known only when the pool is done.
    expect(
      resolved.matches.find((m) => m.id === "d-playoff-w-r1-m1")?.slotA,
    ).toEqual({
      kind: "pending",
      source: { kind: "pool-rank", pool: "A", rank: 1 },
    });
    win("t04", "t05");
    win("t04", "t08");
    win("t05", "t08");
    expect(resolved.pools.find((pool) => pool.key === "A")).toMatchObject({
      complete: true,
      played: 6,
      total: 6,
    });
    expect(
      resolved.matches.find((m) => m.id === "d-playoff-w-r1-m1")?.slotA,
    ).toEqual({ kind: "team", teamId: "t01" });
    expect(
      resolved.matches.find((m) => m.id === "d-playoff-w-r1-m2")?.slotB,
    ).toEqual({ kind: "team", teamId: "t04" });
    expect(resolved.paths.t08).toMatchObject({ status: "eliminated" });
    expect(resolved.paths.t08?.pool).toMatchObject({
      rank: 4,
      standing: "out",
    });
  });

  it("holds every claim through any results (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 3, max: 5 }),
        fc.integer({ min: 1, max: 3 }),
        fc.constantFrom<PlayoffFormat>(
          "single-elimination",
          "double-elimination-true-reset",
          "double-elimination-crossover",
        ),
        fc.integer({ min: 1, max: 1_000_000 }),
        (poolCount, perPool, advance, format, seed) => {
          fc.pre(poolCount * advance >= 2);
          const start = poolDraw(
            poolCount * perPool,
            poolCount,
            advance,
            format,
          );
          const { resolved } = playOut(start, seed);
          assertFinished(resolved, true);
          for (const pool of resolved.pools) {
            expect(pool.complete).toBe(true);
            for (const row of pool.standings) {
              const path = resolved.paths[row.teamId]!;
              if (row.rank > advance) {
                expect(path.status).toBe("eliminated");
                expect(
                  path.playedMatchIds.every((id) => id.includes("-pool-")),
                ).toBe(true);
              }
            }
          }
        },
      ),
      { numRuns: 30 },
    );
  });
});

describe("round robin", () => {
  it("ranks one table with computeStandings and ends with a place for everyone", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 9 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (count, seed) => {
          const bracket = generateRoundRobin({ id: "rr", teams: teams(count) });
          const { resolved } = playOut(
            fromDraw(bracket.teams, bracket.matches, { singleTable: true }),
            seed,
          );
          assertFinished(resolved, false);
          expect(
            Object.values(resolved.paths)
              .map((path) => path.place)
              .sort((a, b) => a! - b!),
          ).toEqual(Array.from({ length: count }, (_, index) => index + 1));
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("King and Queen of the Beach heats", () => {
  const heat = (
    round: number,
    participantTeamIds: string[],
    advanceCount: number,
    ranking?: string[],
  ): CompetitionMatch => ({
    id: `kob-heat-${round}`,
    bracket: round === 3 ? "final" : "pool",
    round,
    position: 1,
    sideA: { kind: "bye" },
    sideB: { kind: "bye" },
    state: ranking ? "decided" : "scheduled",
    heat: { participantTeamIds, advanceCount, ...(ranking ? { ranking } : {}) },
  });

  it("says how many go through each heat and ends with one champion", () => {
    const field = teams(6);
    const ids = field.map((team) => team.id);
    const first = resolveCompetition({
      teams: field,
      rule: rule(0),
      matches: [heat(1, ids, 4), heat(2, [], 2), heat(3, [], 1)],
    });
    expect(first.paths.t01?.heat).toEqual({
      matchId: "kob-heat-1",
      advanceCount: 4,
      field: 6,
      ifAdvance: { kind: "match", matchId: "kob-heat-2", byes: 0 },
      ifNot: { kind: "place-range", from: 5, to: 6 },
    });
    const last = resolveCompetition({
      teams: field,
      rule: rule(0),
      matches: [
        heat(1, ids, 4, ids),
        heat(2, ids.slice(0, 4), 2, ["t02", "t01", "t03", "t04"]),
        heat(3, ["t02", "t01"], 1, ["t01", "t02"]),
      ],
    });
    expect(last.assignments).toEqual([]);
    expect(last.paths.t01).toMatchObject({ status: "champion", place: 1 });
    expect(last.paths.t02).toMatchObject({ status: "eliminated", place: 2 });
    expect(last.paths.t03).toMatchObject({ status: "eliminated", place: 3 });
    expect(last.paths.t06).toMatchObject({ status: "eliminated", place: 6 });
    for (const path of Object.values(last.paths)) {
      expect(path.heat).toBeUndefined();
    }
  });
});

describe("a corrected result", () => {
  it("re-resolves the matches after it, and reports one that already started", () => {
    const bracket = generateSingleElimination({ id: "se", teams: teams(4) });
    const result = (winnerTeamId: string) => ({
      winnerTeamId,
      sets: [
        { a: 21, b: 18 },
        { a: 21, b: 18 },
      ],
    });
    let { input } = settle(fromDraw(bracket.teams, bracket.matches));
    const decide = (matchId: string, winnerTeamId: string) => ({
      ...input,
      matches: input.matches.map((match) =>
        match.id === matchId
          ? {
              ...match,
              state: "decided" as const,
              result: result(winnerTeamId),
            }
          : match,
      ),
    });
    ({ input } = settle(decide("se-w-r1-m1", "t01")));
    expect(input.matches.find((m) => m.id === "se-w-r2-m1")?.teamAId).toBe(
      "t01",
    );
    // The director corrects the winner: the final's side changes.
    const corrected = resolveCompetition(decide("se-w-r1-m1", "t04"));
    expect(corrected.conflicts).toEqual([]);
    expect(corrected.assignments).toEqual([
      { matchId: "se-w-r2-m1", teamAId: "t04", teamBId: null },
    ]);
    // Once the final is under way, the same correction is reported, not written.
    ({ input } = settle(decide("se-w-r1-m2", "t02")));
    const started = {
      ...input,
      matches: input.matches.map((match) =>
        match.id === "se-w-r2-m1"
          ? { ...match, state: "live" as const }
          : match,
      ),
    };
    input = started;
    const refused = resolveCompetition(decide("se-w-r1-m1", "t04"));
    expect(refused.assignments).toEqual([]);
    expect(refused.conflicts).toEqual([
      {
        matchId: "se-w-r2-m1",
        reason: "started",
        expectedTeamAId: "t04",
        expectedTeamBId: "t02",
      },
    ]);
  });
});

describe("a result corrected after play", () => {
  const result = (winnerTeamId: string) => ({
    winnerTeamId,
    sets: [
      { a: 21, b: 18 },
      { a: 21, b: 18 },
    ],
  });
  /** Eight teams: quarter-final 1 decided for t01, semi-final 1 played by it. */
  function played() {
    const bracket = generateSingleElimination({ id: "se", teams: teams(8) });
    let { input } = settle(fromDraw(bracket.teams, bracket.matches));
    const decide = (
      from: CompetitionInput,
      matchId: string,
      winnerTeamId: string,
    ): CompetitionInput => ({
      ...from,
      matches: from.matches.map((match) =>
        match.id === matchId
          ? {
              ...match,
              state: "decided" as const,
              result: result(winnerTeamId),
            }
          : match,
      ),
    });
    for (const [matchId, winner] of [
      ["se-w-r1-m1", "t01"],
      ["se-w-r1-m2", "t04"],
      ["se-w-r1-m3", "t02"],
      ["se-w-r1-m4", "t03"],
    ] as const) {
      ({ input } = settle(decide(input, matchId, winner)));
    }
    ({ input } = settle(decide(input, "se-w-r2-m1", "t01")));
    return { input, decide };
  }

  it("lets a played match stand: its teams are a fact and the bracket goes on from it", () => {
    const { input, decide } = played();
    // Quarter-final 1 is corrected to t08. The semi-final was played by t01.
    const corrected = decide(input, "se-w-r1-m1", "t08");
    expect(resolveCompetition(corrected).conflicts).toEqual([
      {
        matchId: "se-w-r2-m1",
        reason: "decided",
        expectedTeamAId: "t08",
        expectedTeamBId: "t04",
      },
    ]);
    const stands: CompetitionInput = {
      ...corrected,
      matches: corrected.matches.map((match) =>
        match.id === "se-w-r2-m1" ? { ...match, standsAsPlayed: true } : match,
      ),
    };
    const resolved = resolveCompetition(stands);
    expect(resolved.conflicts).toEqual([]);
    expect(resolved.assignments).toEqual([]);
    const semi = resolved.matches.find((m) => m.id === "se-w-r2-m1")!;
    expect(semi.slotA).toEqual({ kind: "team", teamId: "t01" });
    expect(semi.winnerTeamId).toBe("t01");
    // The final still waits for t01, who played and won the semi-final.
    const final = resolved.matches.find((m) => m.id === "se-w-r3-m1")!;
    expect(final.slotA).toEqual({ kind: "team", teamId: "t01" });
    // t08 won the corrected match but did not play on: it finishes where
    // a quarter-final loss ends, not waiting for a match that is over.
    expect(resolved.paths.t08).toMatchObject({
      status: "finished",
      place: 5,
      placeTied: true,
    });
    expect(resolved.paths.t01?.status).toBe("playing");
    // Resolving again changes nothing.
    expect(resolveCompetition(stands)).toEqual(resolved);
  });

  it("is a score correction only: in double elimination nobody is seated twice or left without a seat", () => {
    const bracket = generateDoubleElimination({
      id: "de",
      teams: teams(8),
      variant: "true-reset",
    });
    let { input } = settle(fromDraw(bracket.teams, bracket.matches));
    const decide = (
      from: CompetitionInput,
      matchId: string,
      winnerTeamId: string,
    ): CompetitionInput => ({
      ...from,
      matches: from.matches.map((match) =>
        match.id === matchId
          ? {
              ...match,
              state: "decided" as const,
              result: result(winnerTeamId),
            }
          : match,
      ),
    });
    const first = input.matches.find((m) => m.id === "de-w-r1-m1")!;
    const second = input.matches.find((m) => m.id === "de-w-r1-m2")!;
    ({ input } = settle(decide(input, first.id, first.teamAId!)));
    ({ input } = settle(decide(input, second.id, second.teamAId!)));
    ({ input } = settle(decide(input, "de-w-r2-m1", first.teamAId!)));
    const seated = (from: CompetitionInput, teamId: string) =>
      from.matches
        .filter(
          (m) =>
            m.state === "scheduled" &&
            (m.teamAId === teamId || m.teamBId === teamId),
        )
        .map((m) => m.id);
    const dropped = seated(input, first.teamBId!);
    expect(dropped).toHaveLength(1);
    // The first match is corrected to its other team; the semi-final stands.
    const stands: CompetitionInput = {
      ...decide(input, first.id, first.teamBId!),
      matches: decide(input, first.id, first.teamBId!).matches.map((match) =>
        match.id === "de-w-r2-m1" ? { ...match, standsAsPlayed: true } : match,
      ),
    };
    const resolved = resolveCompetition(stands);
    expect(resolved.conflicts).toEqual([]);
    // Nothing is re-seated: the team that dropped keeps its contenders' seat
    // and the team that played on is not sent there as well.
    expect(resolved.assignments).toEqual([]);
    expect(seated(stands, first.teamBId!)).toEqual(dropped);
    expect(seated(stands, first.teamAId!)).not.toEqual(dropped);
    // The corrected match itself shows the corrected winner.
    expect(resolved.matches.find((m) => m.id === first.id)!.winnerTeamId).toBe(
      first.teamBId,
    );
  });

  it("replays a match once its result is set aside: the right teams are written", () => {
    const { input, decide } = played();
    const corrected = decide(input, "se-w-r1-m1", "t08");
    const replay: CompetitionInput = {
      ...corrected,
      matches: corrected.matches.map((match) =>
        match.id === "se-w-r2-m1"
          ? { ...match, state: "scheduled" as const, result: undefined }
          : match,
      ),
    };
    const resolved = resolveCompetition(replay);
    expect(resolved.conflicts).toEqual([]);
    expect(resolved.assignments).toEqual([
      { matchId: "se-w-r2-m1", teamAId: "t08", teamBId: "t04" },
      { matchId: "se-w-r3-m1", teamAId: null, teamBId: null },
    ]);
  });
});

describe("courts", () => {
  const desk = (
    id: string,
    teamIds: string[],
    state: DeskMatch["state"],
    order: number,
    courtId?: string,
    scheduledAt?: string,
  ): DeskMatch => ({ id, teamIds, state, order, courtId, scheduledAt });

  it("queues ready matches in plan order and holds a team that is busy", () => {
    const queue = deriveOnDeckQueue({
      matches: [
        desk("m1", ["a", "b"], "on-court", 1, "c1"),
        desk("m2", ["a", "c"], "ready", 2, "c1"),
        desk("m3", ["d", "e"], "ready", 3, "c2"),
        desk("m4", ["d", "f"], "ready", 4),
        desk("m5", [], "waiting", 5),
      ],
    });
    expect(queue).toEqual([
      {
        matchId: "m2",
        position: 1,
        free: false,
        waitingOn: { reason: "team-on-court", matchId: "m1" },
      },
      { matchId: "m3", position: 2, free: true },
      {
        matchId: "m4",
        position: 3,
        free: false,
        waitingOn: { reason: "team-ahead-in-queue", matchId: "m3" },
      },
    ]);
  });

  it("proposes the planned court first, then the next free match", () => {
    const proposals = proposeCourtAssignments({
      courtIds: ["c1", "c2", "c3"],
      matches: [
        desk("m1", ["a", "b"], "on-court", 1, "c1"),
        desk("m2", ["c", "d"], "ready", 2, "c1"),
        desk("m3", ["e", "f"], "ready", 3, "c3"),
        desk("m4", ["g", "h"], "ready", 4),
      ],
    });
    expect(proposals).toEqual([
      { matchId: "m3", courtId: "c3", reason: "planned" },
      { matchId: "m2", courtId: "c2", reason: "next-in-queue" },
    ]);
  });

  it("never proposes a team or a court twice (property)", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            teams: fc.uniqueArray(fc.integer({ min: 1, max: 12 }), {
              minLength: 2,
              maxLength: 2,
            }),
            state: fc.constantFrom<DeskMatch["state"]>(
              "ready",
              "ready",
              "on-court",
              "waiting",
              "decided",
            ),
            court: fc.option(fc.integer({ min: 1, max: 6 }), {
              nil: undefined,
            }),
          }),
          { maxLength: 30 },
        ),
        (rows) => {
          const onCourtTeams = new Set<string>();
          const onCourts = new Set<string>();
          const matches = rows.flatMap((row, index): DeskMatch[] => {
            const teamIds = row.teams.map((team) => `t${team}`);
            const courtId = row.court ? `c${row.court}` : undefined;
            if (row.state === "on-court") {
              // A real desk never has a team or a court in two live matches.
              if (
                !courtId ||
                onCourts.has(courtId) ||
                teamIds.some((team) => onCourtTeams.has(team))
              )
                return [];
              onCourts.add(courtId);
              for (const team of teamIds) onCourtTeams.add(team);
            }
            return [desk(`m${index}`, teamIds, row.state, index, courtId)];
          });
          const proposals = proposeCourtAssignments({
            matches,
            courtIds: ["c1", "c2", "c3", "c4", "c5", "c6"],
          });
          const courts = proposals.map((proposal) => proposal.courtId);
          expect(new Set(courts).size).toBe(courts.length);
          const teamsUsed = proposals.flatMap(
            (proposal) =>
              matches.find((match) => match.id === proposal.matchId)!.teamIds,
          );
          expect(new Set(teamsUsed).size).toBe(teamsUsed.length);
          for (const team of teamsUsed)
            expect(onCourtTeams.has(team)).toBe(false);
          for (const court of courts) expect(onCourts.has(court)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("counts the matches ahead on a court", () => {
    const matches = [
      desk("m1", ["a", "b"], "on-court", 1, "c1"),
      desk("m2", ["c", "d"], "ready", 2, "c1"),
      desk("m3", ["e", "f"], "ready", 3, "c1"),
      desk("m4", ["g", "h"], "ready", 4),
    ];
    expect(matchesAheadOnCourt(matches, "m1")).toBe(0);
    expect(matchesAheadOnCourt(matches, "m3")).toBe(2);
    expect(matchesAheadOnCourt(matches, "m4")).toBeUndefined();
  });
});
