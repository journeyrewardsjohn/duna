/**
 * Duna's own payment platform account is not activated, so the processor
 * refuses to create a club's account. That is Duna's side: the club gets
 * "not open yet" as an answer (never a failure), nothing is saved for the
 * club, and the platform owner gets one named report.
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
  accountsCreate: vi.fn(),
  reports: [] as { event?: string; fields?: Record<string, unknown> }[],
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
vi.mock("stripe", () => ({
  default: class MockStripe {
    v2 = { core: { accounts: { create: state.accountsCreate } } };
  },
}));
vi.mock("@duna/observability", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  report: (_error: unknown, context: (typeof state.reports)[number]) => {
    state.reports.push(context);
    return "ref";
  },
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import { startPayOnboarding } from "./account";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const now = new Date("2026-12-01T12:00:00.000Z");

const start = () =>
  startPayOnboarding({
    actor: testActor(academy.owner, academy.org),
    organizationId: academy.org,
    method: "hosted",
    returnPath: "/money/duna-pay?stripe=return",
    requestId: "req-1",
    now,
  });

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await seedAcademy(pg);
  await pg.exec(
    `UPDATE people SET email = 'owner@example.test' WHERE id = '${academy.owner}'`,
  );
  process.env.STRIPE_SECRET_KEY = "sk_test_duna";
  process.env.NEXT_PUBLIC_HQ_URL = "https://hq.example.test";
  state.accountsCreate.mockReset();
  state.reports.length = 0;
});

describe("Duna Pay set-up while the platform cannot create accounts", () => {
  it("answers not open yet, saves nothing for the club and reports it to the platform", async () => {
    state.accountsCreate.mockRejectedValue(
      Object.assign(
        new Error("Your account must be activated in order to create accounts"),
        { code: "account_create_activation_required", statusCode: 400 },
      ),
    );
    await expect(start()).resolves.toEqual({ state: "not-enabled" });
    expect(state.reports).toEqual([
      {
        event: "pay.platform.accountsBlocked",
        fields: {
          organizationId: academy.org,
          stripeCode: "account_create_activation_required",
        },
      },
    ]);
    const saved = await pg.query<{ stripe_account_id: string | null }>(
      `select stripe_account_id from organizations where id = $1`,
      [academy.org],
    );
    expect(saved.rows[0]!.stripe_account_id).toBeNull();
  });

  it("still fails on any other processor error", async () => {
    state.accountsCreate.mockRejectedValue(
      Object.assign(new Error("Invalid country"), { code: "country_invalid" }),
    );
    await expect(start()).rejects.toThrow("Invalid country");
    expect(state.reports).toEqual([]);
  });
});
