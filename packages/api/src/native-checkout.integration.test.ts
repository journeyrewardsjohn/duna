import {
  afterAll,
  afterEach,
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
      // The client is created once; each test installs a fresh processor.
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

import { BILLING_ADDRESS_REQUIRED_MESSAGE } from "@duna/core";
import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor as actor,
  walletState,
} from "./catalog-booking.test-support";
import { startCatalogCheckout } from "./catalog-checkout";
import { loadCreditPacks } from "./credit-packs";
import {
  cancelUnpaidCheckout,
  expireAbandonedCheckouts,
  readPaymentOutcome,
} from "./native-checkout";
import {
  createFakeStripe,
  type FakeStripe,
} from "./native-checkout.test-support";
import { processStripeWebhook } from "./webhooks";
import {
  processWorkflowJobById,
  projectSubscriptionOrderPaid,
  projectSucceededOrderPayment,
  reverseNativeOrderTaxForRefund,
} from "./workflows";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, players, item, variant, now } = academy;
const buyer = players[0]!;
const membership = "60000000-0000-4000-8000-000000000001";
const membershipVariant = "60000000-0000-4000-8000-000000000002";
const membershipPrice = "60000000-0000-4000-8000-000000000003";
const clinic = "61000000-0000-4000-8000-000000000001";
const clinicVariant = "61000000-0000-4000-8000-000000000002";
const pack = "62000000-0000-4000-8000-000000000001";
const packVariant = "62000000-0000-4000-8000-000000000002";
const austin = { country: "US", postalCode: "78701" } as const;
let fake: FakeStripe;
let keySequence = 0;
const key = () =>
  `70000000-0000-4000-8000-${String((keySequence += 1)).padStart(12, "0")}`;

/** Keys that differ per order or mark the surface; all others must match. */
const PER_ORDER_KEYS = [
  "dunaOrderId",
  "channel",
  "dunaTaxCalculationId",
  "dunaTaxMinor",
] as const;
function without(metadata: unknown, keys: readonly string[]) {
  return Object.fromEntries(
    Object.entries(metadata as Record<string, string>).filter(
      ([key]) => !keys.includes(key),
    ),
  );
}
interface FakeItem {
  readonly price?: string;
  readonly quantity?: number;
  readonly price_data?: {
    readonly unit_amount: number;
    readonly recurring?: unknown;
    readonly tax_behavior?: string;
    readonly product?: string;
    readonly product_data?: { readonly tax_code?: string };
  };
}

async function rows<T>(sql: string, parameters: unknown[] = []) {
  return (await pg.query<T>(sql, parameters)).rows;
}
async function order(id: string) {
  return (
    await rows<{
      status: string;
      total_minor: number;
      tax_total_minor: number;
      stripe_payment_intent_id: string | null;
    }>(
      "select status, total_minor, tax_total_minor, stripe_payment_intent_id from orders where id = $1",
      [id],
    )
  )[0]!;
}
async function fulfillmentStatus(orderId: string) {
  return (
    await rows<{ status: string }>(
      "select status from catalog_fulfillments where order_id = $1",
      [orderId],
    )
  )[0]?.status;
}
async function credits(personId = buyer) {
  return (await walletState(pg, personId))?.cached;
}

function start(extra: Partial<Parameters<typeof startCatalogCheckout>[0]>) {
  return startCatalogCheckout({
    actor: actor(buyer),
    catalogItemId: item,
    catalogVariantId: variant,
    paymentMethod: "credit",
    paymentSurface: "native",
    quantity: 1,
    catalogSessionOccurrenceId: academy.occurrence,
    successUrl: "https://duna.test/ok",
    cancelUrl: "https://duna.test/cancel",
    idempotencyKey: key(),
    requestId: `request-${keySequence}`,
    now,
    ...extra,
  });
}
const withMembership = {
  requiredMembership: {
    catalogItemId: membership,
    catalogVariantId: membershipVariant,
    membershipPolicyAccepted: true,
  },
} as const;

/** The payment webhook, as the workflow runs it. */
function paymentWebhook(intentId: string) {
  return projectSucceededOrderPayment({
    object: fake.intentEvent(intentId),
    occurredAt: now,
    traceId: `evt_${intentId}`,
  });
}

let eventSequence = 0;
/**
 * A processor event as it arrives: stored by the webhook route and run by
 * its workflow job, exactly as production does.
 */
async function deliverStripeEvent(
  type: string,
  object: Record<string, unknown>,
): Promise<void> {
  const received = await processStripeWebhook({
    id: `evt_test_${(eventSequence += 1)}`,
    type,
    created: Math.floor(now.getTime() / 1_000),
    data: { object },
  } as unknown as Parameters<typeof processStripeWebhook>[0]);
  if (received.workflowJobId) {
    await processWorkflowJobById(
      received.workflowJobId,
      new Date(Date.now() + 1_000),
    );
  }
}

/** The payment the hosted page creates for an order (with its metadata). */
function hostedIntent(orderId: string, amount: number) {
  const id = `pi_hosted_${(eventSequence += 1)}`;
  const intent = {
    id,
    amount,
    amount_received: 0,
    currency: "usd",
    status: "requires_payment_method",
    client_secret: `${id}_secret`,
    capture_method: "automatic" as const,
    metadata: { dunaOrderId: orderId },
    last_payment_error: null as Record<string, unknown> | null,
    latest_charge: null as string | null,
  };
  fake.state.intents.set(id, intent);
  return intent;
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
  await pg.exec(`
    UPDATE organizations SET stripe_account_id = 'acct_test', stripe_charges_enabled = true, stripe_tax_enabled = false, country_code = 'US' WHERE id = '${org}';
    UPDATE catalog_items SET membership_required = true WHERE id = '${item}';
    UPDATE catalog_prices SET credit_amount = 3 WHERE catalog_item_id = '${item}';
    INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, allow_card, allow_credits, taxable, configuration)
      VALUES ('${membership}', '${org}', 'plan', 'membership', 'academy-membership', 'Academy Membership', 'active', true, false, true, '{}'::jsonb),
             ('${clinic}', '${org}', 'service', 'assessment', 'skills-check', 'Skills check', 'active', true, false, true, '{"deliveryMode":"online"}'::jsonb),
             ('${pack}', '${org}', 'plan', 'credit-pack', 'three-credits', '3 credits', 'active', true, false, true, '{}'::jsonb);
    INSERT INTO catalog_variants (id, organization_id, catalog_item_id, title, stripe_product_id)
      VALUES ('${membershipVariant}', '${org}', '${membership}', 'Annual', 'prod_member'),
             ('${clinicVariant}', '${org}', '${clinic}', 'Skills check', 'prod_clinic'),
             ('${packVariant}', '${org}', '${pack}', '3 credits', 'prod_pack');
    INSERT INTO catalog_prices (id, organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency, recurring_interval, recurring_interval_count, stripe_price_id)
      VALUES ('${membershipPrice}', '${org}', '${membership}', '${membershipVariant}', 'card', 7500, 'USD', 'year', 1, 'price_member'),
             (gen_random_uuid(), '${org}', '${clinic}', '${clinicVariant}', 'card', 4000, 'USD', null, null, 'price_clinic'),
             (gen_random_uuid(), '${org}', '${pack}', '${packVariant}', 'card', 3000, 'USD', null, null, 'price_pack');
    INSERT INTO catalog_entitlements (organization_id, plan_catalog_item_id, kind, quantity)
      VALUES ('${org}', '${pack}', 'credit-grant', 3);
    INSERT INTO membership_tiers (organization_id, code, name, price_minor, currency, interval, stripe_price_id)
      VALUES ('${org}', 'academy', 'Academy Membership', 7500, 'USD', 'year', 'price_member');
  `);
  fake.setPrice(
    "price_member",
    { unit_amount: 7500, product: "prod_member" },
    "txcd_50021001",
  );
  fake.setPrice(
    "price_clinic",
    { unit_amount: 4000, product: "prod_clinic" },
    "txcd_50021103",
  );
  fake.setPrice(
    "price_pack",
    { unit_amount: 3000, product: "prod_pack" },
    "txcd_20030000",
  );
});

afterAll(async () => {
  await pg.close();
});

describe("a purchase that needs a membership (the 1 December report)", () => {
  it("is refused before anything is charged when the wallet cannot cover it", async () => {
    await pg.query(
      "update catalog_prices set credit_amount = 30 where catalog_item_id = $1",
      [item],
    );
    await expect(start(withMembership)).rejects.toThrow(/You need 30/);
    // No membership payment was ever created, so nothing could be charged.
    expect(fake.callsTo("subscriptions.create")).toHaveLength(0);
    expect(fake.callsTo("paymentIntents.create")).toHaveLength(0);
    expect(
      await rows("select 1 from orders where status in ('pending', 'paid')"),
    ).toHaveLength(0);
    expect(await credits()).toBe(10);
  });

  it("paid with club credits: the buyer ends with the membership and the item", async () => {
    const result = await start(withMembership);
    expect(result.mode).toBe("awaiting-membership");
    expect(result.creditsApplied).toBe(3);
    // One confirmation: both lines and both charges, before anything is taken.
    expect(result.requiredMembership?.charge).toMatchObject({
      lines: [
        { label: "Academy Membership", amountMinor: 7500 },
        { label: "Service fee", amountMinor: 563 },
      ],
      taxMinor: 0,
      totalMinor: 8063,
      recurring: { interval: "year", intervalCount: 1 },
    });
    // The credits are reserved with the hold; the purchase is not the
    // buyer's yet.
    expect(await credits()).toBe(7);
    expect(await fulfillmentStatus(result.orderId)).not.toBe("ready");
    expect(
      await readPaymentOutcome({
        actor: actor(buyer),
        orderId: result.orderId,
        now,
      }),
    ).toMatchObject({ outcome: "pending", followOn: "waiting" });

    const intentId = result.requiredMembership!.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(intentId);
    await paymentWebhook(intentId);

    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "paid",
    );
    expect((await order(result.orderId)).status).toBe("paid");
    expect(await fulfillmentStatus(result.orderId)).toBe("ready");
    expect(await credits()).toBe(7);

    // The webhook again, and the direct read: nothing is taken twice.
    await paymentWebhook(intentId);
    const outcome = await readPaymentOutcome({
      actor: actor(buyer),
      orderId: result.orderId,
      now,
    });
    expect(outcome.outcome).toBe("paid");
    expect(outcome.receipt.creditsApplied).toBe(3);
    expect(await credits()).toBe(7);
  });

  it("completes from the direct read alone when the webhook never arrives", async () => {
    const result = await start(withMembership);
    fake.confirmInSheet(
      result.requiredMembership!.paymentSheet!.paymentIntentId!,
    );
    const outcome = await readPaymentOutcome({
      actor: actor(buyer),
      orderId: result.orderId,
      now,
    });
    expect(outcome.outcome).toBe("paid");
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "paid",
    );
    expect(await credits()).toBe(7);
  });

  it("closing the sheet leaves neither: no charge, no credits taken, the place released", async () => {
    const result = await start(withMembership);
    const outcome = await cancelUnpaidCheckout({
      actor: actor(buyer),
      orderId: result.orderId,
      now,
    });
    expect(outcome.outcome).toBe("cancelled");
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "cancelled",
    );
    expect(await fulfillmentStatus(result.orderId)).toBe("cancelled");
    expect(fake.callsTo("subscriptions.cancel")).toHaveLength(1);
    expect(await credits()).toBe(10);
    // The old attempt does not block a new one for the same session.
    const again = await start(withMembership);
    expect(again.mode).toBe("awaiting-membership");
  });

  it("reserves the credits with the hold: nothing else can spend them, and completion asks the wallet for nothing", async () => {
    const result = await start(withMembership);
    expect(await credits()).toBe(7);
    // The same wallet cannot pay for something that needs the reserved 3.
    await pg.query(
      "update catalog_prices set credit_amount = 8 where catalog_item_id = $1",
      [item],
    );
    await pg.query(
      "update catalog_items set membership_required = false where id = $1",
      [item],
    );
    await expect(
      start({ catalogSessionOccurrenceId: academy.secondOccurrence }),
    ).rejects.toThrow(/You need 8/);
    // Everything left in the wallet is spent elsewhere before the membership
    // is paid. The held purchase still completes.
    await pg.exec(`
      UPDATE organization_credit_grants SET remaining_credits = 0, status = 'exhausted' WHERE remaining_credits > 0;
      UPDATE organization_wallets SET cached_available_credits = 0;
    `);
    const intentId = result.requiredMembership!.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(intentId);
    await paymentWebhook(intentId);
    expect(await fulfillmentStatus(result.orderId)).toBe("ready");
    expect(
      (
        await readPaymentOutcome({
          actor: actor(buyer),
          orderId: result.orderId,
          now,
        })
      ).outcome,
    ).toBe("paid");
  });

  it("returns the reserved credits and the place when the hold runs out unpaid", async () => {
    const result = await start(withMembership);
    expect(await credits()).toBe(7);
    const later = new Date(now.getTime() + 45 * 60_000);
    await expireAbandonedCheckouts({ now: later });
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "cancelled",
    );
    expect(await fulfillmentStatus(result.orderId)).toBe("cancelled");
    expect(await credits()).toBe(10);
    expect(
      (
        await readPaymentOutcome({
          actor: actor(buyer),
          orderId: result.orderId,
          now: later,
        })
      ).outcome,
    ).toBe("cancelled");
    // A second sweep returns nothing twice.
    await expireAbandonedCheckouts({ now: later });
    expect(await credits()).toBe(10);
  });

  it("completes with the membership payment itself: it does not wait for the membership to show as active (the cancelled 12:05:50 order)", async () => {
    // 1 December: the app charged the membership, waited for it to show as
    // active, then started the purchase as a second call, which could still
    // be refused. Here the purchase is secured before the charge, and the
    // payment that marks the membership paid completes it in the same step,
    // while no membership record or membership credits exist yet.
    const result = await start(withMembership);
    const intentId = result.requiredMembership!.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(intentId);
    await paymentWebhook(intentId);
    expect(
      await rows("select 1 from memberships where person_id = $1", [buyer]),
    ).toHaveLength(0);
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "paid",
    );
    expect(await fulfillmentStatus(result.orderId)).toBe("ready");
    expect(await credits()).toBe(7);
    expect(
      await rows(
        "select 1 from orders where status = 'cancelled' and buyer_person_id = $1",
        [buyer],
      ),
    ).toHaveLength(0);
  });

  it("paid by card: the item is only authorised, and captured when the membership is paid", async () => {
    const result = await start({
      ...withMembership,
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    expect(result.mode).toBe("awaiting-membership");
    const itemIntent = result.paymentSheet!.paymentIntentId!;
    const memberIntent =
      result.requiredMembership!.paymentSheet!.paymentIntentId!;
    expect(fake.state.intents.get(itemIntent)!.capture_method).toBe("manual");
    expect(result.charge?.totalMinor).toBe(
      fake.state.intents.get(itemIntent)!.amount,
    );

    fake.confirmInSheet(itemIntent);
    expect(fake.state.intents.get(itemIntent)!.amount_received).toBe(0);
    fake.confirmInSheet(memberIntent);
    await paymentWebhook(memberIntent);
    expect(fake.callsTo("paymentIntents.capture")).toHaveLength(1);
    await paymentWebhook(itemIntent);

    expect((await order(result.orderId)).status).toBe("paid");
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "paid",
    );
    expect(await credits()).toBe(13);
  });

  it("F1: a new member confirms the purchase sheet, takes a while on the membership sheet, the sweep reaches the held purchase first: the purchase waits and completes when the membership is paid", async () => {
    const result = await start({
      ...withMembership,
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    const itemIntent = result.paymentSheet!.paymentIntentId!;
    const memberIntent =
      result.requiredMembership!.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(itemIntent);
    // The membership is the newer attempt; the sweep (one at a time, oldest
    // first) reaches the held purchase while the membership is still open.
    await pg.query("update orders set expires_at = $2 where id = $1", [
      result.requiredMembership!.orderId,
      new Date(now.getTime() + 50 * 60_000),
    ]);
    const later = new Date(now.getTime() + 45 * 60_000);
    await expireAbandonedCheckouts({ now: later, limit: 1 });
    expect(fake.state.intents.get(itemIntent)!.status).toBe("requires_capture");
    expect((await order(result.orderId)).status).toBe("pending");

    // The bank approves the membership payment.
    fake.confirmInSheet(memberIntent);
    await paymentWebhook(memberIntent);
    await paymentWebhook(itemIntent);
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "paid",
    );
    expect((await order(result.orderId)).status).toBe("paid");
    expect(await credits()).toBe(13);
  });

  it("F1: the membership was never paid: the sweep releases the held card purchase with it and never marks it settled", async () => {
    const result = await start({
      ...withMembership,
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    const itemIntent = result.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(itemIntent);
    const later = new Date(now.getTime() + 45 * 60_000);
    await expireAbandonedCheckouts({ now: later });
    await expireAbandonedCheckouts({ now: later });
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "cancelled",
    );
    expect((await order(result.orderId)).status).toBe("cancelled");
    expect(fake.state.intents.get(itemIntent)!.status).toBe("canceled");
    const [details] = await rows<{ details: Record<string, unknown> }>(
      "select details from catalog_fulfillments where order_id = $1",
      [result.orderId],
    );
    expect(details?.details.followOnSettledAt).toBeUndefined();
    expect(details?.details.followOnReleasedAt).toBeDefined();
  });

  it("paid by card, membership sheet closed: the authorisation is voided and nothing is taken", async () => {
    const result = await start({
      ...withMembership,
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    const itemIntent = result.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(itemIntent);
    await cancelUnpaidCheckout({
      actor: actor(buyer),
      orderId: result.requiredMembership!.orderId,
      now,
    });
    expect(fake.state.intents.get(itemIntent)!.status).toBe("canceled");
    expect(fake.state.intents.get(itemIntent)!.amount_received).toBe(0);
    expect((await order(result.orderId)).status).toBe("cancelled");
    expect(await credits()).toBe(10);
  });
});

describe("the kill switch pay.nativeCheckout", () => {
  const membershipAlone = {
    catalogItemId: membership,
    catalogVariantId: membershipVariant,
    paymentMethod: "card",
    catalogSessionOccurrenceId: undefined,
    membershipPolicyAccepted: true,
  } as const;
  const packPurchase = {
    catalogItemId: pack,
    catalogVariantId: packVariant,
    paymentMethod: "card",
    catalogSessionOccurrenceId: undefined,
  } as const;
  const switchOff = (organizationId: string | null = null) =>
    pg.query(
      "insert into feature_flags (key, enabled, organization_id) values ('pay.nativeCheckout', false, $1)",
      [organizationId],
    );
  afterEach(async () => {
    await pg.query("delete from feature_flags");
  });

  it("on (the default): a membership asked for natively gets the payment sheet", async () => {
    const result = await start(membershipAlone);
    expect(result.paymentSheet).toBeDefined();
    expect(result.checkoutUrl).toBeUndefined();
  });

  it("off everywhere: the app is answered as before, hosted where the old code chose it", async () => {
    await switchOff();
    const member = await start(membershipAlone);
    expect(member.checkoutUrl).toBeDefined();
    expect(member.paymentSheet).toBeUndefined();
    expect(fake.callsTo("subscriptions.create")).toHaveLength(0);
    // What was native before stays native: a one-off without tax or a code.
    const plain = await start(packPurchase);
    expect(plain.paymentSheet).toBeDefined();
    expect(plain.checkoutUrl).toBeUndefined();
    // With tax it went to the hosted page before, and does again.
    await pg.query(
      "update organizations set stripe_tax_enabled = true where id = $1",
      [org],
    );
    const taxed = await start({ ...packPurchase, billingAddress: austin });
    expect(taxed.checkoutUrl).toBeDefined();
    expect(taxed.paymentSheet).toBeUndefined();
    expect(fake.callsTo("tax.calculations.create")).toHaveLength(0);
  });

  it("off for one organization only: that organization, not the others", async () => {
    await switchOff("00000000-0000-4000-8000-00000000ffff").catch(
      () =>
        // No such organization to reference: the global row is tested above.
        undefined,
    );
    expect((await start(membershipAlone)).paymentSheet).toBeDefined();
    await pg.query("delete from feature_flags");
    await switchOff(org);
    const result = await start(membershipAlone);
    expect(result.checkoutUrl).toBeDefined();
    expect(result.paymentSheet).toBeUndefined();
  });

  it("off: a purchase with its membership is still held first, and completes when the hosted membership is paid", async () => {
    await switchOff();
    const result = await start(withMembership);
    expect(result.mode).toBe("awaiting-membership");
    expect(result.requiredMembership?.checkoutUrl).toBeDefined();
    expect(result.requiredMembership?.paymentSheet).toBeUndefined();
    expect(await credits()).toBe(7);
    expect(await fulfillmentStatus(result.orderId)).not.toBe("ready");
    // The hosted page's webhook.
    await projectSubscriptionOrderPaid({
      orderId: result.requiredMembership!.orderId,
      subscriptionId: "sub_hosted",
      occurredAt: now,
      traceId: "evt_hosted",
    });
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "paid",
    );
    expect(await fulfillmentStatus(result.orderId)).toBe("ready");
    expect(await credits()).toBe(7);
  });

  it("off: a hosted membership page nobody paid releases the held purchase and its credits", async () => {
    await switchOff();
    const result = await start(withMembership);
    expect(await credits()).toBe(7);
    await expireAbandonedCheckouts({
      now: new Date(now.getTime() + 26 * 60 * 60_000),
    });
    expect((await order(result.requiredMembership!.orderId)).status).toBe(
      "cancelled",
    );
    expect(await fulfillmentStatus(result.orderId)).toBe("cancelled");
    expect(await credits()).toBe(10);
  });
});

describe("native payment equals hosted checkout", () => {
  const clinicPurchase = {
    catalogItemId: clinic,
    catalogVariantId: clinicVariant,
    paymentMethod: "card",
    catalogSessionOccurrenceId: undefined,
  } as const;

  beforeEach(async () => {
    await pg.query(
      "update organizations set stripe_tax_enabled = true where id = $1",
      [org],
    );
  });

  it("asks for a billing location before anything is written", async () => {
    await expect(start(clinicPurchase)).rejects.toThrow(
      BILLING_ADDRESS_REQUIRED_MESSAGE,
    );
    expect(await rows("select 1 from orders")).toHaveLength(0);
    await expect(
      start({
        ...clinicPurchase,
        billingAddress: { country: "US", postalCode: "00000" },
      }),
    ).rejects.toThrow(/not recognised/);
    expect(await rows("select 1 from orders")).toHaveLength(0);
  });

  it("a one-off purchase: same lines, tax codes, routing, metadata and total", async () => {
    const native = await start({ ...clinicPurchase, billingAddress: austin });
    fake.state.hostedBillingAddress = { country: "US", postal_code: "78701" };
    const hosted = await start({ ...clinicPurchase, paymentSurface: "hosted" });
    expect(hosted.checkoutUrl).toBeDefined();
    expect(native.checkoutUrl).toBeUndefined();

    const session = [...fake.state.sessions.values()][0]!;
    const intent = fake.state.intents.get(
      native.paymentSheet!.paymentIntentId!,
    )!;
    expect(intent.amount).toBe(session.amount_total);
    expect(native.charge).toMatchObject({
      taxMinor: (session.total_details as { amount_tax: number }).amount_tax,
      totalMinor: session.amount_total,
    });
    // 8.25% of the 40.00 item and of the 3.00 service fee, line by line.
    expect(native.charge!.taxMinor).toBe(355);

    const sessionParams = fake.callsTo("checkout.sessions.create")[0]!.params;
    const intentParams = fake.callsTo("paymentIntents.create")[0]!.params;
    const hostedIntentData = sessionParams.payment_intent_data as Record<
      string,
      unknown
    >;
    expect(intentParams.application_fee_amount).toBe(
      hostedIntentData.application_fee_amount,
    );
    expect(intentParams.transfer_data).toEqual(hostedIntentData.transfer_data);
    expect(intentParams.on_behalf_of).toBe(hostedIntentData.on_behalf_of);
    const strip = (metadata: unknown) => without(metadata, PER_ORDER_KEYS);
    expect(strip(intentParams.metadata)).toEqual(
      strip(hostedIntentData.metadata),
    );
    const calculation = fake.callsTo("tax.calculations.create")[0]!.params;
    expect(
      (calculation.line_items as { tax_code: string }[]).map(
        (line) => line.tax_code,
      ),
    ).toEqual(["txcd_50021103", "txcd_20030000"]);
  });

  it("records tax once on success, withholds it once, and reverses it on refund", async () => {
    const native = await start({ ...clinicPurchase, billingAddress: austin });
    const intentId = native.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(intentId);
    await paymentWebhook(intentId);
    await paymentWebhook(intentId);
    await readPaymentOutcome({
      actor: actor(buyer),
      orderId: native.orderId,
      now,
    });

    const paid = await order(native.orderId);
    expect(paid).toMatchObject({
      status: "paid",
      tax_total_minor: 355,
      total_minor: native.charge!.totalMinor,
    });
    expect(fake.state.taxTransactions).toHaveLength(1);
    expect(fake.state.taxTransactions[0]).toMatchObject({
      reference: native.orderId,
    });
    expect(fake.state.transferReversals).toHaveLength(1);
    expect(fake.state.transferReversals[0]).toMatchObject({ amount: 355 });
    const context = await rows<{ status: string; id: string | null }>(
      "select status, stripe_tax_transaction_id as id from order_tax_contexts where order_id = $1",
      [native.orderId],
    );
    expect(context[0]).toMatchObject({ status: "committed" });
    expect(context[0]!.id).toBeTruthy();

    // A refund webhook reverses the recorded tax, once, for a native order.
    const refund = {
      id: "re_1",
      status: "succeeded",
      payment_intent: intentId,
      amount: native.charge!.totalMinor,
    };
    await reverseNativeOrderTaxForRefund(refund);
    await reverseNativeOrderTaxForRefund(refund);
    expect(fake.state.taxReversals).toHaveLength(1);
    expect(fake.state.taxReversals[0]).toMatchObject({
      mode: "full",
      original_transaction: context[0]!.id,
    });
  });

  it("a membership: the subscription the sheet confirms is the hosted one, item for item", async () => {
    const native = await start({
      catalogItemId: membership,
      catalogVariantId: membershipVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
      membershipPolicyAccepted: true,
      billingAddress: austin,
    });
    fake.state.hostedBillingAddress = { country: "US", postal_code: "78701" };
    const hosted = await start({
      catalogItemId: membership,
      catalogVariantId: membershipVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
      membershipPolicyAccepted: true,
      paymentSurface: "hosted",
    });
    expect(native.checkoutUrl).toBeUndefined();
    expect(native.paymentSheet?.paymentIntentId).toMatch(/^pi_/);

    const session = [...fake.state.sessions.values()][0]!;
    expect(native.charge!.totalMinor).toBe(session.amount_total);
    expect(native.charge!.taxMinor).toBe(665);
    const subscription = fake.callsTo("subscriptions.create")[0]!.params;
    const sessionParams = fake.callsTo("checkout.sessions.create")[0]!.params;
    const hostedSubscription = sessionParams.subscription_data as Record<
      string,
      unknown
    >;
    // The subscription API names the fee's product by id where the hosted
    // page describes it inline; price, interval, tax behaviour and tax code
    // are the same.
    const shape = (items: unknown) =>
      (items as FakeItem[]).map((entry) =>
        entry.price
          ? { price: entry.price, quantity: entry.quantity }
          : {
              unitAmount: entry.price_data?.unit_amount,
              recurring: entry.price_data?.recurring,
              taxBehavior: entry.price_data?.tax_behavior,
              taxCode:
                entry.price_data?.product_data?.tax_code ??
                fake.state.products.get(entry.price_data?.product ?? "")
                  ?.tax_code,
            },
      );
    expect(shape(subscription.items)).toEqual(shape(sessionParams.line_items));
    expect(subscription.automatic_tax).toEqual(sessionParams.automatic_tax);
    expect(subscription.transfer_data).toEqual(
      hostedSubscription.transfer_data,
    );
    expect(subscription.on_behalf_of).toBe(hostedSubscription.on_behalf_of);
    expect(subscription.invoice_settings).toEqual(
      hostedSubscription.invoice_settings,
    );
    expect(subscription).not.toHaveProperty("application_fee_percent");
    expect(subscription.payment_behavior).toBe("default_incomplete");
    expect(subscription.payment_settings).toEqual({
      save_default_payment_method: "on_subscription",
    });
    const nativeMetadata = without(subscription.metadata, PER_ORDER_KEYS);
    const hostedMetadata = without(hostedSubscription.metadata, PER_ORDER_KEYS);
    expect(nativeMetadata).toEqual(hostedMetadata);

    // Paid: the native order lands exactly where the hosted one does.
    const intentId = native.paymentSheet!.paymentIntentId!;
    fake.confirmInSheet(intentId);
    await paymentWebhook(intentId);
    await projectSubscriptionOrderPaid({
      orderId: hosted.orderId,
      amountTotalMinor: Number(session.amount_total),
      currency: "USD",
      occurredAt: now,
      traceId: "evt_hosted",
    });
    const [nativeOrder, hostedOrder] = [
      await order(native.orderId),
      await order(hosted.orderId),
    ];
    expect(nativeOrder).toMatchObject({
      status: "paid",
      total_minor: hostedOrder.total_minor,
      tax_total_minor: hostedOrder.tax_total_minor,
    });
    expect(
      await rows<{ method: string; amount_minor: number }>(
        "select method, amount_minor from payments where order_id = $1",
        [native.orderId],
      ),
    ).toEqual(
      await rows(
        "select method, amount_minor from payments where order_id = $1",
        [hosted.orderId],
      ),
    );
    // The one-off tax transaction is not used: the invoice carries its tax.
    expect(fake.state.taxTransactions).toHaveLength(0);
  });
});

describe("abandoned attempts", () => {
  const later = new Date(now.getTime() + 45 * 60_000);
  const hostedMembership = {
    catalogItemId: membership,
    catalogVariantId: membershipVariant,
    paymentMethod: "card",
    catalogSessionOccurrenceId: undefined,
    membershipPolicyAccepted: true,
    paymentSurface: "hosted",
  } as const;

  it("expires an unpaid hosted page and cancels its order, once", async () => {
    const abandoned = await start(hostedMembership);
    expect(await expireAbandonedCheckouts({ now })).toMatchObject({
      expired: 0,
    });
    expect(await expireAbandonedCheckouts({ now: later })).toMatchObject({
      examined: 1,
      expired: 1,
    });
    expect((await order(abandoned.orderId)).status).toBe("cancelled");
    expect(fake.callsTo("checkout.sessions.expire")).toHaveLength(1);
    expect(await expireAbandonedCheckouts({ now: later })).toMatchObject({
      examined: 0,
    });
  });

  it("never cancels a hosted page that was paid", async () => {
    const paid = await start(hostedMembership);
    const session = [...fake.state.sessions.values()][0]!;
    session.status = "complete";
    session.payment_status = "paid";
    expect(await expireAbandonedCheckouts({ now: later })).toMatchObject({
      expired: 0,
    });
    expect((await order(paid.orderId)).status).toBe("pending");
  });

  it("ends an abandoned native sheet and records one that was paid", async () => {
    const abandoned = await start({
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    const paid = await start({
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    fake.confirmInSheet(paid.paymentSheet!.paymentIntentId!);
    expect(await expireAbandonedCheckouts({ now: later })).toMatchObject({
      examined: 2,
      expired: 1,
      recovered: 1,
    });
    expect((await order(abandoned.orderId)).status).toBe("cancelled");
    expect(
      fake.state.intents.get(abandoned.paymentSheet!.paymentIntentId!)!.status,
    ).toBe("canceled");
    expect((await order(paid.orderId)).status).toBe("paid");
    expect(await credits()).toBe(13);
  });

  it("offers the club's own credit packs with the server's balance", async () => {
    const offered = await loadCreditPacks({
      actor: actor(buyer),
      organizationSlug: "beach-test",
      now,
    });
    expect(offered).toMatchObject({
      credits: 10,
      isMember: false,
      packs: [
        {
          catalogItemId: pack,
          title: "3 credits",
          credits: 3,
          price: { amountMinor: 3000, currency: "USD", audience: "everyone" },
          membershipRequired: false,
        },
      ],
    });
  });

  it("F2: a parent pays on the web, the first card is declined and a second card succeeds: the booking stands and a late decline or page expiry changes nothing", async () => {
    const hosted = await start({
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
      paymentSurface: "hosted",
    });
    const total = (await order(hosted.orderId)).total_minor;
    const intent = hostedIntent(hosted.orderId, total);
    const sessionId = [...fake.state.sessions.keys()].at(-1)!;

    // The first card is declined while the page is still open.
    intent.status = "requires_payment_method";
    intent.last_payment_error = { code: "card_declined" };
    await deliverStripeEvent("payment_intent.payment_failed", {
      ...intent,
    });
    expect((await order(hosted.orderId)).status).toBe("pending");

    // The second card succeeds on the same page.
    intent.status = "succeeded";
    intent.amount_received = total;
    intent.latest_charge = `ch_${intent.id}`;
    await deliverStripeEvent("payment_intent.succeeded", { ...intent });
    expect((await order(hosted.orderId)).status).toBe("paid");
    expect(await credits()).toBe(13);

    // Late and out of order: the decline again and the page's expiry.
    await deliverStripeEvent("payment_intent.payment_failed", {
      ...intent,
      status: "requires_payment_method",
    });
    await deliverStripeEvent("checkout.session.expired", {
      id: sessionId,
      object: "checkout.session",
      metadata: { dunaOrderId: hosted.orderId },
    });
    expect((await order(hosted.orderId)).status).toBe("paid");
    expect(await credits()).toBe(13);
  });

  it("F2: a declined hosted page nobody returns to still ends at its expiry", async () => {
    const hosted = await start({
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
      paymentSurface: "hosted",
    });
    const intent = hostedIntent(
      hosted.orderId,
      (await order(hosted.orderId)).total_minor,
    );
    intent.last_payment_error = { code: "card_declined" };
    await deliverStripeEvent("payment_intent.payment_failed", { ...intent });
    expect((await order(hosted.orderId)).status).toBe("pending");
    await deliverStripeEvent("checkout.session.expired", {
      id: [...fake.state.sessions.keys()].at(-1)!,
      object: "checkout.session",
      metadata: { dunaOrderId: hosted.orderId },
    });
    expect((await order(hosted.orderId)).status).toBe("cancelled");
  });

  it("a failed or cancelled credit top-up leaves the balance unchanged", async () => {
    const topUp = await start({
      catalogItemId: pack,
      catalogVariantId: packVariant,
      paymentMethod: "card",
      catalogSessionOccurrenceId: undefined,
    });
    fake.declineInSheet(topUp.paymentSheet!.paymentIntentId!);
    expect(
      (
        await readPaymentOutcome({
          actor: actor(buyer),
          orderId: topUp.orderId,
          now,
        })
      ).outcome,
    ).toBe("pending");
    const outcome = await cancelUnpaidCheckout({
      actor: actor(buyer),
      orderId: topUp.orderId,
      now,
    });
    expect(outcome.outcome).toBe("cancelled");
    expect(await credits()).toBe(10);
    expect(await rows("select 1 from payments")).toHaveLength(0);
  });
});
