import { describe, expect, it } from "vitest";
import type { ProEventResult } from "@duna/rating";
import { replayDunaRating, type ReplayMatch } from "./projection";

const DAY = 86_400_000;
const start = Date.UTC(2024, 4, 1, 12);

function match(
  id: string,
  day: number,
  teamAIds: readonly [string, string],
  teamBIds: readonly [string, string],
  proEvent: ProEventResult,
): ReplayMatch {
  return {
    id,
    occurredAt: new Date(start + day * DAY),
    teamAIds,
    teamBIds,
    eligible: true,
    evidence: {
      setScores: [
        { a: 21, b: 19 },
        { a: 19, b: 21 },
        { a: 15, b: 13 },
      ],
      actualTeamA: 0,
      pointShareTeamA: 0,
      marginMultiplier: 1,
    },
    verificationWeightBps: 10_000,
    level: proEvent.round === "qualifier" ? "pro" : "elite",
    proEvent,
  };
}

describe("Duna Rating replay: main-draw experience", () => {
  it("steps up main-draw players once per event, capped, and never qualifier-only players", () => {
    const matches: ReplayMatch[] = [];
    for (let event = 0; event < 8; event += 1) {
      const day = event * 40;
      const eventKey = `stop ${event}:2024`;
      const qualifier = {
        eventKey,
        eventLevel: "elite",
        round: "qualifier",
      } as const;
      const unlabelled = { ...qualifier, round: "unlabelled" } as const;
      const main = { ...qualifier, round: "main" } as const;
      // Qualifier-only teams: labelled qualifier rounds, and an unlabelled
      // event they play on two days only.
      matches.push(
        match(`q${event}a`, day, ["q1", "q2"], ["q3", "q4"], qualifier),
      );
      matches.push(
        match(`q${event}b`, day, ["q1", "q2"], ["q5", "q6"], qualifier),
      );
      matches.push(
        match(`u${event}a`, day, ["u1", "u2"], ["u3", "u4"], unlabelled),
      );
      matches.push(
        match(`u${event}b`, day + 1, ["u1", "u2"], ["u5", "u6"], unlabelled),
      );
      // A main-draw team plays two main-draw matches at every event.
      matches.push(
        match(`m${event}a`, day + 2, ["m1", "m2"], ["e1", "e2"], main),
      );
      matches.push(
        match(`m${event}b`, day + 3, ["m1", "m2"], ["e3", "e4"], main),
      );
    }
    const result = replayDunaRating({
      matches,
      eliteEntries: new Set(),
      profilePriors: new Map(),
      now: new Date(start + 400 * DAY),
    });
    for (const id of ["q1", "q2", "u1", "u2"]) {
      expect(result.states.get(id)!.mainDraw?.awarded ?? 0).toBe(0);
    }
    const main = result.states.get("m1")!;
    expect(main.mainDraw?.awarded).toBe(0.3);
    expect(main.mainDraw?.events.size).toBe(8);
    // The step is recorded on the first main-draw match of an event only.
    const steps = result.events
      .filter((event) => event.personId === "m1")
      .map((event) => event.explanation.mainDrawStep ?? 0);
    expect(steps.slice(0, 4)).toEqual([0.05, 0, 0.05, 0]);
    expect(steps.reduce((sum, step) => sum + step, 0)).toBeCloseTo(0.3, 8);
  });
});
