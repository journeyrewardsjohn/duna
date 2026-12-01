import { describe, expect, it } from "vitest";
import { routesForTab } from "../../app/router";
import {
  CONNECT_DOOR_ICONS,
  CONNECT_DOORS,
  IMPROVE_DOORS,
  nextTrainingFact,
} from "./hub-doors";

describe("hub doors", () => {
  it("Improve keeps a way into every destination it listed", () => {
    const listed = routesForTab("improve").filter(
      (route) => route !== "performance",
    );
    expect(Object.keys(IMPROVE_DOORS).sort()).toEqual([...listed].sort());
    expect(routesForTab("improve")).toContain("performance");
  });

  it("Connect keeps a way into every destination it listed", () => {
    expect([...CONNECT_DOORS].sort()).toEqual(
      [...routesForTab("connect")].sort(),
    );
  });

  it("every Connect door has its icon", () => {
    expect(Object.keys(CONNECT_DOOR_ICONS).sort()).toEqual(
      [...CONNECT_DOORS].sort(),
    );
  });

  it("Training's fact is the next session to come, or nothing", () => {
    const now = Date.parse("2026-11-30T15:00:00Z");
    const session = (startsAt: string, kind = "practice") => ({
      startsAt,
      kind,
      timezone: "America/New_York",
    });
    expect(nextTrainingFact(undefined, now)).toBeNull();
    expect(nextTrainingFact([], now)).toBeNull();
    expect(nextTrainingFact([session("2026-11-29T22:00:00Z")], now)).toBeNull();
    expect(nextTrainingFact([session("2026-11-30T22:00:00Z")], now)).toBe(
      "Next: today's practice",
    );
    expect(
      nextTrainingFact(
        [
          session("2026-12-03T22:00:00Z"),
          session("2026-12-01T22:00:00Z", "film"),
        ],
        now,
      ),
    ).toBe("Next: tomorrow's film session");
    expect(nextTrainingFact([session("2026-12-03T22:00:00Z")], now)).toBe(
      "Next: Thursday practice",
    );
  });
});
