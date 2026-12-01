import { describe, expect, it } from "vitest";
import {
  blockReason,
  comingWords,
  countsByDay,
  dayCountWords,
  entriesOn,
  filterEntries,
  minuteRange,
  monthWeeks,
  nearestWeather,
  rowView,
  shiftDate,
  shiftMonth,
  statusWords,
  stepDate,
  weatherView,
  weekOf,
} from "./calendar-model";
import type { ProCalendarEntry } from "./calendar-types";
import { previewCalendarEntries } from "./preview-calendar";

const TZ = "America/Los_Angeles";

const entry = (over: Partial<ProCalendarEntry> = {}): ProCalendarEntry => ({
  id: "e1",
  sourceType: "session",
  title: "Serve clinic",
  startsAt: "2026-12-01T18:00:00.000Z",
  endsAt: "2026-12-01T19:00:00.000Z",
  timezone: TZ,
  status: "scheduled",
  kind: "clinic",
  venueName: "Pier",
  courtId: "40000000-0000-4000-8000-000000000001",
  courtName: "Court 2",
  coachPersonId: "50000000-0000-4000-8000-000000000001",
  coachName: "Coach Sam",
  participantCount: 4,
  capacity: 8,
  color: "transparent",
  draggable: true,
  attendees: [],
  equipment: [],
  ...over,
});

describe("the days a view shows", () => {
  it("moves by days across months and years", () => {
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("a week is Sunday to Saturday around the day", () => {
    expect(weekOf("2026-12-01")).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
  });

  it("a month is whole weeks that cover it", () => {
    const weeks = monthWeeks("2026-12-15");
    expect(weeks).toHaveLength(5);
    expect(weeks[0]![0]).toEqual({
      date: "2026-11-29",
      day: 29,
      inMonth: false,
    });
    expect(weeks.at(-1)!.at(-1)!.date).toBe("2027-01-02");
    expect(weeks.flat().filter((cell) => cell.inMonth)).toHaveLength(31);
    // February 2026 starts on a Sunday: four weeks, no empty fifth.
    expect(monthWeeks("2026-02-10")).toHaveLength(4);
  });

  it("steps a week in Agenda and Week, a month in Month", () => {
    expect(stepDate("2026-12-01", "agenda", 1)).toBe("2026-12-08");
    expect(stepDate("2026-12-01", "week", -1)).toBe("2026-11-24");
    expect(stepDate("2026-12-01", "month", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-01-31", 1)).toBe("2026-02-28");
  });
});

describe("what falls on a day", () => {
  const early = entry({ id: "a", startsAt: "2026-12-01T16:00:00.000Z" });
  const late = entry({ id: "b", startsAt: "2026-12-02T03:00:00.000Z" });
  const next = entry({ id: "c", startsAt: "2026-12-02T18:00:00.000Z" });

  it("uses the club's time zone, earliest first", () => {
    // 03:00 UTC on the 2nd is 7 PM on the 1st in Los Angeles.
    expect(
      entriesOn([late, next, early], "2026-12-01", TZ).map((item) => item.id),
    ).toEqual(["a", "b"]);
    expect(countsByDay([early, late, next], TZ).get("2026-12-01")).toBe(2);
    expect(countsByDay([early, late, next], TZ).get("2026-12-02")).toBe(1);
  });

  it("filters to what has a court or a coach", () => {
    const noCourt = entry({ id: "n", courtId: undefined });
    const noCoach = entry({ id: "m", coachPersonId: undefined });
    expect(filterEntries([noCourt, noCoach], "all")).toHaveLength(2);
    expect(
      filterEntries([noCourt, noCoach], "courts").map((e) => e.id),
    ).toEqual(["m"]);
    expect(
      filterEntries([noCourt, noCoach], "coaches").map((e) => e.id),
    ).toEqual(["n"]);
  });

  it("says a count in words", () => {
    expect(dayCountWords(0)).toBe("nothing scheduled");
    expect(dayCountWords(1)).toBe("1 on the calendar");
    expect(dayCountWords(3)).toBe("3 on the calendar");
  });
});

describe("a calendar row", () => {
  it("says the time, the kind, the place, the coach and who is coming", () => {
    const row = rowView(entry(), TZ, {
      startsAt: "2026-12-01T18:00:00.000Z",
      icon: "clear",
      temperatureC: 20,
    });
    expect(row).toMatchObject({
      start: "10:00 AM",
      end: "11:00 AM",
      kind: "Clinic",
      title: "Serve clinic",
      meta: "Court 2 · Coach Sam · 4 of 8 coming",
      blocked: false,
      opens: "session",
      icon: "schedule",
    });
    expect(row.spoken).toBe(
      "10:00 AM to 11:00 AM. Clinic. Serve clinic. Court 2, Coach Sam, 4 of 8 coming. Clear, 68°",
    );
  });

  it("a block says its state and opens the details", () => {
    const row = rowView(
      entry({
        sourceType: "operator-block",
        status: "maintenance",
        kind: undefined,
        coachName: undefined,
      }),
      TZ,
    );
    expect(row).toMatchObject({
      kind: "Maintenance",
      meta: "Court 2 · Maintenance",
      blocked: true,
      opens: "details",
      icon: "block",
    });
  });

  it("never writes an empty count as 0/0", () => {
    expect(comingWords({ participantCount: 0, capacity: 0 })).toBe("Open");
    expect(comingWords({ participantCount: 3, capacity: 0 })).toBe("3 coming");
    expect(comingWords({ participantCount: 0, capacity: 8 })).toBe(
      "0 of 8 coming",
    );
    expect(statusWords("payment-pending")).toBe("Payment pending");
  });

  /**
   * Money visibility (docs/product/money-visibility.md): a coach and a
   * scorer see no club money. The calendar shows no amount to anyone: even
   * an answer that carried prices derives none.
   */
  it.each(["coach", "scorekeeper"])(
    "a %s's calendar row derives no amount, whatever the answer carried",
    (role) => {
      const withMoney = {
        ...entry({
          attendees: [
            {
              displayName: "Ana Diaz",
              isMinor: false,
              status: "paid",
            } as ProCalendarEntry["attendees"][number],
          ],
        }),
        // Fields a wider answer might carry; the row must not read them.
        viewerRole: role,
        priceCents: 4500,
        priceDisplay: "$45.00",
        revenueCents: 18000,
        amountDue: "$90.00",
      } as ProCalendarEntry;
      const row = rowView(withMoney, TZ);
      const text = Object.values(row).join(" ");
      expect(text).not.toMatch(/[$€£]|\b45\b|\b4500\b|18000|\b90\b/);
      expect(text).not.toMatch(/price|revenue|amount|paid|owed|due/i);
      expect(Object.keys(row).sort()).toEqual(
        [
          "blocked",
          "end",
          "icon",
          "id",
          "kind",
          "meta",
          "opens",
          "spoken",
          "start",
          "title",
        ].sort(),
      );
    },
  );

  it("the preview calendar carries no amount either", () => {
    const text = JSON.stringify(previewCalendarEntries(TZ, Date.now()));
    expect(text).not.toMatch(/[$€£]|price|cents|amount/i);
  });
});

describe("the forecast", () => {
  const hourly = [
    { startsAt: "2026-12-01T16:00:00.000Z", icon: "rain", temperatureC: 10 },
    { startsAt: "2026-12-01T18:00:00.000Z", icon: "fog", temperatureC: 12 },
  ];
  it("takes the point nearest the start", () => {
    expect(nearestWeather(hourly, "2026-12-01T17:40:00.000Z")?.icon).toBe(
      "fog",
    );
    expect(nearestWeather([], "2026-12-01T17:40:00.000Z")).toBeUndefined();
    expect(
      nearestWeather(undefined, "2026-12-01T17:40:00.000Z"),
    ).toBeUndefined();
  });
  it("is a mark with words, or words alone", () => {
    expect(weatherView(hourly[0])).toEqual({
      glyph: "rain",
      words: "Rain, 50°",
    });
    expect(weatherView(hourly[1])).toEqual({ glyph: null, words: "Fog, 54°" });
    expect(weatherView({ startsAt: hourly[0]!.startsAt })).toEqual({
      glyph: null,
      words: "Cloudy",
    });
    expect(weatherView(undefined)).toBeNull();
  });
});

describe("blocking time", () => {
  it("writes a weekly block's hours as clock times", () => {
    expect(minuteRange(720, 900)).toBe("12:00 PM – 3:00 PM");
  });
  it("saves a reason when none was typed", () => {
    expect(blockReason("  Lunch ", "blocked")).toBe("Lunch");
    expect(blockReason("", "blocked")).toBe("Blocked by the organization.");
    expect(blockReason(" ", "maintenance")).toBe(
      "Facility maintenance window.",
    );
  });
});
