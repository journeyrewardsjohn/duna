/**
 * The registration deadline for team entries, against every real migration
 * in in-memory Postgres: a team still incomplete when registration closes is
 * withdrawn, every paid order on it is refunded, and its players are told; a
 * complete team is left alone; a second run changes nothing.
 */
import * as schema from "@duna/db/schema";
import { and, eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  teamEntryDeadline,
  withdrawIncompleteTeamEntries,
} from "../../event-operations-service";
import { live, seedOpenPayments, seedTournament } from "./live.test-support";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const minutes = (count: number) =>
  new Date(live.start.getTime() + count * 60_000);

async function entryFor(seed: number) {
  const captain = live.player("open", seed, 0);
  const [row] = await db
    .select({
      id: schema.teamEntries.id,
      status: schema.teamEntries.status,
      registrationId: schema.registrations.id,
      registrationStatus: schema.registrations.status,
      orderId: schema.registrations.orderId,
    })
    .from(schema.teamEntries)
    .innerJoin(
      schema.registrations,
      eq(schema.teamEntries.registrationId, schema.registrations.id),
    )
    .where(eq(schema.teamEntries.payingPersonId, captain));
  return row!;
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());

beforeEach(async () => {
  await seedTournament(pg, db);
  await seedOpenPayments(db);
  // Seed 1 is complete: every teammate accepted and every spot paid.
  const complete = await entryFor(1);
  await db
    .update(schema.teamEntries)
    .set({ status: "ready", claimedAt: live.now })
    .where(eq(schema.teamEntries.id, complete.id));
});

describe("team entry registration deadline", () => {
  it("falls back to the start of play when no close is configured", () => {
    expect(
      teamEntryDeadline({ registrationSettings: null, startsAt: live.start }),
    ).toEqual(live.start);
    expect(
      teamEntryDeadline({
        registrationSettings: {
          registrationClosesAt: "2026-12-04T17:00:00.000Z",
        },
        startsAt: live.start,
      }),
    ).toEqual(new Date("2026-12-04T17:00:00.000Z"));
  });

  it("leaves every team alone before registration closes", async () => {
    const result = await withdrawIncompleteTeamEntries({ now: minutes(-1) });
    expect(result).toEqual({
      withdrawn: 0,
      clubRefundTeamEntryIds: [],
      failedTeamEntryIds: [],
    });
    expect((await entryFor(2)).status).toBe("assembling");
  });

  it("withdraws and refunds an incomplete team at the deadline, once", async () => {
    const incomplete = await entryFor(2);
    const result = await withdrawIncompleteTeamEntries({ now: minutes(1) });
    expect(result.failedTeamEntryIds).toEqual([]);
    expect(result.withdrawn).toBeGreaterThan(0);

    const after = await entryFor(2);
    expect(after.status).toBe("expired");
    expect(after.registrationStatus).toBe("refunded");
    // The seed's orders were paid outside Duna Pay: the club refunds them,
    // and the sweep says which entries need that.
    expect(incomplete.orderId).toBeTruthy();
    expect(result.clubRefundTeamEntryIds).toContain(incomplete.id);

    const told = await db
      .select()
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.recipientPersonId, live.player("open", 2, 0)),
          eq(schema.messages.kind, "event-team-withdrawn"),
        ),
      );
    expect(told).toHaveLength(1);
    expect(told[0]!.body).toContain(
      "You paid $84 outside Duna Pay, so the club will refund that to you directly.",
    );

    // A complete team keeps its place.
    expect((await entryFor(1)).status).toBe("ready");

    // Running again changes nothing and sends nothing new.
    const again = await withdrawIncompleteTeamEntries({ now: minutes(2) });
    expect(again.withdrawn).toBe(0);
    const toldAgain = await db
      .select()
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.recipientPersonId, live.player("open", 2, 0)),
          eq(schema.messages.kind, "event-team-withdrawn"),
        ),
      );
    expect(toldAgain).toHaveLength(1);
  });
});
