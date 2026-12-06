/**
 * Shared court bookings under the owner guarantee (docs/product/
 * shared-bookings.md, section A), every rule against an in-memory Postgres
 * with all migrations, the payment processor faked at the `stripe` module
 * seam and a clock the test controls. Nothing reaches a real provider.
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

import { SHARED_BOOKING_DEFAULTS, shareDeadline } from "@duna/core";
import { sharedBookingTerms } from "@duna/db";
import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import {
  createFakeStripe,
  type FakeStripe,
} from "../../native-checkout.test-support";
import { refundUnfilledSplitBookings } from "../../split-bookings";
import { processStripeWebhook } from "../../webhooks";
import { processWorkflowJobById } from "../../workflows";
import { SharedBookingError } from "./errors";
import { deliverDueSharedNotices, listMySharedNotices } from "./notices";
import {
  deskShareQuote,
  nudgeUnpaidPlayers,
  queueOwnerSummaries,
  recordDeskSharePayment,
  reconcileSettlement,
  removeSharedBookingPlayer,
  settleDueSharedBookings,
  startSettlementPayment,
  waiveSharedBookingBalance,
} from "./settlement";
import {
  assertNoBalanceOwed,
  saveSharedBookingSettings,
  sharedBookingTermsRow,
} from "./terms";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, players } = academy;
const owner = players[0]!;
const venue = "70000000-0000-4000-8000-0000000000b1";
const court = "70000000-0000-4000-8000-0000000000b2";
/** Friday 11 December 2026, 6:00 PM to 7:30 PM in Los Angeles. */
const startsAt = new Date("2026-12-12T02:00:00.000Z");
const endsAt = new Date("2026-12-12T03:30:00.000Z");
const deadline = shareDeadline(endsAt);
const booked = new Date("2026-12-08T20:00:00.000Z");
const minutes = (base: Date, count: number) =>
  new Date(base.getTime() + count * 60_000);
const hours = (base: Date, count: number) => minutes(base, count * 60);

let fake: FakeStripe;
let sequence = 0;
const nextId = (prefix: string) => `${prefix}_${(sequence += 1)}`;

async function rows<T>(text: string, parameters: unknown[] = []) {
  return (await pg.query<T>(text, parameters)).rows;
}
async function one<T>(text: string, parameters: unknown[] = []) {
  return (await rows<T>(text, parameters))[0]!;
}

/** A processor event as it arrives: stored by the route, run by its job. */
async function deliver(
  type: string,
  object: Record<string, unknown>,
  at: Date,
  eventId = nextId("evt"),
): Promise<string | undefined> {
  const received = await processStripeWebhook({
    id: eventId,
    type,
    created: Math.floor(at.getTime() / 1_000),
    data: { object },
  } as unknown as Parameters<typeof processStripeWebhook>[0]);
  if (!received.workflowJobId) return undefined;
  return (
    await processWorkflowJobById(
      received.workflowJobId,
      new Date(Date.now() + 1_000),
    )
  )?.status;
}

interface Shared {
  readonly bookingId: string;
  readonly ownerOrderId: string;
  readonly ownerIntentId: string;
  readonly participants: readonly string[];
}

/**
 * Four friends share an $80.00 court: the owner and three invited players
 * at $20.00 each. The booking is held, as checkout leaves it, until the
 * owner's own payment lands.
 */
async function sharedBooking(
  options: { readonly legacy?: boolean; readonly ownerPays?: boolean } = {},
): Promise<Shared> {
  const bookingId = crypto.randomUUID();
  const ownerOrderId = crypto.randomUUID();
  await pg.query(
    `INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, hold_expires_at, payment_mode, total_amount_minor, funded_amount_minor, participant_target, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'held', $8, 'split', 8000, 0, 4, $9)`,
    [
      bookingId,
      org,
      venue,
      court,
      owner,
      startsAt,
      endsAt,
      minutes(booked, 35),
      nextId("booking"),
    ],
  );
  const intent = (await fake.client.paymentIntents.create({
    amount: 2000,
    currency: "usd",
    customer: "cus_owner",
    setup_future_usage: options.legacy ? undefined : "off_session",
    metadata: { dunaOrderId: ownerOrderId, dunaBookingId: bookingId },
  })) as { id: string };
  await pg.query(
    `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, fee_total_minor, total_minor, idempotency_key, checkout_surface, stripe_payment_intent_id, expires_at)
     VALUES ($1, $2, $3, 'pending', 'USD', 1900, 100, 2000, $4, 'native', $5, $6)`,
    [
      ownerOrderId,
      org,
      owner,
      nextId("owner-order"),
      intent.id,
      minutes(booked, 30),
    ],
  );
  const participants: string[] = [];
  for (const [index, person] of players.slice(0, 4).entries()) {
    const id = crypto.randomUUID();
    participants.push(id);
    await pg.query(
      `INSERT INTO court_booking_participants (id, booking_id, person_id, invite_token, role, status, share_amount_minor, order_id)
       VALUES ($1, $2, $3, $4, $5, $6, 2000, $7)`,
      [
        id,
        bookingId,
        person,
        nextId("tok"),
        index === 0 ? "organizer" : "player",
        index === 0 ? "payment-pending" : "invited",
        index === 0 ? ownerOrderId : null,
      ],
    );
  }
  if (!options.legacy) {
    await (db as unknown as ReturnType<typeof import("@duna/db").getDatabase>)
      .insert(sharedBookingTerms)
      .values({
        ...sharedBookingTermsRow({
          settings: SHARED_BOOKING_DEFAULTS,
          ownerGuarantee: { accepted: true, capMinor: 6000 },
          ownerPersonId: owner,
          organizationId: org,
          totalMinor: 8000,
          ownerShareMinor: 2000,
          currency: "USD",
          endsAt,
          timeZone: "America/Los_Angeles",
          now: booked,
        }),
        bookingId,
      });
  }
  const shared = {
    bookingId,
    ownerOrderId,
    ownerIntentId: intent.id,
    participants,
  };
  if (options.ownerPays !== false) {
    await deliver(
      "payment_intent.succeeded",
      fake.confirmInSheet(intent.id),
      minutes(booked, 2),
    );
  }
  return shared;
}

/** An invited player pays their share online; the event arrives at `at`. */
async function payShare(shared: Shared, index: number, at: Date) {
  const orderId = crypto.randomUUID();
  const intent = (await fake.client.paymentIntents.create({
    amount: 2000,
    currency: "usd",
    metadata: { dunaOrderId: orderId, dunaBookingId: shared.bookingId },
  })) as { id: string };
  await pg.query(
    `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, fee_total_minor, total_minor, idempotency_key, checkout_surface, stripe_payment_intent_id, expires_at)
     VALUES ($1, $2, $3, 'pending', 'USD', 1900, 100, 2000, $4, 'native', $5, $6)`,
    [orderId, org, players[index], nextId("share"), intent.id, minutes(at, 30)],
  );
  await pg.query(
    `UPDATE court_booking_participants SET status = 'payment-pending', order_id = $1 WHERE id = $2`,
    [orderId, shared.participants[index]],
  );
  const event = fake.confirmInSheet(intent.id);
  const status = await deliver("payment_intent.succeeded", event, at);
  return { orderId, intentId: intent.id, event, status };
}

const settlementOf = (bookingId: string) =>
  one<{
    status: string;
    amount_minor: number;
    charged_minor: number;
    cap_minor: number;
    order_id: string | null;
    attempt_count: number;
    grace_ends_at: Date | null;
    waive_reason: string | null;
  }>("select * from shared_booking_settlements where booking_id = $1", [
    bookingId,
  ]);
const offSessionCharges = () =>
  fake
    .callsTo("paymentIntents.create")
    .filter((call) => call.params.off_session === true);
const noticeKinds = async (personId: string, bookingId: string) =>
  (
    await rows<{ kind: string }>(
      "select kind from shared_booking_notices where recipient_person_id = $1 and booking_id = $2 order by scheduled_for, kind",
      [personId, bookingId],
    )
  ).map((row) => row.kind);

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_live_example";
  process.env.STRIPE_PUBLISHABLE_KEY = "pk_live_example";
  fake = createFakeStripe();
  state.stripe = fake;
  await seedAcademy(pg);
  await pg.query(
    `UPDATE organizations SET stripe_account_id = 'acct_club', stripe_charges_enabled = true WHERE id = $1`,
    [org],
  );
  await pg.query(
    `UPDATE people SET stripe_customer_id = 'cus_owner', email = 'owner@example.test' WHERE id = $1`,
    [owner],
  );
  await pg.query(
    `INSERT INTO venues (id, organization_id, slug, name, timezone, status)
     VALUES ($1, $2, 'bay', 'Bay Courts', 'America/Los_Angeles', 'active') ON CONFLICT DO NOTHING`,
    [venue, org],
  );
  await pg.query(
    `INSERT INTO courts (id, venue_id, name, qr_token) VALUES ($1, $2, 'Court 2', 'court-b2') ON CONFLICT DO NOTHING`,
    [court, venue],
  );
  fake.state.savedCards.set("cus_owner", [{ id: "pm_saved", outcome: "ok" }]);
});

afterAll(async () => {
  await pg.close();
});

describe("A: the owner's agreement", () => {
  const base = {
    settings: SHARED_BOOKING_DEFAULTS,
    ownerPersonId: owner,
    organizationId: org,
    totalMinor: 8001,
    ownerShareMinor: 2001,
    currency: "USD",
    endsAt,
    timeZone: "America/Los_Angeles",
    now: booked,
  };

  it("cannot be shared without the owner's agreement to exactly the stated cap", () => {
    expect(() => sharedBookingTermsRow(base)).toThrow(/agree to cover/);
    expect(() =>
      sharedBookingTermsRow({
        ...base,
        ownerGuarantee: { accepted: false, capMinor: 6000 },
      }),
    ).toThrow(SharedBookingError);
    expect(() =>
      sharedBookingTermsRow({
        ...base,
        ownerGuarantee: { accepted: true, capMinor: 5999 },
      }),
    ).toThrow(/\$60\.00/);
  });

  it("stores the words, the cap and the deadline two hours after the scheduled end", () => {
    const terms = sharedBookingTermsRow({
      ...base,
      ownerGuarantee: { accepted: true, capMinor: 6000 },
    });
    expect(terms.capMinor).toBe(6000);
    expect(terms.shareDeadlineAt).toEqual(new Date("2026-12-12T05:30:00.000Z"));
    expect(terms.latePayUntil).toEqual(new Date("2026-12-19T05:30:00.000Z"));
    expect(terms.consentText).toContain("at most $60.00 in total");
    expect(terms.consentText).toContain("9:30 PM");
    expect(terms.graceHours).toBe(48);
  });

  it("is not offered when the club switched shared payment off", async () => {
    const settings = await saveSharedBookingSettings({
      organizationId: org,
      actorPersonId: academy.owner,
      settings: { sharedPaymentEnabled: false, graceHours: 24 },
      traceId: "t",
      now: booked,
    });
    expect(settings).toMatchObject({
      sharedPaymentEnabled: false,
      graceHours: 24,
    });
    expect(() =>
      sharedBookingTermsRow({
        ...base,
        settings,
        ownerGuarantee: { accepted: true, capMinor: 6000 },
      }),
    ).toThrow(/does not offer shared payment/);
    await pg.query("delete from shared_booking_settings");
  });
});

describe("A: confirmation and reminders", () => {
  it("confirms the court for the owner at once, with every other share still open", async () => {
    const shared = await sharedBooking();
    expect(
      await one(
        "select status, hold_expires_at, funded_amount_minor from court_bookings where id = $1",
        [shared.bookingId],
      ),
    ).toEqual({
      status: "confirmed",
      hold_expires_at: null,
      funded_amount_minor: 2000,
    });
    expect(
      (
        await rows<{ status: string }>(
          "select status from court_booking_participants where booking_id = $1 order by role, status",
          [shared.bookingId],
        )
      ).map((row) => row.status),
    ).toEqual(["paid", "invited", "invited", "invited"]);
    // The owner's method is saved by the same payment; no hold is placed.
    expect(
      fake.state.intents.get(shared.ownerIntentId)?.metadata
        .fakeSetupFutureUsage,
    ).toBe("off_session");
  });

  it("queues each unpaid player's five reminders, each saying the owner will be charged", async () => {
    const shared = await sharedBooking();
    for (const player of players.slice(1, 4)) {
      expect(await noticeKinds(player, shared.bookingId)).toEqual([
        "share-invited",
        "share-day-of",
        "share-before-start",
        "share-ended",
        "share-final",
      ]);
    }
    expect(await noticeKinds(owner, shared.bookingId)).toEqual([]);
    const times = await rows<{ kind: string; scheduled_for: Date }>(
      "select kind, scheduled_for from shared_booking_notices where recipient_person_id = $1 order by scheduled_for",
      [players[1]],
    );
    expect(times.map((row) => row.scheduled_for.toISOString())).toEqual([
      minutes(booked, 2).toISOString(),
      "2026-12-11T17:00:00.000Z", // 9:00 AM on the day
      "2026-12-12T01:00:00.000Z", // one hour before
      "2026-12-12T03:30:00.000Z", // at the end
      "2026-12-12T05:00:00.000Z", // 30 minutes before the deadline
    ]);
    const inApp = await listMySharedNotices({
      personId: players[1]!,
      now: minutes(booked, 3),
    });
    expect(inApp).toHaveLength(1);
    expect(inApp[0]!.title).toContain("$20.00");
    expect(inApp[0]!.body).toMatch(
      /will be charged your share if it is still unpaid at 9:30 PM/,
    );
    // The same payment event twice queues nothing more.
    await deliver(
      "payment_intent.succeeded",
      fake.state.intents.get(shared.ownerIntentId) as never,
      minutes(booked, 4),
    );
    expect(
      await rows("select 1 from shared_booking_notices where booking_id = $1", [
        shared.bookingId,
      ]),
    ).toHaveLength(15);
  });

  it("stops reminding a player who has paid, and sends the owner one summary when the booking ends", async () => {
    const shared = await sharedBooking();
    await payShare(shared, 1, hours(booked, 1));
    const delivered = await deliverDueSharedNotices({ now: endsAt });
    // Player 1 paid: their later reminders are dropped. Players 2 and 3 get theirs.
    expect(delivered.skipped).toBe(3);
    expect(
      (
        await rows<{ push_status: string }>(
          "select push_status from shared_booking_notices where recipient_person_id = $1 and kind <> 'share-invited' and scheduled_for <= $2",
          [players[1], endsAt],
        )
      ).every((row) => row.push_status === "skipped"),
    ).toBe(true);
    expect(await queueOwnerSummaries({ now: endsAt })).toBe(1);
    expect(await queueOwnerSummaries({ now: minutes(endsAt, 5) })).toBe(0);
    const [summary] = await listMySharedNotices({
      personId: owner,
      now: endsAt,
    });
    expect(summary!.title).toBe(
      "2 shares unpaid: you will be charged $40.00 at 9:30 PM",
    );
    // Running delivery again sends nothing twice.
    await deliverDueSharedNotices({ now: endsAt });
    expect(
      await rows(
        "select 1 from shared_booking_notices where push_status in ('scheduled', 'sending') and scheduled_for <= $1",
        [endsAt],
      ),
    ).toHaveLength(0);
  });

  it("lets the owner nudge unpaid players once", async () => {
    const shared = await sharedBooking();
    await payShare(shared, 1, hours(booked, 1));
    const input = {
      actor: testActor(owner),
      bookingId: shared.bookingId,
      traceId: "nudge",
      now: endsAt,
    };
    expect(await nudgeUnpaidPlayers(input)).toEqual({ nudged: 2 });
    await expect(nudgeUnpaidPlayers(input)).rejects.toThrow(/already nudged/);
    await expect(
      nudgeUnpaidPlayers({ ...input, actor: testActor(players[2]!) }),
    ).rejects.toThrow(/not found/);
  });
});

describe("A: settlement at the deadline", () => {
  it("does nothing before the deadline", async () => {
    const shared = await sharedBooking();
    const result = await settleDueSharedBookings({
      now: minutes(deadline, -1),
    });
    expect(result.opened).toBe(0);
    expect(offSessionCharges()).toHaveLength(0);
    expect(
      await rows(
        "select 1 from shared_booking_settlements where booking_id = $1",
        [shared.bookingId],
      ),
    ).toHaveLength(0);
  });

  it("charges the owner the unpaid shares once, as one charge, and tells everyone", async () => {
    const shared = await sharedBooking();
    await payShare(shared, 1, hours(booked, 1));
    const first = await settleDueSharedBookings({ now: deadline });
    expect(first).toMatchObject({ opened: 1, charged: 1 });
    // A second run, and the processor's own event twice, change nothing.
    await settleDueSharedBookings({ now: minutes(deadline, 10) });
    const settlement = await settlementOf(shared.bookingId);
    const order = await one<{ stripe_payment_intent_id: string }>(
      "select stripe_payment_intent_id from orders where id = $1",
      [settlement.order_id],
    );
    const event = fake.intentEvent(order.stripe_payment_intent_id);
    await deliver("payment_intent.succeeded", event, minutes(deadline, 1));
    await deliver("payment_intent.succeeded", event, minutes(deadline, 2));

    const charges = offSessionCharges();
    expect(charges).toHaveLength(1);
    expect(charges[0]!.params).toMatchObject({
      amount: 4000,
      customer: "cus_owner",
      payment_method: "pm_saved",
      confirm: true,
      transfer_data: { destination: "acct_club" },
    });
    expect(String(charges[0]!.params.description)).toContain(
      "unpaid shares of your shared court booking",
    );
    expect(settlement).toMatchObject({
      status: "charged",
      amount_minor: 4000,
      charged_minor: 4000,
      cap_minor: 6000,
    });
    expect(
      await rows<{ amount_minor: number }>(
        "select amount_minor from payments where order_id = $1",
        [settlement.order_id],
      ),
    ).toEqual([{ amount_minor: 4000 }]);
    expect(
      await one(
        "select funded_amount_minor, status from court_bookings where id = $1",
        [shared.bookingId],
      ),
    ).toEqual({ funded_amount_minor: 8000, status: "confirmed" });
    // The owner gets the breakdown and who did not pay; they are told too.
    const [charged] = await listMySharedNotices({
      personId: owner,
      now: minutes(deadline, 11),
    });
    expect(charged!.title).toBe("You were charged $40.00 for unpaid shares");
    expect(charged!.body).toMatch(/Not paid by: .+, .+\./);
    expect(await noticeKinds(players[2]!, shared.bookingId)).toContain(
      "share-covered",
    );
    expect(await noticeKinds(players[1]!, shared.bookingId)).not.toContain(
      "share-covered",
    );
    const audits = await rows<{ action: string }>(
      "select action from audit_log where entity_id = $1 and action like 'court-booking.settlement%' order by action",
      [shared.bookingId],
    );
    expect(audits.map((row) => row.action)).toEqual([
      "court-booking.settlement_charged",
      "court-booking.settlement_opened",
    ]);
  });

  it("charges nothing when everyone paid, including a share paid at the club's desk", async () => {
    const shared = await sharedBooking();
    await payShare(shared, 1, hours(booked, 1));
    await payShare(shared, 2, hours(booked, 2));
    const desk = {
      organizationId: org,
      actorPersonId: academy.owner,
      bookingId: shared.bookingId,
      participantId: shared.participants[3]!,
      method: "cash" as const,
      idempotencyKey: "desk-1",
      traceId: "desk",
      now: minutes(endsAt, 30),
    };
    expect(await recordDeskSharePayment(desk)).toMatchObject({
      amountMinor: 2000,
    });
    // The same key again records nothing more.
    await recordDeskSharePayment(desk);
    expect(
      await rows(
        "select 1 from orders where idempotency_key = 'desk-share:desk-1'",
      ),
    ).toHaveLength(1);
    await settleDueSharedBookings({ now: deadline });
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "nothing-due",
      amount_minor: 0,
      order_id: null,
    });
    expect(offSessionCharges()).toHaveLength(0);
    expect(
      await one(
        "select funded_amount_minor from court_bookings where id = $1",
        [shared.bookingId],
      ),
    ).toEqual({ funded_amount_minor: 8000 });
  });

  it("can never charge more than the stored cap", async () => {
    const shared = await sharedBooking();
    // A defect that inflated a share after the owner agreed.
    await pg.query(
      "update court_booking_participants set share_amount_minor = 5000 where id = $1",
      [shared.participants[1]],
    );
    await settleDueSharedBookings({ now: deadline });
    expect(offSessionCharges()[0]!.params.amount).toBe(6000);
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "charged",
      charged_minor: 6000,
    });
    await expect(
      pg.query(
        "update shared_booking_settlements set amount_minor = 6001 where booking_id = $1",
        [shared.bookingId],
      ),
    ).rejects.toThrow(/shared_booking_settlement_within_cap/);
  });

  it("leaves a removed player's share with the owner and stops their reminders", async () => {
    const shared = await sharedBooking();
    const removal = {
      actor: testActor(owner),
      bookingId: shared.bookingId,
      participantId: shared.participants[3]!,
      traceId: "remove",
      now: hours(booked, 3),
    };
    expect(await removeSharedBookingPlayer(removal)).toEqual({
      removed: true,
      ownerNowCoversMinor: 2000,
    });
    await expect(
      removeSharedBookingPlayer({ ...removal, actor: testActor(players[1]!) }),
    ).rejects.toThrow(/not found/);
    // The other shares did not move.
    expect(
      await rows<{ share_amount_minor: number }>(
        "select share_amount_minor from court_booking_participants where booking_id = $1",
        [shared.bookingId],
      ),
    ).toEqual(Array(4).fill({ share_amount_minor: 2000 }));
    await deliverDueSharedNotices({ now: endsAt });
    expect(
      await rows(
        "select 1 from shared_booking_notices where recipient_person_id = $1 and scheduled_for > $2 and scheduled_for <= $3 and push_status <> 'skipped'",
        [players[3], removal.now, endsAt],
      ),
    ).toHaveLength(0);
    await settleDueSharedBookings({ now: deadline });
    expect(offSessionCharges()[0]!.params.amount).toBe(6000);
  });

  it("does not settle a booking that was cancelled", async () => {
    const shared = await sharedBooking();
    await pg.query(
      "update court_bookings set status = 'cancelled' where id = $1",
      [shared.bookingId],
    );
    expect(
      (await settleDueSharedBookings({ now: hours(deadline, 1) })).opened,
    ).toBe(0);
    expect(offSessionCharges()).toHaveLength(0);
  });

  it("never charges the owner of a split booking made before this rule", async () => {
    const legacy = await sharedBooking({ legacy: true, ownerPays: false });
    // As the old rule left it: the owner and one friend paid, the booking
    // stayed held, and its two-hour window ran out.
    await pg.query(
      "update court_bookings set funded_amount_minor = 2000, hold_expires_at = $2 where id = $1",
      [legacy.bookingId, minutes(deadline, -600)],
    );
    await pg.query(
      "update court_booking_participants set status = 'paid' where booking_id = $1 and role = 'organizer'",
      [legacy.bookingId],
    );
    await pg.query("update orders set status = 'paid' where id = $1", [
      legacy.ownerOrderId,
    ]);
    const result = await settleDueSharedBookings({ now: hours(deadline, 30) });
    expect(result).toEqual({
      opened: 0,
      charged: 0,
      actionRequired: 0,
      owed: 0,
    });
    expect(offSessionCharges()).toHaveLength(0);
    expect(await rows("select 1 from shared_booking_settlements")).toHaveLength(
      0,
    );
    // It keeps the rule it was made under: its paid share is refunded.
    const refunded = await refundUnfilledSplitBookings({
      now: hours(deadline, 30),
    });
    expect(refunded).toEqual({ bookings: 1, refundedShares: 1 });
  });

  it("is not touched by the old unfilled-split refund", async () => {
    const shared = await sharedBooking();
    await payShare(shared, 1, hours(booked, 1));
    expect(
      await refundUnfilledSplitBookings({ now: hours(deadline, 30) }),
    ).toEqual({ bookings: 0, refundedShares: 0 });
    expect(fake.callsTo("refunds.create")).toHaveLength(0);
  });
});

describe("A: the cap is one all-in figure", () => {
  it("includes the tax estimated at booking, and charges inside it", async () => {
    await pg.query(
      "update organizations set stripe_tax_enabled = true where id = $1",
      [org],
    );
    fake.state.customers.set("cus_owner", {
      id: "cus_owner",
      address: { country: "US", postal_code: "78701" },
    });
    const shared = await sharedBooking();
    // 8.25% on the three other shares ($60.00) is $4.95: agreed "at most $64.95".
    await pg.query(
      "update shared_booking_terms set cap_minor = 6495 where booking_id = $1",
      [shared.bookingId],
    );
    await settleDueSharedBookings({ now: deadline });
    const charges = offSessionCharges();
    expect(charges).toHaveLength(1);
    expect(charges[0]!.params.amount).toBe(6495);
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "charged",
      charged_minor: 6000,
    });
    await pg.query(
      "update organizations set stripe_tax_enabled = false where id = $1",
      [org],
    );
  });

  it("charges nothing automatically when tax would pass the agreed figure, and asks the owner to pay", async () => {
    await pg.query(
      "update organizations set stripe_tax_enabled = true where id = $1",
      [org],
    );
    fake.state.customers.set("cus_owner", {
      id: "cus_owner",
      address: { country: "US", postal_code: "78701" },
    });
    // Agreed without a tax estimate: at most $60.00, all in.
    const shared = await sharedBooking();
    await settleDueSharedBookings({ now: deadline });
    expect(offSessionCharges()).toHaveLength(0);
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "action-required",
      amount_minor: 6000,
    });
    expect(
      await one(
        "select last_failure_code from shared_booking_settlements where booking_id = $1",
        [shared.bookingId],
      ),
    ).toEqual({ last_failure_code: "above-cap" });
    expect(await noticeKinds(owner, shared.bookingId)).toContain(
      "owner-action-required",
    );
    await pg.query(
      "update organizations set stripe_tax_enabled = false where id = $1",
      [org],
    );
  });
});

describe("A: the desk and invited players without an account", () => {
  it("gives the desk the one share's amount at the moment it records it", async () => {
    const shared = await sharedBooking();
    expect(
      await deskShareQuote({
        organizationId: org,
        bookingId: shared.bookingId,
        participantId: shared.participants[2]!,
        now: endsAt,
      }),
    ).toMatchObject({ amountMinor: 2000, currency: "USD", payable: true });
    await expect(
      deskShareQuote({
        organizationId: "10000000-0000-4000-8000-0000000000ff",
        bookingId: shared.bookingId,
        participantId: shared.participants[2]!,
        now: endsAt,
      }),
    ).rejects.toThrow(/not found/);
    await expect(
      deskShareQuote({
        organizationId: org,
        bookingId: shared.bookingId,
        participantId: shared.participants[0]!,
        now: endsAt,
      }),
    ).rejects.toThrow(/not found/);
  });

  it("queues the invitation and the final reminder for a guest with only an e-mail address", async () => {
    const shared = await sharedBooking({ ownerPays: false });
    await pg.query(
      "update court_booking_participants set person_id = null, invited_email = 'guest@example.test', invited_name = 'Guest' where id = $1",
      [shared.participants[3]],
    );
    await deliver(
      "payment_intent.succeeded",
      fake.confirmInSheet(shared.ownerIntentId),
      minutes(booked, 2),
    );
    const guest = await rows<{ kind: string; recipient_person_id: null }>(
      "select kind, recipient_person_id from shared_booking_notices where participant_id = $1 order by scheduled_for",
      [shared.participants[3]],
    );
    expect(guest).toEqual([
      { kind: "share-invited", recipient_person_id: null },
      { kind: "share-final", recipient_person_id: null },
    ]);
    // Delivery resolves them (by e-mail when a mail provider is configured)
    // and never leaves them queued; a paid guest gets no final reminder.
    await deliverDueSharedNotices({ now: minutes(booked, 3) });
    await pg.query(
      "update court_booking_participants set status = 'paid' where id = $1",
      [shared.participants[3]],
    );
    await deliverDueSharedNotices({ now: deadline });
    expect(
      await rows<{ kind: string; push_status: string }>(
        "select kind, push_status from shared_booking_notices where participant_id = $1 and push_status in ('scheduled', 'sending')",
        [shared.participants[3]],
      ),
    ).toEqual([]);
    expect(
      await one(
        "select push_status from shared_booking_notices where participant_id = $1 and kind = 'share-final'",
        [shared.participants[3]],
      ),
    ).toEqual({ push_status: "skipped" });
  });
});

describe("A: when the charge fails", () => {
  it("tries the owner's other saved cards", async () => {
    const shared = await sharedBooking();
    fake.state.savedCards.set("cus_owner", [
      { id: "pm_expired", outcome: "declined" },
      { id: "pm_backup", outcome: "ok" },
    ]);
    await settleDueSharedBookings({ now: deadline });
    expect(
      offSessionCharges().map((call) => call.params.payment_method),
    ).toEqual(["pm_expired", "pm_backup"]);
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "charged",
      charged_minor: 6000,
    });
    expect(
      await rows(
        "select 1 from payments where order_id = (select order_id from shared_booking_settlements where booking_id = $1)",
        [shared.bookingId],
      ),
    ).toHaveLength(1);
  });

  it("asks the owner to pay, with a grace period, when every card fails or needs them", async () => {
    const shared = await sharedBooking();
    fake.state.savedCards.set("cus_owner", [
      { id: "pm_expired", outcome: "declined" },
      { id: "pm_3ds", outcome: "requires_action" },
    ]);
    const result = await settleDueSharedBookings({ now: deadline });
    expect(result).toMatchObject({ opened: 1, actionRequired: 1, charged: 0 });
    const settlement = await settlementOf(shared.bookingId);
    expect(settlement).toMatchObject({
      status: "action-required",
      amount_minor: 6000,
      attempt_count: 2,
    });
    expect(settlement.grace_ends_at).toEqual(hours(deadline, 48));
    const [notice] = await listMySharedNotices({
      personId: owner,
      now: deadline,
    });
    expect(notice!.title).toBe("We could not charge $60.00 for unpaid shares");
    // Later runs inside the grace period do not charge again by themselves.
    await settleDueSharedBookings({ now: hours(deadline, 5) });
    expect(offSessionCharges()).toHaveLength(2);
    // Not yet a balance owed: the owner can still book.
    await expect(
      assertNoBalanceOwed({ personId: owner, organizationId: org }),
    ).resolves.toBeUndefined();

    // One tap: pay now in the sheet.
    const payment = await startSettlementPayment({
      actor: testActor(owner),
      bookingId: shared.bookingId,
      paymentSurface: "native",
      successUrl: "https://duna.test/ok",
      cancelUrl: "https://duna.test/cancel",
      idempotencyKey: crypto.randomUUID(),
      now: hours(deadline, 6),
    });
    if (payment.mode !== "native") throw new Error("expected a sheet");
    expect(payment.amountMinor).toBe(6000);
    await expect(
      startSettlementPayment({
        actor: testActor(players[1]!),
        bookingId: shared.bookingId,
        paymentSurface: "native",
        successUrl: "https://duna.test/ok",
        cancelUrl: "https://duna.test/cancel",
        idempotencyKey: crypto.randomUUID(),
        now: hours(deadline, 6),
      }),
    ).rejects.toThrow(/Nothing is owed/);
    await deliver(
      "payment_intent.succeeded",
      fake.confirmInSheet(payment.paymentSheet.paymentIntentId),
      hours(deadline, 6),
    );
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "charged",
      charged_minor: 6000,
    });
  });

  it("becomes a balance owed after the grace period, blocks new bookings at that club, and can be waived with a reason", async () => {
    const shared = await sharedBooking();
    fake.state.savedCards.set("cus_owner", []);
    await settleDueSharedBookings({ now: deadline });
    await settleDueSharedBookings({ now: hours(deadline, 47) });
    expect((await settlementOf(shared.bookingId)).status).toBe(
      "action-required",
    );
    const after = await settleDueSharedBookings({ now: hours(deadline, 48) });
    expect(after.owed).toBe(1);
    expect((await settlementOf(shared.bookingId)).status).toBe("owed");
    await expect(
      assertNoBalanceOwed({ personId: owner, organizationId: org }),
    ).rejects.toThrow(/You owe this club \$60\.00/);
    // Another club is not affected.
    await expect(
      assertNoBalanceOwed({
        personId: owner,
        organizationId: "10000000-0000-4000-8000-0000000000ff",
      }),
    ).resolves.toBeUndefined();
    expect(await noticeKinds(owner, shared.bookingId)).toContain("owner-owed");

    const waiver = {
      organizationId: org,
      actorPersonId: academy.owner,
      bookingId: shared.bookingId,
      reason: "Card reader was down on the night; agreed with the member.",
      traceId: "waive",
      now: hours(deadline, 50),
    };
    await expect(
      waiveSharedBookingBalance({ ...waiver, reason: " " }),
    ).rejects.toThrow(/reason/);
    await expect(
      waiveSharedBookingBalance({
        ...waiver,
        organizationId: "10000000-0000-4000-8000-0000000000ff",
      }),
    ).rejects.toThrow(/not found/);
    expect(await waiveSharedBookingBalance(waiver)).toMatchObject({
      status: "waived",
      amountMinor: 6000,
    });
    await waiveSharedBookingBalance(waiver);
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "waived",
      waive_reason: waiver.reason,
    });
    await expect(
      assertNoBalanceOwed({ personId: owner, organizationId: org }),
    ).resolves.toBeUndefined();
    expect(
      await rows(
        "select 1 from audit_log where action = 'court-booking.balance_waived' and entity_id = $1 and actor_person_id = $2",
        [shared.bookingId, academy.owner],
      ),
    ).toHaveLength(1);
    // Nothing is charged after a waiver.
    await settleDueSharedBookings({ now: hours(deadline, 60) });
    expect(offSessionCharges()).toHaveLength(0);
  });

  it("lowers what is asked when a player pays during the grace period, and clears it when all do", async () => {
    const shared = await sharedBooking();
    fake.state.savedCards.set("cus_owner", []);
    await settleDueSharedBookings({ now: deadline });
    await payShare(shared, 1, hours(deadline, 1));
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "action-required",
      amount_minor: 4000,
    });
    await payShare(shared, 2, hours(deadline, 2));
    await payShare(shared, 3, hours(deadline, 3));
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "cleared",
      amount_minor: 0,
    });
    expect(fake.callsTo("refunds.create")).toHaveLength(0);
    await expect(
      assertNoBalanceOwed({ personId: owner, organizationId: org }),
    ).resolves.toBeUndefined();
  });
});

describe("A: a player pays late", () => {
  it("refunds the owner exactly that share, once, however often it is replayed", async () => {
    const shared = await sharedBooking();
    await settleDueSharedBookings({ now: deadline });
    const settlement = await settlementOf(shared.bookingId);
    const late = await payShare(shared, 2, hours(deadline, 20));
    expect(late.status).toBe("succeeded");
    // Replays: the same event, a reconcile and another job run.
    await deliver("payment_intent.succeeded", late.event, hours(deadline, 21));
    await reconcileSettlement({
      bookingId: shared.bookingId,
      now: hours(deadline, 22),
    });
    await settleDueSharedBookings({ now: hours(deadline, 23) });
    const refunds = fake.callsTo("refunds.create");
    expect(refunds).toHaveLength(1);
    const order = await one<{ stripe_payment_intent_id: string }>(
      "select stripe_payment_intent_id from orders where id = $1",
      [settlement.order_id],
    );
    expect(refunds[0]!.params).toMatchObject({
      amount: 2000,
      payment_intent: order.stripe_payment_intent_id,
    });
    expect(
      await rows<{ status: string; amount_minor: string }>(
        "select status, amount_minor::int as amount_minor from refund_records where order_id = $1",
        [settlement.order_id],
      ),
    ).toEqual([{ status: "succeeded", amount_minor: 2000 }]);
    expect(await noticeKinds(owner, shared.bookingId)).toContain(
      "owner-refunded",
    );
    // A second late payer is refunded too; the owner's net is one share.
    await payShare(shared, 3, hours(deadline, 30));
    expect(fake.callsTo("refunds.create")).toHaveLength(2);
    expect(
      await one("select status from court_booking_participants where id = $1", [
        shared.participants[2],
      ]),
    ).toEqual({ status: "paid" });
  });

  it("returns a share that arrives after the late window instead of keeping it", async () => {
    const shared = await sharedBooking();
    await settleDueSharedBookings({ now: deadline });
    const tooLate = await payShare(shared, 1, hours(deadline, 24 * 7 + 1));
    const refunds = fake.callsTo("refunds.create");
    expect(refunds).toHaveLength(1);
    expect(refunds[0]!.params).toMatchObject({
      amount: 2000,
      payment_intent: tooLate.intentId,
    });
    expect(
      await one("select status from court_booking_participants where id = $1", [
        shared.participants[1],
      ]),
    ).not.toEqual({ status: "paid" });
  });
});

describe("A: crashes and retries", () => {
  it("a crash before the processor is asked leaves the settlement to the next run, which charges once", async () => {
    const shared = await sharedBooking();
    const create = fake.client.paymentIntents.create;
    let failures = 1;
    fake.client.paymentIntents.create = (async (
      params: never,
      options: never,
    ) => {
      if ((params as { off_session?: boolean }).off_session && failures > 0) {
        failures -= 1;
        throw new Error("network down");
      }
      return create(params, options);
    }) as typeof create;
    await settleDueSharedBookings({ now: deadline });
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "charging",
      charged_minor: 0,
    });
    await settleDueSharedBookings({ now: minutes(deadline, 5) });
    expect((await settlementOf(shared.bookingId)).status).toBe("charged");
    expect(offSessionCharges()).toHaveLength(1);
  });

  it("a crash after the processor charged is recovered without a second charge", async () => {
    const shared = await sharedBooking();
    const retrieve = fake.client.paymentIntents.retrieve;
    let failures = 1;
    fake.client.paymentIntents.retrieve = (async (
      id: string,
      params: never,
    ) => {
      const intent = fake.state.intents.get(id);
      if (intent?.metadata.dunaSharedSettlement && failures > 0) {
        failures -= 1;
        throw new Error("process died");
      }
      return retrieve(id, params);
    }) as typeof retrieve;
    await settleDueSharedBookings({ now: deadline });
    // The card was charged but nothing was recorded.
    expect((await settlementOf(shared.bookingId)).status).toBe("charging");
    await settleDueSharedBookings({ now: minutes(deadline, 5) });
    expect(await settlementOf(shared.bookingId)).toMatchObject({
      status: "charged",
      charged_minor: 6000,
    });
    // The retry reused the same idempotency key: one charge at the processor.
    expect(
      [...fake.state.intents.values()].filter(
        (intent) => intent.metadata.dunaSharedSettlement,
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        "select 1 from payments where order_id = (select order_id from shared_booking_settlements where booking_id = $1)",
        [shared.bookingId],
      ),
    ).toHaveLength(1);
  });

  it("the processor's event arriving before the job records it settles the booking by itself", async () => {
    const shared = await sharedBooking();
    const retrieve = fake.client.paymentIntents.retrieve;
    let failures = 1;
    fake.client.paymentIntents.retrieve = (async (
      id: string,
      params: never,
    ) => {
      const intent = fake.state.intents.get(id);
      if (intent?.metadata.dunaSharedSettlement && failures > 0) {
        failures -= 1;
        throw new Error("process died");
      }
      return retrieve(id, params);
    }) as typeof retrieve;
    await settleDueSharedBookings({ now: deadline });
    const intent = [...fake.state.intents.values()].find(
      (candidate) => candidate.metadata.dunaSharedSettlement,
    )!;
    await deliver(
      "payment_intent.succeeded",
      fake.intentEvent(intent.id),
      minutes(deadline, 1),
    );
    expect((await settlementOf(shared.bookingId)).status).toBe("charged");
    await settleDueSharedBookings({ now: minutes(deadline, 5) });
    expect(offSessionCharges()).toHaveLength(1);
  });
});
