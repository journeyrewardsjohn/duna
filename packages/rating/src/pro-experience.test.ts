import { describe, expect, it } from "vitest";
import {
  applyMainDrawAppearance,
  createMainDrawTracker,
  drawRoundOf,
  proEventKeyFor,
  ratingForVerifiedLevel,
  runRatingBacktest,
  type ProEventResult,
  type RatingBacktestMatch,
} from "./index";

const DAY = 86_400_000;
const start = Date.UTC(2025, 6, 1, 12);

describe("Duna Rating main-draw experience", () => {
  it("reads the draw from the round and keys one event across sources", () => {
    expect(drawRoundOf("Q1")).toBe("qualifier");
    expect(drawRoundOf("Qualification Round 2")).toBe("qualifier");
    expect(drawRoundOf("LL17")).toBe("qualifier");
    expect(drawRoundOf("W1")).toBe("main");
    expect(drawRoundOf("Main Draw Pool A")).toBe("main");
    expect(drawRoundOf("")).toBe("unlabelled");
    const at = new Date(start);
    expect(proEventKeyFor("BPT Elite16 Gstaad - Men's", at)).toBe(
      proEventKeyFor("Gstaad", at),
    );
    expect(proEventKeyFor("AVP Manhattan Beach - Heritage 2025", at)).toBe(
      proEventKeyFor("Manhattan Beach", at),
    );
  });

  it("never counts a qualifier, and infers an unlabelled main draw from a third day", () => {
    const tracker = createMainDrawTracker();
    const at = (day: number) => new Date(start + day * DAY);
    const unlabelled: ProEventResult = {
      eventKey: "gstaad:2025",
      eventLevel: "elite",
      round: "unlabelled",
    };
    const qualifier = { ...unlabelled, round: "qualifier" as const };
    const play = (event: ProEventResult, day: number, team = "q") =>
      tracker.isMainDraw({
        event,
        occurredAt: at(day),
        teamA: [`${team}1`, `${team}2`],
        teamB: ["o1", `o${day}`],
      });
    // Labelled qualifier rounds never count, however many there are.
    expect([0, 1, 2, 3].map((day) => play(qualifier, day, "lq"))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // Unlabelled: two days of matches could still be a qualifier...
    expect(play(unlabelled, 0)).toBe(false);
    expect(play(unlabelled, 0)).toBe(false);
    expect(play(unlabelled, 1)).toBe(false);
    // ...a third day is the main draw.
    expect(play(unlabelled, 2)).toBe(true);
    // A local event is never a professional main draw.
    expect(
      tracker.isMainDraw({
        event: { ...unlabelled, eventLevel: "local-tournament", round: "main" },
        occurredAt: at(0),
        teamA: ["a", "b"],
        teamB: ["c", "d"],
      }),
    ).toBe(false);
  });

  it("steps a rating up once per main-draw event, capped at 0.3", () => {
    let state = ratingForVerifiedLevel({ playerId: "p", level: "pro" });
    let awarded = 0;
    for (let event = 0; event < 10; event += 1) {
      ({ state, awarded } = applyMainDrawAppearance({ state, awarded }));
    }
    expect(awarded).toBe(0.3);
    expect(state.display).toBe(6.8);
  });

  it("applies main-draw experience in the backtest, never to qualifier-only players", () => {
    const matches: RatingBacktestMatch[] = [];
    for (let event = 0; event < 8; event += 1) {
      const day = event * 30;
      const key = `event ${event}:2025`;
      // The qualifier-only teams meet in the qualifier every time.
      matches.push({
        id: `q${event}`,
        occurredAt: new Date(start + day * DAY).toISOString(),
        teamA: ["qa", "qb"],
        teamB: ["qc", "qd"],
        setScores: [
          { a: 18, b: 21 },
          { a: 19, b: 21 },
        ],
        competitionLevel: "pro",
        proEvent: { eventKey: key, eventLevel: "elite", round: "qualifier" },
      });
      matches.push({
        id: `m${event}`,
        occurredAt: new Date(start + (day + 2) * DAY).toISOString(),
        teamA: ["md1", "md2"],
        teamB: ["e1", "e2"],
        setScores: [
          { a: 19, b: 21 },
          { a: 21, b: 19 },
          { a: 15, b: 13 },
        ],
        competitionLevel: "elite",
        proEvent: { eventKey: key, eventLevel: "elite", round: "main" },
      });
    }
    const withEvents = runRatingBacktest(matches, new Date(start));
    const without = runRatingBacktest(
      matches.map((match) => ({ ...match, proEvent: undefined })),
      new Date(start),
    );
    const last = (report: typeof withEvents, id: string) =>
      report.predictions.findLast(
        (prediction) =>
          prediction.dunaPreMatchRatings.players[id] !== undefined,
      )!.dunaPreMatchRatings.players[id]!;
    // The qualifier-only players get nothing from main-draw experience.
    expect(last(withEvents, "qa")).toBe(last(without, "qa"));
    // The main-draw team is stepped up before its main-draw matches.
    expect(last(withEvents, "md1")).toBeGreaterThan(last(without, "md1"));
  });
});
