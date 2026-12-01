import { describe, expect, it } from "vitest";
import { lengthWords, rowArt, splitClock, weekdayWords } from "./row-words";

describe("row words", () => {
  it("takes a clock apart, narrow spaces included", () => {
    expect(splitClock("5:30 PM")).toEqual({ clock: "5:30", meridiem: "PM" });
    expect(splitClock("10:00 am")).toEqual({
      clock: "10:00",
      meridiem: "AM",
    });
  });

  it("says how long a session runs", () => {
    expect(lengthWords("5:30 PM", "7:00 PM")).toBe("90 min");
    expect(lengthWords("6:00 PM", "8:00 PM")).toBe("2 h");
    expect(lengthWords("11:30 AM", "2:00 PM")).toBe("2 h 30 min");
    expect(lengthWords("7:00 PM", "6:00 PM")).toBeNull();
  });

  it("uses the listing's photo, else the library's by kind, never for places", () => {
    expect(rowArt({ kind: "open", imageUrl: "https://x/y.jpg" })).toBe(
      "https://x/y.jpg",
    );
    expect(rowArt({ kind: "clinic" })).toBe(
      "/media/event-library/duna-event-elite-clinic.webp",
    );
    expect(rowArt({ kind: "coach" })).toBeUndefined();
  });

  it("names the weekday of a local date", () => {
    expect(weekdayWords("2026-12-03")).toBe("Thu");
  });
});
