import { describe, expect, it } from "vitest";
import {
  ARRIVAL_LARGE_GROUP,
  arrivalActivityUpdateDue,
  divisionArrivals,
  etaBucket,
  geoDistanceMeters,
  judgeArrivalEvidence,
  locationSwitchRule,
  nearbyBackgroundCheckDue,
  nearbyCell,
  nearbyCellCenter,
  nearbyNoticeDue,
  planEtaReport,
  sortArrivals,
  summarizeArrivals,
  teamArrivalState,
  travelMinutesEstimate,
  type ArrivalState,
} from "./arrival";

const pier = { id: "pier", latitude: 32.7157, longitude: -117.1611 };
const now = new Date("2026-12-10T16:30:00.000Z");
const evidence = (over: Record<string, unknown> = {}) => ({
  latitude: pier.latitude + 0.0004,
  longitude: pier.longitude,
  accuracyMeters: 12,
  capturedAt: new Date(now.getTime() - 5_000).toISOString(),
  ...over,
});

describe("arrival evidence", () => {
  const judge = (over: Record<string, unknown> = {}, places = [pier]) =>
    judgeArrivalEvidence({
      evidence: evidence(over),
      places,
      radiusMeters: 150,
      now,
    });

  it("accepts a recent, precise position inside the radius", () => {
    expect(judge()).toEqual({ ok: true, placeId: "pier" });
  });

  it("refuses a position outside the radius, however precise", () => {
    expect(judge({ latitude: pier.latitude + 0.01 })).toEqual({
      ok: false,
      reason: "far",
    });
  });

  it("refuses an old position, one from the future and a vague one", () => {
    const at = (seconds: number) =>
      new Date(now.getTime() + seconds * 1000).toISOString();
    expect(judge({ capturedAt: at(-121) })).toMatchObject({ reason: "stale" });
    expect(judge({ capturedAt: at(31) })).toMatchObject({ reason: "stale" });
    expect(judge({ capturedAt: "yesterday" })).toMatchObject({
      reason: "stale",
    });
    expect(judge({ accuracyMeters: 101 })).toMatchObject({ reason: "vague" });
  });

  it("says so when the club has no mapped place, and picks the nearest of several", () => {
    expect(judge({}, [])).toMatchObject({ reason: "unmapped" });
    const annex = { id: "annex", latitude: 32.7167, longitude: -117.1611 };
    expect(judge({ latitude: 32.7166 }, [pier, annex])).toEqual({
      ok: true,
      placeId: "annex",
    });
  });
});

describe("the ETA the phone reports", () => {
  const base = {
    shareEta: true,
    now,
    startsAt: "2026-12-10T17:00:00.000Z",
    endsAt: "2026-12-10T18:00:00.000Z",
    radiusMeters: 150,
  };

  it("is a bucket, never an exact figure, and nothing beyond 75 minutes", () => {
    expect(etaBucket(1)).toBe(5);
    expect(etaBucket(6)).toBe(10);
    expect(etaBucket(22)).toBe(30);
    expect(etaBucket(70)).toBe(60);
    expect(etaBucket(76)).toBeUndefined();
    expect(travelMinutesEstimate(0)).toBe(0);
    expect(travelMinutesEstimate(4_000)).toBeGreaterThan(8);
  });

  it("says arrived inside the radius and minutes outside it", () => {
    expect(planEtaReport({ ...base, distanceMeters: 80 })).toEqual({
      status: "arrived",
    });
    expect(planEtaReport({ ...base, distanceMeters: 4_000 })).toEqual({
      status: "on-the-way",
      etaMinutes: 20,
    });
  });

  it("says nothing when sharing is off, before the horizon or after the end", () => {
    expect(
      planEtaReport({ ...base, shareEta: false, distanceMeters: 4_000 }),
    ).toBeUndefined();
    expect(
      planEtaReport({
        ...base,
        now: new Date("2026-12-10T15:59:00.000Z"),
        distanceMeters: 4_000,
      }),
    ).toBeUndefined();
    expect(
      planEtaReport({
        ...base,
        now: new Date("2026-12-10T18:00:00.000Z"),
        distanceMeters: 4_000,
      }),
    ).toBeUndefined();
  });

  it("says nothing when the person is not travelling, too far, or nothing changed", () => {
    expect(
      planEtaReport({ ...base, distanceMeters: 4_000, movedMeters: 40 }),
    ).toBeUndefined();
    expect(planEtaReport({ ...base, distanceMeters: 200_000 })).toBeUndefined();
    expect(
      planEtaReport({
        ...base,
        distanceMeters: 4_000,
        last: { status: "on-the-way", etaMinutes: 20 },
      }),
    ).toBeUndefined();
    expect(
      planEtaReport({
        ...base,
        distanceMeters: 2_000,
        movedMeters: 3_000,
        last: { status: "on-the-way", etaMinutes: 20 },
      }),
    ).toEqual({ status: "on-the-way", etaMinutes: 15 });
    // Arriving is always said, even standing still.
    expect(
      planEtaReport({ ...base, distanceMeters: 50, movedMeters: 0 }),
    ).toEqual({ status: "arrived" });
  });
});

describe("who's coming", () => {
  const entry = (state: ArrivalState, etaMinutes?: number, name = "A") => ({
    state,
    name,
    ...(etaMinutes ? { etaMinutes } : {}),
  });

  it("sorts by arrival: here, soonest, no signal, not sharing", () => {
    expect(
      sortArrivals([
        entry("not-sharing", undefined, "Zed"),
        entry("on-the-way", 15, "Bo"),
        entry("no-signal", undefined, "Cy"),
        entry("on-the-way", 5, "Di"),
        entry("here", undefined, "Al"),
      ]).map((row) => row.name),
    ).toEqual(["Al", "Di", "Bo", "Cy", "Zed"]);
  });

  it("leads a large group with one line", () => {
    const group = [
      ...Array.from({ length: 14 }, () => entry("here")),
      entry("on-the-way", 10),
      entry("on-the-way", 5),
      entry("on-the-way", 30),
      entry("no-signal"),
      entry("not-sharing"),
      entry("not-sharing"),
    ];
    const summary = summarizeArrivals(group);
    expect(summary.line).toBe(
      "14 of 20 here, 3 on the way, next in about 5 min",
    );
    expect(summary).toMatchObject({
      total: 20,
      here: 14,
      onTheWay: 3,
      noSignal: 1,
      notSharing: 2,
      nextMinutes: 5,
      large: true,
    });
    expect(
      summarizeArrivals(group.slice(0, ARRIVAL_LARGE_GROUP - 1)).large,
    ).toBe(false);
    expect(summarizeArrivals([entry("here"), entry("here")]).line).toBe(
      "All 2 here",
    );
    expect(summarizeArrivals([]).line).toBe("Nobody is signed up yet");
  });

  it("updates the Lock Screen only on a change, at most once a minute", () => {
    const last = { here: 3, nextMinutes: 10, sentAt: 1_000_000 };
    const due = (next: { here: number; nextMinutes?: number }, after: number) =>
      arrivalActivityUpdateDue({ last, next, now: last.sentAt + after });
    expect(arrivalActivityUpdateDue({ next: { here: 0 }, now: 0 })).toBe(true);
    expect(due({ here: 3, nextMinutes: 10 }, 600_000)).toBe(false);
    expect(due({ here: 4, nextMinutes: 10 }, 30_000)).toBe(false);
    expect(due({ here: 4, nextMinutes: 10 }, 60_000)).toBe(true);
    expect(due({ here: 3, nextMinutes: 5 }, 61_000)).toBe(true);
    expect(due({ here: 3 }, 61_000)).toBe(true);
  });
});

describe("an event's desk", () => {
  it("calls a team here only when every member is", () => {
    expect(teamArrivalState(["here", "here"])).toBe("here");
    expect(teamArrivalState(["here", "no-signal"])).toBe("on-the-way");
    expect(teamArrivalState(["on-the-way", "not-sharing"])).toBe("on-the-way");
    expect(teamArrivalState(["no-signal", "not-sharing"])).toBe("not-yet");
    expect(teamArrivalState([])).toBe("not-yet");
  });

  it("puts the missing teams first and says which pools may start", () => {
    const teams = [
      { id: "a", state: "here" as const },
      { id: "b", state: "here" as const },
      { id: "c", state: "on-the-way" as const },
      { id: "d", state: "not-yet" as const },
    ];
    const result = divisionArrivals({
      teams,
      groups: [
        { name: "Pool A", teamIds: ["a", "b"] },
        { name: "Pool B", teamIds: ["c", "d"] },
        { name: "Pool C", teamIds: [] },
      ],
    });
    expect(result).toMatchObject({ here: 2, onTheWay: 1, notYet: 1 });
    expect(result.teams.map((team) => team.id)).toEqual(["d", "c", "a", "b"]);
    expect(result.readyToStart).toEqual(["Pool A"]);
  });
});

describe("the switches", () => {
  const rule = (
    ageBand: "under-13" | "teen" | "adult" | "unknown",
    by: "self" | "guardian",
    key: "arrivalCheckIn" | "shareEta" | "nearbySuggestions",
    value = true,
    isMinor = ageBand !== "adult",
  ) => locationSwitchRule({ ageBand, isMinor, by, key, value }).allowed;

  it("lets an adult decide and anyone turn anything off", () => {
    expect(rule("adult", "self", "nearbySuggestions")).toBe(true);
    expect(rule("under-13", "self", "shareEta", false)).toBe(true);
    expect(rule("teen", "self", "nearbySuggestions", false)).toBe(true);
  });

  it("keeps everything off for an under-13 until a guardian turns it on, and nearby off for good", () => {
    expect(rule("under-13", "self", "shareEta")).toBe(false);
    expect(rule("under-13", "self", "arrivalCheckIn")).toBe(false);
    expect(rule("under-13", "guardian", "shareEta")).toBe(true);
    expect(rule("under-13", "guardian", "arrivalCheckIn")).toBe(true);
    expect(rule("under-13", "guardian", "nearbySuggestions")).toBe(false);
  });

  it("lets a teen share an ETA, and only a guardian turn nearby on", () => {
    expect(rule("teen", "self", "shareEta")).toBe(true);
    expect(rule("teen", "self", "arrivalCheckIn")).toBe(true);
    expect(rule("teen", "self", "nearbySuggestions")).toBe(false);
    expect(rule("teen", "guardian", "nearbySuggestions")).toBe(true);
    // No birth date: a minor is treated as a teen, anyone else as an adult.
    expect(rule("unknown", "self", "nearbySuggestions", true, true)).toBe(
      false,
    );
    expect(rule("unknown", "self", "nearbySuggestions", true, false)).toBe(
      true,
    );
  });
});

describe("nearby areas", () => {
  it("turns a position into a city-sized cell and back to its middle only", () => {
    const cell = nearbyCell({ latitude: 32.7157, longitude: -117.1611 });
    expect(cell).toBe("130:-469");
    const center = nearbyCellCenter(cell)!;
    expect(center).toEqual({ latitude: 32.625, longitude: -117.125 });
    // Two points 10 km apart in the same town share a cell.
    expect(nearbyCell({ latitude: 32.63, longitude: -117.05 })).toBe(cell);
    expect(
      geoDistanceMeters(center, { latitude: 32.7157, longitude: -117.1611 }),
    ).toBeGreaterThan(5_000);
    expect(nearbyCellCenter("nope")).toBeUndefined();
    expect(nearbyCellCenter("999:0")).toBeUndefined();
  });

  it("checks from the background at most twice a day", () => {
    const today = "2026-12-10";
    expect(nearbyBackgroundCheckDue({ today, sent: [] })).toBe(true);
    expect(
      nearbyBackgroundCheckDue({ today, sent: ["2026-12-09", today] }),
    ).toBe(true);
    expect(nearbyBackgroundCheckDue({ today, sent: [today, today] })).toBe(
      false,
    );
  });

  it("tells someone about a new area once a day, never in quiet hours or with nothing on", () => {
    const base = {
      cell: "130:-469",
      previousCell: "151:-490",
      today: "2026-12-10",
      inQuietHours: false,
      count: 3,
    };
    expect(nearbyNoticeDue(base)).toBe(true);
    expect(nearbyNoticeDue({ ...base, previousCell: undefined })).toBe(false);
    expect(nearbyNoticeDue({ ...base, previousCell: base.cell })).toBe(false);
    expect(nearbyNoticeDue({ ...base, inQuietHours: true })).toBe(false);
    expect(nearbyNoticeDue({ ...base, count: 0 })).toBe(false);
    expect(
      nearbyNoticeDue({
        ...base,
        notifiedCell: base.cell,
        notifiedOn: base.today,
      }),
    ).toBe(false);
    expect(
      nearbyNoticeDue({
        ...base,
        notifiedCell: base.cell,
        notifiedOn: "2026-12-09",
      }),
    ).toBe(true);
  });
});
