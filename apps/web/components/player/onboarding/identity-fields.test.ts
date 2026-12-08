import { describe, expect, it } from "vitest";
import { parseBirthDate } from "./identity-fields";

describe("parseBirthDate", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  it("reads typed month, day and year as a date", () => {
    expect(parseBirthDate({ month: "3", day: "2", year: "1994" }, now)).toEqual(
      { ok: true, value: "1994-03-02" },
    );
  });
  it("refuses a day that doesn't exist and a future year", () => {
    expect(
      parseBirthDate({ month: "02", day: "30", year: "1994" }, now).ok,
    ).toBe(false);
    expect(
      parseBirthDate({ month: "01", day: "01", year: "2030" }, now).ok,
    ).toBe(false);
  });
});
