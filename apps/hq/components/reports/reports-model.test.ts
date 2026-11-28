import type { ReportsOverview } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  activityHeadline,
  attendanceLine,
  changeVersus,
  earningsHeadline,
  fillBySeries,
  fillingHeadline,
  niceTicks,
  periodFrom,
  reportTable,
  slippingHeadline,
  toCsv,
} from "./reports-model";

const period: ReportsOverview["period"] = {
  key: "this-month",
  label: "November 2026",
  startsAt: "2026-11-01T07:00:00.000Z",
  endsAt: "2026-12-01T08:00:00.000Z",
  previousStartsAt: "2026-10-01T07:00:00.000Z",
  previousEndsAt: "2026-11-01T07:00:00.000Z",
  toDate: true,
  timeZone: "America/Los_Angeles",
};

const session = (title: string, booked: number, capacity: number) => ({
  sessionId: `00000000-0000-4000-8000-00000000000${booked}`,
  title,
  startsAt: "2026-11-10T02:00:00.000Z",
  booked,
  capacity,
});

function report(overrides: Partial<ReportsOverview> = {}): ReportsOverview {
  const rows = [session("Clinic", 9, 10), session("Juniors", 3, 10)];
  return {
    period,
    generatedAt: "2026-11-26T22:00:00.000Z",
    access: { money: false, people: true },
    club: { members: 10, courts: 2, paymentsReady: true },
    activity: {
      bookings: 12,
      previousBookings: 10,
      sessions: 2,
      weekly: [{ startsAt: "2026-11-09T08:00:00.000Z", bookings: 12 }],
      rows,
      truncated: false,
    },
    filling: {
      capacity: 20,
      booked: 12,
      fillPercent: 60,
      rows,
      truncated: false,
    },
    newPeople: {
      count: 1,
      previousCount: 0,
      rows: [
        {
          personId: "10000000-0000-4000-8000-000000000203",
          displayName: "=Ava Patel",
          joinedAt: "2026-11-19T20:00:00.000Z",
          relationship: "player",
        },
      ],
      rowsScope: "club",
      truncated: false,
    },
    slipping: { count: 0, rows: [], rowsScope: "club", truncated: false },
    ...overrides,
  };
}

describe("reports model", () => {
  it("falls back to this month for an unknown period", () => {
    expect(periodFrom("last-month")).toBe("last-month");
    expect(periodFrom("forever")).toBe("this-month");
    expect(periodFrom(undefined)).toBe("this-month");
  });

  it("writes headlines in plain words with the comparison", () => {
    expect(activityHeadline(report())).toBe(
      "12 places booked across 2 sessions this month, 20% more than October.",
    );
    expect(fillingHeadline(report())).toBe(
      "Sessions were 60% full this month. Clinic fills best (90%); Juniors has the most room (30%).",
    );
    expect(slippingHeadline(report())).toMatch(/^No regulars/);
  });

  it("says unavailable instead of zero", () => {
    const empty = report({
      filling: { capacity: 0, booked: 0, rows: [], truncated: false },
    });
    expect(fillingHeadline(empty)).toMatch(/no fill to show/);
    expect(attendanceLine(report())).toMatch(/not recorded/);
    // No money in the answer: no earnings headline at all.
    expect(earningsHeadline(report())).toBeUndefined();
    // A previous period of nothing has no percentage change.
    expect(changeVersus(3, 0, "October")).toBe("");
  });

  it("groups a weekly session into one line, fullest first", () => {
    expect(
      fillBySeries([
        session("Clinic", 9, 10),
        session("Clinic", 7, 10),
        session("Juniors", 3, 10),
      ]).map((row) => [row.title, row.percent]),
    ).toEqual([
      ["Clinic", 80],
      ["Juniors", 30],
    ]);
  });

  it("makes even axis ticks that cover the largest value", () => {
    expect(niceTicks(47)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it("builds CSV only from rows the answer carries, safe for spreadsheets", () => {
    const table = reportTable(report(), "new-people")!;
    expect(toCsv([table.header, ...table.rows])).toBe(
      "Name,Joined,As,First session\r\n'=Ava Patel,2026-11-19,player,",
    );
    // No money for this viewer: no earnings file at all.
    expect(reportTable(report(), "earnings")).toBeUndefined();
    // No names for this viewer: no people file.
    expect(
      reportTable(
        report({
          newPeople: { count: 1, previousCount: 0, truncated: false },
        }),
        "new-people",
      ),
    ).toBeUndefined();
  });
});
