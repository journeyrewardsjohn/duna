import type { PersonRole } from "@duna/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoActor } from "../context";
import { reportsOverviewSchema } from "../contracts/reports";
import { createCaller } from "../router";
import { composeReports, earningSource } from "../services/reports/compose";
import { reportPeriod, weeksOf } from "../services/reports/period";

// A fixed Thursday afternoon in Los Angeles (the demo club's zone).
const NOW = new Date("2026-11-26T22:00:00.000Z");

function callerFor(roles: readonly PersonRole[]) {
  return createCaller({
    actor: createDemoActor([...roles]),
    requestId: crypto.randomUUID(),
    now: NOW,
  });
}

describe("operator.reports.overview (demo data)", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("answers an owner with every report, money and names included", async () => {
    const report = await callerFor(["owner"]).operator.reports.overview({
      period: "this-month",
    });
    expect(reportsOverviewSchema.parse(report)).toEqual(report);
    expect(report.period.label).toBe("November 2026");
    expect(report.period.toDate).toBe(true);
    expect(report.access).toEqual({ money: true, people: true });
    expect(report.activity.bookings).toBeGreaterThan(0);
    expect(report.filling.fillPercent).toBeGreaterThan(0);
    expect(report.newPeople.rows?.map((row) => row.displayName)).toEqual(
      expect.arrayContaining(["Ava Patel", "Elena Patel"]),
    );
    expect(report.slipping.rows?.map((row) => row.displayName)).toEqual([
      "Noah Martinez",
    ]);
    expect(report.earnings?.bySource.map((row) => row.source)).toEqual([
      "sessions",
      "courts",
      "memberships",
    ]);
  });

  it("gives a coach participation and attendance, with no money at all", async () => {
    const report = await callerFor(["coach"]).operator.reports.overview({
      period: "this-month",
    });
    expect(report.access).toEqual({ money: false, people: true });
    expect("earnings" in report).toBe(false);
    expect(JSON.stringify(report)).not.toMatch(/Minor|amount|\$/);
    expect(report.activity.attendance).toBeDefined();
    // A coach's named rows are the people they coach.
    expect(report.newPeople.rowsScope).toBe("coached");
    expect(report.newPeople.rows?.map((row) => row.displayName)).toEqual([
      "Ava Patel",
    ]);
  });

  it("gives an accountant money but no names", async () => {
    const report = await callerFor(["accountant"]).operator.reports.overview({
      period: "last-month",
    });
    expect(report.access).toEqual({ money: true, people: false });
    expect(report.earnings).toBeDefined();
    expect(report.newPeople.rows).toBeUndefined();
    expect(report.slipping.rows).toBeUndefined();
    expect(report.newPeople.count).toBeGreaterThanOrEqual(0);
  });

  it("refuses roles without reports:read", async () => {
    await expect(
      callerFor(["front-desk"]).operator.reports.overview({
        period: "this-month",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      callerFor(["scorekeeper"]).operator.reports.overview({
        period: "this-month",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("report periods", () => {
  const zone = "America/Los_Angeles";

  it("starts a month at local midnight on the 1st", () => {
    const period = reportPeriod("this-month", NOW, zone);
    expect(period.startsAt).toBe("2026-11-01T07:00:00.000Z");
    expect(period.endsAt).toBe("2026-12-01T08:00:00.000Z");
    expect(period.previousStartsAt).toBe("2026-10-01T07:00:00.000Z");
  });

  it("starts a week on Monday and lists its weeks", () => {
    const period = reportPeriod("this-week", NOW, zone);
    expect(period.startsAt).toBe("2026-11-23T08:00:00.000Z");
    expect(weeksOf(period)).toEqual(["2026-11-23T08:00:00.000Z"]);
  });

  it("closes last month, which is no longer to date", () => {
    const period = reportPeriod("last-month", NOW, zone);
    expect(period.label).toBe("October 2026");
    expect(period.toDate).toBe(false);
  });
});

describe("composeReports", () => {
  const period = reportPeriod("this-month", NOW, "UTC");
  const facts = {
    club: { members: 3, courts: 2, paymentsReady: true, currency: "USD" },
    sessions: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        title: "Clinic",
        startsAt: "2026-11-10T18:00:00.000Z",
        capacity: 4,
        status: "completed",
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        title: "Cancelled clinic",
        startsAt: "2026-11-11T18:00:00.000Z",
        capacity: 4,
        status: "cancelled",
      },
    ],
    registrations: [
      {
        sessionId: "00000000-0000-4000-8000-000000000001",
        personId: "a",
        status: "confirmed",
      },
      {
        sessionId: "00000000-0000-4000-8000-000000000001",
        personId: "b",
        status: "waitlisted",
      },
      {
        sessionId: "00000000-0000-4000-8000-000000000002",
        personId: "c",
        status: "confirmed",
      },
    ],
    attendance: [],
    joined: [],
    plays: [],
  } as const;

  it("counts only places held in sessions that ran", () => {
    const report = composeReports({
      period,
      now: NOW,
      facts,
      audience: { money: false, people: "none" },
    });
    expect(report.activity.bookings).toBe(1);
    expect(report.activity.sessions).toBe(1);
    expect(report.filling.fillPercent).toBe(25);
    // Nothing recorded: attendance is absent, not zero.
    expect(report.activity.attendance).toBeUndefined();
  });

  it("says fill is unavailable when nothing with places ran", () => {
    const report = composeReports({
      period,
      now: NOW,
      facts: { ...facts, sessions: [] },
      audience: { money: true, people: "club" },
    });
    expect(report.filling.fillPercent).toBeUndefined();
    // Money access without sales facts still sends no invented zero.
    expect(report.earnings).toBeUndefined();
  });

  it("files order lines under what was sold", () => {
    expect(earningSource("catalog-plan")).toBe("memberships");
    expect(earningSource("booking")).toBe("courts");
    expect(earningSource("ticket")).toBe("sessions");
    expect(earningSource("catalog-product")).toBe("shop");
    expect(earningSource("gift")).toBe("other");
  });
});
