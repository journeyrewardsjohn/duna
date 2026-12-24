import { describe, expect, it } from "vitest";
import {
  buildShotLandings,
  landingsInHalf,
  type PlacementEvent,
  placementShares,
  placementSummary,
} from "./shot-placement";

const court = { widthMeters: 8, lengthMeters: 16 };
const landing = (
  id: string,
  xMeters: number,
  yMeters: number,
  extra: Partial<PlacementEvent> = {},
): PlacementEvent => ({
  id,
  eventType: "ball-landing",
  sessionTimeUs: 2_000_000,
  source: "model",
  confidence: 0.8,
  courtPoint: { xMeters, yMeters, observed: "visible" },
  payload: {},
  ...extra,
});

describe("shot placement", () => {
  it("labels a landing from the last contact of the same rally only", () => {
    const contact = (
      id: string,
      sessionTimeUs: number,
      rallyId: string,
      contactKind: "set" | "attack" | "serve",
    ): PlacementEvent => ({
      id,
      eventType: "ball-contact",
      sessionTimeUs,
      payload: { rallyId, contactKind },
    });
    const landings = buildShotLandings({
      court,
      events: [
        landing("a", 4, 2, { payload: { rallyId: "r1" } }),
        contact("c1", 500_000, "r1", "set"),
        contact("c2", 1_200_000, "r1", "attack"),
        contact("c3", 1_900_000, "r2", "serve"),
        landing("late", 4, 2, {
          sessionTimeUs: 20_000_000,
          payload: { rallyId: "r2" },
        }),
        landing("own", 4, 2, { payload: { contactKind: "dig" } }),
        landing("none", 4, 2),
      ],
    });
    expect(
      Object.fromEntries(landings.map((item) => [item.id, item.shot])),
    ).toEqual({
      a: "attack",
      late: "unlabelled",
      own: "other",
      none: "unlabelled",
    });
  });

  it("calls the line in, keeps near misses as out and drops the rest", () => {
    const landings = buildShotLandings({
      court,
      events: [
        landing("line", 8, 0),
        landing("out", 8.4, 1),
        landing("long", 4, -1.2),
        landing("far-away", 14, 1),
        landing("edge", 1, 1, {
          courtPoint: { xMeters: 1, yMeters: 1, observed: "edge" },
        }),
      ],
    });
    expect(landings.map((item) => [item.id, item.call])).toEqual([
      ["line", "in"],
      ["out", "out"],
      ["long", "out"],
    ]);
  });

  it("marks a person's landing as verified", () => {
    const [item] = buildShotLandings({
      court,
      events: [landing("coach", 1, 1, { source: "human" })],
    });
    expect(item?.confidence).toBe("verified");
  });

  it("gives shares per side that always add up to 100", () => {
    const landings = buildShotLandings({
      court,
      events: [
        landing("1", 1, 1),
        landing("2", 4, 1),
        landing("3", 7, 7),
        landing("4", 7, 15),
        landing("5", -1, 2),
      ],
    });
    expect(landingsInHalf(landings, court, "near")).toHaveLength(1);
    const far = placementShares(landings, court, "far");
    expect(far).toEqual({
      inCount: 3,
      outCount: 1,
      across: [34, 33, 33],
      depth: { deep: 67, short: 33 },
    });
    // The near side is turned round, so x = 7 reads as its left.
    expect(placementShares(landings, court, "near").across).toEqual([
      100, 0, 0,
    ]);
    expect(placementSummary(far)).toBe(
      "3 in, 1 out. 34% left, 33% middle, 33% right. 67% deep, 33% short.",
    );
  });

  it("shows no share when nothing has landed in", () => {
    expect(placementSummary(placementShares([], court, "far"))).toBe(
      "No ball landings on this side yet.",
    );
    const out = buildShotLandings({ court, events: [landing("o", -1, 1)] });
    expect(placementShares(out, court, "far")).toEqual({
      inCount: 0,
      outCount: 1,
    });
  });
});
