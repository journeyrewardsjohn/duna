import { describe, expect, it } from "vitest";
import { placeCard, tourFor } from "./tour-model";

const stops = (
  roles: Parameters<typeof tourFor>[0]["roles"],
  scopes: readonly string[],
  director = false,
  askDuna: Parameters<typeof tourFor>[0]["askDuna"] = "ready",
) =>
  tourFor({ roles, scopes, askDuna }, director)?.stops.map(
    ({ target }) => target,
  );

describe("tourFor", () => {
  it("shows each role the few things it lives in", () => {
    expect(stops(["owner"], ["*"])).toEqual([
      "today",
      "events",
      "people",
      "team",
      "money",
      "ask",
    ]);
    expect(stops(["accountant"], ["*"])).toEqual([
      "today",
      "money",
      "reports",
      "ask",
    ]);
  });

  it("never points at something the person can't open", () => {
    expect(stops(["coach"], ["sessions:read"])).toEqual([
      "today",
      "schedule",
      "ask",
    ]);
    expect(stops(["owner"], ["*"], false, "not-configured")).not.toContain(
      "ask",
    );
  });

  it("tells a director from a manager", () => {
    expect(
      tourFor({ roles: ["manager"], scopes: ["*"], askDuna: "ready" }, true)
        ?.as,
    ).toBe("a director");
    expect(stops(["manager"], ["*"])).toContain("schedule");
  });

  it("has nothing for someone who isn't staff", () => {
    expect(stops(["player"], ["*"])).toBeUndefined();
  });
});

describe("placeCard", () => {
  const card = { width: 320, height: 180 };
  it("sits beside the sidebar", () => {
    expect(
      placeCard({ top: 200, left: 12, width: 200, height: 40 }, card, {
        width: 1280,
        height: 800,
      }),
    ).toEqual({ top: 200, left: 224 });
  });

  it("stays wholly on screen above a phone's bar", () => {
    const view = { width: 390, height: 844 };
    for (const left of [0, 160, 330]) {
      const place = placeCard(
        { top: 784, left, width: 60, height: 60 },
        card,
        view,
      );
      expect(place.top + card.height).toBeLessThanOrEqual(784);
      expect(place.left).toBeGreaterThanOrEqual(12);
      expect(place.left + card.width).toBeLessThanOrEqual(view.width - 12);
    }
  });
});
