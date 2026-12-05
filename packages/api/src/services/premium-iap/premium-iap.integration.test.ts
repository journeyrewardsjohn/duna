/**
 * Duna Premium through Apple's in-app purchase against a real schema (every
 * migration applied to an in-memory Postgres): the entitlement from each
 * source and from both, each notification type, idempotency, another
 * account's transaction, Apple's test environment on a production server,
 * and signatures that do not hold.
 */
import { generateKeyPairSync } from "node:crypto";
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
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import { premiumIapProductFor } from "@duna/core";
import { decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { getDunaPlusEntitlement } from "../../membership";
import {
  createTestChain,
  renewalPayload,
  transactionPayload,
} from "./apple-chain.test-support";
import { AppStoreApiError, appStoreReader } from "./app-store-api";
import {
  AppleNotificationError,
  handleAppleNotification,
  reconcileAppleSubscriptions,
  verifyApplePurchase,
  type AppStoreReader,
} from "./index";
import { AppleJwsError } from "./jws";
import { parseAppleRenewal, parseAppleTransaction } from "./state";
import { loadPremiumStatus } from "./status";
import { appStoreNotificationResponse } from "./webhook";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const chain = createTestChain();
const alice = "13000000-0000-4000-8000-0000000000a1";
const bella = "13000000-0000-4000-8000-0000000000b2";
const now = new Date("2026-12-01T12:05:00.000Z");
const at = (iso: string) => Date.parse(iso);
const signedNow = at("2026-12-01T12:00:00Z");

const PREMIUM = premiumIapProductFor("premium", "month").productId;
const PLUS = premiumIapProductFor("premium-plus", "month").productId;

/** What "Apple" holds, read by the stand-in for the App Store Server API. */
const apple = new Map<
  string,
  {
    transaction: Record<string, unknown>;
    renewal: Record<string, unknown>;
    status: number;
  }
>();
let appleDown = false;
const reader: AppStoreReader = async (input) => {
  if (appleDown) throw new AppStoreApiError(503);
  const held = apple.get(input.originalTransactionId);
  if (!held) return undefined;
  return {
    transaction: parseAppleTransaction(held.transaction),
    renewal: parseAppleRenewal(held.renewal),
    appleStatus: held.status,
  };
};
const seams = { roots: chain.roots, reader };

/** A purchase: Apple holds it, and the device holds its signed transaction. */
function purchase(
  originalTransactionId: string,
  overrides: Record<string, unknown> = {},
  status = 1,
): string {
  const transaction = transactionPayload({
    originalTransactionId,
    transactionId: originalTransactionId,
    ...overrides,
  });
  apple.set(originalTransactionId, {
    transaction,
    renewal: renewalPayload({
      originalTransactionId,
      productId: transaction.productId,
      autoRenewProductId: transaction.productId,
      environment: transaction.environment,
    }),
    status,
  });
  return chain.sign(transaction);
}

let notificationCounter = 0;
function notification(input: {
  readonly type: string;
  readonly subtype?: string;
  readonly id?: string;
  readonly signedDate?: number;
  readonly status?: number;
  readonly transaction?: Record<string, unknown>;
  readonly renewal?: Record<string, unknown>;
  readonly data?: Record<string, unknown>;
  readonly bare?: boolean;
}): string {
  const signedDate = input.signedDate ?? signedNow;
  const environment = input.transaction?.environment ?? "Production";
  return chain.sign({
    notificationType: input.type,
    ...(input.subtype ? { subtype: input.subtype } : {}),
    notificationUUID: input.id ?? `n-${(notificationCounter += 1)}`,
    version: "2.0",
    signedDate,
    ...(input.bare
      ? {}
      : {
          data: {
            bundleId: "com.duna.player",
            environment,
            ...(input.status === undefined ? {} : { status: input.status }),
            signedTransactionInfo: chain.sign(
              transactionPayload({ signedDate, ...input.transaction }),
            ),
            signedRenewalInfo: chain.sign(
              renewalPayload({ signedDate, environment, ...input.renewal }),
            ),
            ...input.data,
          },
        }),
  });
}

const deliver = (signedPayload: string) =>
  handleAppleNotification({ signedPayload, now, seams });
const entitlement = (personId: string) => getDunaPlusEntitlement(personId, now);

async function rows(originalTransactionId?: string) {
  const result = await pg.query<Record<string, unknown>>(
    originalTransactionId
      ? `select * from apple_subscriptions where original_transaction_id = '${originalTransactionId}'`
      : `select * from apple_subscriptions order by created_at`,
  );
  return result.rows;
}

async function webMembership(
  personId: string,
  tier: "duna-premium-monthly" | "duna-premium-plus-monthly",
  endsAt: string,
) {
  await pg.exec(`
    INSERT INTO membership_tiers (code, name, price_minor, currency, interval)
      SELECT '${tier}', '${tier}', 999, 'USD', 'month'
      WHERE NOT EXISTS (SELECT 1 FROM membership_tiers WHERE code = '${tier}' AND organization_id IS NULL);
    DELETE FROM memberships WHERE person_id = '${personId}';
    INSERT INTO memberships (person_id, tier_id, status, current_period_ends_at)
      SELECT '${personId}', id, 'active', '${endsAt}' FROM membership_tiers WHERE code = '${tier}' AND organization_id IS NULL;
  `);
}

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, profile_claim_status) VALUES
      ('${alice}', 'Alice Ace', 'alice-ace', 'claimed'),
      ('${bella}', 'Bella Block', 'bella-block', 'claimed');
  `);
}, 120_000);

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("DATABASE_URL", "postgres://pglite.invalid/duna");
  vi.stubEnv("DUNA_DATA_SOURCE", "");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("APPLE_IAP_ISSUER_ID", "test-issuer");
  vi.stubEnv("APPLE_IAP_KEY_ID", "TESTKEYID1");
  vi.stubEnv("APPLE_IAP_PRIVATE_KEY", "not-used-by-the-stand-in-reader");
  vi.stubEnv("APPLE_IAP_APP_APPLE_ID", "");
  apple.clear();
  appleDown = false;
  await pg.exec(
    `DELETE FROM apple_notifications; DELETE FROM apple_subscriptions; DELETE FROM memberships;`,
  );
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg.close();
});

describe("a purchase presented by the app", () => {
  it("turns Premium on only after Apple's signature and Apple's own record agree", async () => {
    expect(await entitlement(alice)).toMatchObject({
      active: false,
      plan: "free",
    });
    const result = await verifyApplePurchase({
      personId: alice,
      signedTransaction: purchase("1001", { appAccountToken: alice }),
      now,
      seams,
    });
    expect(result).toMatchObject({
      outcome: "active",
      plan: "premium",
      interval: "month",
      expiresAt: "2026-12-20T10:00:00.000Z",
    });
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      kind: "paid",
      plan: "premium",
      label: "Premium",
      source: "app_store",
      endsAt: "2026-12-20T10:00:00.000Z",
    });
    expect(await entitlement(bella)).toMatchObject({ active: false });
  });

  it("gives the same answer when presented again, and keeps one row", async () => {
    const jws = purchase("1002");
    const first = await verifyApplePurchase({
      personId: alice,
      signedTransaction: jws,
      now,
      seams,
    });
    const second = await verifyApplePurchase({
      personId: alice,
      signedTransaction: jws,
      now,
      seams,
    });
    expect(second).toEqual(first);
    expect(await rows()).toHaveLength(1);
  });

  it("believes Apple's record, not the device's copy (a refunded purchase replayed)", async () => {
    const jws = purchase("1003");
    apple.get("1003")!.transaction = transactionPayload({
      originalTransactionId: "1003",
      transactionId: "1003",
      revocationDate: at("2026-11-25T00:00:00Z"),
      revocationReason: 0,
    });
    apple.get("1003")!.status = 5;
    const result = await verifyApplePurchase({
      personId: alice,
      signedTransaction: jws,
      now,
      seams,
    });
    expect(result).toMatchObject({ outcome: "inactive", reason: "refunded" });
    expect((await entitlement(alice)).active).toBe(false);
  });

  it("refuses a transaction that belongs to another Duna account, and restores on the right one", async () => {
    const jws = purchase("1004");
    await verifyApplePurchase({
      personId: alice,
      signedTransaction: jws,
      now,
      seams,
    });
    const before = await rows("1004");

    const stolen = await verifyApplePurchase({
      personId: bella,
      signedTransaction: jws,
      now,
      seams,
    });
    expect(stolen.outcome).toBe("other_account");
    expect(stolen.message).toMatch(/another Duna account/);
    expect(stolen.message).toMatch(/Restore purchases/);
    expect((await entitlement(bella)).active).toBe(false);
    expect(await rows("1004")).toEqual(before);

    // Alice reinstalls and restores: Apple's newer record is taken.
    apple.get("1004")!.transaction = transactionPayload({
      originalTransactionId: "1004",
      transactionId: "1004-renewal",
      expiresDate: at("2027-01-20T10:00:00Z"),
      signedDate: at("2026-12-01T12:04:00Z"),
    });
    const restored = await verifyApplePurchase({
      personId: alice,
      signedTransaction: jws,
      now,
      seams,
    });
    expect(restored).toMatchObject({
      outcome: "active",
      expiresAt: "2027-01-20T10:00:00.000Z",
    });
    expect((await rows("1004"))[0]).toMatchObject({
      person_id: alice,
      latest_transaction_id: "1004-renewal",
    });
  });

  it("refuses a first presentation by an account the purchase was not made for", async () => {
    const jws = purchase("1005", { appAccountToken: alice });
    const result = await verifyApplePurchase({
      personId: bella,
      signedTransaction: jws,
      now,
      seams,
    });
    expect(result.outcome).toBe("other_account");
    expect(await rows()).toHaveLength(0);
    expect(
      (
        await verifyApplePurchase({
          personId: alice,
          signedTransaction: jws,
          now,
          seams,
        })
      ).outcome,
    ).toBe("active");
  });

  it("writes nothing for a signature that does not hold", async () => {
    const jws = purchase("1006");
    const [header, , signature] = jws.split(".");
    const forged = `${header}.${Buffer.from(JSON.stringify(transactionPayload({ originalTransactionId: "1006", productId: PLUS }))).toString("base64url")}.${signature}`;
    const stranger = createTestChain().sign(
      transactionPayload({ originalTransactionId: "1006" }),
    );
    for (const signedTransaction of [
      forged,
      stranger,
      "not.a.jws",
      jws.slice(0, -4),
    ]) {
      const result = await verifyApplePurchase({
        personId: alice,
        signedTransaction,
        now,
        seams,
      });
      expect(result.outcome).toBe("invalid");
    }
    // Without the test's roots (the production path) the same token is refused too.
    expect(
      (
        await verifyApplePurchase({
          personId: alice,
          signedTransaction: jws,
          now,
          seams: { reader },
        })
      ).outcome,
    ).toBe("invalid");
    expect(await rows()).toHaveLength(0);
    expect((await entitlement(alice)).active).toBe(false);
  });

  it("refuses another app's transaction and an unknown product", async () => {
    for (const overrides of [
      { bundleId: "com.other.app" },
      { productId: "com.duna.player.gold" },
    ]) {
      const result = await verifyApplePurchase({
        personId: alice,
        signedTransaction: purchase("1007", overrides),
        now,
        seams,
      });
      expect(result.outcome).toBe("invalid");
    }
    expect(await rows()).toHaveLength(0);
  });

  it("says 'confirming' and writes nothing while Apple cannot be asked", async () => {
    const jws = purchase("1008");
    appleDown = true;
    expect(
      (
        await verifyApplePurchase({
          personId: alice,
          signedTransaction: jws,
          now,
          seams,
        })
      ).outcome,
    ).toBe("confirming");
    appleDown = false;
    apple.delete("1008");
    expect(
      (
        await verifyApplePurchase({
          personId: alice,
          signedTransaction: jws,
          now,
          seams,
        })
      ).outcome,
    ).toBe("confirming");
    expect(await rows()).toHaveLength(0);
    expect((await entitlement(alice)).active).toBe(false);
  });

  it("says in-app purchase is not available when Apple credentials are not set", async () => {
    vi.stubEnv("APPLE_IAP_PRIVATE_KEY", "");
    const result = await verifyApplePurchase({
      personId: alice,
      signedTransaction: purchase("1009"),
      now,
      seams,
    });
    expect(result.outcome).toBe("unavailable");
    expect(await rows()).toHaveLength(0);
    const status = await loadPremiumStatus({
      personId: alice,
      adult: true,
      now,
    });
    expect(status.purchase).toMatchObject({
      available: false,
      reason: "not_configured",
    });
  });
});

describe("Apple's test environment on the production server", () => {
  const sandboxPurchase = (
    id: string,
    overrides: Record<string, unknown> = {},
  ) => purchase(id, { environment: "Sandbox", ...overrides });

  it("grants while Apple says the test subscription is active, as a test purchase", async () => {
    const result = await verifyApplePurchase({
      personId: alice,
      signedTransaction: sandboxPurchase("2001"),
      now,
      seams,
    });
    expect(result).toMatchObject({
      outcome: "active",
      plan: "premium",
      testPurchase: true,
    });
    expect((await rows("2001"))[0]).toMatchObject({
      environment: "sandbox",
      status: "active",
    });
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      kind: "paid",
      source: "app_store",
      testPurchase: true,
    });
    const status = await loadPremiumStatus({
      personId: alice,
      adult: true,
      now,
    });
    expect(status.appStore).toMatchObject({ testPurchase: true });
    // A real purchase is not marked.
    const real = await verifyApplePurchase({
      personId: bella,
      signedTransaction: purchase("2002"),
      now,
      seams,
    });
    expect(real).toMatchObject({ outcome: "active", testPurchase: false });
    expect((await entitlement(bella)).testPurchase).toBeUndefined();
  });

  it("lapses when the test subscription ends: by the clock, and by Apple's notice", async () => {
    await verifyApplePurchase({
      personId: alice,
      signedTransaction: sandboxPurchase("2003", {
        expiresDate: at("2026-12-01T12:10:00Z"),
      }),
      now,
      seams,
    });
    expect((await entitlement(alice)).active).toBe(true);
    // Five minutes after its end, with no notice from Apple at all.
    expect(
      (await getDunaPlusEntitlement(alice, new Date("2026-12-01T12:15:00Z")))
        .active,
    ).toBe(false);
    // And at once when Apple says it expired.
    await deliver(
      notification({
        type: "EXPIRED",
        status: 2,
        signedDate: signedNow + 120_000,
        transaction: {
          originalTransactionId: "2003",
          transactionId: "2003",
          environment: "Sandbox",
          expiresDate: at("2026-12-01T12:01:00Z"),
        },
        renewal: { originalTransactionId: "2003", autoRenewStatus: 0 },
      }),
    );
    expect((await entitlement(alice)).active).toBe(false);
    // Presenting it again finds nothing to turn on.
    apple.get("2003")!.status = 2;
    apple.get("2003")!.transaction = transactionPayload({
      originalTransactionId: "2003",
      transactionId: "2003",
      environment: "Sandbox",
      expiresDate: at("2026-12-01T12:01:00Z"),
      signedDate: signedNow + 180_000,
    });
    const again = await verifyApplePurchase({
      personId: alice,
      signedTransaction: chain.sign(apple.get("2003")!.transaction),
      now,
      seams,
    });
    expect(again).toMatchObject({ outcome: "inactive", reason: "expired" });
  });

  it("a test notification attaches and grants like a real one, and one account still owns it", async () => {
    expect(
      await deliver(
        notification({
          type: "SUBSCRIBED",
          status: 1,
          transaction: {
            originalTransactionId: "2004",
            transactionId: "2004",
            environment: "Sandbox",
            appAccountToken: alice,
          },
          renewal: { originalTransactionId: "2004" },
        }),
      ),
    ).toBe("applied");
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      testPurchase: true,
    });
    const stolen = await verifyApplePurchase({
      personId: bella,
      signedTransaction: sandboxPurchase("2004", { appAccountToken: alice }),
      now,
      seams,
    });
    expect(stolen.outcome).toBe("other_account");
    expect((await entitlement(bella)).active).toBe(false);
  });

  it("with APPLE_IAP_ALLOW_SANDBOX off, a test purchase is refused in plain words and gives nothing", async () => {
    vi.stubEnv("APPLE_IAP_ALLOW_SANDBOX", "false");
    const result = await verifyApplePurchase({
      personId: alice,
      signedTransaction: sandboxPurchase("2005"),
      now,
      seams,
    });
    expect(result.outcome).toBe("wrong_environment");
    expect(result.message).toMatch(/test environment/);
    expect(result.message).toMatch(/turned off/);
    expect(result.message).toMatch(/Nothing was charged/);
    expect((await entitlement(alice)).active).toBe(false);
    // Real purchases are untouched by the setting.
    expect(
      (
        await verifyApplePurchase({
          personId: bella,
          signedTransaction: purchase("2006"),
          now,
          seams,
        })
      ).outcome,
    ).toBe("active");
    // Turning it back on gives the recorded test purchase its access again.
    vi.stubEnv("APPLE_IAP_ALLOW_SANDBOX", "");
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      testPurchase: true,
    });
  });

  it("a test server gives Premium for test purchases only", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(
      (
        await verifyApplePurchase({
          personId: alice,
          signedTransaction: sandboxPurchase("2007"),
          now,
          seams,
        })
      ).outcome,
    ).toBe("active");
    const real = await verifyApplePurchase({
      personId: bella,
      signedTransaction: purchase("2008"),
      now,
      seams,
    });
    expect(real.outcome).toBe("wrong_environment");
    expect(real.message).toMatch(/test server/);
    expect((await entitlement(bella)).active).toBe(false);
  });

  it("a real subscription is preferred over a test one of the same plan", async () => {
    await verifyApplePurchase({
      personId: alice,
      signedTransaction: sandboxPurchase("2009"),
      now,
      seams,
    });
    await verifyApplePurchase({
      personId: alice,
      signedTransaction: purchase("2010"),
      now,
      seams,
    });
    expect((await entitlement(alice)).testPurchase).toBeUndefined();
  });
});

describe("App Store Server Notifications", () => {
  const base = {
    originalTransactionId: "3001",
    transactionId: "3001",
    appAccountToken: alice,
  };
  const renew = { originalTransactionId: "3001" };
  const subscribe = () =>
    deliver(
      notification({
        type: "SUBSCRIBED",
        subtype: "INITIAL_BUY",
        status: 1,
        transaction: base,
        renewal: renew,
      }),
    );
  let clock = signedNow;
  const later = () => (clock += 1_000);
  beforeEach(() => {
    clock = signedNow;
  });

  it("SUBSCRIBED attaches the subscription to the account the purchase was made for", async () => {
    expect(await subscribe()).toBe("applied");
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      plan: "premium",
      source: "app_store",
    });
    expect((await rows("3001"))[0]).toMatchObject({
      person_id: alice,
      last_notification_type: "SUBSCRIBED",
      last_notification_subtype: "INITIAL_BUY",
    });
  });

  it("DID_RENEW moves the end; EXPIRED ends it", async () => {
    await subscribe();
    await deliver(
      notification({
        type: "DID_RENEW",
        status: 1,
        signedDate: later(),
        transaction: {
          ...base,
          transactionId: "3001-2",
          expiresDate: at("2027-01-20T10:00:00Z"),
        },
        renewal: renew,
      }),
    );
    expect((await entitlement(alice)).endsAt).toBe("2027-01-20T10:00:00.000Z");
    await deliver(
      notification({
        type: "EXPIRED",
        subtype: "VOLUNTARY",
        status: 2,
        signedDate: later(),
        transaction: { ...base, expiresDate: at("2026-12-01T11:00:00Z") },
        renewal: { ...renew, autoRenewStatus: 0 },
      }),
    );
    expect((await entitlement(alice)).active).toBe(false);
    expect((await rows("3001"))[0]).toMatchObject({
      status: "expired",
      auto_renew: false,
    });
  });

  it("a failed renewal keeps access through the grace period, not through billing retry, and recovers", async () => {
    await subscribe();
    const lapsed = { ...base, expiresDate: at("2026-12-01T11:00:00Z") };
    await deliver(
      notification({
        type: "DID_FAIL_TO_RENEW",
        subtype: "GRACE_PERIOD",
        status: 4,
        signedDate: later(),
        transaction: lapsed,
        renewal: {
          ...renew,
          isInBillingRetryPeriod: true,
          gracePeriodExpiresDate: at("2026-12-08T11:00:00Z"),
        },
      }),
    );
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      endsAt: "2026-12-08T11:00:00.000Z",
    });
    expect((await rows("3001"))[0]!.status).toBe("grace_period");

    await deliver(
      notification({
        type: "GRACE_PERIOD_EXPIRED",
        status: 3,
        signedDate: later(),
        transaction: lapsed,
        renewal: { ...renew, isInBillingRetryPeriod: true },
      }),
    );
    expect((await entitlement(alice)).active).toBe(false);
    expect((await rows("3001"))[0]!.status).toBe("billing_retry");

    await deliver(
      notification({
        type: "DID_RENEW",
        subtype: "BILLING_RECOVERY",
        status: 1,
        signedDate: later(),
        transaction: {
          ...base,
          transactionId: "3001-3",
          expiresDate: at("2027-01-01T11:00:00Z"),
        },
        renewal: renew,
      }),
    );
    expect((await entitlement(alice)).active).toBe(true);

    // Without a grace period, a failed renewal is billing retry at once.
    await deliver(
      notification({
        type: "DID_FAIL_TO_RENEW",
        status: 3,
        signedDate: later(),
        transaction: lapsed,
        renewal: { ...renew, isInBillingRetryPeriod: true },
      }),
    );
    expect((await entitlement(alice)).active).toBe(false);
  });

  it("REFUND ends access at once; REFUND_REVERSED gives it back; REVOKE ends a shared one", async () => {
    await subscribe();
    await deliver(
      notification({
        type: "REFUND",
        signedDate: later(),
        transaction: {
          ...base,
          revocationDate: at("2026-12-01T11:30:00Z"),
          revocationReason: 0,
        },
        renewal: renew,
      }),
    );
    expect((await entitlement(alice)).active).toBe(false);
    expect((await rows("3001"))[0]).toMatchObject({ status: "refunded" });
    expect((await rows("3001"))[0]!.revoked_at).not.toBeNull();

    await deliver(
      notification({
        type: "REFUND_REVERSED",
        status: 1,
        signedDate: later(),
        transaction: base,
        renewal: renew,
      }),
    );
    expect((await entitlement(alice)).active).toBe(true);
    expect((await rows("3001"))[0]).toMatchObject({
      status: "active",
      revoked_at: null,
    });

    await deliver(
      notification({
        type: "REVOKE",
        status: 5,
        signedDate: later(),
        transaction: {
          ...base,
          inAppOwnershipType: "FAMILY_SHARED",
          revocationDate: at("2026-12-01T11:40:00Z"),
        },
        renewal: renew,
      }),
    );
    expect((await entitlement(alice)).active).toBe(false);
    expect((await rows("3001"))[0]!.status).toBe("revoked");
  });

  it("an upgrade to Premium+ applies at once; a downgrade waits for the renewal; one row throughout", async () => {
    await subscribe();
    await deliver(
      notification({
        type: "DID_CHANGE_RENEWAL_PREF",
        subtype: "UPGRADE",
        status: 1,
        signedDate: later(),
        transaction: { ...base, transactionId: "3001-up", productId: PLUS },
        renewal: { ...renew, productId: PLUS, autoRenewProductId: PLUS },
      }),
    );
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      plan: "premium-plus",
      label: "Premium+",
    });

    await deliver(
      notification({
        type: "DID_CHANGE_RENEWAL_PREF",
        subtype: "DOWNGRADE",
        status: 1,
        signedDate: later(),
        transaction: { ...base, transactionId: "3001-up", productId: PLUS },
        renewal: { ...renew, productId: PLUS, autoRenewProductId: PREMIUM },
      }),
    );
    expect((await entitlement(alice)).plan).toBe("premium-plus");
    const status = await loadPremiumStatus({
      personId: alice,
      adult: true,
      now,
    });
    expect(status.appStore).toMatchObject({
      plan: "premium-plus",
      renews: true,
      changesTo: { plan: "premium", interval: "month" },
    });
    expect(status.entitlement.source).toBe("app_store");

    // The renewal lands on Premium.
    await deliver(
      notification({
        type: "DID_RENEW",
        status: 1,
        signedDate: later(),
        transaction: {
          ...base,
          transactionId: "3001-down",
          productId: PREMIUM,
          expiresDate: at("2027-01-20T10:00:00Z"),
        },
        renewal: renew,
      }),
    );
    expect((await entitlement(alice)).plan).toBe("premium");
    expect(await rows()).toHaveLength(1);
  });

  it("PRICE_INCREASE records that consent is pending, then accepted, without touching access", async () => {
    await subscribe();
    await deliver(
      notification({
        type: "PRICE_INCREASE",
        subtype: "PENDING",
        status: 1,
        signedDate: later(),
        transaction: base,
        renewal: { ...renew, priceIncreaseStatus: 0 },
      }),
    );
    expect((await rows("3001"))[0]!.price_increase_status).toBe("pending");
    expect(
      (await loadPremiumStatus({ personId: alice, adult: true, now })).appStore
        ?.priceIncreasePending,
    ).toBe(true);
    await deliver(
      notification({
        type: "PRICE_INCREASE",
        subtype: "ACCEPTED",
        status: 1,
        signedDate: later(),
        transaction: base,
        renewal: { ...renew, priceIncreaseStatus: 1 },
      }),
    );
    expect((await rows("3001"))[0]!.price_increase_status).toBe("accepted");
    expect((await entitlement(alice)).active).toBe(true);
  });

  it("DID_CHANGE_RENEWAL_STATUS: turning renewal off keeps access to the end", async () => {
    await subscribe();
    await deliver(
      notification({
        type: "DID_CHANGE_RENEWAL_STATUS",
        subtype: "AUTO_RENEW_DISABLED",
        status: 1,
        signedDate: later(),
        transaction: base,
        renewal: { ...renew, autoRenewStatus: 0 },
      }),
    );
    expect((await entitlement(alice)).active).toBe(true);
    expect(
      (await loadPremiumStatus({ personId: alice, adult: true, now })).appStore
        ?.renews,
    ).toBe(false);
  });

  it("handles a notification once, however often Apple delivers it", async () => {
    await subscribe();
    const expired = notification({
      type: "EXPIRED",
      id: "same-notice",
      status: 2,
      signedDate: later(),
      transaction: { ...base, expiresDate: at("2026-12-01T11:00:00Z") },
      renewal: renew,
    });
    expect(await deliver(expired)).toBe("applied");
    const after = await rows("3001");
    expect(await deliver(expired)).toBe("duplicate");
    expect(await deliver(expired)).toBe("duplicate");
    expect(await rows("3001")).toEqual(after);
    const ledger = await pg.query(
      `select 1 from apple_notifications where notification_id = 'same-notice'`,
    );
    expect(ledger.rows).toHaveLength(1);
  });

  it("does not let older news overwrite newer", async () => {
    await subscribe();
    await deliver(
      notification({
        type: "EXPIRED",
        status: 2,
        signedDate: signedNow + 60_000,
        transaction: { ...base, expiresDate: at("2026-12-01T11:00:00Z") },
        renewal: renew,
      }),
    );
    // A renewal Apple signed before the expiry arrives late.
    expect(
      await deliver(
        notification({
          type: "DID_RENEW",
          status: 1,
          signedDate: signedNow + 30_000,
          transaction: base,
          renewal: renew,
        }),
      ),
    ).toBe("stale");
    expect((await rows("3001"))[0]!.status).toBe("expired");
    expect((await entitlement(alice)).active).toBe(false);
  });

  it("acknowledges a test notice and other apps' products without changing anything", async () => {
    expect(
      await deliver(notification({ type: "TEST", bare: true, id: "test-1" })),
    ).toBe("ignored");
    expect(
      await deliver(notification({ type: "TEST", bare: true, id: "test-1" })),
    ).toBe("duplicate");
    expect(
      await deliver(
        notification({
          type: "SUBSCRIBED",
          status: 1,
          transaction: { ...base, productId: "com.duna.player.gold" },
          renewal: renew,
        }),
      ),
    ).toBe("ignored");
    expect(
      await deliver(
        notification({
          type: "CONSUMPTION_REQUEST",
          transaction: base,
          renewal: renew,
        }),
      ),
    ).toBe("ignored");
    expect(await rows()).toHaveLength(0);
  });

  it("keeps a subscription nobody has claimed until its account presents it", async () => {
    const unclaimed = { originalTransactionId: "3002", transactionId: "3002" };
    await deliver(
      notification({
        type: "SUBSCRIBED",
        status: 1,
        transaction: unclaimed,
        renewal: { originalTransactionId: "3002" },
      }),
    );
    expect((await rows("3002"))[0]!.person_id).toBeNull();
    expect((await entitlement(alice)).active).toBe(false);
    const result = await verifyApplePurchase({
      personId: alice,
      signedTransaction: purchase("3002"),
      now,
      seams,
    });
    expect(result.outcome).toBe("active");
    expect((await rows("3002"))[0]!.person_id).toBe(alice);
  });

  it("refuses a signature that does not hold, and records nothing", async () => {
    const good = notification({
      type: "SUBSCRIBED",
      status: 1,
      transaction: base,
      renewal: renew,
    });
    const stranger = createTestChain();
    const [header, payload] = good.split(".");
    const attempts = [
      // Signed by a chain that does not end at the pinned root.
      stranger.sign({
        notificationType: "SUBSCRIBED",
        notificationUUID: "x",
        signedDate: signedNow,
      }),
      // A valid envelope around a transaction signed by someone else.
      chain.sign({
        notificationType: "SUBSCRIBED",
        notificationUUID: "y",
        signedDate: signedNow,
        data: {
          bundleId: "com.duna.player",
          environment: "Production",
          signedTransactionInfo: stranger.sign(transactionPayload(base)),
        },
      }),
      `${header}.${payload}.AAAA`,
    ];
    for (const signedPayload of attempts) {
      await expect(deliver(signedPayload)).rejects.toMatchObject({
        reason: "signature",
      });
    }
    // The production path (Apple's real root pinned) refuses the test chain.
    await expect(
      handleAppleNotification({ signedPayload: good, now }),
    ).rejects.toBeInstanceOf(AppleNotificationError);
    expect(await rows()).toHaveLength(0);
    expect(
      (await pg.query(`select 1 from apple_notifications`)).rows,
    ).toHaveLength(0);
  });

  it("refuses another app's notification, and a production one for another app id", async () => {
    await expect(
      deliver(
        notification({
          type: "SUBSCRIBED",
          transaction: base,
          renewal: renew,
          data: { bundleId: "com.other.app" },
        }),
      ),
    ).rejects.toMatchObject({ reason: "wrong_app" });
    vi.stubEnv("APPLE_IAP_APP_APPLE_ID", "6740000001");
    await expect(
      deliver(
        notification({
          type: "SUBSCRIBED",
          transaction: base,
          renewal: renew,
          data: { appAppleId: 1 },
        }),
      ),
    ).rejects.toMatchObject({ reason: "wrong_app" });
    expect(
      await deliver(
        notification({
          type: "SUBSCRIBED",
          status: 1,
          transaction: base,
          renewal: renew,
          data: { appAppleId: 6740000001 },
        }),
      ),
    ).toBe("applied");
  });

  it("answers Apple over HTTP: 200 handled, 401 bad signature, 400 not ours, 503 not configured", async () => {
    const good = notification({
      type: "SUBSCRIBED",
      status: 1,
      transaction: base,
      renewal: renew,
    });
    const post = (body: string) =>
      appStoreNotificationResponse(body, now, seams);
    expect(await post(JSON.stringify({ signedPayload: good }))).toEqual({
      status: 200,
      body: { received: "applied" },
    });
    expect(await post(JSON.stringify({ signedPayload: good }))).toEqual({
      status: 200,
      body: { received: "duplicate" },
    });
    expect(
      (
        await post(
          JSON.stringify({
            signedPayload: createTestChain().sign({ signedDate: signedNow }),
          }),
        )
      ).status,
    ).toBe(401);
    expect((await post("{")).status).toBe(400);
    expect((await post(JSON.stringify({ hello: "world" }))).status).toBe(400);
    expect(
      (
        await post(
          JSON.stringify({ signedPayload: good }) + " ".repeat(300_000),
        )
      ).status,
    ).toBe(400);
    vi.stubEnv("APPLE_IAP_ISSUER_ID", "");
    expect((await post(JSON.stringify({ signedPayload: good }))).status).toBe(
      503,
    );
    // With Apple's real root (no test seam) the test chain is a bad signature.
    vi.stubEnv("APPLE_IAP_ISSUER_ID", "test-issuer");
    expect(
      (
        await appStoreNotificationResponse(
          JSON.stringify({ signedPayload: good }),
          now,
        )
      ).status,
    ).toBe(401);
  });
});

describe("one entitlement, two sources", () => {
  const appleActive = async (personId: string, productId = PREMIUM) =>
    verifyApplePurchase({
      personId,
      signedTransaction: purchase(
        `4-${personId.slice(-2)}-${productId.length}`,
        { productId },
      ),
      now,
      seams,
    });

  it("the web subscription alone", async () => {
    await webMembership(alice, "duna-premium-monthly", "2026-12-15T00:00:00Z");
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      kind: "paid",
      plan: "premium",
      source: "web",
    });
    const status = await loadPremiumStatus({
      personId: alice,
      adult: true,
      now,
    });
    expect(status.entitlement).toMatchObject({
      active: true,
      source: "web",
      plan: "premium",
    });
    expect(status.appStore).toBeNull();
  });

  it("both at once is one plan, not two", async () => {
    await webMembership(alice, "duna-premium-monthly", "2026-12-15T00:00:00Z");
    await appleActive(alice);
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      kind: "paid",
      plan: "premium",
      source: "web",
    });
  });

  it("the higher plan wins when the two differ", async () => {
    await webMembership(alice, "duna-premium-monthly", "2026-12-15T00:00:00Z");
    await appleActive(alice, PLUS);
    expect(await entitlement(alice)).toMatchObject({
      plan: "premium-plus",
      source: "app_store",
    });
    await webMembership(
      alice,
      "duna-premium-plus-monthly",
      "2026-12-15T00:00:00Z",
    );
    await pg.exec(`UPDATE apple_subscriptions SET product_id = '${PREMIUM}'`);
    expect(await entitlement(alice)).toMatchObject({
      plan: "premium-plus",
      source: "web",
    });
  });

  it("the web one lapsing does not take away the App Store one", async () => {
    await webMembership(alice, "duna-premium-monthly", "2026-11-30T00:00:00Z");
    await appleActive(alice);
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      source: "app_store",
    });
  });

  it("the App Store one lapsing does not take away the web one", async () => {
    await webMembership(alice, "duna-premium-monthly", "2026-12-15T00:00:00Z");
    await appleActive(alice);
    await pg.exec(
      `UPDATE apple_subscriptions SET status = 'expired', expires_at = '2026-11-30T00:00:00Z'`,
    );
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      source: "web",
    });
    await pg.exec(
      `UPDATE apple_subscriptions SET status = 'refunded', revoked_at = now()`,
    );
    expect(await entitlement(alice)).toMatchObject({
      active: true,
      source: "web",
    });
  });

  it("a failed read of the App Store table does not take away the web one", async () => {
    await webMembership(alice, "duna-premium-monthly", "2026-12-15T00:00:00Z");
    await pg.exec(
      `ALTER TABLE apple_subscriptions RENAME TO apple_subscriptions_away`,
    );
    try {
      expect(await entitlement(alice)).toMatchObject({
        active: true,
        source: "web",
      });
    } finally {
      await pg.exec(
        `ALTER TABLE apple_subscriptions_away RENAME TO apple_subscriptions`,
      );
    }
  });

  it("neither is free", async () => {
    expect(await entitlement(alice)).toMatchObject({
      active: false,
      kind: "none",
      plan: "free",
    });
    const status = await loadPremiumStatus({
      personId: alice,
      adult: true,
      now,
    });
    expect(status.purchase).toEqual({ available: true });
    expect(status.entitlement.source).toBe("none");
    expect(status.appAccountToken).toBe(alice);
    expect(status.products).toHaveLength(4);
    // A junior's account is told why it cannot buy.
    expect(
      (await loadPremiumStatus({ personId: alice, adult: false, now }))
        .purchase,
    ).toMatchObject({ available: false, reason: "adult_required" });
  });
});

describe("the App Store Server API client", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const configuration = {
    issuerId: "issuer-1",
    keyId: "KEY1",
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    bundleId: "com.duna.player",
  };
  const ask = { transactionId: "5001", originalTransactionId: "5001", now };
  const body = (transaction: Record<string, unknown>, signer = chain) => ({
    environment: "Production",
    bundleId: "com.duna.player",
    data: [
      {
        subscriptionGroupIdentifier: "1",
        lastTransactions: [
          {
            originalTransactionId: "5001",
            status: 1,
            signedTransactionInfo: signer.sign(transaction),
            signedRenewalInfo: signer.sign(
              renewalPayload({ originalTransactionId: "5001" }),
            ),
          },
        ],
      },
    ],
  });
  const held = transactionPayload({
    originalTransactionId: "5001",
    transactionId: "5001",
  });

  it("asks the right Apple host with a short-lived signed token, and verifies what comes back", async () => {
    const calls: { url: string; authorization: string }[] = [];
    const read = appStoreReader(configuration, {
      roots: chain.roots,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({
          url,
          authorization: (init.headers as Record<string, string>)
            .authorization!,
        });
        return Response.json(
          url.includes("sandbox")
            ? body({ ...held, environment: "Sandbox" })
            : body(held),
        );
      }) as unknown as typeof fetch,
    });
    const production = await read({ ...ask, environment: "production" });
    expect(production).toMatchObject({
      appleStatus: 1,
      transaction: { originalTransactionId: "5001", environment: "production" },
    });
    expect(
      (await read({ ...ask, environment: "sandbox" }))?.transaction.environment,
    ).toBe("sandbox");
    expect(calls.map((call) => call.url)).toEqual([
      "https://api.storekit.itunes.apple.com/inApps/v1/subscriptions/5001",
      "https://api.storekit-sandbox.itunes.apple.com/inApps/v1/subscriptions/5001",
    ]);
    const token = calls[0]!.authorization.replace("Bearer ", "");
    expect(decodeProtectedHeader(token)).toMatchObject({
      alg: "ES256",
      kid: "KEY1",
      typ: "JWT",
    });
    const claims = decodeJwt(token);
    expect(claims).toMatchObject({
      iss: "issuer-1",
      aud: "appstoreconnect-v1",
      bid: "com.duna.player",
    });
    expect(claims.exp! - claims.iat!).toBeLessThanOrEqual(300);
    await jwtVerify(token, publicKey, { currentDate: now });
  });

  it("knows 'not found' from 'Apple is down', and refuses an answer Apple did not sign", async () => {
    const reply = (response: Response) =>
      appStoreReader(configuration, {
        roots: chain.roots,
        fetch: (async () => response) as unknown as typeof fetch,
      })({ ...ask, environment: "production" });
    expect(await reply(new Response("{}", { status: 404 }))).toBeUndefined();
    await expect(
      reply(new Response("{}", { status: 500 })),
    ).rejects.toBeInstanceOf(AppStoreApiError);
    await expect(
      reply(new Response("{}", { status: 401 })),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      reply(Response.json(body(held, createTestChain()))),
    ).rejects.toBeInstanceOf(AppleJwsError);
    // Another app's answer, or a different subscription, is no answer.
    expect(
      await reply(Response.json({ ...body(held), bundleId: "com.other.app" })),
    ).toBeUndefined();
    expect(
      await reply(
        Response.json(body({ ...held, originalTransactionId: "9999" })),
      ),
    ).toBeUndefined();
  });
});

describe("F10: a missed renewal notice switches Premium off for someone who is paying Apple", () => {
  const afterRenewal = new Date("2026-12-21T09:00:00.000Z");
  const renewed = (originalTransactionId: string, signedDate: string) =>
    transactionPayload({
      originalTransactionId,
      transactionId: `${originalTransactionId}-2`,
      appAccountToken: alice,
      purchaseDate: at("2026-12-20T10:00:00Z"),
      expiresDate: at("2027-01-20T10:00:00Z"),
      signedDate: at(signedDate),
    });
  const buy = (originalTransactionId: string) =>
    verifyApplePurchase({
      personId: alice,
      signedTransaction: purchase(originalTransactionId, {
        appAccountToken: alice,
      }),
      now,
      seams,
    });

  it("Apple's DID_RENEW is lost: the scheduled re-read from Apple keeps Premium on", async () => {
    expect((await buy("5001")).outcome).toBe("active");
    // Apple renews and charges; the notice never arrives.
    apple.get("5001")!.transaction = renewed("5001", "2026-12-21T08:59:00Z");
    expect((await getDunaPlusEntitlement(alice, afterRenewal)).active).toBe(
      false,
    );

    const result = await reconcileAppleSubscriptions({
      now: afterRenewal,
      seams,
    });
    expect(result).toMatchObject({
      configured: true,
      checked: 1,
      changed: 1,
      failed: 0,
    });
    expect(await getDunaPlusEntitlement(alice, afterRenewal)).toMatchObject({
      active: true,
      source: "app_store",
      endsAt: "2027-01-20T10:00:00.000Z",
    });
    // Running it again changes nothing.
    expect(
      await reconcileAppleSubscriptions({ now: afterRenewal, seams }),
    ).toMatchObject({ checked: 0, changed: 0 });
  });

  it("skips what Apple has ended, never lets older news win, and carries on past a subscription Apple cannot answer for", async () => {
    await buy("5002");
    await buy("5003");
    await buy("5004");
    await pg.exec(
      `UPDATE apple_subscriptions SET status = 'refunded', revoked_at = '2026-12-02T00:00:00Z' WHERE original_transaction_id = '5002'`,
    );
    // Apple's answer for 5003 was signed before what is stored: stale.
    apple.get("5003")!.transaction = renewed("5003", "2026-11-30T00:00:00Z");
    apple.get("5004")!.transaction = renewed("5004", "2026-12-21T08:59:00Z");
    const asked: string[] = [];
    const result = await reconcileAppleSubscriptions({
      now: afterRenewal,
      seams: {
        roots: chain.roots,
        reader: async (input) => {
          asked.push(input.originalTransactionId);
          if (
            input.originalTransactionId === "5004" &&
            asked.filter((id) => id === "5004").length === 1
          ) {
            throw new AppStoreApiError(503);
          }
          return reader(input);
        },
      },
    });
    expect(asked.sort()).toEqual(["5003", "5004"]);
    expect(result).toMatchObject({ checked: 2, changed: 0, failed: 1 });
    expect((await rows("5003"))[0]).toMatchObject({
      status: "active",
      expires_at: new Date("2026-12-20T10:00:00Z"),
    });
    // The next run reaches the one Apple could not answer for.
    expect(
      await reconcileAppleSubscriptions({ now: afterRenewal, seams }),
    ).toMatchObject({ failed: 0 });
    expect((await rows("5004"))[0]).toMatchObject({
      expires_at: new Date("2027-01-20T10:00:00Z"),
    });
  });
});
