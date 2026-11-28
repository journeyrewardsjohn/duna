/**
 * H-REPORTS against every real migration in in-memory Postgres: the
 * database path of `operator.reports.overview` (services/reports/database.ts)
 * runs its real queries on a small seeded club. Proves the numbers for two
 * periods, money only for payments readers (absent, never zero, for a
 * coach), a coach's names limited to the people they coach, honest empty
 * states for a club with nothing yet, row drill-downs that add up to the
 * headline numbers, and that another club's rows never leak in.
 */
import * as schema from "@duna/db/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { createApiContext, scopesForRoles } from "../../context";
import { createCaller } from "../../router";

void schema;
const { pg, db } = createCatalogTestDatabase();
state.db = db;

const org = "a1000000-0000-4000-8000-000000000001";
const otherOrg = "a1000000-0000-4000-8000-000000000002";
const emptyOrg = "a1000000-0000-4000-8000-000000000003";
const owner = "a2000000-0000-4000-8000-000000000001";
const coach = "a2000000-0000-4000-8000-000000000002";
const p = [1, 2, 3, 4, 5].map((n) => `a3000000-0000-4000-8000-00000000000${n}`);
const outsider = "a3000000-0000-4000-8000-000000000009";
const program = "a4000000-0000-4000-8000-000000000001";
const otherProgram = "a4000000-0000-4000-8000-000000000002";
const s = (n: number) => `a5000000-0000-4000-8000-00000000000${n}`;
/** Friday 20 November 2026, noon UTC (the club's zone is UTC). */
const now = new Date("2026-11-20T12:00:00.000Z");

const ownerActor: ApiActor = {
  ...testActor(owner, org),
  roles: ["owner"],
  scopes: ["*"],
};
const staff = (
  personId: string,
  roles: Parameters<typeof scopesForRoles>[0],
  organizationId = org,
): ApiActor => ({
  ...testActor(personId, organizationId),
  roles,
  scopes: scopesForRoles(roles),
});
const coachActor = staff(coach, ["coach"]);
const accountant = staff(p[4]!, ["accountant"]);
const report = (
  actor: ApiActor,
  period: "this-month" | "last-month" = "this-month",
) =>
  createCaller(createApiContext({ actor, now })).operator.reports.overview({
    period,
  });

beforeAll(async () => {
  await applyAllMigrations(pg);
  const session = (
    id: string,
    title: string,
    startsAt: string,
    capacity: number,
    status = "completed",
    coachId: string | null = coach,
    programId = program,
  ) =>
    `('${id}', '${programId}', '${title}', '${id}', '${startsAt}', '${startsAt.replace("T18", "T19")}', 'UTC', '${status}', ${capacity}, ${coachId ? `'${coachId}'` : "NULL"})`;
  const reg = (sessionId: string, personId: string, status: string) =>
    `('${sessionId}', '${personId}', '${status}', '{}'::jsonb)`;
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone) VALUES
      ('${org}', 'reports-club', 'Reports Club', 'USD', 'UTC'),
      ('${otherOrg}', 'other-club', 'Other Club', 'USD', 'UTC'),
      ('${emptyOrg}', 'empty-club', 'Empty Club', 'USD', 'UTC');
    INSERT INTO people (id, display_name, handle) VALUES
      ('${owner}', 'Owner', 'r-owner'), ('${coach}', 'Coach', 'r-coach'),
      ('${p[0]}', 'Pat One', 'r-p1'), ('${p[1]}', 'Pat Two', 'r-p2'),
      ('${p[2]}', 'Lapsed Lee', 'r-p3'), ('${p[3]}', 'October Ola', 'r-p4'),
      ('${p[4]}', 'New Nia', 'r-p5'), ('${outsider}', 'Outsider', 'r-out');
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${org}', '${owner}', 'owner'), ('${org}', '${coach}', 'coach'),
      ('${emptyOrg}', '${owner}', 'owner');
    INSERT INTO organization_participants (organization_id, person_id, relationship, status, joined_at) VALUES
      ('${org}', '${p[0]}', 'player', 'active', '2026-01-10T00:00:00Z'),
      ('${org}', '${p[1]}', 'player', 'active', '2026-01-10T00:00:00Z'),
      ('${org}', '${p[2]}', 'player', 'active', '2026-01-10T00:00:00Z'),
      ('${org}', '${p[3]}', 'member', 'active', '2026-10-10T00:00:00Z'),
      ('${org}', '${p[4]}', 'player', 'active', '2026-11-05T00:00:00Z'),
      ('${otherOrg}', '${outsider}', 'player', 'active', '2026-11-06T00:00:00Z');
    INSERT INTO programs (id, organization_id, slug, title, kind, status) VALUES
      ('${program}', '${org}', 'weekly', 'Weekly', 'clinic', 'published'),
      ('${otherProgram}', '${otherOrg}', 'other', 'Other', 'clinic', 'published');
    INSERT INTO sessions (id, program_id, title, slug, starts_at, ends_at, timezone, status, capacity, coach_person_id) VALUES
      ${session(s(1), "Clinic", "2026-11-10T18:00:00.000Z", 4)},
      ${session(s(2), "Open play", "2026-11-12T18:00:00.000Z", 10, "completed", null)},
      ${session(s(3), "Clinic", "2026-10-15T18:00:00.000Z", 4)},
      ${session(s(4), "Rained off", "2026-11-14T18:00:00.000Z", 4, "cancelled")},
      ${session(s(5), "Clinic", "2026-12-03T18:00:00.000Z", 4, "registration-open")},
      ${session(s(6), "Clinic", "2026-09-20T18:00:00.000Z", 4)},
      ${session(s(7), "Elsewhere", "2026-11-11T18:00:00.000Z", 8, "completed", null, otherProgram)};
    INSERT INTO registrations (session_id, person_id, status, eligibility_decision) VALUES
      ${[
        reg(s(1), p[0]!, "confirmed"),
        reg(s(1), p[1]!, "checked-in"),
        reg(s(1), p[2]!, "cancelled"),
        reg(s(2), p[3]!, "confirmed"),
        reg(s(2), p[4]!, "waitlisted"),
        reg(s(3), p[0]!, "confirmed"),
        reg(s(3), p[1]!, "confirmed"),
        reg(s(3), p[2]!, "confirmed"),
        reg(s(4), p[0]!, "confirmed"),
        reg(s(5), p[1]!, "confirmed"),
        reg(s(6), p[2]!, "confirmed"),
        reg(s(7), outsider, "confirmed"),
      ].join(",\n")};
    INSERT INTO session_attendance (organization_id, session_id, person_id, status) VALUES
      ('${org}', '${s(1)}', '${p[0]}', 'attended'),
      ('${org}', '${s(1)}', '${p[1]}', 'no-show');
  `);
  const order = async (
    id: string,
    organizationId: string,
    status: string,
    createdAt: string,
    items: readonly [kind: string, amount: number][],
  ) => {
    const total = items.reduce((t, [, a]) => t + a, 0);
    await pg.exec(`
      INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, created_at)
        VALUES ('${id}', '${organizationId}', '${p[0]}', '${status}', 'USD', ${total}, ${total}, '${id}', '${createdAt}');
      ${items
        .map(
          ([kind, amount]) =>
            `INSERT INTO order_items (order_id, kind, description, quantity, unit_amount_minor, total_amount_minor) VALUES ('${id}', '${kind}', '${kind} line', 1, ${amount}, ${amount});`,
        )
        .join("\n")}
    `);
  };
  await order(
    "a6000000-0000-4000-8000-000000000001",
    org,
    "paid",
    "2026-11-10T10:00:00Z",
    [
      ["ticket", 3_000],
      ["catalog-plan", 10_000],
    ],
  );
  await order(
    "a6000000-0000-4000-8000-000000000002",
    org,
    "refunded",
    "2026-11-11T10:00:00Z",
    [["booking", 4_000]],
  );
  await order(
    "a6000000-0000-4000-8000-000000000003",
    org,
    "pending",
    "2026-11-12T10:00:00Z",
    [["ticket", 7_000]],
  );
  await order(
    "a6000000-0000-4000-8000-000000000004",
    org,
    "paid",
    "2026-10-15T10:00:00Z",
    [["ticket", 5_000]],
  );
  await order(
    "a6000000-0000-4000-8000-000000000005",
    otherOrg,
    "paid",
    "2026-11-10T10:00:00Z",
    [["ticket", 9_999]],
  );
}, 180_000);
afterAll(() => pg.close());

describe("operator.reports.overview on the database", () => {
  it("answers this month for an owner, money included", async () => {
    const r = await report(ownerActor);
    expect(r.period).toMatchObject({
      startsAt: "2026-11-01T00:00:00.000Z",
      endsAt: "2026-12-01T00:00:00.000Z",
      toDate: true,
    });
    expect(r.access).toEqual({ money: true, people: true });
    // Two sessions ran (the cancelled one and the other club's do not count).
    expect(r.activity).toMatchObject({
      sessions: 2,
      bookings: 3,
      previousBookings: 3,
      attendance: { attended: 1, noShows: 1 },
    });
    expect(r.filling).toMatchObject({
      capacity: 14,
      booked: 3,
      fillPercent: 21.4,
      previousFillPercent: 75,
    });
    expect(r.newPeople).toMatchObject({ count: 1, previousCount: 1 });
    expect(r.newPeople.rows?.map((row) => row.displayName)).toEqual([
      "New Nia",
    ]);
    expect(r.slipping.count).toBe(1);
    expect(r.slipping.rows).toEqual([
      expect.objectContaining({
        displayName: "Lapsed Lee",
        lastPlayedAt: "2026-10-15T18:00:00.000Z",
        daysQuiet: 35,
        sessionsBefore: 2,
      }),
    ]);
    // Paid and refunded orders count, before refunds; pending does not.
    expect(r.earnings).toMatchObject({
      currency: "USD",
      collectedMinor: 17_000,
      previousCollectedMinor: 5_000,
      bySource: [
        { source: "sessions", amountMinor: 3_000, sales: 1 },
        { source: "courts", amountMinor: 4_000, sales: 1 },
        { source: "memberships", amountMinor: 10_000, sales: 1 },
      ],
    });
  });

  it("drill-down rows add up to the headline numbers", async () => {
    const r = await report(ownerActor);
    expect(r.activity.rows).toHaveLength(r.activity.sessions);
    expect(r.activity.rows.reduce((t, row) => t + row.booked, 0)).toBe(
      r.activity.bookings,
    );
    expect(r.filling.rows.reduce((t, row) => t + row.capacity, 0)).toBe(
      r.filling.capacity,
    );
    expect(r.newPeople.rows).toHaveLength(r.newPeople.count);
    expect(r.slipping.rows).toHaveLength(r.slipping.count);
    expect(r.earnings!.rows.reduce((t, row) => t + row.amountMinor, 0)).toBe(
      r.earnings!.collectedMinor,
    );
    expect(
      r.earnings!.weekly.reduce((t, week) => t + week.amountMinor, 0),
    ).toBe(r.earnings!.collectedMinor);
    expect(r.activity.weekly.reduce((t, week) => t + week.bookings, 0)).toBe(
      r.activity.bookings,
    );
  });

  it("answers last month with its own comparison", async () => {
    const r = await report(ownerActor, "last-month");
    expect(r.period.toDate).toBe(false);
    expect(r.activity).toMatchObject({
      sessions: 1,
      bookings: 3,
      previousBookings: 1,
    });
    expect(r.activity.attendance).toBeUndefined();
    expect(r.filling.fillPercent).toBe(75);
    expect(r.newPeople.rows?.map((row) => row.displayName)).toEqual([
      "October Ola",
    ]);
    // As of 1 November, Lee last played 16 days earlier: not yet slipping.
    expect(r.slipping.count).toBe(0);
    expect(r.earnings).toMatchObject({
      collectedMinor: 5_000,
      previousCollectedMinor: 0,
    });
  });

  it("gives a coach no money at all, and only the people they coach", async () => {
    const r = await report(coachActor);
    expect(r.access).toEqual({ money: false, people: true });
    expect("earnings" in r).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/Minor|amount/);
    // Same club-wide counts as the owner.
    expect(r.activity.bookings).toBe(3);
    expect(r.newPeople.count).toBe(1);
    // Nia is new but not coached by them; Lee is.
    expect(r.newPeople.rowsScope).toBe("coached");
    expect(r.newPeople.rows).toEqual([]);
    expect(r.slipping.rows?.map((row) => row.displayName)).toEqual([
      "Lapsed Lee",
    ]);
  });

  it("gives an accountant money but no names", async () => {
    const r = await report(accountant);
    expect(r.earnings?.collectedMinor).toBe(17_000);
    expect(r.newPeople.rows).toBeUndefined();
    expect(r.slipping.rows).toBeUndefined();
  });

  it("answers an empty club with honest empty states, not errors", async () => {
    const r = await report({ ...ownerActor, organizationId: emptyOrg });
    expect(r.activity).toMatchObject({
      sessions: 0,
      bookings: 0,
      rows: [],
    });
    expect(r.activity.attendance).toBeUndefined();
    expect(r.filling.fillPercent).toBeUndefined();
    expect(r.newPeople).toMatchObject({ count: 0, rows: [] });
    expect(r.slipping).toMatchObject({ count: 0, rows: [] });
    expect(r.earnings).toMatchObject({
      collectedMinor: 0,
      bySource: [],
      rows: [],
    });
  });
});
