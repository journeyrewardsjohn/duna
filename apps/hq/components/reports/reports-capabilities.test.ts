import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The guard against shipping a dead end: a Reports switch turns on by
 * itself when its procedures appear in the API router, so if a switch is on
 * while its action still answers "isn't switched on yet", Reports would
 * offer a button that cannot work.
 */
const logged: string[] = [];

vi.mock("@duna/observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@duna/observability")>()),
  log: {
    info: (event: string) => logged.push(event),
    warn: (event: string) => logged.push(event),
    error: (event: string) => logged.push(event),
  },
  report: () => "reference",
}));
vi.mock("@/lib/api", () => ({
  getServerContext: async () => ({ requestId: "request-1" }),
}));
vi.mock("@/components/reports/reports-data", async () => {
  const { appRouter } = await import("@duna/api");
  const { capabilitiesFrom } = await import("./reports-capabilities");
  const paths = Object.keys(
    (appRouter as unknown as { _def: { procedures: object } })._def.procedures,
  );
  return {
    reportsContext: async () => ({ capabilities: capabilitiesFrom(paths) }),
    loadReports: async () => ({
      state: "ok",
      data: {
        period: {
          key: "this-month",
          label: "November 2026",
          startsAt: "2026-11-01T07:00:00.000Z",
          endsAt: "2026-12-01T08:00:00.000Z",
          previousStartsAt: "2026-10-01T07:00:00.000Z",
          previousEndsAt: "2026-11-01T07:00:00.000Z",
          toDate: true,
          timeZone: "America/Los_Angeles",
        },
        activity: { rows: [] },
        filling: { rows: [] },
        newPeople: { count: 0, previousCount: 0, truncated: false },
        slipping: { count: 0, truncated: false },
      },
    }),
  };
});

describe("Reports capability switches never lead to a dead end", () => {
  let paths: string[] = [];
  beforeAll(async () => {
    const { appRouter } = await import("@duna/api");
    paths = Object.keys(
      (appRouter as unknown as { _def: { procedures: object } })._def
        .procedures,
    );
  }, 120_000);

  it("matches what the API serves today", async () => {
    const { capabilitiesFrom } = await import("./reports-capabilities");
    expect(capabilitiesFrom(paths)).toEqual({ overview: true, export: true });
  });

  it("the export switch, when on, reaches the report and never answers 'needs API'", async () => {
    const { capabilitiesFrom } = await import("./reports-capabilities");
    const { exportReportAction } =
      await import("@/app/(next)/(hq)/reports/actions");
    expect(capabilitiesFrom(paths).export).toBe(true);
    const result = await exportReportAction({
      report: "activity",
      period: "this-month",
    });
    expect(logged).not.toContain("hq.reports.action_needs_api");
    expect(result.ok).toBe(true);
  });

  it("refuses a names file when the answer carries no names", async () => {
    const { exportReportAction } =
      await import("@/app/(next)/(hq)/reports/actions");
    const result = await exportReportAction({
      report: "new-people",
      period: "this-month",
    });
    expect(result).toMatchObject({ ok: false, code: "denied" });
  });

  it("refuses an earnings file when the answer carries no money", async () => {
    const { exportReportAction } =
      await import("@/app/(next)/(hq)/reports/actions");
    const result = await exportReportAction({
      report: "earnings",
      period: "this-month",
    });
    expect(result).toMatchObject({ ok: false, code: "denied" });
  });
});
