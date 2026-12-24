import { describe, expect, it } from "vitest";
import {
  actionWords,
  feetInches,
  parseLength,
  seasonMonths,
  seasonParts,
  seasonPlace,
} from "./recruiting-core";

describe("recruiting words", () => {
  it("writes heights in feet and inches, never 12 inches", () => {
    expect(feetInches(1854)).toBe(`6'1"`);
    expect(feetInches(1828)).toBe(`6'0"`);
  });

  it("says when something opens, or what stops it", () => {
    expect(
      actionWords({ state: "closed", because: "class", opensOn: "2027-06-15" }),
    ).toBe("Opens June 15, 2027");
    expect(
      actionWords({ state: "closed", because: "period", period: "dead" }),
    ).toBe("Closed: dead period");
    expect(actionWords({ state: "unknown", because: "no-rules" })).toBe(
      "Not known yet",
    );
  });
});

describe("the season strip", () => {
  const season = { start: "2026-08-01", end: "2026-08-31" };

  it("lets a short dead period cut a long one and covers every day", () => {
    const parts = seasonParts({
      ...season,
      periods: [
        { kind: "contact", start: "2026-08-01", end: "2026-08-20" },
        { kind: "dead", start: "2026-08-05", end: "2026-08-06" },
      ],
    });
    expect(parts.map((part) => [part.kind, part.days])).toEqual([
      ["contact", 4],
      ["dead", 2],
      ["contact", 14],
      ["none", 11],
    ]);
  });

  it("marks today only inside the season", () => {
    expect(seasonPlace(season, "2026-08-01")).toBe(0);
    expect(seasonPlace(season, "2026-09-01")).toBeUndefined();
    expect(seasonMonths(season).map((month) => month.label)).toEqual(["Aug"]);
  });

  it("reads a length the way people type it", () => {
    for (const text of [
      "6'1\"",
      "6\u20191\u201d",
      "6-1",
      "6 1",
      "6 ft 1 in",
      '73"',
      "73",
    ]) {
      expect(feetInches(parseLength(text)!)).toBe("6'1\"");
    }
    expect(parseLength("185 cm")).toBe(1850);
    expect(parseLength("1.85 m")).toBe(1850);
    expect(parseLength("185")).toBe(1850);
    expect(parseLength("6'")).toBe(1829);
    for (const text of ["", "tall", "6'13\"", "6.1"]) {
      expect(parseLength(text)).toBeUndefined();
    }
  });
});
