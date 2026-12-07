import { describe, expect, it } from "vitest";
import { openMatchRatingRange } from "./open-match-model";

describe("an open match's Duna Rating range", () => {
  it("is optional at both ends", () => {
    expect(openMatchRatingRange("", " ")).toEqual({ ok: true });
    expect(openMatchRatingRange("3", "")).toEqual({ ok: true, minimum: 3 });
    expect(openMatchRatingRange("3.0", "4.5")).toEqual({
      ok: true,
      minimum: 3,
      maximum: 4.5,
    });
  });

  it("says what to change, and never sends a range the server would refuse", () => {
    expect(openMatchRatingRange("4.5", "3.0")).toEqual({
      ok: false,
      message: "Put the lowest Duna Rating first",
    });
    for (const text of ["0.5", "9", "three", "3.55", "-2"]) {
      expect(openMatchRatingRange(text, "")).toMatchObject({ ok: false });
    }
  });
});
