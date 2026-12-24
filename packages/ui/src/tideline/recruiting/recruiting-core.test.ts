import { describe, expect, it } from "vitest";
import {
  actionWords,
  dayRange,
  feetInches,
  parseLength,
  seasonMonths,
  seasonName,
  seasonParts,
  seasonPlace,
  shortRuns,
  timelineParts,
  timelineWindow,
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

describe("the season timeline", () => {
  const season = {
    start: "2026-08-01",
    end: "2027-07-31",
    periods: [
      { kind: "contact" as const, start: "2026-08-01", end: "2026-11-08" },
      { kind: "dead" as const, start: "2026-11-09", end: "2026-11-12" },
      { kind: "contact" as const, start: "2026-11-13", end: "2027-07-31" },
    ],
  };
  const window = timelineWindow("2026-12-24T15:00:00.000Z");

  it("shows last month and the eleven after it, whatever the year", () => {
    expect(window).toEqual({ start: "2026-11-01", end: "2027-10-31" });
    expect(timelineWindow("2027-01-31")).toEqual({
      start: "2026-12-01",
      end: "2027-11-30",
    });
    expect(timelineWindow("2028-02-29").end).toBe("2028-12-31");
  });

  it("goes on into the next season, or says it isn't published", () => {
    const parts = timelineParts([season], window);
    // A period that began before the window keeps its own first day.
    expect(parts[0]).toMatchObject({
      kind: "contact",
      start: "2026-08-01",
      end: "2026-11-08",
      days: 8,
      from: 0,
    });
    expect(parts.at(-1)).toMatchObject({
      kind: "unknown",
      start: "2027-08-01",
      to: 1,
    });
    const both = timelineParts(
      [
        {
          start: "2027-08-01",
          end: "2028-07-31",
          periods: [{ kind: "quiet", start: "2027-08-01", end: "2027-08-31" }],
        },
        season,
      ],
      window,
    );
    expect(both.map((part) => part.kind)).toEqual([
      "contact",
      "dead",
      "contact",
      "quiet",
      "none",
    ]);
    for (const list of [parts, both]) {
      expect(list.reduce((sum, part) => sum + part.days, 0)).toBe(365);
      list.slice(1).forEach((part, index) => {
        expect(part.from).toBeCloseTo(list[index]!.to);
      });
    }
  });

  it("lists every period too short to be written on, once", () => {
    const parts = timelineParts([season], window);
    const runs = shortRuns(parts);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.map((part) => part.days)).toEqual([8, 4]);
  });

  it("writes days without repeating the month", () => {
    expect(dayRange("2026-11-09", "2026-11-12")).toBe("Nov 9 to 12");
    expect(dayRange("2026-12-17", "2027-01-01")).toBe("Dec 17 to Jan 1");
    expect(dayRange("2027-06-15", "2027-06-15")).toBe("Jun 15");
    expect(seasonName("2099-08-01")).toBe("2099\u201300 season");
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
