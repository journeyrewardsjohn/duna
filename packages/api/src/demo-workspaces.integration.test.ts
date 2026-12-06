/**
 * Demo clubs against every real migration in in-memory Postgres: they never
 * appear in public discovery, never send (one check per channel family), and
 * a paid checkout completes with a simulated payment that never reaches
 * Stripe.
 */
import * as schema from "@duna/db/schema";
import { drizzle } from "drizzle-orm/pglite";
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

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "./catalog-booking.test-support";
import { startCatalogCheckout } from "./catalog-checkout";
import {
  clearDemoWorkspaceCache,
  DEMO_PAYMENT_METHOD,
  isSuppressedRecipient,
} from "./demo-workspaces";
import { publishLiveActivity } from "./live-activities";
import { sendTransactionalEmail } from "./resend";
import { sendTemplateSms } from "./sent";
import { loadSessionCandidates } from "./services/search/candidates";

void drizzle;
void schema;
const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, owner, players } = academy;
const clinic = "61000000-0000-4000-8000-000000000001";
const clinicVariant = "61000000-0000-4000-8000-000000000002";
const fetchSpy = vi.fn<typeof fetch>();

async function makeDemo() {
  await pg.exec(
    `UPDATE organizations SET demo_kind = 'instance', demo_owner_person_id = '${owner}' WHERE id = '${org}'`,
  );
  clearDemoWorkspaceCache();
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  await seedAcademy(pg);
  clearDemoWorkspaceCache();
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await pg.close();
});

describe("demo club database guarantees", () => {
  it("never holds a Stripe account, and demo people are unreachable", async () => {
    await makeDemo();
    await expect(
      pg.exec(
        `UPDATE organizations SET stripe_account_id = 'acct_demo' WHERE id = '${org}'`,
      ),
    ).rejects.toThrow(/organization_demo_no_stripe/);
    await expect(
      pg.exec(
        `INSERT INTO people (display_name, handle, email, demo_organization_id) VALUES ('Sample', 'sample-real-email', 'someone@example.com', '${org}')`,
      ),
    ).rejects.toThrow(/people_demo_offline/);
    await pg.exec(
      `INSERT INTO people (display_name, handle, email, demo_organization_id) VALUES ('Sample', 'sample-ok', 'sample@demo.duna.invalid', '${org}')`,
    );
  });
});

describe("public discovery", () => {
  it("lists a club's public sessions until it is a demo club", async () => {
    const listed = () =>
      loadSessionCandidates({
        database: db as never,
        now: academy.now,
        visibility: "public",
      }).then((result) => result.candidates.length);
    expect(await listed()).toBeGreaterThan(0);
    await makeDemo();
    expect(await listed()).toBe(0);
  });
});

describe("outbound suppression", () => {
  it("suppresses demo clubs, demo people and reserved addresses only", async () => {
    expect(await isSuppressedRecipient({ organizationId: org })).toBe(false);
    expect(await isSuppressedRecipient({ email: "a@club.invalid" })).toBe(true);
    await makeDemo();
    expect(await isSuppressedRecipient({ organizationId: org })).toBe(true);
    const [person] = await pg
      .query<{ id: string }>(
        `INSERT INTO people (display_name, handle, demo_organization_id) VALUES ('Sample', 'sample-person', '${org}') RETURNING id`,
      )
      .then((result) => result.rows);
    expect(await isSuppressedRecipient({ personId: person!.id })).toBe(true);
    expect(await isSuppressedRecipient({ personId: players[0] })).toBe(false);
  });

  it("skips email, text and Live Activity sends for a demo club", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM_EMAIL", "club@duna.test");
    vi.stubEnv("SENT_DM_API", "sent_test");
    vi.stubEnv("APNS_TEAM_ID", "TEAM");
    vi.stubEnv("APNS_KEY_ID", "KEY");
    vi.stubEnv("APNS_PRIVATE_KEY", "not-a-real-key");
    await makeDemo();
    const email = await sendTransactionalEmail({
      organizationId: org,
      to: "owner@example.com",
      subject: "Hello",
      text: "Hello",
      idempotencyKey: "demo-email",
    });
    const text = await sendTemplateSms({
      organizationId: org,
      to: "+15555550100",
      parameters: {},
      idempotencyKey: "demo-text",
    });
    const activity = await publishLiveActivity({
      organizationId: org,
      kind: "coach",
      subjectId: academy.occurrence,
      contentState: {
        title: "Session",
        subtitle: "Court 1",
        status: "Soon",
        phase: "prepare",
      },
    });
    expect(email).toMatchObject({ sent: false, skipped: "demo" });
    expect(text).toMatchObject({ sent: false, skipped: "demo" });
    expect(activity).toMatchObject({ attempted: 0, skipped: "demo" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("simulated money", () => {
  it("completes a demo club's paid purchase without Stripe", async () => {
    await makeDemo();
    await pg.exec(`
      INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, allow_card, allow_credits, configuration)
        VALUES ('${clinic}', '${org}', 'service', 'assessment', 'skills-check', 'Skills check', 'active', true, false, '{"deliveryMode":"online"}'::jsonb);
      INSERT INTO catalog_variants (id, organization_id, catalog_item_id, title)
        VALUES ('${clinicVariant}', '${org}', '${clinic}', 'Skills check');
      INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency)
        VALUES ('${org}', '${clinic}', '${clinicVariant}', 'card', 4000, 'USD');
    `);
    const result = await startCatalogCheckout({
      actor: testActor(players[0]!),
      catalogItemId: clinic,
      catalogVariantId: clinicVariant,
      paymentMethod: "card",
      quantity: 1,
      successUrl: "https://duna.test/ok",
      cancelUrl: "https://duna.test/cancel",
      idempotencyKey: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      now: academy.now,
    });
    expect(result).toMatchObject({
      orderStatus: "paid",
      demoPaymentSimulated: true,
    });
    expect(result.checkoutUrl).toBeUndefined();
    const { rows } = await pg.query<{
      status: string;
      surface: string;
      method: string;
      intent: string | null;
    }>(
      `SELECT o.status, o.checkout_surface AS surface, p.method, o.stripe_payment_intent_id AS intent
         FROM orders o JOIN payments p ON p.order_id = o.id WHERE o.id = $1`,
      [result.orderId],
    );
    expect(rows).toEqual([
      {
        status: "paid",
        surface: DEMO_PAYMENT_METHOD,
        method: DEMO_PAYMENT_METHOD,
        intent: null,
      },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
