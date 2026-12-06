/**
 * An open match created at a club court where every player, the host
 * included, pays a place (docs/product/shared-bookings.md, section C).
 * In-memory Postgres with all migrations; the processor is faked; the
 * court's rate and availability are stubbed at the court-checkout seam.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({
  db: null as unknown,
  stripe: null as unknown,
  free: true,
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));
vi.mock("stripe", () => ({
  default: class MockStripe {
    constructor() {
      return new Proxy(
        {},
        {
          get: (_target, property) =>
            (state.stripe as { client: Record<string | symbol, unknown> })
              .client[property],
        },
      );
    }
  },
}));
const venue = "70000000-0000-4000-8000-0000000000d1";
const court = "70000000-0000-4000-8000-0000000000d2";
vi.mock("../../court-checkout", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkoutResource: async () => ({
    courtId: court,
    courtName: "Court 1",
    venueId: venue,
    venueName: "Bay Courts",
    timezone: "UTC",
    organizationId: "10000000-0000-4000-8000-000000000001",
    durationOptionsMinutes: [60, 90],
  }),
  loadCourtAvailability: async () => ({
    slots: state.free
      ? [{ courtId: court, localStartsAt: "2026-12-12T18:00" }]
      : [],
  }),
  // $70.01 for the slot: a place for four is $17.51 (rounded up).
  priceCourtRate: async () => ({
    amountMinor: 7001,
    currency: "USD",
    rateUnitMinutes: 60,
    planId: "p",
    planName: "Standard",
    priceKind: "public",
  }),
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import { joinPickup } from "../../commerce";
import {
  createFakeStripe,
  type FakeStripe,
} from "../../native-checkout.test-support";
import { processStripeWebhook } from "../../webhooks";
import { processWorkflowJobById } from "../../workflows";
import { listMySharedNotices } from "./notices";
import {
  createOpenMatch,
  processOpenMatches,
  quoteOpenMatch,
} from "./open-match";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, players } = academy;
const host = players[0]!;
const startsAt = new Date("2026-12-12T18:00:00.000Z");
const before = (hours: number) =>
  new Date(startsAt.getTime() - hours * 3_600_000);
let fake: FakeStripe;
let sequence = 0;
const nextId = (prefix: string) => `${prefix}_${(sequence += 1)}`;
async function one<T>(text: string, parameters: unknown[] = []) {
  return (await pg.query<T>(text, parameters)).rows[0]!;
}

/** A player pays their place: a held place, then the processor's event. */
async function payPlace(pickupSessionId: string, person: string, at: Date) {
  const orderId = crypto.randomUUID();
  const intent = (await fake.client.paymentIntents.create({
    amount: 1751,
    currency: "usd",
    metadata: { dunaOrderId: orderId },
  })) as { id: string };
  await pg.query(
    `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, checkout_surface, stripe_payment_intent_id, expires_at)
     VALUES ($1, $2, $3, 'pending', 'USD', 1751, 1751, $4, 'native', $5, $6)`,
    [
      orderId,
      org,
      person,
      nextId("place"),
      intent.id,
      new Date(at.getTime() + 1_800_000),
    ],
  );
  const held = await joinPickup({
    actor: testActor(person),
    pickupSessionId,
    orderId,
    holdExpiresAt: new Date(at.getTime() + 2_100_000),
    requestId: nextId("join"),
    now: at,
  });
  expect(held.status).toBe("pending");
  const received = await processStripeWebhook({
    id: nextId("evt"),
    type: "payment_intent.succeeded",
    created: Math.floor(at.getTime() / 1_000),
    data: { object: fake.confirmInSheet(intent.id) },
  } as unknown as Parameters<typeof processStripeWebhook>[0]);
  await processWorkflowJobById(
    received.workflowJobId!,
    new Date(Date.now() + 1_000),
  );
  return orderId;
}

const courtOf = (id: string) =>
  one<{ state: string; hold_until: Date | null }>(
    "select state, hold_until from open_match_courts where pickup_session_id = $1",
    [id],
  );

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_live_example";
  fake = createFakeStripe();
  state.stripe = fake;
  state.free = true;
  await seedAcademy(pg);
  await pg.query(
    `INSERT INTO venues (id, organization_id, slug, name, timezone, status)
     VALUES ($1, $2, 'bay-d', 'Bay Courts', 'UTC', 'active') ON CONFLICT DO NOTHING`,
    [venue, org],
  );
  await pg.query(
    `INSERT INTO courts (id, venue_id, name, qr_token) VALUES ($1, $2, 'Court 1', 'court-d1') ON CONFLICT DO NOTHING`,
    [court, venue],
  );
  await pg.query("delete from court_bookings where venue_id = $1", [venue]);
  await pg.query("delete from pickup_sessions where venue_id = $1", [venue]);
  for (const person of players) {
    await pg.query(
      `INSERT INTO ratings (person_id, discipline, display, mu, phi, sigma, confidence, current_52_week_peak)
       VALUES ($1, 'beach-2s', 3.5, 1500, 200, 0.06, 'Provisional', 3.5) ON CONFLICT DO NOTHING`,
      [person],
    );
  }
});

afterAll(async () => {
  await pg.close();
});

describe("C: an open match at a club court, every player paying a place", () => {
  const create = (now: Date) =>
    createOpenMatch({
      actor: testActor(host),
      courtId: court,
      localStartsAt: "2026-12-12T18:00",
      durationMinutes: 90,
      format: "2s",
      ratingMinimum: 3,
      ratingMaximum: 4,
      traceId: "create",
      now,
    });

  it("prices a place as the court's rate over the players needed, rounded up, and lists the match with no court held", async () => {
    expect(
      await quoteOpenMatch({
        actor: testActor(host),
        courtId: court,
        localStartsAt: "2026-12-12T18:00",
        durationMinutes: 90,
        format: "2s",
      }),
    ).toMatchObject({
      placePriceMinor: 1751,
      courtRateMinor: 7001,
      requiredPlayers: 4,
      halfHoldHours: 12,
      lastSeatHoldHours: 4,
      autoCancelHours: 1,
    });
    const created = await create(before(72));
    expect(created).toMatchObject({
      placePriceMinor: 1751,
      requiredPlayers: 4,
    });
    expect(
      await one(
        "select visibility, status, capacity, cost_minor, organization_id from pickup_sessions where id = $1",
        [created.pickupSessionId],
      ),
    ).toEqual({
      visibility: "public",
      status: "active",
      capacity: 4,
      cost_minor: 1751,
      organization_id: org,
    });
    expect((await courtOf(created.pickupSessionId)).state).toBe("not-held");
    // Nobody is in until they pay: the host has no free place.
    expect(
      (
        await pg.query(
          "select 1 from pickup_participants where pickup_session_id = $1",
          [created.pickupSessionId],
        )
      ).rows,
    ).toHaveLength(0);
    state.free = false;
    await expect(create(before(72))).rejects.toThrow(/no longer free/);
  });

  it("holds, then locks the court as the host and three players pay their places", async () => {
    const { pickupSessionId } = await create(before(72));
    await payPlace(pickupSessionId, host, before(70));
    expect((await courtOf(pickupSessionId)).state).toBe("not-held");
    // The second paid place holds the court at once (no wait for the job).
    await payPlace(pickupSessionId, players[1]!, before(60));
    expect(await courtOf(pickupSessionId)).toMatchObject({
      state: "held",
      hold_until: before(12),
    });
    await payPlace(pickupSessionId, players[2]!, before(50));
    expect(await courtOf(pickupSessionId)).toMatchObject({
      state: "held",
      hold_until: before(4),
    });
    await payPlace(pickupSessionId, players[3]!, before(40));
    expect((await courtOf(pickupSessionId)).state).toBe("locked");
    expect(
      await one(
        "select status, court_id from court_bookings where venue_id = $1 and status in ('held', 'confirmed')",
        [venue],
      ),
    ).toEqual({ status: "confirmed", court_id: court });
    expect(
      (await listMySharedNotices({ personId: host, now: before(40) })).map(
        (notice) => notice.kind,
      ),
    ).toEqual(["court-locked", "court-held", "court-held"]);
  });

  it("cancels an unfilled match an hour before and refunds every place, the host's too", async () => {
    const { pickupSessionId } = await create(before(72));
    await payPlace(pickupSessionId, host, before(70));
    await payPlace(pickupSessionId, players[1]!, before(60));
    await payPlace(pickupSessionId, players[2]!, before(50));
    await processOpenMatches({ now: before(1) });
    expect((await courtOf(pickupSessionId)).state).toBe("cancelled");
    const refunds = fake.callsTo("refunds.create");
    expect(refunds).toHaveLength(3);
    expect(refunds.every((call) => call.params.amount === 1751)).toBe(true);
    await processOpenMatches({ now: before(0.5) });
    expect(fake.callsTo("refunds.create")).toHaveLength(3);
  });
});
