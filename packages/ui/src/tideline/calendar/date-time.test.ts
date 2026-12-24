import { describe, expect, it } from "vitest";
import { joinDateTime, nearestSlot, splitDateTime } from "./date-time";

describe("date and time values", () => {
  it("splits and joins a wall-clock value", () => {
    const draft = splitDateTime("2027-01-02T09:30");
    expect(draft).toEqual({ date: "2027-01-02", time: "09:30" });
    expect(joinDateTime(draft)).toBe("2027-01-02T09:30");
    expect(splitDateTime("2027-01-02T09:30:00").time).toBe("09:30");
  });

  it("reads anything unreal as empty", () => {
    for (const value of [
      null,
      undefined,
      "",
      "2027-01-02",
      "2027-02-30T09:00",
      "2027-01-02T25:00",
      "2027-01-02T09:30T1",
    ]) {
      expect(splitDateTime(value)).toEqual({ date: null, time: null });
    }
  });

  it("never invents the missing half", () => {
    expect(joinDateTime({ date: "2027-01-02", time: null })).toBeNull();
    expect(joinDateTime({ date: null, time: "09:30" })).toBeNull();
  });

  it("opens the list at the chosen time, or the morning", () => {
    const slots = ["08:00", "08:30", "09:00", "09:30"];
    expect(nearestSlot(slots, "08:10")).toBe("08:30");
    expect(nearestSlot(slots, null)).toBe("09:00");
    expect(nearestSlot(slots, "23:00")).toBe("09:30");
    expect(nearestSlot([], null)).toBeNull();
  });
});
