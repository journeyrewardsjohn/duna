import { describe, expect, it } from "vitest";
import { findDuplicateResults, type ResultCandidate } from "./duplicates";

const result = (
  matchId: string,
  date: string,
  extra: Partial<ResultCandidate> = {},
): ResultCandidate => ({
  matchId,
  occurredAt: new Date(date),
  teamA: ["p1", "p2"],
  teamB: ["p3", "p4"],
  sets: [
    { a: 21, b: 17 },
    { a: 21, b: 16 },
  ],
  ...extra,
});

describe("duplicate results", () => {
  it("keeps one of the same match from two sources, the exact-dated one", () => {
    const groups = findDuplicateResults([
      // bvbinfo records a bare year (stored at noon); the archive the real
      // day, sides swapped and the first two sets the other way round.
      result("bvbinfo", "2022-01-01T12:00:00Z", {
        importedMatchId: "i1",
        source: "bvbinfo",
      }),
      result("legacy", "2022-07-01T18:00:00Z", {
        importedMatchId: "i2",
        source: "duna-legacy-archive",
        teamA: ["p4", "p3"],
        teamB: ["p2", "p1"],
        sets: [
          { a: 16, b: 21 },
          { a: 17, b: 21 },
        ],
      }),
      // The same import approved twice: a match with no import record.
      result("orphan", "2022-07-01T18:00:00Z"),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.keep.matchId).toBe("legacy");
    expect(groups[0]!.drop.map((entry) => entry.matchId).sort()).toEqual([
      "bvbinfo",
      "orphan",
    ]);
  });

  it("leaves a genuine rematch alone", () => {
    expect(
      findDuplicateResults([
        result("first", "2023-06-09T18:00:00Z", { importedMatchId: "a" }),
        result("rematch", "2023-08-20T18:00:00Z", { importedMatchId: "b" }),
        result("other-score", "2023-06-09T18:00:00Z", {
          importedMatchId: "c",
          sets: [{ a: 21, b: 19 }],
        }),
      ]),
    ).toEqual([]);
  });
});
