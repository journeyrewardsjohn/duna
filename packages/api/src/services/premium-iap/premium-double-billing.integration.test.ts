/**
 * F9 (docs/state-machines/FINDINGS.md): Premium can be billed twice, once on
 * the web and once through the App Store. Against a real schema (every
 * migration on an in-memory Postgres), Apple's API and the payment
 * processor replaced by stand-ins: no call leaves the machine.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
// The payment processor's client, as `payments.ts` constructs it.
vi.mock("stripe", () => ({
  default: class {
    constructor() {
      // payments.ts keeps one client; each test swaps the stand-in behind it.
      return new Proxy(
        {},
        {
          get: (_target, key) =>
            (state.stripe as Record<PropertyKey, unknown>)[key],
        },
      );
    }
  },
}));

import { premiumIapProductFor } from "@duna/core";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { recoverReadyWorkflowJobs } from "../../workflows";
import {
  createTestChain,
  renewalPayload,
  transactionPayload,
} from "./apple-chain.test-support";
import { appleSubscriptionCanStillBill } from "./double-billing";
import { verifyApplePurchase, type AppStoreReader } from "./index";
import { parseAppleRenewal, parseAppleTransaction } from "./state";
import { loadPremiumStatus } from "./status";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const chain = createTestChain();
const maya = "19000000-0000-4000-8000-0000000000a1";
const now = new Date("2026-12-01T12:05:00.000Z");
const PREMIUM = premiumIapProductFor("premium", "month").productId;
const WEB_PRICE = "price_web_premium_monthly";

/** What Apple holds, read by the stand-in for the App Store Server API. */
const apple = new Map<
  string,
  { transaction: Record<string, unknown>; status: number }
>();
const reader: AppStoreReader = async (input) => {
  const held = apple.get(input.originalTransactionId);
  if (!held) return undefined;
  return {
    transaction: parseAppleTransaction(held.transaction),
    renewal: parseAppleRenewal(
      renewalPayload({
        originalTransactionId: input.originalTransactionId,
        environment: held.transaction.environment,
      }),
    ),
    appleStatus: held.status,
  };
};
const seams = { roots: chain.roots, reader };

function buyInApp(originalTransactionId: string, environment = "Production") {
  const transaction = transactionPayload({
    originalTransactionId,
    transactionId: originalTransactionId,
    productId: PREMIUM,
    environment,
    appAccountToken: maya,
  });
  apple.set(originalTransactionId, { transaction, status: 1 });
  return verifyApplePurchase({
    personId: maya,
    signedTransaction: chain.sign(transaction),
    now,
    seams,
  });
}

/** The processor's side of one web subscription. */
interface FakeSubscription {
  status: string;
  paidMinor: number;
  refundedMinor: number;
  cancelFailuresLeft: number;
}
function fakeProcessor() {
  const subscriptions = new Map<string, FakeSubscription>();
  const calls: { method: string; key?: string; params?: unknown }[] = [];
  const refundKeys = new Map<string, unknown>();
  const sub = (id: string) => {
    const found = subscriptions.get(id);
    if (!found) throw new Error(`no such subscription ${id}`);
    return found;
  };
  const piOf = (id: string) => `pi_${id}`;
  const subOfPi = (pi: string) => pi.slice(3);
  const client = {
    subscriptions: {
      retrieve: async (id: string) => ({
        id,
        status: sub(id).status,
        currency: "usd",
        latest_invoice: `in_${id}`,
        schedule: null,
        metadata: {},
        customer: "cus_maya",
        items: { data: [{ current_period_end: 1_767_225_600 }] },
      }),
      cancel: async (
        id: string,
        params: unknown,
        options?: { idempotencyKey?: string },
      ) => {
        calls.push({
          method: "subscriptions.cancel",
          key: options?.idempotencyKey,
          params,
        });
        const found = sub(id);
        if (found.cancelFailuresLeft > 0) {
          found.cancelFailuresLeft -= 1;
          throw new Error("connection reset");
        }
        if (found.status === "canceled") throw new Error("already canceled");
        found.status = "canceled";
        return { id, status: "canceled" };
      },
    },
    invoices: {
      retrieve: async (id: string) => ({
        id,
        currency: "usd",
        total_taxes: [],
        status_transitions: { paid_at: null },
      }),
      createPreview: async (params: unknown) => {
        calls.push({ method: "invoices.createPreview", params });
        return { total: -600 };
      },
    },
    invoicePayments: {
      list: async (params: { invoice: string }) => {
        const id = params.invoice.slice(3);
        const found = sub(id);
        return {
          data:
            found.paidMinor > 0
              ? [
                  {
                    amount_paid: found.paidMinor,
                    currency: "usd",
                    payment: {
                      type: "payment_intent",
                      payment_intent: piOf(id),
                    },
                  },
                ]
              : [],
        };
      },
    },
    paymentIntents: {
      retrieve: async (pi: string) => ({
        id: pi,
        latest_charge: {
          id: `ch_${pi}`,
          amount_refunded: sub(subOfPi(pi)).refundedMinor,
        },
      }),
    },
    charges: { retrieve: async () => undefined },
    refunds: {
      create: async (
        params: { payment_intent: string; amount: number },
        options?: { idempotencyKey?: string },
      ) => {
        calls.push({
          method: "refunds.create",
          key: options?.idempotencyKey,
          params,
        });
        const key = options?.idempotencyKey ?? crypto.randomUUID();
        if (!refundKeys.has(key)) {
          sub(subOfPi(params.payment_intent)).refundedMinor += params.amount;
          refundKeys.set(key, {
            id: `re_${refundKeys.size + 1}`,
            status: "succeeded",
          });
        }
        return refundKeys.get(key);
      },
    },
  };
  return { client, subscriptions, calls };
}
let processor = fakeProcessor();

const sentEmails: { to: string; subject: string; text: string }[] = [];

async function webSubscription(input: {
  readonly id: string;
  readonly status: string;
  readonly paidMinor: number;
}) {
  processor.subscriptions.set(input.id, {
    status: input.status,
    paidMinor: input.paidMinor,
    refundedMinor: 0,
    cancelFailuresLeft: 0,
  });
  await pg.exec(`
    INSERT INTO memberships (person_id, tier_id, status, stripe_subscription_id, current_period_ends_at)
      SELECT '${maya}', id, '${input.status}', '${input.id}', '2026-12-25T00:00:00Z'
      FROM membership_tiers WHERE code = 'duna-premium-monthly' AND organization_id IS NULL;
  `);
}

/** A web subscription event (a payment retry that worked), as the webhook stores it. */
async function webEvent(subscriptionId: string, status: string) {
  const eventId = `evt_${subscriptionId}_${status}`;
  const object = {
    id: subscriptionId,
    object: "subscription",
    status,
    metadata: { dunaPersonId: maya, product: "duna-membership" },
    items: {
      data: [
        {
          price: { id: WEB_PRICE },
          current_period_start: 1_764_590_400,
          current_period_end: 1_767_225_600,
        },
      ],
    },
    cancel_at_period_end: false,
  };
  const inserted = await pg.query<{ id: string }>(
    `INSERT INTO webhook_events (provider, provider_event_id, event_type, payload, signature_verified)
     VALUES ('stripe', $1, 'customer.subscription.updated', $2, true) RETURNING id`,
    [
      eventId,
      JSON.stringify({
        id: eventId,
        type: "customer.subscription.updated",
        created: Math.floor(now.getTime() / 1000),
        data: { object },
      }),
    ],
  );
  await pg.query(
    `INSERT INTO workflow_jobs (kind, idempotency_key, payload, available_at)
     VALUES ('stripe.customer.subscription.updated', $1, $2, $3)`,
    [
      eventId,
      JSON.stringify({
        webhookEventId: inserted.rows[0]!.id,
        action: "membership.synchronized",
      }),
      now.toISOString(),
    ],
  );
}

const runJobs = async () => {
  for (let round = 0; round < 3; round += 1) {
    await recoverReadyWorkflowJobs({
      now: new Date(now.getTime() + round * 3_600_000),
      limit: 100,
    }).catch(() => []);
  }
};
const membershipStatus = async (subscriptionId: string) =>
  (
    await pg.query<{ status: string }>(
      `select status from memberships where stripe_subscription_id = '${subscriptionId}'`,
    )
  ).rows[0]?.status;
const auditActions = async () =>
  (
    await pg.query<{ action: string; reason: string }>(
      `select action, reason from audit_log where action like 'premium.web_cancel_for_app_store.%' order by created_at`,
    )
  ).rows;

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, profile_claim_status, email) VALUES
      ('${maya}', 'Maya Sand', 'maya-sand', 'claimed', 'maya@example.test');
    INSERT INTO membership_tiers (code, name, price_minor, currency, interval, stripe_price_id)
      VALUES ('duna-premium-monthly', 'Premium', 999, 'USD', 'month', '${WEB_PRICE}');
  `);
}, 120_000);

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.stubEnv("DATABASE_URL", "postgres://pglite.invalid/duna");
  vi.stubEnv("DUNA_DATA_SOURCE", "");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_stand_in");
  vi.stubEnv("RESEND_API_KEY", "re_stand_in");
  vi.stubEnv("RESEND_FROM_EMAIL", "premium@duna.test");
  vi.stubEnv("APPLE_IAP_ISSUER_ID", "test-issuer");
  vi.stubEnv("APPLE_IAP_KEY_ID", "TESTKEYID1");
  vi.stubEnv("APPLE_IAP_PRIVATE_KEY", "not-used-by-the-stand-in-reader");
  vi.stubEnv("APPLE_IAP_APP_APPLE_ID", "");
  sentEmails.length = 0;
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as {
      to: string[];
      subject: string;
      text: string;
    };
    sentEmails.push({
      to: body.to[0]!,
      subject: body.subject,
      text: body.text,
    });
    return new Response(JSON.stringify({ id: `email_${sentEmails.length}` }), {
      status: 200,
    });
  });
  processor = fakeProcessor();
  state.stripe = processor.client;
  apple.clear();
  await pg.exec(`
    DELETE FROM workflow_jobs; DELETE FROM webhook_events; DELETE FROM audit_log;
    DELETE FROM apple_notifications; DELETE FROM apple_subscriptions; DELETE FROM memberships;
  `);
});

describe("F9: Premium is never billed by the web and the App Store at once", () => {
  it("a member's card fails on the web, Premium switches off: the app does not sell Premium while the web subscription can still bill", async () => {
    await webSubscription({
      id: "sub_retrying",
      status: "past_due",
      paidMinor: 0,
    });
    const status = await loadPremiumStatus({
      personId: maya,
      adult: true,
      now,
    });
    expect(status.entitlement.active).toBe(false);
    expect(status.purchase).toMatchObject({
      available: false,
      reason: "web_billing",
    });
    expect(status.purchase.message).toMatch(/charge you twice/);
  });

  it("web checkout is refused while the App Store subscription is retrying a failed renewal", async () => {
    await buyInApp("2600000000000001");
    expect(await appleSubscriptionCanStillBill(maya)).toBe(true);
    await pg.exec(`UPDATE apple_subscriptions SET status = 'billing_retry'`);
    expect(await appleSubscriptionCanStillBill(maya)).toBe(true);
    await pg.exec(`UPDATE apple_subscriptions SET status = 'expired'`);
    expect(await appleSubscriptionCanStillBill(maya)).toBe(false);
  });

  it("they buy Premium in the app anyway: the retrying web subscription is cancelled, nothing is refunded (nothing was taken) and they are told", async () => {
    await webSubscription({
      id: "sub_retrying",
      status: "past_due",
      paidMinor: 0,
    });
    expect((await buyInApp("2600000000000002")).outcome).toBe("active");
    await runJobs();

    expect(processor.subscriptions.get("sub_retrying")!.status).toBe(
      "canceled",
    );
    expect(
      processor.calls.filter((call) => call.method === "refunds.create"),
    ).toEqual([]);
    expect(await membershipStatus("sub_retrying")).toBe("canceled");
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe("maya@example.test");
    expect(sentEmails[0]!.text).toMatch(/Nothing more will be charged there/);
    expect((await auditActions()).map((row) => row.action)).toEqual([
      "premium.web_cancel_for_app_store.started",
      "premium.web_cancel_for_app_store.done",
    ]);
  });

  it("the web retry then succeeds: the web subscription is cancelled and the unused part refunded once, as the processor quotes it", async () => {
    expect((await buyInApp("2600000000000003")).outcome).toBe("active");
    await webSubscription({
      id: "sub_recovered",
      status: "past_due",
      paidMinor: 999,
    });
    await webEvent("sub_recovered", "active");
    await runJobs();

    const refunds = processor.calls.filter(
      (call) => call.method === "refunds.create",
    );
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      key: expect.stringMatching(/^premium-web-cancel:.+:refund$/),
      params: {
        payment_intent: "pi_sub_recovered",
        amount: 600,
        reason: "duplicate",
      },
    });
    expect(processor.subscriptions.get("sub_recovered")).toMatchObject({
      status: "canceled",
      refundedMinor: 600,
    });
    expect(await membershipStatus("sub_recovered")).toBe("canceled");
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.text).toMatch(/\$6\.00/);

    // A repeated or late event changes nothing: no second refund, no second cancel.
    await webEvent("sub_recovered", "past_due");
    await runJobs();
    expect(
      processor.calls.filter((call) => call.method === "refunds.create"),
    ).toHaveLength(1);
    expect(
      processor.calls.filter((call) => call.method === "subscriptions.cancel"),
    ).toHaveLength(1);
    expect(sentEmails).toHaveLength(1);
  });

  it("a crash between the refund and the cancel: the retry cancels and does not refund again", async () => {
    expect((await buyInApp("2600000000000004")).outcome).toBe("active");
    await webSubscription({
      id: "sub_crash",
      status: "active",
      paidMinor: 999,
    });
    processor.subscriptions.get("sub_crash")!.cancelFailuresLeft = 1;
    await webEvent("sub_crash", "active");
    await runJobs();

    expect(processor.subscriptions.get("sub_crash")).toMatchObject({
      status: "canceled",
      refundedMinor: 600,
    });
    // Refund attempted once; the second attempt saw the payment refunded.
    expect(
      processor.calls.filter((call) => call.method === "refunds.create"),
    ).toHaveLength(1);
    expect(sentEmails).toHaveLength(1);
  });

  it("a test purchase from Apple's sandbox never cancels a real web subscription", async () => {
    await webSubscription({ id: "sub_real", status: "past_due", paidMinor: 0 });
    expect((await buyInApp("2600000000000005", "Sandbox")).outcome).toBe(
      "active",
    );
    await runJobs();
    expect(processor.subscriptions.get("sub_real")!.status).toBe("past_due");
    expect(processor.calls).toEqual([]);
  });
});
