import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import {
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as schema from "@duna/db/schema";
import type Stripe from "stripe";
import type { ApiActor } from "./context";
const state = vi.hoisted(() => ({
  db: null as unknown,
  subscription: vi.fn(),
  updateSubscription: vi.fn(),
  invoice: vi.fn(),
  stripeClient: vi.fn(),
  openPages: vi.fn(),
  closePage: vi.fn(),
}));
vi.mock("./payments", () => ({
  getStripeClient: () => {
    state.stripeClient();
    return {
      subscriptions: {
        retrieve: state.subscription,
        update: state.updateSubscription,
      },
      invoices: { retrieve: state.invoice },
      checkout: {
        sessions: { list: state.openPages, expire: state.closePage },
      },
    };
  },
  createBillingPortalSession: vi.fn(),
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
import {
  startWebsiteCheckout,
  cancelWebsiteSubscription,
  reserveWebsiteCredits,
  type WebsiteTransaction,
  closeWebsiteCredits,
  getWebsiteBilling,
  processWebsiteStripeEvent,
  setClubWebsiteComp,
  loadClubWebsitePlan,
} from "./website-billing";
const pg = new PGlite();
const db = drizzle(pg, { schema });
state.db = db;
const org = "10000000-0000-4000-8000-000000000001",
  siteId = "10000000-0000-4000-8000-000000000002";
const actor: ApiActor = {
  personId: org,
  displayName: "Owner",
  roles: ["owner"],
  organizationId: org,
  scopes: ["*"],
  ageBand: "adult",
  isDemo: false,
};
const input = { actor, siteId, operationId: "edit-1" };
beforeAll(async () => {
  await pg.exec(
    readFileSync(
      new URL("../../db/drizzle/0109_adorable_gideon.sql", import.meta.url),
      "utf8",
    ),
  );
});
beforeAll(async () => {
  await pg.exec(
    readFileSync(
      new URL(
        "../../db/drizzle/0113_married_victor_mancha.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});
afterAll(async () => {
  await pg.close();
});
beforeAll(async () => {
  await pg.exec(
    "CREATE TABLE organizations(id uuid PRIMARY KEY, website_comped_at timestamptz, updated_at timestamptz DEFAULT now())",
  );
  await pg.exec(
    "CREATE TABLE website_sources(site_id uuid PRIMARY KEY,organization_id uuid,repository varchar(200),directory varchar(200),branch varchar(200),hosting_project_id varchar(100),address varchar(253),live_commit varchar(64),connected_by_person_id uuid,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now())",
  );
  await pg.exec(
    `CREATE TABLE audit_log(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,organization_id uuid,actor_person_id uuid,actor_type varchar(24) NOT NULL,action varchar(96) NOT NULL,entity_type varchar(48) NOT NULL,entity_id text NOT NULL,reason text NOT NULL,before_hash varchar(128),after_hash varchar(128),trace_id varchar(128),conversation_id varchar(128),ip_address varchar(64),created_at timestamptz DEFAULT now());`,
  );
});
beforeEach(async () => {
  vi.clearAllMocks();
  await pg.exec(
    "TRUNCATE website_credit_reservations, website_credit_grants, website_subscriptions, website_revisions, club_websites, audit_log, organizations CASCADE",
  );
  await pg.query("INSERT INTO organizations(id) VALUES ($1)", [org]);
  await db
    .insert(schema.websiteSites)
    .values({ id: siteId, organizationId: org, name: "Club" });
  await db.insert(schema.websiteSubscriptions).values({
    siteId,
    organizationId: org,
    status: "active",
    periodEndsAt: new Date(Date.now() + 86400000),
  });
  await db.insert(schema.websiteCreditGrants).values({
    siteId,
    organizationId: org,
    sourceId: "paid-cycle",
    credits: 1000,
    remaining: 1000,
    expiresAt: new Date(Date.now() + 86400000),
  });
});
const operation = {
  organizationId: org,
  siteId,
  operationId: input.operationId,
};
const reserve = (credits: number, change: Partial<typeof operation> = {}) =>
  db.transaction((tx) =>
    reserveWebsiteCredits(tx as unknown as WebsiteTransaction, {
      ...operation,
      ...change,
      credits,
    }),
  );
const close = (credits: number) =>
  db.transaction((tx) =>
    closeWebsiteCredits(tx as unknown as WebsiteTransaction, {
      ...operation,
      credits,
    }),
  );
const available = async () =>
  (await getWebsiteBilling(actor, siteId)).creditsAvailable;
describe("website credit accounting on PostgreSQL", () => {
  it("reserves once across retries, keeps the actual cost and returns the rest", async () => {
    const first = await reserve(100);
    expect((await reserve(100)).id).toBe(first.id);
    expect(await available()).toBe(900);
    expect(await close(60)).toBe(60);
    expect(await close(60)).toBe(60);
    expect(await available()).toBe(940);
    // Closing finished work again never gives credits back.
    expect(await close(0)).toBe(60);
    expect(await available()).toBe(940);
  });
  it("serializes concurrent operations without allowing overspend", async () => {
    const results = await Promise.allSettled([
      reserve(700),
      reserve(700, { operationId: "edit-2" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await available()).toBe(300);
  });
  it("gives failed work's credits back once and refuses charges above the approved estimate", async () => {
    await reserve(100);
    await expect(close(101)).rejects.toThrow("approved estimate");
    await close(0);
    await close(0);
    expect(await available()).toBe(1000);
  });
  it("closes work that never reserved credits without a charge", async () => {
    expect(await close(25)).toBe(0);
    expect(await available()).toBe(1000);
  });
  it("never touches another club's credits", async () => {
    await expect(
      reserve(1, { organizationId: "10000000-0000-4000-8000-000000000003" }),
    ).rejects.toThrow("active website subscription");
    expect(await available()).toBe(1000);
  });
  it("does not spend expired grants or inactive subscriptions", async () => {
    await pg.exec(
      "UPDATE website_credit_grants SET expires_at = now() - interval '1 day'",
    );
    await expect(reserve(1)).rejects.toThrow("Not enough");
    await pg.exec("UPDATE website_subscriptions SET status='past_due'");
    await expect(reserve(1)).rejects.toThrow("active website subscription");
  });
});

describe("a website plan comped by a super admin", () => {
  const staff: ApiActor = { ...actor, roles: ["super-admin"] };
  const comp = (comped: boolean, by = staff, now = new Date()) =>
    setClubWebsiteComp({
      actor: by,
      organizationId: org,
      comped,
      reason: "Founding partner club",
      requestId: "request-1",
      now,
    });
  const billing = () => getWebsiteBilling(actor, siteId);
  // As for a club that never paid.
  beforeEach(() =>
    pg.exec(
      "DELETE FROM website_credit_grants; DELETE FROM website_subscriptions",
    ),
  );

  it("works without a subscription, with one month's credits", async () => {
    expect(await billing()).toMatchObject({ active: false, comped: false });
    await expect(reserve(25)).rejects.toThrow("active website subscription");
    await comp(true);
    expect(await billing()).toMatchObject({
      active: true,
      comped: true,
      paysByCard: false,
      creditsAvailable: 1000,
    });
    await reserve(25);
    await reserve(25, { operationId: "edit-2" });
    expect(await available()).toBe(950);
    expect(await db.select().from(schema.websiteCreditGrants)).toHaveLength(1);
  });
  it("stops at once when it ends, and never grants a month twice", async () => {
    await comp(true);
    await reserve(600);
    await comp(false);
    expect(await billing()).toMatchObject({
      active: false,
      creditsAvailable: 0,
    });
    await expect(reserve(25, { operationId: "edit-2" })).rejects.toThrow(
      "active website subscription",
    );
    await comp(true);
    await reserve(25, { operationId: "edit-3" });
    expect(await available()).toBe(375);
    await expect(reserve(600, { operationId: "edit-4" })).rejects.toThrow(
      "Not enough",
    );
  });
  it("gives a new month new credits", async () => {
    await comp(true);
    await reserve(600);
    await pg.exec(
      "UPDATE website_credit_grants SET source_id='comp:earlier', expires_at = now() - interval '1 minute'",
    );
    expect(await available()).toBe(1000);
    await reserve(700, { operationId: "edit-2" });
    expect(await available()).toBe(300);
  });
  it("is for super admins only, is logged once, and never covers another club", async () => {
    await expect(comp(true, actor)).rejects.toThrow("super admin");
    await comp(true);
    await comp(true);
    const log = await db.select().from(schema.auditLog);
    expect(log.map((row) => row.action)).toEqual(["website.plan_comped"]);
    await pg.exec(
      "INSERT INTO organizations(id, website_comped_at) VALUES ('10000000-0000-4000-8000-000000000003', now()); UPDATE organizations SET website_comped_at = NULL WHERE id = '" +
        org +
        "'",
    );
    await expect(
      reserve(25, { organizationId: "10000000-0000-4000-8000-000000000003" }),
    ).rejects.toThrow("active website subscription");
  });
  it("won't comp a club whose card is still charged, and won't sell a comped plan", async () => {
    await db.insert(schema.websiteSubscriptions).values({
      siteId,
      organizationId: org,
      status: "past_due",
      stripeSubscriptionId: "sub_site",
    });
    await expect(comp(true)).rejects.toThrow("pays for its website by card");
    expect((await loadClubWebsitePlan(org)).payingSites).toEqual(["Club"]);
    await pg.exec("UPDATE website_subscriptions SET status='canceled'");
    expect(await comp(true)).toMatchObject({ payingSites: [] });
    expect((await billing()).active).toBe(true);
  });
  it("closes a payment page left open, and isn't given when that page was just paid", async () => {
    await db
      .insert(schema.websiteSubscriptions)
      .values({ siteId, organizationId: org, stripeCustomerId: "cus_site" });
    state.openPages.mockResolvedValue({
      data: [
        { id: "page_site", metadata: { dunaWebsiteId: siteId } },
        { id: "page_other", metadata: {} },
      ],
    });
    state.closePage.mockRejectedValueOnce(new Error("already complete"));
    await expect(comp(true)).rejects.toThrow("already complete");
    expect((await billing()).comped).toBe(false);
    await comp(true);
    expect(state.closePage.mock.calls).toEqual([["page_site"], ["page_site"]]);
    expect((await billing()).comped).toBe(true);
  });
});

describe("website Stripe reconciliation", () => {
  const metadata = {
    product: "duna-website",
    dunaWebsiteId: siteId,
    dunaOrganizationId: org,
  };
  const periodStart = Math.floor(Date.now() / 1000),
    periodEnd = periodStart + 86400;
  const price = {
    id: "price_site",
    active: true,
    currency: "usd",
    unit_amount: 20000,
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
  };
  const subscription = {
    id: "sub_site",
    metadata,
    customer: "cus_site",
    status: "active",
    cancel_at_period_end: false,
    items: { data: [{ price, quantity: 1, current_period_end: periodEnd }] },
  };
  const invoice = {
    id: "in_paid",
    status: "paid",
    billing_reason: "subscription_cycle",
    parent: { subscription_details: { metadata, subscription: "sub_site" } },
    lines: {
      data: [
        {
          period: { start: periodStart, end: periodEnd },
          pricing: { price_details: { price: "price_site" } },
        },
      ],
    },
  };
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv("STRIPE_WEBSITE_MONTHLY_PRICE_ID", "price_site");
    state.subscription.mockReset().mockResolvedValue(subscription);
    state.invoice.mockReset().mockResolvedValue(invoice);
    await pg.exec("DELETE FROM website_credit_grants");
  });
  it("grants a paid cycle once even for distinct webhook deliveries", async () => {
    const event = {
      id: "evt_1",
      type: "invoice.payment_succeeded",
      data: { object: invoice },
    } as unknown as Stripe.Event;
    expect(await processWebsiteStripeEvent(event)).toBe(true);
    await processWebsiteStripeEvent({ ...event, id: "evt_2" });
    expect((await getWebsiteBilling(actor, siteId)).creditsAvailable).toBe(
      1000,
    );
  });
  it("never grants credits from checkout redirect or subscription status", async () => {
    await processWebsiteStripeEvent({
      type: "checkout.session.completed",
      data: { object: { metadata, subscription: "sub_site" } },
    } as unknown as Stripe.Event);
    expect((await getWebsiteBilling(actor, siteId)).creditsAvailable).toBe(0);
  });
  it("uses current Stripe state instead of stale event status", async () => {
    state.subscription.mockResolvedValue({
      ...subscription,
      status: "past_due",
    });
    await processWebsiteStripeEvent({
      type: "customer.subscription.updated",
      data: { object: subscription },
    } as unknown as Stripe.Event);
    expect((await getWebsiteBilling(actor, siteId)).active).toBe(false);
  });
  it("rejects unpaid invoice events and foreign metadata", async () => {
    state.invoice.mockResolvedValue({ ...invoice, status: "open" });
    await expect(
      processWebsiteStripeEvent({
        type: "invoice.payment_succeeded",
        data: { object: invoice },
      } as unknown as Stripe.Event),
    ).rejects.toThrow("not paid");
    state.subscription.mockResolvedValue({
      ...subscription,
      metadata: {
        ...metadata,
        dunaOrganizationId: "10000000-0000-4000-8000-000000000003",
      },
    });
    await expect(
      processWebsiteStripeEvent({
        type: "customer.subscription.updated",
        data: { object: subscription },
      } as unknown as Stripe.Event),
    ).rejects.toThrow("tenant mismatch");
    expect((await getWebsiteBilling(actor, siteId)).creditsAvailable).toBe(0);
  });
  it("leaves HQ and player subscriptions in their original workflows", async () => {
    expect(
      await processWebsiteStripeEvent({
        type: "customer.subscription.updated",
        data: { object: { ...subscription, metadata: { product: "duna-hq" } } },
      } as unknown as Stripe.Event),
    ).toBe(false);
    expect(state.subscription).not.toHaveBeenCalled();
  });
});

describe("owner website cancellation", () => {
  async function setup() {
    await pg.exec(
      "UPDATE website_subscriptions SET stripe_subscription_id='sub_site', stripe_customer_id='cus_site'",
    );
    const sub = {
      id: "sub_site",
      customer: "cus_site",
      status: "active",
      cancel_at_period_end: false,
      metadata: {
        product: "duna-website",
        dunaWebsiteId: siteId,
        dunaOrganizationId: org,
      },
      items: {
        data: [{ current_period_end: Math.floor(Date.now() / 1000) + 86400 }],
      },
    };
    state.subscription.mockImplementation(async () => sub);
    state.updateSubscription.mockImplementation(async () => {
      sub.cancel_at_period_end = true;
      return sub;
    });
    return sub;
  }
  it("schedules cancellation once and preserves paid access and credits", async () => {
    await setup();
    const result = await Promise.all([
      cancelWebsiteSubscription({ actor, siteId }),
      cancelWebsiteSubscription({ actor, siteId }),
    ]);
    expect(result.every((r) => r.cancelAtPeriodEnd)).toBe(true);
    expect(state.updateSubscription).toHaveBeenCalledTimes(1);
    expect(state.updateSubscription).toHaveBeenCalledWith(
      "sub_site",
      { cancel_at_period_end: true },
      { idempotencyKey: `website-cancel:${siteId}:sub_site` },
    );
    expect((await getWebsiteBilling(actor, siteId)).active).toBe(true);
    expect((await getWebsiteBilling(actor, siteId)).creditsAvailable).toBe(
      1000,
    );
    expect(await db.select().from(schema.auditLog)).toHaveLength(1);
  });
  it("rejects managers and cross-club sites before provider access", async () => {
    await setup();
    await expect(
      cancelWebsiteSubscription({
        actor: { ...actor, roles: ["manager"] },
        siteId,
      }),
    ).rejects.toThrow("owner");
    await expect(
      cancelWebsiteSubscription({
        actor: {
          ...actor,
          organizationId: "10000000-0000-4000-8000-000000000099",
        },
        siteId,
      }),
    ).rejects.toThrow("not found");
    expect(state.subscription).not.toHaveBeenCalled();
    expect(state.updateSubscription).not.toHaveBeenCalled();
  });
  it.each(["customer", "site", "organization", "product"])(
    "rejects provider %s ownership mismatch",
    async (field) => {
      const sub = await setup();
      if (field === "customer") sub.customer = "cus_other";
      if (field === "site") sub.metadata.dunaWebsiteId = "other";
      if (field === "organization") sub.metadata.dunaOrganizationId = "other";
      if (field === "product") sub.metadata.product = "membership";
      await expect(
        cancelWebsiteSubscription({ actor, siteId }),
      ).rejects.toThrow("ownership");
      expect(state.updateSubscription).not.toHaveBeenCalled();
      expect((await getWebsiteBilling(actor, siteId)).cancelAtPeriodEnd).toBe(
        false,
      );
    },
  );
  it("recovers a provider-confirmed cancellation after an interrupted response", async () => {
    const sub = await setup();
    state.updateSubscription.mockImplementationOnce(async () => {
      sub.cancel_at_period_end = true;
      throw new Error("connection lost");
    });
    await expect(cancelWebsiteSubscription({ actor, siteId })).rejects.toThrow(
      "connection lost",
    );
    expect((await getWebsiteBilling(actor, siteId)).cancelAtPeriodEnd).toBe(
      false,
    );
    expect(
      (await cancelWebsiteSubscription({ actor, siteId })).cancelAtPeriodEnd,
    ).toBe(true);
    expect(state.updateSubscription).toHaveBeenCalledTimes(1);
    expect(await db.select().from(schema.auditLog)).toHaveLength(1);
  });
});

// A club never starts to pay for a website nobody can change yet.
afterEach(() => {
  vi.unstubAllEnvs();
});
it.each(["no site is connected", "Duna Hosting has no key"])(
  "blocks checkout before Stripe when %s",
  async (missing) => {
    vi.stubEnv("NEXT_PUBLIC_HQ_URL", "https://hq.duna.coach");
    vi.stubEnv("DUNA_SITES_GITHUB_TOKEN", "test");
    vi.stubEnv("DUNA_SITES_VERCEL_TEAM_ID", "team");
    vi.stubEnv(
      "DUNA_SITES_VERCEL_TOKEN",
      missing === "no site is connected" ? "test" : "",
    );
    if (missing !== "no site is connected")
      await pg.query(
        "INSERT INTO website_sources(site_id,organization_id,repository,directory,branch,hosting_project_id,address,live_commit) SELECT id,organization_id,'a/b','c','main','p','a.example.com','x' FROM club_websites WHERE id=$1",
        [siteId],
      );
    state.stripeClient.mockClear();
    await expect(
      startWebsiteCheckout({
        actor,
        siteId,
        successUrl: "https://hq.duna.coach/website",
        cancelUrl: "https://hq.duna.coach/website",
        idempotencyKey: "blocked-checkout",
      }),
    ).rejects.toThrow("Changing this website isn't set up yet");
    expect(state.stripeClient).not.toHaveBeenCalled();
  },
);
