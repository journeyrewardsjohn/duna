import { describe, expect, it } from "vitest";
import {
  cleanClubFieldValue,
  clubSharingState,
  heightWords,
  isFilmFile,
  type ClubFieldKind,
} from "./club-profiles";

const field = (kind: ClubFieldKind, options: string[] = []) => ({
  label: "Block touch",
  kind,
  options,
});

describe("club profile answers", () => {
  it("keeps a tidy answer, and an empty one as no answer", () => {
    expect(cleanClubFieldValue(field("short-text"), "  Setter   6-2 ")).toEqual(
      { value: "Setter 6-2" },
    );
    expect(cleanClubFieldValue(field("long-text"), "One\nTwo ")).toEqual({
      value: "One\nTwo",
    });
    expect(cleanClubFieldValue(field("number"), "  ")).toEqual({});
  });

  it("says what is wrong, naming the field", () => {
    for (const [kind, raw] of [
      ["number", "ten feet"],
      ["short-text", "x".repeat(81)],
      ["choice", "Neither"],
      ["link", "http://example.com/film.mp4"],
      ["link", "javascript:alert(1)"],
      ["link", "https://user:secret@example.com/"],
    ] as const) {
      const result = cleanClubFieldValue(field(kind, ["Left", "Right"]), raw);
      expect(result).toHaveProperty("problem");
      expect((result as { problem: string }).problem).toMatch(/^Block touch: /);
    }
    expect(
      cleanClubFieldValue(field("choice", ["Left", "Right"]), "Left"),
    ).toEqual({ value: "Left" });
  });

  it("plays a film file and opens any other link", () => {
    expect(isFilmFile("https://media.example.com/a/intro.mp4?v=2")).toBe(true);
    expect(isFilmFile("https://www.youtube.com/watch?v=abc")).toBe(false);
  });
});

describe("club profile words", () => {
  it("reads a height the way a roster does", () => {
    expect(heightWords(1803)).toBe("5 ft 11 in");
    expect(heightWords(1829)).toBe("6 ft 0 in");
    expect(heightWords(null)).toBeUndefined();
  });

  it("tells what the website shows from what still waits", () => {
    const state = (asked: boolean, shared: boolean, declined: boolean) =>
      clubSharingState({ asked, shared, declined });
    expect(state(false, false, false)).toBe("private");
    expect(state(true, false, true)).toBe("asked");
    expect(state(true, true, false)).toBe("changed");
    expect(state(false, true, true)).toBe("shared");
    expect(state(false, false, true)).toBe("declined");
  });
});
