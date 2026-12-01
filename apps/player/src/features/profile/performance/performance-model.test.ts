import { describe, expect, it } from "vitest";
import {
  depthFacts,
  formReport,
  headlineFacts,
  matchSentence,
  matchSides,
  movementText,
  performanceSummary,
  picksSummary,
  pulseText,
  ratingChart,
  signedRating,
  type RatedMatch,
} from "./performance-model";

function rated(
  id: string,
  input: {
    readonly won: boolean;
    readonly expected: number;
    readonly before: number;
    readonly after: number;
    readonly sets: readonly (readonly [number, number])[];
    readonly partner?: string;
  },
): RatedMatch {
  return {
    id,
    matchId: id,
    beforeDisplay: input.before,
    afterDisplay: input.after,
    delta: input.after - input.before,
    expectedWinProbability: input.expected,
    actualResult: input.won ? 1 : 0,
    pointShare: 0.5,
    verificationWeightBps: 10_000,
    occurredAt: "2026-06-14T16:00:00.000Z",
    matchTitle: "Main Beach match",
    sets: input.sets.map(([a, b]) => ({ a, b })),
    participants: [
      { externalPersonId: "x:me", personId: "me", name: "Ana Ruiz", side: "A" },
      {
        externalPersonId: "x:p",
        personId: input.partner ?? "p1",
        name: input.partner === "p2" ? "Bo Lim" : "Cam Ortega",
        side: "A",
      },
      { externalPersonId: "x:o1", personId: "o1", name: "Dee Chen", side: "B" },
      { externalPersonId: "x:o2", personId: "o2", name: "Eli Park", side: "B" },
    ],
    resultStory: { summary: "A close one.", source: "computed" },
  } as RatedMatch;
}

// Newest first, as the API returns it.
const history = [
  rated("c", {
    won: true,
    expected: 0.4,
    before: 4.5,
    after: 4.6,
    sets: [
      [21, 18],
      [18, 21],
      [15, 12],
    ],
  }),
  rated("b", {
    won: false,
    expected: 0.7,
    before: 4.56,
    after: 4.5,
    sets: [
      [19, 21],
      [17, 21],
    ],
    partner: "p2",
  }),
  rated("a", {
    won: true,
    expected: 0.6,
    before: 4.5,
    after: 4.56,
    sets: [
      [21, 15],
      [21, 17],
    ],
  }),
];

const summary = performanceSummary({
  history,
  playerId: "me",
  participantProfiles: [],
  playerRating: 4.1,
  playerDelta: 0.02,
});

describe("performanceSummary", () => {
  it("counts the record, sets, deciders and upsets", () => {
    expect(summary.wins).toBe(2);
    expect(summary.losses).toBe(1);
    expect(summary.winRate).toBe(67);
    expect(summary.setsWon).toBe(4);
    expect(summary.setsLost).toBe(3);
    expect(summary.decidingSetMatches).toBe(1);
    expect(summary.decidingSetWins).toBe(1);
    expect(summary.biggestUpset?.id).toBe("c");
    expect(summary.toughestLoss?.id).toBe("b");
    expect(pulseText(summary)).toBe(
      "1 upset win · 1 win as favorite · 1 favored loss",
    );
  });

  it("reads the rating from the first and the latest match", () => {
    expect(summary.startRating).toBe(4.5);
    expect(summary.currentRating).toBe(4.6);
    expect(movementText(summary)).toBe(
      "Up 0.10 since your first connected match",
    );
  });

  it("orders partners by matches together", () => {
    expect(summary.partners.map((partner) => partner.name)).toEqual([
      "Cam Ortega",
      "Bo Lim",
    ]);
    expect(summary.partners[0]).toMatchObject({ wins: 2, matches: 2 });
  });

  it("leaves out figures that do not exist", () => {
    expect(depthFacts(summary).map((fact) => fact.label)).toEqual([
      "Set record",
      "Point share",
      "Deciding sets",
    ]);
    const empty = performanceSummary({
      history: [],
      playerId: "me",
      participantProfiles: [],
      playerRating: 4.1,
      playerDelta: undefined,
    });
    expect(headlineFacts(empty, undefined)).toEqual([]);
    expect(movementText(empty)).toBeUndefined();
    expect(empty.currentRating).toBe(4.1);
    expect(formReport("Ana", empty)).not.toMatch(/\d/);
  });
});

describe("the words", () => {
  it("writes the world rank and its movement", () => {
    const facts = headlineFacts(summary, { rank: 12, previousRank: 15 });
    expect(facts.at(-1)).toEqual({
      label: "World rank",
      value: "#12",
      note: "Up 3 places",
    });
  });

  it("names the sides from the player's point of view", () => {
    expect(matchSides(history[0]!, "me")).toEqual({
      own: "Ana Ruiz / Cam Ortega",
      opponent: "Dee Chen / Eli Park",
    });
    expect(matchSides(history[0]!, "nobody").opponent).toBe("Main Beach match");
    expect(matchSentence(history[1]!, "me")).toBe(
      "Lost versus Dee Chen / Eli Park. 19 to 21, 17 to 21. Sand Rating −0.06",
    );
  });

  it("signs a rating change", () => {
    expect(signedRating(0.08)).toBe("+0.08");
    expect(signedRating(-0.04)).toBe("−0.04");
  });

  it("shows free-play credits only once the balance is loaded", () => {
    expect(picksSummary(undefined)).toBeUndefined();
    expect(picksSummary({ availableCredits: 1240.6 })).toBe(
      "1,240 free-play credits",
    );
    expect(picksSummary({ availableCredits: 1 })).toBe("1 free-play credit");
  });
});

describe("ratingChart", () => {
  it("draws oldest to newest inside the box", () => {
    const chart = ratingChart(history, 4.6, 200, 100);
    expect(chart.matches.map((match) => match.id)).toEqual(["a", "b", "c"]);
    expect(chart.points[0]!.x).toBe(0);
    expect(chart.points.at(-1)!.x).toBe(200);
    expect(chart.points.every((p) => p.y >= 10 && p.y <= 90)).toBe(true);
    expect(chart.path.startsWith("M0,")).toBe(true);
  });
});
