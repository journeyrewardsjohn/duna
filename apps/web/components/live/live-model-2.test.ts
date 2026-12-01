import type { LiveMatchCard } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  activityWords,
  correctedWords,
  correctionSentence,
  dayRows,
  endedWords,
  matchData,
  matchNote,
  refusalWords,
  scorekeeperLine,
  servingWords,
  setTrail,
  trailWords,
  type LiveDay,
} from "./live-model";

const TZ = "America/Los_Angeles";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = { id: id(1), name: "Mara Lewis / Theo Park", seed: 1 };
const B = { id: id(2), name: "Juno R. / Sam C.", seed: 2 };

function match(
  input: Partial<LiveMatchCard> & Pick<LiveMatchCard, "state">,
): LiveMatchCard {
  return {
    id: id(200),
    divisionId: id(900),
    divisionName: "Open",
    label: "Semi-final 1",
    bracket: "winners",
    round: 1,
    position: 1,
    sideA: { team: A },
    sideB: { team: B },
    ...input,
  };
}

describe("who keeps the score", () => {
  it("names the capacity, and the person exactly as the server names them", () => {
    expect(scorekeeperLine(undefined)).toBeUndefined();
    expect(scorekeeperLine({ capacity: "officiating_team" })).toBe(
      "Scored by the officiating team",
    );
    expect(scorekeeperLine({ capacity: "staff" })).toBe("Scored by staff");
    expect(
      scorekeeperLine({ capacity: "entrant", displayName: "Mara L." }),
    ).toBe("Scored by Mara L.");
    expect(
      scorekeeperLine({ capacity: "member", displayName: "Mara L." }),
    ).toBe("Scored by Mara L.");
    expect(
      scorekeeperLine({ capacity: "staff", displayName: "Dana Okafor" }),
    ).toBe("Scored by Dana Okafor (staff)");
  });

  it("shows the capacity alone for a person hidden from event search", () => {
    expect(scorekeeperLine({ capacity: "entrant" })).toBe(
      "Scored by a player in the match",
    );
    expect(scorekeeperLine({ capacity: "member" })).toBe(
      "Scored by a Duna member",
    );
  });
});

describe("point by point", () => {
  const live = match({
    state: "live",
    score: {
      sets: [
        [21, 19],
        [3, 2],
      ],
    },
    points: { setIndex: 1, serving: "B", setsWon: [1, 0], entries: 47 },
  });

  it("says who serves only while in play and only when the data has it", () => {
    expect(servingWords(live)).toBe("Juno R. / Sam C. serving");
    expect(servingWords({ ...live, points: undefined })).toBeUndefined();
    expect(servingWords({ ...live, state: "decided" })).toBeUndefined();
    expect(matchData(live, TZ).note).toBe("Set 2 · Juno R. / Sam C. serving");
  });

  it("takes the set in play from the last points won", () => {
    const points = (["A", "B", "A", "A", "B", "A", "B"] as const).map(
      (winner) => ({ winner }),
    );
    expect(setTrail(points, { a: 3, b: 2 })).toEqual(["A", "A", "B", "A", "B"]);
    expect(setTrail(points, { a: 0, b: 0 })).toEqual([]);
    expect(setTrail(points, undefined)).toEqual([]);
    // A long set shows what the server sent, never invented points.
    expect(setTrail(points, { a: 20, b: 18 })).toHaveLength(7);
  });

  it("reads the trail as one sentence", () => {
    expect(trailWords(["A", "B", "B"], 3, [A.name, B.name])).toBe(
      "3 points this set. Last point: Juno R. / Sam C., 2 in a row.",
    );
    expect(trailWords([], 0, [A.name, B.name])).toBe(
      "No points yet in this set.",
    );
  });

  it("says a result is waiting for confirmation", () => {
    expect(matchNote(match({ state: "result-pending" }))).toBe(
      "Result waiting for confirmation",
    );
  });
});

describe("a corrected result", () => {
  const corrected = match({
    state: "decided",
    score: {
      sets: [
        [21, 18],
        [21, 19],
      ],
      winnerTeamId: A.id,
    },
    corrected: { at: "2026-12-01T00:50:00.000Z", afterPlay: false },
    activity: { kind: "result-corrected", at: "2026-12-01T00:50:00.000Z" },
  });
  const day = (matches: LiveMatchCard[], teamId = A.id): LiveDay =>
    ({
      event: {
        id: id(1000),
        slug: "open",
        title: "Open",
        status: "live",
        timezone: TZ,
      },
      entries: [
        {
          division: { id: id(900), name: "Open", format: "single" },
          team: teamId === A.id ? A : B,
          matches,
        },
      ],
    }) as LiveDay;

  it("carries a small mark with the time, and never a reason", () => {
    expect(correctedWords(corrected, TZ)).toBe("Corrected 4:50 PM");
    expect(matchData(corrected, TZ).note).toBe(
      "21–18, 21–19 · Corrected 4:50 PM",
    );
    expect(dayRows(day([corrected]), TZ)[0]!.detail).toBe(
      "Semi-final 1 · Corrected 4:50 PM",
    );
    expect(activityWords(corrected, TZ)).toBe(
      "The club corrected the result at 4:50 PM",
    );
  });

  it("says a match kept after a correction was corrected after play", () => {
    const kept = {
      ...corrected,
      corrected: { ...corrected.corrected!, afterPlay: true },
    };
    expect(correctedWords(kept, TZ)).toBe("Result corrected after play");
    expect(correctionSentence(day([kept]), TZ, "you")).toBe(
      "Your semi-final 1 against Juno R. / Sam C. keeps its result: an earlier result was corrected after it was played.",
    );
  });

  it("explains in one sentence what changed for a team", () => {
    expect(correctionSentence(day([corrected]), TZ, "you")).toBe(
      "The club corrected your result against Juno R. / Sam C. at 4:50 PM. It now stands as a win, 21–18, 21–19.",
    );
    expect(correctionSentence(day([corrected], B.id), TZ)).toBe(
      "The club corrected their result against Mara Lewis / Theo Park at 4:50 PM. It now stands as a loss, 18–21, 19–21.",
    );
    expect(
      correctionSentence(day([match({ state: "decided" })]), TZ),
    ).toBeUndefined();
  });
});

describe("why a person cannot keep score", () => {
  it("uses the server's sentence when it sent one", () => {
    expect(
      refusalWords({
        refusal: "taken",
        message: "Mara Lewis is keeping score.",
      }),
    ).toBe("Mara Lewis is keeping score.");
  });

  it("names whoever holds the match only as the server allows", () => {
    expect(
      refusalWords({
        refusal: "taken",
        heldBy: { capacity: "staff", displayName: "Dana Okafor" },
      }),
    ).toBe("Dana Okafor is keeping score of this match.");
    expect(
      refusalWords({ refusal: "taken", heldBy: { capacity: "entrant" } }),
    ).toBe(
      "Someone else is keeping score of this match (a player in the match).",
    );
  });

  it("has plain words for every rule", () => {
    expect(refusalWords({ refusal: "locked_to_staff" })).toMatch(/locked/);
    expect(refusalWords({ refusal: "staff_only" })).toMatch(/only club staff/);
    expect(refusalWords({ refusal: "entrants_and_officials_only" })).toMatch(
      /officiating team/,
    );
    expect(refusalWords({ refusal: "adult_required" })).toMatch(
      /adult account/,
    );
    expect(refusalWords({ refusal: "event_finished" })).toMatch(/finished/);
    expect(refusalWords({})).toBeUndefined();
  });

  it("says why a turn ended", () => {
    expect(endedWords("taken_over")).toMatch(/^The club took over scoring/);
    expect(endedWords("replaced_stale", 3)).toMatch(/3 minutes/);
    expect(endedWords("match_ended")).toBe("This match has its final score.");
  });
});
