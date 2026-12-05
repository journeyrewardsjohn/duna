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
