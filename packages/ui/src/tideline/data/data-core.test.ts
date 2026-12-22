import { describe, expect, it } from "vitest";
import {
  clockLabel,
  deltaWords,
  hourMarks,
  meterReading,
  nextSort,
  nowOffset,
  placeBlocks,
  selectionState,
  sortRows,
  sparklinePath,
  toggleAll,
  toggleRange,
} from "./data-core";

describe("sparklinePath", () => {
  it("spans the box and keeps the highest value at the top inset", () => {
    const { line, area } = sparklinePath([1, 3, 2], 100, 20);
    expect(line).toBe("M0,18 L50,2 L100,10");
    expect(area).toBe("M0,18 L50,2 L100,10 L100,20 L0,20 Z");
  });

  it("draws a flat series in the middle-free bottom without dividing by zero", () => {
    expect(sparklinePath([4, 4], 10, 10).line).toBe("M0,8 L10,8");
    expect(sparklinePath([], 10, 10).line).toBe("");
  });
});

describe("deltaWords", () => {
  it("says the change with a sign and in words", () => {
    expect(deltaWords(61, 54, { comparison: "last week" })).toEqual({
      direction: "up",
      text: "+7",
      spoken: "up 7 on last week",
    });
    expect(deltaWords(88, 100, { percent: true }).text).toBe("\u221212%");
  });

  it("never shows Infinity% and says no change plainly", () => {
    expect(deltaWords(5, 0, { percent: true }).text).toBe("+5");
    expect(deltaWords(3, 3).text).toBe("No change");
  });
});

describe("meterReading", () => {
  it("reads open, filling, full and over", () => {
    expect(meterReading(10, 32).state).toBe("open");
    expect(meterReading(27, 32)).toMatchObject({
      state: "filling",
      text: "27 of 32",
    });
    expect(meterReading(12, 12)).toMatchObject({ state: "full", text: "Full" });
    expect(meterReading(14, 12)).toMatchObject({
      state: "over",
      text: "2 over",
      ratio: 1,
    });
  });

  it("treats an unknown capacity as a count, not as full", () => {
    expect(meterReading(4, 0)).toMatchObject({ state: "open", text: "4" });
  });
});

describe("sorting", () => {
  const rows = [
    { name: "Mara", rating: 4.4 },
    { name: "alex", rating: null },
    { name: "Jordan", rating: 3.9 },
    { name: "Theo", rating: 3.9 },
  ];
  const value = (row: (typeof rows)[number], column: string) =>
    column === "name" ? row.name : row.rating;

  it("cycles ascending, descending, then off", () => {
    let sort = nextSort(null, "name");
    expect(sort).toEqual({ column: "name", direction: "ascending" });
    sort = nextSort(sort, "name");
    expect(sort?.direction).toBe("descending");
    expect(nextSort(sort, "name")).toBeNull();
    expect(nextSort(sort, "rating")).toEqual({
      column: "rating",
      direction: "ascending",
    });
  });

  it("sorts case-insensitively, stably, with empty values last both ways", () => {
    const ascending = sortRows(
      rows,
      { column: "rating", direction: "ascending" },
      value,
    );
    expect(ascending.map((r) => r.name)).toEqual([
      "Jordan",
      "Theo",
      "Mara",
      "alex",
    ]);
    const descending = sortRows(
      rows,
      { column: "rating", direction: "descending" },
      value,
    );
    expect(descending.map((r) => r.name)).toEqual([
      "Mara",
      "Jordan",
      "Theo",
      "alex",
    ]);
    const byName = sortRows(
      rows,
      { column: "name", direction: "ascending" },
      value,
    );
    expect(byName.map((r) => r.name)).toEqual([
      "alex",
      "Jordan",
      "Mara",
      "Theo",
    ]);
  });
});

describe("selection", () => {
  const ids = ["a", "b", "c", "d"];

  it("reports none, some and all for the header checkbox", () => {
    expect(selectionState(ids, new Set())).toBe("none");
    expect(selectionState(ids, new Set(["b"]))).toBe("some");
    expect(selectionState(ids, new Set(ids))).toBe("all");
    expect(selectionState([], new Set(["a"]))).toBe("none");
  });

  it("toggles all visible rows and keeps rows outside the view", () => {
    const next = toggleAll(ids, new Set(["z"]));
    expect([...next].sort()).toEqual(["a", "b", "c", "d", "z"]);
    expect([...toggleAll(ids, next)]).toEqual(["z"]);
  });

  it("selects a range on shift-press with the pressed row's new state", () => {
    expect([...toggleRange(ids, new Set(), "a", "c", true)].sort()).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect([...toggleRange(ids, new Set(ids), "d", "b", true)].sort()).toEqual([
      "a",
    ]);
    expect([...toggleRange(ids, new Set(), null, "c", true)]).toEqual(["c"]);
  });
});

describe("timeline", () => {
  const window = { start: 17 * 60, end: 23 * 60 };

  it("places, clips and drops blocks against the window", () => {
    const placed = placeBlocks(
      [
        { id: "early", resourceId: "1", start: 16 * 60, end: 18 * 60 },
        { id: "now", resourceId: "1", start: 19 * 60, end: 20 * 60 },
        { id: "late", resourceId: "1", start: 22 * 60, end: 24 * 60 },
        { id: "gone", resourceId: "1", start: 9 * 60, end: 10 * 60 },
      ],
      window,
      19 * 60 + 30,
    );
    expect(placed.map((p) => p.id)).toEqual(["early", "now", "late"]);
    expect(placed[0]).toMatchObject({
      left: 0,
      clippedStart: true,
      past: true,
    });
    expect(placed[1]).toMatchObject({ current: true, compact: true });
    expect(placed[1]!.width).toBeCloseTo(16.667, 2);
    expect(placed[2]).toMatchObject({ clippedEnd: true, past: false });
  });

  it("puts now on the ruler only inside the window", () => {
    expect(nowOffset(20 * 60, window)).toBe(50);
    expect(nowOffset(8 * 60, window)).toBeNull();
    expect(nowOffset(null, window)).toBeNull();
  });

  it("labels whole hours in 12-hour time", () => {
    expect(hourMarks(window).map(clockLabel)).toEqual([
      "5 PM",
      "6 PM",
      "7 PM",
      "8 PM",
      "9 PM",
      "10 PM",
    ]);
    expect(clockLabel(0)).toBe("12 AM");
    expect(clockLabel(12 * 60 + 5)).toBe("12:05 PM");
  });
});
