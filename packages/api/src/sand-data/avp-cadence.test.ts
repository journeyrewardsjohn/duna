import { describe, expect, it } from "vitest";
import {
  AVP_IDLE_MIN_INTERVAL_MS,
  avpTournamentEventNumber,
  decideAvpRun,
  liveAvpEventIds,
} from "./avp-cadence";

const event = (id: string, startsOn: string, endsOn?: string) => ({
  externalEventId: id,
  startsOn,
  endsOn,
});
const now = new Date("2026-07-11T18:00:00.000Z");
const hoursAgo = (hours: number) =>
  new Date(now.getTime() - hours * 60 * 60 * 1_000);

describe("AVP run cadence", () => {
  it("treats an event as live from its start through one grace day", () => {
    const events = [
      event("avp-tournament:1:men", "2026-07-10", "2026-07-12"),
      event("avp-tournament:2:men", "2026-07-05", "2026-07-10"),
      event("avp-tournament:3:men", "2026-07-05", "2026-07-09"),
      event("avp-tournament:4:men", "2026-07-12", "2026-07-14"),
      event("avp-tournament:5:men", "2026-07-11"),
    ];
    expect(liveAvpEventIds(events, now)).toEqual([
      "avp-tournament:1:men",
      "avp-tournament:2:men",
      "avp-tournament:5:men",
    ]);
  });

  it("pulls only the live events while one is live and the daily pull is fresh", () => {
    expect(
      decideAvpRun({
        events: [event("avp-tournament:1:men", "2026-07-10", "2026-07-12")],
        lastFullSuccessAt: hoursAgo(2),
        now,
      }),
    ).toMatchObject({
      run: true,
      scope: "live",
      liveEventIds: ["avp-tournament:1:men"],
    });
  });

  it("still does the whole season once a day during a live event", () => {
    expect(
      decideAvpRun({
        events: [event("avp-tournament:1:men", "2026-07-10", "2026-07-12")],
        lastFullSuccessAt: hoursAgo(24),
        now,
      }),
    ).toMatchObject({ run: true, scope: "season" });
  });

  it("skips idle runs until the last full success is over 23 hours old", () => {
    const idle = [event("avp-tournament:9:men", "2026-05-01", "2026-05-03")];
    expect(
      decideAvpRun({ events: idle, lastFullSuccessAt: hoursAgo(22), now }),
    ).toMatchObject({ run: false });
    expect(
      decideAvpRun({
        events: idle,
        lastFullSuccessAt: new Date(now.getTime() - AVP_IDLE_MIN_INTERVAL_MS),
        now,
      }),
    ).toMatchObject({ run: false });
    expect(
      decideAvpRun({ events: idle, lastFullSuccessAt: hoursAgo(23.5), now }),
    ).toMatchObject({ run: true, scope: "season", liveEventIds: [] });
  });

  it("runs when nothing has ever succeeded", () => {
    expect(decideAvpRun({ events: [], now })).toMatchObject({
      run: true,
      scope: "season",
    });
  });

  it("maps tournament event ids to the upstream EventId", () => {
    expect(avpTournamentEventNumber("avp-tournament:123:women")).toBe(123);
    expect(avpTournamentEventNumber("avp:2026:week-1")).toBeUndefined();
  });
});
