/**
 * The money findings of the state-machine audit (docs/state-machines/
 * FINDINGS.md), each as the scenario it describes, run against every real
 * migration in an in-memory Postgres with the payment processor faked at
 * the `stripe` module seam. Nothing here reaches a real provider.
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

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
} from "./catalog-booking.test-support";
import {
  createFakeStripe,
  type FakeStripe,
} from "./native-checkout.test-support";
import {
  attachInstallmentSubscription,
  createInstallmentPaymentSchedule,
} from "./payment-schedules";
import { processStripeWebhook } from "./webhooks";
import { processWorkflowJobById } from "./workflows";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, players, now } = academy;
const buyer = players[0]!;
let fake: FakeStripe;
let sequence = 0;
const nextId = (prefix: string) => `${prefix}_${(sequence += 1)}`;

async function rows<T>(text: string, parameters: unknown[] = []) {
  return (await pg.query<T>(text, parameters)).rows;
}

/**
 * A processor event as it arrives: stored by the webhook route and run by
 * its workflow job, exactly as production does. Returns the job's status.
 */
async function deliver(
  type: string,
  object: Record<string, unknown>,
  at = now,
): Promise<string | undefined> {
  const received = await processStripeWebhook({
    id: nextId("evt"),
    type,
    created: Math.floor(at.getTime() / 1_000),
    data: { object },
  } as unknown as Parameters<typeof processStripeWebhook>[0]);
  if (!received.workflowJobId) return undefined;
  try {
    return (
      await processWorkflowJobById(
        received.workflowJobId,
        new Date(Date.now() + 1_000),
      )
    )?.status;
  } catch {
    return "retry";
  }
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_live_example";
  process.env.STRIPE_PUBLISHABLE_KEY = "pk_live_example";
  fake = createFakeStripe();
  state.stripe = fake;
  await seedAcademy(pg);
});

afterAll(async () => {
  await pg.close();
});

describe("G1: payment plans", () => {
  async function fourPartPlan() {
    const orderId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key)
       VALUES ($1, $2, $3, 'paid', 'USD', 40000, 40000, $4)`,
      [orderId, org, buyer, nextId("plan")],
    );
    const scheduleId = await createInstallmentPaymentSchedule({
      orderId,
      organizationId: org,
      buyerPersonId: buyer,
      installmentCount: 4,
      installmentAmountMinor: 10000,
      firstInvoiceMinor: 10000,
      totalMinor: 40000,
      currency: "USD",
      now,
    });
    const subscriptionId = nextId("sub_plan");
    await attachInstallmentSubscription({
      orderId,
      stripeSubscriptionId: subscriptionId,
      now,
    });
    return { orderId, scheduleId, subscriptionId };
  }
  function invoice(subscriptionId: string, invoiceId: string) {
    return {
      id: invoiceId,
      object: "invoice",
      subscription: subscriptionId,
      amount_paid: 10000,
      currency: "usd",
      payment_intent: `pi_${invoiceId}`,
    };
  }
  async function plan(scheduleId: string) {
    const [schedule] = await rows<{ paid_minor: number; status: string }>(
      "select paid_minor, status from payment_schedules where id = $1",
      [scheduleId],
    );
    const installments = await rows<{
      sequence: number;
      status: string;
      due_at: Date;
    }>(
      "select sequence, status, due_at from payment_schedule_installments where schedule_id = $1 order by sequence",
      [scheduleId],
    );
    return { ...schedule!, installments };
  }

  it("G1: a family on a four-part plan pays instalment two on time: it is recorded as paid, once, with the right balance and next due date", async () => {
    const { scheduleId, subscriptionId } = await fourPartPlan();
    const first = invoice(subscriptionId, "in_first");
    expect(await deliver("invoice.payment_succeeded", first)).toBe("succeeded");
    const second = invoice(subscriptionId, "in_second");
    expect(await deliver("invoice.payment_succeeded", second)).toBe(
      "succeeded",
    );
    // The processor sends the same invoice again (a replay).
    expect(await deliver("invoice.payment_succeeded", second)).toBe(
      "succeeded",
    );

    const after = await plan(scheduleId);
    expect(after.installments.map((row) => row.status)).toEqual([
      "paid",
      "paid",
      "scheduled",
      "scheduled",
    ]);
    expect(after.paid_minor).toBe(20000);
    expect(40000 - after.paid_minor).toBe(20000);
    expect(after.status).toBe("active");
    const nextDue = after.installments.find((row) => row.status !== "paid");
    expect(nextDue?.sequence).toBe(3);
    expect(
      await rows(
        "select 1 from payment_schedule_installments where schedule_id = $1 and stripe_invoice_id = 'in_second' and status = 'paid'",
        [scheduleId],
      ),
    ).toHaveLength(1);
  });

  it("G1: an instalment that failed and is paid on the processor's retry is the one marked paid", async () => {
    const { scheduleId, subscriptionId } = await fourPartPlan();
    await deliver(
      "invoice.payment_succeeded",
      invoice(subscriptionId, "in_one"),
    );
    await deliver("invoice.payment_failed", {
      ...invoice(subscriptionId, "in_two"),
      amount_paid: 0,
    });
    expect((await plan(scheduleId)).status).toBe("past-due");
    await deliver(
      "invoice.payment_succeeded",
      invoice(subscriptionId, "in_two"),
    );
    const after = await plan(scheduleId);
    expect(after.installments.map((row) => row.status)).toEqual([
      "paid",
      "paid",
      "scheduled",
      "scheduled",
    ]);
    expect(after.paid_minor).toBe(20000);
    expect(after.status).toBe("active");
  });
});

const venue = "70000000-0000-4000-8000-0000000000a1";
const court = "70000000-0000-4000-8000-0000000000a2";
const courtStarts = new Date("2026-12-02T17:00:00.000Z");
const courtEnds = new Date("2026-12-02T18:30:00.000Z");

/** A venue with one court, and a pending court order whose hold lapsed. */
async function lapsedCourtOrder(payer = buyer) {
  await pg.query(
    `INSERT INTO venues (id, organization_id, slug, name, timezone, status)
     VALUES ($1, $2, 'pier', 'Pier Courts', 'UTC', 'active') ON CONFLICT DO NOTHING`,
    [venue, org],
  );
  await pg.query(
    `INSERT INTO courts (id, venue_id, name, qr_token) VALUES ($1, $2, 'Court 1', 'court-1') ON CONFLICT DO NOTHING`,
    [court, venue],
  );
  const orderId = crypto.randomUUID();
  const bookingId = crypto.randomUUID();
  await pg.query(
    `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, checkout_surface, expires_at)
     VALUES ($1, $2, $3, 'pending', 'USD', 4000, 4000, $4, 'native', $5)`,
    [
      orderId,
      org,
      payer,
      nextId("court-order"),
      new Date(now.getTime() + 30 * 60_000),
    ],
  );
  await pg.query(
    `INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, order_id, starts_at, ends_at, status, hold_expires_at, payment_mode, total_amount_minor, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'held', $9, 'full', 4000, $10)`,
    [
      bookingId,
      org,
      venue,
      court,
      payer,
      orderId,
      courtStarts,
      courtEnds,
      new Date(now.getTime() + 35 * 60_000),
      nextId("court-booking"),
    ],
  );
  return { orderId, bookingId };
}

/** The payment the sheet confirmed, as the processor reports it. */
function succeededIntent(orderId: string, amount = 4000) {
  const id = nextId("pi_court");
  const intent = {
    id,
    amount,
    amount_received: amount,
    currency: "usd",
    status: "succeeded",
    client_secret: `${id}_secret`,
    capture_method: "automatic" as const,
    metadata: { dunaOrderId: orderId },
    latest_charge: `ch_${id}`,
  };
  fake.state.intents.set(id, intent);
  return intent;
}

describe("F3: a court payment after the hold lapsed", () => {
  const minute36 = new Date(now.getTime() + 36 * 60_000);

  it("F3: a player pays for a court at minute 36 and the court is still free: the hold is taken again and the booking is confirmed", async () => {
    const { orderId, bookingId } = await lapsedCourtOrder();
    const intent = succeededIntent(orderId);
    expect(
      await deliver("payment_intent.succeeded", { ...intent }, minute36),
    ).toBe("succeeded");
    const [order] = await rows<{ status: string }>(
      "select status from orders where id = $1",
      [orderId],
    );
    const [booking] = await rows<{ status: string }>(
      "select status from court_bookings where id = $1",
      [bookingId],
    );
    expect(order?.status).toBe("paid");
    expect(booking?.status).toBe("confirmed");
    expect(fake.callsTo("refunds.create")).toHaveLength(0);
  });

  it("F3: a player pays for a court at minute 36 after someone else booked it: the payment is refunded in full, once, recorded first, and the order ends", async () => {
    const { orderId, bookingId } = await lapsedCourtOrder();
    // Someone else holds the same court once the first hold lapsed.
    await pg.query(
      `UPDATE court_bookings SET status = 'expired' WHERE id = $1`,
      [bookingId],
    );
    await pg.query(
      `INSERT INTO court_bookings (organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, payment_mode, total_amount_minor, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', 'full', 4000, $7)`,
      [org, venue, court, players[1], courtStarts, courtEnds, nextId("other")],
    );
    const intent = succeededIntent(orderId);
    expect(
      await deliver("payment_intent.succeeded", { ...intent }, minute36),
    ).toBe("succeeded");
    // The same payment reported again (a replay, or the sweep's own read).
    expect(
      await deliver("payment_intent.succeeded", { ...intent }, minute36),
    ).toBe("succeeded");

    const refunds = fake.callsTo("refunds.create");
    expect(refunds).toHaveLength(1);
    expect(refunds[0]!.params).toMatchObject({
      payment_intent: intent.id,
      amount: 4000,
    });
    const records = await rows<{
      status: string;
      amount_minor: number;
      stripe_refund_id: string;
      idempotency_key: string;
    }>(
      "select status, amount_minor::int, stripe_refund_id, idempotency_key from refund_records where order_id = $1",
      [orderId],
    );
    expect(records).toEqual([
      expect.objectContaining({
        status: "succeeded",
        amount_minor: 4000,
        idempotency_key: `unapplied-payment:${intent.id}`,
      }),
    ]);
    const [order] = await rows<{ status: string }>(
      "select status from orders where id = $1",
      [orderId],
    );
    expect(order?.status).toBe("cancelled");
    expect(
      await rows(
        "select 1 from audit_log where action = 'order.refunded_automatically'",
      ),
    ).toHaveLength(1);
  });

  it("F3: a crash after the refund record is written resumes the same refund, never a second one", async () => {
    const { orderId, bookingId } = await lapsedCourtOrder();
    await pg.query(
      `UPDATE court_bookings SET status = 'expired' WHERE id = $1`,
      [bookingId],
    );
    await pg.query(
      `INSERT INTO court_bookings (organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, payment_mode, total_amount_minor, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', 'full', 4000, $7)`,
      [org, venue, court, players[1], courtStarts, courtEnds, nextId("other")],
    );
    const intent = succeededIntent(orderId);
    // The processor is unreachable the first time: the record stays pending.
    const create = (fake.client as { refunds: { create: unknown } }).refunds
      .create;
    (fake.client as { refunds: { create: unknown } }).refunds.create =
      async () => {
        throw new Error("processor unavailable");
      };
    expect(
      await deliver("payment_intent.succeeded", { ...intent }, minute36),
    ).toBe("retry");
    expect(
      await rows<{ status: string }>(
        "select status from refund_records where order_id = $1",
        [orderId],
      ),
    ).toEqual([{ status: "pending" }]);
    (fake.client as { refunds: { create: unknown } }).refunds.create = create;
    expect(
      await deliver("payment_intent.succeeded", { ...intent }, minute36),
    ).toBe("succeeded");
    expect(fake.callsTo("refunds.create")).toHaveLength(1);
    expect(
      await rows<{ status: string }>(
        "select status from refund_records where order_id = $1",
        [orderId],
      ),
    ).toEqual([{ status: "succeeded" }]);
  });
});

describe("G2: refunds", () => {
  async function paidOrder() {
    const orderId = crypto.randomUUID();
    const paymentId = crypto.randomUUID();
    const intentId = nextId("pi_paid");
    await pg.query(
      `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, stripe_payment_intent_id)
       VALUES ($1, $2, $3, 'paid', 'USD', 10000, 10000, $4, $5)`,
      [orderId, org, buyer, nextId("paid"), intentId],
    );
    await pg.query(
      `INSERT INTO payments (id, order_id, method, amount_minor, currency, status, stripe_payment_intent_id, stripe_charge_id)
       VALUES ($1, $2, 'stripe-checkout', 10000, 'USD', 'succeeded', $3, $4)`,
      [paymentId, orderId, intentId, `ch_${intentId}`],
    );
    await pg.query(
      `INSERT INTO payment_fund_schedules (organization_id, order_id, payment_id, policy_name, policy_mode, gross_minor, net_minor, currency, status)
       VALUES ($1, $2, $3, 'Standard', 'non-refundable', 10000, 10000, 'USD', 'held')`,
      [org, orderId, paymentId],
    );
    return { orderId, intentId };
  }
  const staff = () => ({
    personId: academy.owner,
    displayName: "Owner",
    roles: ["owner"] as const,
    organizationId: org,
    scopes: [],
    ageBand: "adult" as const,
    isDemo: false,
  });
  async function fund(orderId: string) {
    return (
      await rows<{ refunded_minor: number; status: string }>(
        "select refunded_minor, status from payment_fund_schedules where order_id = $1",
        [orderId],
      )
    )[0]!;
  }
  function refundEvent(
    refundId: string,
    intentId: string,
    amount: number,
    status: string,
    recordId?: string,
  ) {
    return {
      id: refundId,
      object: "refund",
      amount,
      currency: "usd",
      payment_intent: intentId,
      status,
      metadata: recordId ? { dunaRefundRecordId: recordId } : {},
    };
  }

  it("G2: staff refund 40 of a 100 order; the processor sends refund.created and refund.updated: the fund shows 40, not 80, and the record is written before the processor is asked", async () => {
    const { refundOrganizationOrder } = await import("./catalog-service");
    const { orderId, intentId } = await paidOrder();
    fake.state.refundStatus = "pending";
    const create = (
      fake.client as { refunds: { create: (...args: unknown[]) => unknown } }
    ).refunds.create;
    let pendingBeforeCall = 0;
    (fake.client as { refunds: { create: unknown } }).refunds.create = async (
      ...args: unknown[]
    ) => {
      pendingBeforeCall = (
        await rows(
          "select 1 from refund_records where order_id = $1 and status = 'pending'",
          [orderId],
        )
      ).length;
      return create(...args);
    };
    const result = await refundOrganizationOrder({
      actor: staff() as never,
      orderId,
      amountMinor: 4000,
      disposition: "original-payment",
      reason: "Partial refund",
      requestId: "refund-request-1",
      now,
    });
    expect(pendingBeforeCall).toBe(1);
    const [record] = await rows<{ id: string; stripe_refund_id: string }>(
      "select id, stripe_refund_id from refund_records where order_id = $1",
      [orderId],
    );
    expect(record?.id).toBe(result.id);
    const refundId = record!.stripe_refund_id;

    await deliver(
      "refund.created",
      refundEvent(refundId, intentId, 4000, "pending", record!.id),
    );
    await deliver(
      "refund.updated",
      refundEvent(refundId, intentId, 4000, "succeeded", record!.id),
    );
    // Replays, and the older "created" event arriving last.
    await deliver(
      "refund.updated",
      refundEvent(refundId, intentId, 4000, "succeeded", record!.id),
    );
    await deliver(
      "refund.created",
      refundEvent(refundId, intentId, 4000, "pending", record!.id),
      new Date(now.getTime() - 60_000),
    );
    expect(await fund(orderId)).toEqual({
      refunded_minor: 4000,
      status: "partially-refunded",
    });
    expect(
      await rows<{ status: string }>(
        "select status from refund_records where id = $1",
        [record!.id],
      ),
    ).toEqual([{ status: "succeeded" }]);

    // A second partial refund adds up; a failed third one does not count.
    await deliver(
      "refund.created",
      refundEvent("re_dashboard", intentId, 3000, "succeeded"),
    );
    await deliver(
      "refund.failed",
      refundEvent("re_failed", intentId, 2000, "failed"),
    );
    expect(await fund(orderId)).toEqual({
      refunded_minor: 7000,
      status: "partially-refunded",
    });
  });

  it("G2: a refund made before refunds were kept per refund id still counts when the next refund arrives", async () => {
    const { orderId, intentId } = await paidOrder();
    fake.state.refunds.push({
      id: "re_before",
      object: "refund",
      amount: 3000,
      currency: "usd",
      payment_intent: intentId,
      status: "succeeded",
    });
    await pg.query(
      "update payment_fund_schedules set refunded_minor = 3000, status = 'partially-refunded' where order_id = $1",
      [orderId],
    );
    await deliver(
      "refund.created",
      refundEvent("re_after", intentId, 1000, "succeeded"),
    );
    expect(await fund(orderId)).toEqual({
      refunded_minor: 4000,
      status: "partially-refunded",
    });
  });

  it("G2: a crash after the processor call: the retried request resumes the same refund and records it once", async () => {
    const { refundOrganizationOrder } = await import("./catalog-service");
    const { orderId } = await paidOrder();
    const input = {
      actor: staff() as never,
      orderId,
      amountMinor: 4000,
      disposition: "original-payment" as const,
      reason: "Partial refund",
      requestId: "refund-request-crash",
      now,
    };
    // The processor refunds, then the function dies before recording it.
    const update = db.update.bind(db);
    let failOnce = true;
    (db as { update: unknown }).update = (table: unknown) => {
      if (failOnce) {
        failOnce = false;
        throw new Error("crash after the processor call");
      }
      return update(table as never);
    };
    await expect(refundOrganizationOrder(input)).rejects.toThrow("crash");
    (db as { update: unknown }).update = update;
    expect(
      await rows<{ status: string }>(
        "select status from refund_records where order_id = $1",
        [orderId],
      ),
    ).toEqual([{ status: "pending" }]);
    await refundOrganizationOrder(input);
    await refundOrganizationOrder(input);
    expect(fake.callsTo("refunds.create")).toHaveLength(1);
    expect(
      await rows<{ status: string }>(
        "select status from refund_records where order_id = $1",
        [orderId],
      ),
    ).toEqual([{ status: "succeeded" }]);
    expect(
      await rows<{ status: string }>(
        "select status from orders where id = $1",
        [orderId],
      ),
    ).toEqual([{ status: "partially-refunded" }]);
  });
});

describe("G3: a split court booking that never fills", () => {
  it("G3: a split booking that ran out before automatic refunds began is left for the owner, not repaired", async () => {
    const { refundUnfilledSplitBookings } = await import("./split-bookings");
    await lapsedCourtOrder();
    const bookingId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, hold_expires_at, payment_mode, total_amount_minor, funded_amount_minor, participant_target, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, '2026-12-04T17:00:00Z', '2026-12-04T18:00:00Z', 'expired', '2026-12-01T14:00:00Z', 'split', 8000, 2000, 4, $6)`,
      [bookingId, org, venue, court, buyer, nextId("old-split")],
    );
    const orderId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, stripe_payment_intent_id)
       VALUES ($1, $2, $3, 'paid', 'USD', 2000, 2000, $4, 'pi_old_share')`,
      [orderId, org, buyer, nextId("old-share")],
    );
    await pg.query(
      `INSERT INTO court_booking_participants (booking_id, person_id, invite_token, role, status, share_amount_minor, order_id)
       VALUES ($1, $2, $3, 'organizer', 'paid', 2000, $4)`,
      [bookingId, buyer, nextId("tok"), orderId],
    );
    expect(
      await refundUnfilledSplitBookings({
        now: new Date("2026-12-06T12:00:00.000Z"),
      }),
    ).toEqual({ bookings: 0, refundedShares: 0 });
    expect(fake.callsTo("refunds.create")).toHaveLength(0);
    // The read-only diagnostic lists it for the owner, by id and kind.
    const { listMoneyFindingRows } =
      await import("./money-findings-diagnostic");
    expect(await listMoneyFindingRows(db as never)).toContainEqual(
      expect.objectContaining({
        finding: "G3",
        entity: "court-booking",
        id: bookingId,
      }),
    );
  });

  it("G3: four friends split a court, two pay, the window passes: both paid shares are refunded in full, once, and the booking ends", async () => {
    const { expireAbandonedCheckouts } = await import("./native-checkout");
    await lapsedCourtOrder();
    const bookingId = crypto.randomUUID();
    const splitStarts = new Date("2026-12-07T17:00:00.000Z");
    // After automatic split refunds began (AUTOMATIC_SPLIT_REFUNDS_FROM).
    const opened = new Date("2026-12-06T12:00:00.000Z");
    await pg.query(
      `INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, hold_expires_at, payment_mode, total_amount_minor, funded_amount_minor, participant_target, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'held', $8, 'split', 8000, 4000, 4, $9)`,
      [
        bookingId,
        org,
        venue,
        court,
        buyer,
        splitStarts,
        new Date(splitStarts.getTime() + 90 * 60_000),
        new Date(opened.getTime() + 115 * 60_000),
        nextId("split"),
      ],
    );
    const paid: { orderId: string; intentId: string; person: string }[] = [];
    for (const [index, person] of players.slice(0, 4).entries()) {
      const payer = index < 2;
      const orderId = payer ? crypto.randomUUID() : null;
      const intentId = nextId("pi_share");
      if (orderId) {
        await pg.query(
          `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, stripe_payment_intent_id)
           VALUES ($1, $2, $3, 'paid', 'USD', 2000, 2000, $4, $5)`,
          [orderId, org, person, nextId("share"), intentId],
        );
        await pg.query(
          `INSERT INTO payments (order_id, method, amount_minor, currency, status, stripe_payment_intent_id, stripe_charge_id)
           VALUES ($1, 'stripe-checkout', 2000, 'USD', 'succeeded', $2, $3)`,
          [orderId, intentId, `ch_${intentId}`],
        );
        paid.push({ orderId, intentId, person });
      }
      await pg.query(
        `INSERT INTO court_booking_participants (booking_id, person_id, invite_token, role, status, share_amount_minor, order_id, paid_at)
         VALUES ($1, $2, $3, $4, $5, 2000, $6, $7)`,
        [
          bookingId,
          person,
          nextId("tok"),
          index === 0 ? "organizer" : "player",
          payer ? "paid" : "invited",
          orderId,
          payer ? now : null,
        ],
      );
    }

    // Still inside the window: nothing happens.
    await expireAbandonedCheckouts({
      now: new Date(opened.getTime() + 60 * 60_000),
    });
    expect(fake.callsTo("refunds.create")).toHaveLength(0);

    const after = new Date(opened.getTime() + 125 * 60_000);
    const first = await expireAbandonedCheckouts({ now: after });
    expect(first.splitSharesRefunded).toBe(2);
    await expireAbandonedCheckouts({ now: after });

    const refunds = fake.callsTo("refunds.create");
    expect(refunds).toHaveLength(2);
    expect(refunds.map((call) => call.params.payment_intent).sort()).toEqual(
      paid.map((share) => share.intentId).sort(),
    );
    expect(refunds.every((call) => call.params.amount === 2000)).toBe(true);
    expect(
      await rows<{ status: string }>(
        "select status from court_bookings where id = $1",
        [bookingId],
      ),
    ).toEqual([{ status: "expired" }]);
    expect(
      await rows<{ status: string }>(
        "select status from orders where id = any($1::uuid[]) order by status",
        [paid.map((share) => share.orderId)],
      ),
    ).toEqual([{ status: "refunded" }, { status: "refunded" }]);
    expect(
      await rows(
        "select 1 from court_booking_participants where booking_id = $1 and status = 'paid'",
        [bookingId],
      ),
    ).toHaveLength(0);
    expect(
      await rows<{ status: string; initiated_by_person_id: string }>(
        "select status, initiated_by_person_id from refund_records where order_id = any($1::uuid[]) order by initiated_by_person_id",
        [paid.map((share) => share.orderId)],
      ),
    ).toEqual(
      paid
        .map((share) => ({
          status: "succeeded",
          initiated_by_person_id: share.person,
        }))
        .sort((a, b) =>
          a.initiated_by_person_id.localeCompare(b.initiated_by_person_id),
        ),
    );
  });
});

describe("G4: a webhook job left running", () => {
  async function receivedButCutOff(lockedMinutesAgo: number, attempts = 1) {
    const refundId = nextId("re_cut");
    const received = await processStripeWebhook({
      id: nextId("evt"),
      type: "refund.created",
      created: Math.floor(now.getTime() / 1_000),
      data: {
        object: {
          id: refundId,
          object: "refund",
          amount: 500,
          currency: "usd",
          payment_intent: nextId("pi_cut"),
          status: "succeeded",
        },
      },
    } as unknown as Parameters<typeof processStripeWebhook>[0]);
    const clock = Date.now();
    // The function was killed part-way: the job reads "running" for ever.
    await pg.query(
      `UPDATE workflow_jobs SET status = 'running', attempts = $2, lock_token = gen_random_uuid(), locked_at = $3 WHERE id = $1`,
      [
        received.workflowJobId,
        attempts,
        new Date(clock - lockedMinutesAgo * 60_000),
      ],
    );
    return { jobId: received.workflowJobId!, refundId, clock };
  }
  async function job(id: string) {
    return (
      await rows<{ status: string; attempts: number }>(
        "select status, attempts from workflow_jobs where id = $1",
        [id],
      )
    )[0]!;
  }

  it("G4: the function is killed half-way through an event: once its lease has passed the job is reclaimed, applied once, and a live run is never taken", async () => {
    const { recoverReadyWorkflowJobs } = await import("./workflows");
    const live = await receivedButCutOff(2);
    const cutOff = await receivedButCutOff(20);
    await recoverReadyWorkflowJobs({ now: new Date(cutOff.clock) });
    expect(await job(cutOff.jobId)).toEqual({
      status: "succeeded",
      attempts: 2,
    });
    expect(
      await rows(
        "select 1 from processor_refunds where stripe_refund_id = $1",
        [cutOff.refundId],
      ),
    ).toHaveLength(1);
    // Still inside its lease: left alone.
    expect(await job(live.jobId)).toEqual({ status: "running", attempts: 1 });
    // Running the recovery again changes nothing.
    await recoverReadyWorkflowJobs({ now: new Date(cutOff.clock) });
    expect(await job(cutOff.jobId)).toEqual({
      status: "succeeded",
      attempts: 2,
    });
  });

  it("G4: a job cut off on its last attempt is marked failed, not run past its cap", async () => {
    const { recoverReadyWorkflowJobs } = await import("./workflows");
    const exhausted = await receivedButCutOff(20, 8);
    await recoverReadyWorkflowJobs({ now: new Date(exhausted.clock) });
    expect(await job(exhausted.jobId)).toEqual({
      status: "failed",
      attempts: 8,
    });
    expect(
      await rows(
        "select 1 from processor_refunds where stripe_refund_id = $1",
        [exhausted.refundId],
      ),
    ).toHaveLength(0);
  });
});
