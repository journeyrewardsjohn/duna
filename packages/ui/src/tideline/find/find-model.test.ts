import { describe, expect, it } from "vitest";
import {
  dayPlace,
  emptySpan,
  highlightParts,
  marksFor,
  matchScore,
  previewSpan,
  rankMatches,
  spanDays,
  spanLabel,
  stepActive,
  tapDay,
  whenPresets,
} from "./find-model";

describe("highlightParts", () => {
  it("sets apart the typed part, ignoring case and accents", () => {
    expect(highlightParts("Springville", "spr")).toEqual([
      { text: "Spr", match: true },
      { text: "ingville", match: false },
    ]);
    expect(highlightParts("Café Courts", "cafe")).toEqual([
      { text: "Café", match: true },
      { text: " Courts", match: false },
    ]);
    expect(highlightParts("Liberty Park", "park")).toEqual([
      { text: "Liberty ", match: false },
      { text: "Park", match: true },
    ]);
  });

  it("returns one plain part with no query or no match", () => {
    expect(highlightParts("Provo", "")).toEqual([
      { text: "Provo", match: false },
    ]);
    expect(highlightParts("Provo", "zz")).toEqual([
      { text: "Provo", match: false },
    ]);
  });
});

describe("matchScore and rankMatches", () => {
  it("prefers a name start, then a word start, then inside, then the area", () => {
    expect(matchScore("Springville", "spr")).toBe(4);
    expect(matchScore("Beach House Springville", "spr")).toBe(3);
    expect(matchScore("Wasatch", "sat")).toBe(2);
    expect(matchScore("Beach House", "spr", "Springville, UT")).toBe(1);
    expect(matchScore("Beach House", "xyz", "Springville, UT")).toBe(0);
  });

  it("orders by score then weight and drops misses", () => {
    const items = [
      { name: "Spring", weight: 6 },
      { name: "Springville", weight: 15 },
      { name: "Provo", weight: 29 },
      { name: "Kiwanis Spring Courts", weight: 40 },
    ];
    const ranked = rankMatches(items, "spr", (item) => item);
    expect(ranked.map((item) => item.name)).toEqual([
      "Springville",
      "Spring",
      "Kiwanis Spring Courts",
    ]);
    expect(rankMatches(items, "spr", (item) => item, 1)).toHaveLength(1);
  });
});

describe("stepActive", () => {
  it("moves within the list and stays at the ends", () => {
    expect(stepActive(-1, 3, "ArrowDown")).toBe(0);
    expect(stepActive(2, 3, "ArrowDown")).toBe(2);
    expect(stepActive(0, 3, "ArrowUp")).toBe(0);
    expect(stepActive(1, 3, "End")).toBe(2);
    expect(stepActive(1, 3, "Home")).toBe(0);
    expect(stepActive(0, 0, "ArrowDown")).toBe(-1);
  });
});

describe("tapDay and previewSpan", () => {
  it("starts, finishes and restarts a span", () => {
    const first = tapDay(emptySpan, "2026-12-19");
    expect(first).toEqual({ start: "2026-12-19", end: null });
    const done = tapDay(first, "2026-12-22");
    expect(done).toEqual({ start: "2026-12-19", end: "2026-12-22" });
    expect(tapDay(done, "2026-12-24")).toEqual({
      start: "2026-12-24",
      end: null,
    });
  });

  it("restarts on a day before the start and makes one day on the same day", () => {
    const first = tapDay(emptySpan, "2026-12-19");
    expect(tapDay(first, "2026-12-18")).toEqual({
      start: "2026-12-18",
      end: null,
    });
    expect(tapDay(first, "2026-12-19")).toEqual({
      start: "2026-12-19",
      end: "2026-12-19",
    });
  });

  it("previews to the day pointed at, never backwards", () => {
    const first = { start: "2026-12-19", end: null };
    expect(previewSpan(first, "2026-12-23")).toEqual({
      start: "2026-12-19",
      end: "2026-12-23",
    });
    expect(previewSpan(first, "2026-12-17")).toEqual({
      start: "2026-12-19",
      end: "2026-12-19",
    });
    expect(previewSpan(emptySpan, "2026-12-23")).toBeNull();
  });
});

describe("dayPlace", () => {
  const span = { start: "2026-12-19", end: "2026-12-22" };
  it("places days for the band", () => {
    expect(dayPlace("2026-12-18", span)).toBe("none");
    expect(dayPlace("2026-12-19", span)).toBe("start");
    expect(dayPlace("2026-12-20", span)).toBe("middle");
    expect(dayPlace("2026-12-22", span)).toBe("end");
    expect(
      dayPlace("2026-12-19", { start: "2026-12-19", end: "2026-12-19" }),
    ).toBe("single");
    expect(dayPlace("2026-12-19", null)).toBe("none");
  });
});

describe("whenPresets", () => {
  it("finds the coming weekend from a Thursday", () => {
    const presets = whenPresets("2026-12-17");
    expect(presets.map((p) => p.id)).toEqual([
      "today",
      "tonight",
      "weekend",
      "week",
      "any",
    ]);
    expect(presets[2]?.span).toEqual({
      start: "2026-12-19",
      end: "2026-12-20",
    });
    expect(presets[3]?.span).toEqual({
      start: "2026-12-17",
      end: "2026-12-23",
    });
    expect(presets[1]?.daypart).toBe("evening");
    expect(presets[4]?.span).toBeNull();
  });

  it("keeps the rest of the weekend on Saturday and Sunday", () => {
    expect(whenPresets("2026-12-19")[2]?.span).toEqual({
      start: "2026-12-19",
      end: "2026-12-20",
    });
    expect(whenPresets("2026-12-20")[2]?.span).toEqual({
      start: "2026-12-20",
      end: "2026-12-20",
    });
  });
});

describe("spanLabel and spanDays", () => {
  it("writes one day, a span in a month and a span across months", () => {
    expect(spanLabel({ start: "2026-12-17", end: "2026-12-17" })).toBe(
      "Thu, Dec 17",
    );
    expect(spanLabel({ start: "2026-12-19", end: "2026-12-20" })).toBe(
      "Dec 19–20",
    );
    expect(spanLabel({ start: "2026-12-30", end: "2027-01-02" })).toBe(
      "Dec 30 – Jan 2",
    );
    expect(spanDays({ start: "2026-12-30", end: "2027-01-02" })).toBe(4);
  });
});

describe("marksFor", () => {
  it("scales a day's games against the busiest day", () => {
    expect(marksFor(0, 10)).toBe(0);
    expect(marksFor(2, 10)).toBe(1);
    expect(marksFor(5, 10)).toBe(2);
    expect(marksFor(10, 10)).toBe(3);
    expect(marksFor(3, 0)).toBe(0);
  });
});
