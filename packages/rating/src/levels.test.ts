import { describe, expect, it } from "vitest";
import {
  ageRating,
  applyProfilePrior,
  competitionLevelForEvent,
  createInitialRating,
  profilePrior,
  rateDoublesMatch,
  ratingForUnknownEntry,
  ratingForVerifiedLevel,
  runRatingBacktest,
  wholeLevelsCrossedUpward,
  type CompetitionLevel,
  type RatingBacktestMatch,
  type RatingState,
} from "./index";

/** A small deterministic generator so the synthetic league is reproducible. */
function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * A league with a true skill per player on the 1–8 scale: an elite pool, a
 * pro pool that plays the elite in qualifiers, and a local pool. Results are
 * drawn from the true skills, so a good rating should recover them.
 */
function syntheticLeague(): {
  readonly matches: RatingBacktestMatch[];
  readonly truth: Map<string, number>;
} {
  const random = generator(7);
  const truth = new Map<string, number>();
  const pools: Record<"elite" | "pro" | "local", string[]> = {
    elite: [],
    pro: [],
    local: [],
  };
  const centre = { elite: 7.1, pro: 6.4, local: 3.4 };
  for (const pool of ["elite", "pro", "local"] as const) {
    for (let index = 0; index < 24; index += 1) {
      const id = `${pool}-${index}`;
      pools[pool].push(id);
      truth.set(id, centre[pool] + (random() - 0.5) * 0.9);
    }
  }
  const matches: RatingBacktestMatch[] = [];
  const day = Date.UTC(2024, 0, 1);
  const draw = (pool: string[]) => {
    const picked = new Set<string>();
    while (picked.size < 4) {
      picked.add(pool[Math.floor(random() * pool.length)]!);
    }
    return [...picked] as [string, string, string, string];
  };
  for (let index = 0; index < 900; index += 1) {
    const kind = index % 9;
    const level: CompetitionLevel =
      kind < 5 ? "elite" : kind < 7 ? "pro" : "local-tournament";
    const pool =
      level === "elite"
        ? pools.elite
        : level === "pro"
          ? [...pools.elite, ...pools.pro]
          : pools.local;
    const [a1, a2, b1, b2] = draw(pool);
    const strength = (left: string, right: string) => {
      const values = [truth.get(left)!, truth.get(right)!].sort();
      return values[0]! * 0.62 + values[1]! * 0.38;
    };
    const edge = (strength(a1, a2) - strength(b1, b2)) * 400;
    const winA = random() < 1 / (1 + 10 ** (-edge / 400));
    const loserPoints = 12 + Math.floor(random() * 8);
    matches.push({
      id: `m${String(index).padStart(4, "0")}`,
      occurredAt: new Date(day + index * 86_400_000).toISOString(),
      teamA: [a1, a2],
      teamB: [b1, b2],
      setScores: winA
        ? [
            { a: 21, b: loserPoints },
            { a: 21, b: loserPoints + 1 },
          ]
        : [
            { a: loserPoints, b: 21 },
            { a: loserPoints + 1, b: 21 },
          ],
      competitionLevel: level,
    });
  }
  return { matches, truth };
}

function player(state: RatingState) {
  return { state };
}

describe("Duna Rating levels", () => {
  it("starts verified players at their level, with no floor", () => {
    const elite = ratingForVerifiedLevel({ playerId: "e", level: "elite" });
    expect(elite.display).toBe(7);
    expect(elite.confidence).toBe("Developing");
    expect(
      ratingForVerifiedLevel({ playerId: "l", level: "local-tournament" })
        .display,
    ).toBe(3.5);
    expect(ratingForUnknownEntry("u").display).toBe(2);
    // Results alone decide: a pro who keeps losing keeps falling.
    let state = ratingForVerifiedLevel({ playerId: "pro", level: "elite" });
    const strong = createInitialRating({ playerId: "s", mu: 3000, phi: 60 });
    for (let index = 0; index < 30; index += 1) {
      state = rateDoublesMatch({
        teamA: [player(state), player({ ...state, playerId: "partner" })],
        teamB: [player(strong), player({ ...strong, playerId: "s2" })],
        setScores: [
          { a: 5, b: 21 },
          { a: 6, b: 21 },
        ],
        verificationWeight: 1,
      }).updates[0]!.after;
    }
    expect(state.display).toBeLessThan(6);
  });

  it("ages a rating only after a year away, and eases it down only after three", () => {
    const settled = createInitialRating({ playerId: "a", mu: 2700, phi: 45 });
    const last = new Date("2020-01-01T00:00:00Z");
    const after = (days: number) =>
      ageRating(settled, {
        lastResultAt: last,
        at: new Date(last.getTime() + days * 86_400_000),
      });
    expect(after(300)).toBe(settled);
    const twoYears = after(2 * 365);
    expect(twoYears.display).toBe(settled.display);
    expect(twoYears.phi).toBeGreaterThan(settled.phi);
    expect(twoYears.confidence).not.toBe("Locked");
    const fourYears = after(4 * 365);
    expect(fourYears.display).toBeCloseTo(settled.display - 0.1, 2);
    // Uncertain again, but never so uncertain the number is hidden.
    expect(fourYears.confidence).toBe("Developing");
    expect(fourYears.phi).toBeGreaterThan(200);
    // The decay is capped, and the same inputs always give the same answer.
    expect(after(30 * 365).display).toBeCloseTo(settled.display - 0.6, 2);
    expect(after(4 * 365)).toEqual(fourYears);
  });

  it("moves an uncertain rating more than a settled one, and settles it", () => {
    const fresh = createInitialRating({ playerId: "f", mu: 1500, phi: 300 });
    const settled = createInitialRating({ playerId: "s", mu: 1500, phi: 50 });
    const opponents = [
      player(createInitialRating({ playerId: "o1", mu: 1500, phi: 80 })),
      player(createInitialRating({ playerId: "o2", mu: 1500, phi: 80 })),
    ] as const;
    const rate = (state: RatingState) =>
      rateDoublesMatch({
        teamA: [player(state), player({ ...state, playerId: "p" })],
        teamB: opponents,
        setScores: [{ a: 21, b: 15 }],
        verificationWeight: 1,
      }).updates[0]!;
    const freshUpdate = rate(fresh);
    const settledUpdate = rate(settled);
    expect(freshUpdate.explanation.appliedMuDelta).toBeGreaterThan(
      settledUpdate.explanation.appliedMuDelta * 3,
    );
    expect(freshUpdate.after.phi).toBeLessThan(fresh.phi);
    // A provisional rating is not held to the weekly gain cap.
    expect(freshUpdate.explanation.cappedByWeeklyGain).toBe(false);
  });

  it("anchors the pro pool by event level so the best rise towards 8 from results", () => {
    const { matches, truth } = syntheticLeague();
    const report = runRatingBacktest(matches, new Date("2026-12-07"));
    const last = new Map<string, number>();
    for (const prediction of report.predictions) {
      for (const [id, display] of Object.entries(
        prediction.dunaPreMatchRatings.players,
      )) {
        last.set(id, display);
      }
    }
    const elite = [...last].filter(([id]) => id.startsWith("elite"));
    const best = Math.max(...elite.map(([, display]) => display));
    const eliteMean =
      elite.reduce((sum, [, display]) => sum + display, 0) / elite.length;
    expect(eliteMean).toBeGreaterThan(6.6);
    expect(best).toBeGreaterThan(7.3);
    const local = [...last].filter(([id]) => id.startsWith("local"));
    expect(Math.max(...local.map(([, display]) => display))).toBeLessThan(5);
    // Within the elite pool, ratings follow true skill.
    const pairs = elite.map(([id, display]) => [truth.get(id)!, display]);
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const mx = mean(pairs.map(([x]) => x!));
    const my = mean(pairs.map(([, y]) => y!));
    const covariance = mean(pairs.map(([x, y]) => (x! - mx) * (y! - my)));
    const spread = (values: number[], centre: number) =>
      Math.sqrt(mean(values.map((value) => (value - centre) ** 2)));
    const correlation =
      covariance /
      (spread(
        pairs.map(([x]) => x!),
        mx,
      ) *
        spread(
          pairs.map(([, y]) => y!),
          my,
        ));
    expect(correlation).toBeGreaterThan(0.5);
  });

  it("predicts the synthetic league at least as well as weak-link Elo (backtest guard)", () => {
    const report = runRatingBacktest(
      syntheticLeague().matches,
      new Date("2026-12-07"),
    );
    const brier = (id: string) =>
      report.models.find((model) => model.modelId === id)!.brierScore;
    expect(brier("duna-score-aware")).toBeLessThanOrEqual(
      brier("elo-weak-link"),
    );
    expect(brier("duna-score-aware")).toBeLessThan(brier("even-prior"));
  });

  it("maps imported events to levels, demoting qualifiers", () => {
    expect(
      competitionLevelForEvent({
        source: "duna-legacy-archive",
        title: "BPT Elite16 Gstaad - Men's",
      }),
    ).toBe("elite");
    expect(
      competitionLevelForEvent({
        source: "bvbinfo",
        title: "Manhattan Beach Open",
        roundLabel: "W2",
      }),
    ).toBe("elite");
    expect(
      competitionLevelForEvent({
        source: "bvbinfo",
        title: "Manhattan Beach",
        roundLabel: "Q1",
      }),
    ).toBe("pro");
    expect(
      competitionLevelForEvent({ source: "fivb-12ndr", category: "Future" }),
    ).toBe("semi-pro");
    expect(
      competitionLevelForEvent({
        source: "volleyball-life",
        title: "AVP America Alamo Open",
      }),
    ).toBe("local-tournament");
    // The legacy archive marks everything professional; that alone is not
    // enough. A pro feed listing the same event is, and so is the archive's
    // bare host-city name for a tour stop.
    const legacy = (title: string, corroboratedProEvent = false) =>
      competitionLevelForEvent({
        source: "duna-legacy-archive",
        title,
        verification: "imported-professional",
        corroboratedProEvent,
      });
    expect(legacy("Blue Sky Adult April  '25")).toBe("local-tournament");
    expect(legacy("Torquay")).toBe("pro");
    expect(legacy("The Hague")).toBe("pro");
    expect(legacy("The Strand, Windygap Road, Charlotte, NC, USA")).toBe(
      "local-tournament",
    );
    expect(legacy("Fudpucker 4 Player Coed A & M/W Open")).toBe(
      "local-tournament",
    );
    expect(legacy("Gstaad", true)).toBe("pro");
    expect(legacy("AVP Manhattan Beach - Heritage")).toBe("elite");
    expect(legacy("AVP NEXT South Beach Art Deco Open")).toBe("semi-pro");
    expect(legacy("Queen City Graphix Big Money AVP America Tournament")).toBe(
      "local-tournament",
    );
    expect(legacy("Huntington Open AVP Stay & Play")).toBe("local-tournament");
    expect(legacy("TEQVOLY WORLD TOUR - MIAMI (3RD STOP)")).toBe(
      "local-tournament",
    );
    expect(legacy("AVP Denver - Contender")).toBe("pro");
    // No import record: the match's own verification decides.
    expect(
      competitionLevelForEvent({ verification: "imported-professional" }),
    ).toBe("pro");
    expect(competitionLevelForEvent({})).toBeUndefined();
  });

  it("gives identical ratings whichever partner is listed first", () => {
    const rate = (
      a: readonly [RatingState, RatingState],
      b: readonly [RatingState, RatingState],
    ) =>
      rateDoublesMatch({
        teamA: [player(a[0]), player(a[1])],
        teamB: [player(b[0]), player(b[1])],
        setScores: [
          { a: 21, b: 17 },
          { a: 18, b: 21 },
          { a: 15, b: 12 },
        ],
        verificationWeight: 1,
      });
    const byPlayer = (result: ReturnType<typeof rate>) =>
      Object.fromEntries(
        result.updates.map((update) => [update.playerId, update.after]),
      );
    for (const [first, second] of [
      // Equal partners, as two players entering at the same level are.
      [
        createInitialRating({ playerId: "p1", mu: 2600, phi: 210 }),
        createInitialRating({ playerId: "p2", mu: 2600, phi: 180 }),
      ],
      [
        createInitialRating({ playerId: "p1", mu: 2400, phi: 120 }),
        createInitialRating({ playerId: "p2", mu: 2700, phi: 90 }),
      ],
    ] as const) {
      const opponents = [
        createInitialRating({ playerId: "o1", mu: 2550, phi: 100 }),
        createInitialRating({ playerId: "o2", mu: 2500, phi: 100 }),
      ] as const;
      const listed = byPlayer(rate([first, second], opponents));
      const swapped = byPlayer(
        rate([second, first], [opponents[1], opponents[0]]),
      );
      expect(swapped).toEqual(listed);
    }
    const equal = rate(
      [
        createInitialRating({ playerId: "p1", mu: 2600, phi: 200 }),
        createInitialRating({ playerId: "p2", mu: 2600, phi: 200 }),
      ],
      [
        createInitialRating({ playerId: "o1", mu: 2600, phi: 200 }),
        createInitialRating({ playerId: "o2", mu: 2600, phi: 200 }),
      ],
    );
    expect(equal.updates[0]!.explanation.appliedMuDelta).toBeCloseTo(
      equal.updates[1]!.explanation.appliedMuDelta,
      8,
    );
  });

  it("turns onboarding answers into a starting prior", () => {
    expect(
      profilePrior({ level: "professional", tourTier: "elite" }),
    ).toMatchObject({
      level: "elite",
      display: 7,
    });
    expect(profilePrior({ level: "collegiate", yearsPlaying: 4 }).display).toBe(
      5.2,
    );
    expect(profilePrior({ level: "pickup", yearsPlaying: 0 }).display).toBe(
      1.5,
    );
    const prior = profilePrior({ level: "professional", tourTier: "pro" });
    const fresh = applyProfilePrior({
      state: ratingForUnknownEntry("p"),
      prior,
    });
    expect(fresh.display).toBe(6.5);
    // A few results already in: the prior pulls only part of the way.
    const sparse = applyProfilePrior({
      state: { ...ratingForUnknownEntry("q"), ratedMatches: 6 },
      prior,
    });
    expect(sparse.display).toBeGreaterThan(2);
    expect(sparse.display).toBeLessThan(6.5);
    const mature = { ...ratingForUnknownEntry("r"), ratedMatches: 20 };
    expect(applyProfilePrior({ state: mature, prior })).toBe(mature);
  });

  it("counts whole levels crossed upward only", () => {
    expect(wholeLevelsCrossedUpward(2.9, 4.1)).toEqual([3, 4]);
    expect(wholeLevelsCrossedUpward(5.99, 6)).toEqual([6]);
    expect(wholeLevelsCrossedUpward(6.2, 5.8)).toEqual([]);
    expect(wholeLevelsCrossedUpward(7.5, 8)).toEqual([]);
  });
});
