import {
  PREMIUM_IAP_PRODUCTS,
  premiumIapChange,
  premiumIapProductFor,
} from "@duna/core";
import { describe, expect, it } from "vitest";
import { renewalPayload, transactionPayload } from "./apple-chain.test-support";
import {
  appleGrantingEnvironments,
  appleIapConfiguration,
  appleSandboxAllowed,
} from "./config";
import {
  AppleFactsError,
  appleSubscriptionGrants,
  deriveAppleState,
  parseAppleRenewal,
  parseAppleTransaction,
  type AppleStateNotification,
} from "./state";

const now = new Date("2026-12-01T12:00:00Z");
const transaction = (overrides: Record<string, unknown> = {}) =>
  parseAppleTransaction(transactionPayload(overrides));
const renewal = (overrides: Record<string, unknown> = {}) =>
  parseAppleRenewal(renewalPayload(overrides));

function derive(
  type: AppleStateNotification | undefined,
  input: {
    readonly subtype?: string;
    readonly transaction?: Record<string, unknown>;
    readonly renewal?: Record<string, unknown>;
    readonly appleStatus?: number;
  } = {},
) {
  return deriveAppleState({
    transaction: transaction(input.transaction),
    renewal: renewal(input.renewal),
    appleStatus: input.appleStatus,
    notification: type ? { type, subtype: input.subtype } : undefined,
    now,
  });
}

const past = Date.parse("2026-11-30T10:00:00Z");
const soon = Date.parse("2026-12-10T10:00:00Z");

describe("what a notification makes of a subscription", () => {
  it("SUBSCRIBED and DID_RENEW: active to the new end", () => {
    for (const type of ["SUBSCRIBED", "DID_RENEW"] as const) {
      const state = derive(type, { appleStatus: 1 });
      expect(state.status).toBe("active");
      expect(state.expiresAt?.toISOString()).toBe("2026-12-20T10:00:00.000Z");
      expect(state.autoRenew).toBe(true);
    }
  });

  it("EXPIRED: ended, whatever the dates say", () => {
    for (const subtype of ["VOLUNTARY", "BILLING_RETRY", "PRICE_INCREASE"]) {
      expect(derive("EXPIRED", { subtype }).status).toBe("expired");
    }
  });

  it("DID_FAIL_TO_RENEW with a grace period keeps access; without one it does not", () => {
    const grace = derive("DID_FAIL_TO_RENEW", {
      subtype: "GRACE_PERIOD",
      transaction: { expiresDate: past },
      renewal: { gracePeriodExpiresDate: soon, isInBillingRetryPeriod: true },
    });
    expect(grace.status).toBe("grace_period");
    expect(grace.gracePeriodExpiresAt?.getTime()).toBe(soon);
    expect(
      derive("DID_FAIL_TO_RENEW", {
        transaction: { expiresDate: past },
        renewal: { isInBillingRetryPeriod: true },
      }).status,
    ).toBe("billing_retry");
  });

  it("GRACE_PERIOD_EXPIRED: billing retry while Apple still tries, then expired", () => {
    expect(
      derive("GRACE_PERIOD_EXPIRED", {
        transaction: { expiresDate: past },
        renewal: { isInBillingRetryPeriod: true },
        appleStatus: 3,
      }).status,
    ).toBe("billing_retry");
    expect(
      derive("GRACE_PERIOD_EXPIRED", { transaction: { expiresDate: past } })
        .status,
    ).toBe("expired");
  });

  it("REFUND ends the buyer's access; REVOKE ends a family member's", () => {
    const refunded = derive("REFUND", {
      transaction: { revocationDate: past, revocationReason: 0 },
    });
    expect(refunded.status).toBe("refunded");
    expect(refunded.revokedAt?.getTime()).toBe(past);
    const revoked = derive("REVOKE", {
      transaction: {
        revocationDate: past,
        inAppOwnershipType: "FAMILY_SHARED",
      },
    });
    expect(revoked.status).toBe("revoked");
    expect(revoked.revokedAt?.getTime()).toBe(past);
    // Even with no revocation date in the payload, a REFUND is a refund.
    expect(derive("REFUND").revokedAt).not.toBeNull();
  });

  it("REFUND_REVERSED and REFUND_DECLINED: as Apple's status says, access back", () => {
    for (const type of ["REFUND_REVERSED", "REFUND_DECLINED"] as const) {
      const state = derive(type, { appleStatus: 1 });
      expect(state.status).toBe("active");
      expect(state.revokedAt).toBeNull();
    }
  });

  it("PRICE_INCREASE: consent pending, then accepted; access unchanged", () => {
    const pending = derive("PRICE_INCREASE", {
      subtype: "PENDING",
      renewal: { priceIncreaseStatus: 0 },
      appleStatus: 1,
    });
    expect(pending).toMatchObject({
      status: "active",
      priceIncreaseStatus: "pending",
    });
    expect(
      derive("PRICE_INCREASE", {
        subtype: "ACCEPTED",
        renewal: { priceIncreaseStatus: 1 },
        appleStatus: 1,
      }).priceIncreaseStatus,
    ).toBe("accepted");
  });

  it("DID_CHANGE_RENEWAL_STATUS: renewal off keeps access to the end", () => {
    const off = derive("DID_CHANGE_RENEWAL_STATUS", {
      subtype: "AUTO_RENEW_DISABLED",
      renewal: { autoRenewStatus: 0 },
      appleStatus: 1,
    });
    expect(off).toMatchObject({ status: "active", autoRenew: false });
  });

  it("upgrade to Premium+ is immediate; downgrade waits for the renewal", () => {
    const plus = premiumIapProductFor("premium-plus", "month").productId;
    const premium = premiumIapProductFor("premium", "month").productId;
    const upgraded = derive("DID_CHANGE_RENEWAL_PREF", {
      subtype: "UPGRADE",
      transaction: { productId: plus, transactionId: "2000000000000002" },
      renewal: { productId: plus, autoRenewProductId: plus },
      appleStatus: 1,
    });
    expect(upgraded).toMatchObject({
      status: "active",
      productId: plus,
      latestTransactionId: "2000000000000002",
    });
    const downgrade = derive("DID_CHANGE_RENEWAL_PREF", {
      subtype: "DOWNGRADE",
      transaction: { productId: plus },
      renewal: { productId: plus, autoRenewProductId: premium },
      appleStatus: 1,
    });
    expect(downgrade).toMatchObject({
      status: "active",
      productId: plus,
      autoRenewProductId: premium,
    });
  });

  it("never calls a subscription active past its end, even if told so", () => {
    expect(
      derive("DID_RENEW", {
        transaction: { expiresDate: past },
        appleStatus: 1,
      }).status,
    ).toBe("expired");
    expect(
      derive(undefined, {
        transaction: { expiresDate: past },
        renewal: { gracePeriodExpiresDate: past },
        appleStatus: 4,
      }).status,
    ).toBe("expired");
  });

  it("without a notification, Apple's status number decides, then the dates", () => {
    expect(derive(undefined, { appleStatus: 1 }).status).toBe("active");
    expect(derive(undefined, { appleStatus: 2 }).status).toBe("expired");
    expect(derive(undefined, { appleStatus: 5 }).status).toBe("refunded");
    expect(derive(undefined).status).toBe("active");
  });
});

describe("reading Apple's payloads", () => {
  it("takes only an auto-renewable subscription from a real Apple environment", () => {
    expect(() => transaction({ type: "Consumable" })).toThrow(AppleFactsError);
    for (const environment of ["Xcode", "LocalTesting", undefined]) {
      expect(() => transaction({ environment })).toThrow(AppleFactsError);
    }
    expect(transaction({ environment: "Sandbox" }).environment).toBe("sandbox");
    expect(() => transaction({ originalTransactionId: "" })).toThrow(
      AppleFactsError,
    );
  });

  it("keeps the account token only when it is a UUID", () => {
    expect(
      transaction({ appAccountToken: "13000000-0000-4000-8000-0000000000A1" })
        .appAccountToken,
    ).toBe("13000000-0000-4000-8000-0000000000a1");
    expect(transaction({ appAccountToken: "not-a-uuid" }).appAccountToken).toBe(
      undefined,
    );
  });
});

describe("whether a stored subscription gives Premium", () => {
  const row = {
    personId: "13000000-0000-4000-8000-0000000000a1",
    productId: PREMIUM_IAP_PRODUCTS[0].productId,
    environment: "production",
    status: "active",
    expiresAt: new Date(soon),
    gracePeriodExpiresAt: null,
    revokedAt: null,
  };
  const production = { now, grants: ["production"] as const };
  const both = { now, grants: ["production", "sandbox"] as const };
  const test = { now, grants: ["sandbox"] as const };

  it("active before its end; a grace period before its own end", () => {
    expect(appleSubscriptionGrants(row, production)).toBe(true);
    expect(
      appleSubscriptionGrants(
        { ...row, expiresAt: new Date(past) },
        production,
      ),
    ).toBe(false);
    const grace = {
      ...row,
      status: "grace_period",
      expiresAt: new Date(past),
      gracePeriodExpiresAt: new Date(soon),
    };
    expect(appleSubscriptionGrants(grace, production)).toBe(true);
    expect(
      appleSubscriptionGrants(
        { ...grace, gracePeriodExpiresAt: new Date(past) },
        production,
      ),
    ).toBe(false);
  });

  it("nothing in billing retry, expired, refunded, revoked, unclaimed or for an unknown product", () => {
    for (const status of ["billing_retry", "expired", "refunded", "revoked"]) {
      expect(appleSubscriptionGrants({ ...row, status }, production)).toBe(
        false,
      );
    }
    expect(
      appleSubscriptionGrants(
        { ...row, revokedAt: new Date(past) },
        production,
      ),
    ).toBe(false);
    expect(
      appleSubscriptionGrants({ ...row, personId: null }, production),
    ).toBe(false);
    expect(
      appleSubscriptionGrants(
        { ...row, productId: "com.other.app.gold" },
        production,
      ),
    ).toBe(false);
  });

  it("a sandbox subscription gives Premium on production only while the server allows it, and only while active", () => {
    const sandbox = { ...row, environment: "sandbox" };
    expect(appleSubscriptionGrants(sandbox, both)).toBe(true);
    // The same clock as any other: past its end it gives nothing.
    expect(
      appleSubscriptionGrants({ ...sandbox, expiresAt: new Date(past) }, both),
    ).toBe(false);
    expect(
      appleSubscriptionGrants({ ...sandbox, status: "expired" }, both),
    ).toBe(false);
    // With test purchases turned off.
    expect(appleSubscriptionGrants(sandbox, production)).toBe(false);
    expect(appleSubscriptionGrants(sandbox, test)).toBe(true);
    // A real purchase gives nothing on a test server.
    expect(appleSubscriptionGrants(row, test)).toBe(false);
    expect(appleSubscriptionGrants(row, both)).toBe(true);
  });
});

describe("configuration", () => {
  const env = (values: Record<string, string>) => values as NodeJS.ProcessEnv;

  it("production grants production, and the sandbox unless APPLE_IAP_ALLOW_SANDBOX is off", () => {
    expect(
      appleGrantingEnvironments(env({ VERCEL_ENV: "production" })),
    ).toEqual(["production", "sandbox"]);
    expect(appleGrantingEnvironments(env({ NODE_ENV: "production" }))).toEqual([
      "production",
      "sandbox",
    ]);
    for (const off of ["false", "0", "off", "no", " FALSE "]) {
      expect(
        appleGrantingEnvironments(
          env({ VERCEL_ENV: "production", APPLE_IAP_ALLOW_SANDBOX: off }),
        ),
      ).toEqual(["production"]);
      expect(appleSandboxAllowed(env({ APPLE_IAP_ALLOW_SANDBOX: off }))).toBe(
        false,
      );
    }
    for (const on of ["", "true", "1", "anything"]) {
      expect(appleSandboxAllowed(env({ APPLE_IAP_ALLOW_SANDBOX: on }))).toBe(
        true,
      );
    }
    expect(appleSandboxAllowed(env({}))).toBe(true);
  });

  it("a test server grants the sandbox only, whatever the setting", () => {
    expect(
      appleGrantingEnvironments(
        env({ VERCEL_ENV: "preview", NODE_ENV: "production" }),
      ),
    ).toEqual(["sandbox"]);
    expect(
      appleGrantingEnvironments(
        env({ NODE_ENV: "test", APPLE_IAP_ALLOW_SANDBOX: "false" }),
      ),
    ).toEqual(["sandbox"]);
  });

  it("is not configured until issuer, key id and key are all set", () => {
    expect(appleIapConfiguration(env({}))).toBeUndefined();
    expect(
      appleIapConfiguration(
        env({ APPLE_IAP_ISSUER_ID: "i", APPLE_IAP_KEY_ID: "k" }),
      ),
    ).toBeUndefined();
    expect(
      appleIapConfiguration(
        env({
          APPLE_IAP_ISSUER_ID: "i",
          APPLE_IAP_KEY_ID: "k",
          APPLE_IAP_PRIVATE_KEY: "p",
          APPLE_IAP_APP_APPLE_ID: "6740000001",
        }),
      ),
    ).toMatchObject({ bundleId: "com.duna.player", appAppleId: 6740000001 });
  });
});

describe("the product table", () => {
  it("has four products in one group, Premium+ above Premium", () => {
    expect(PREMIUM_IAP_PRODUCTS.map((product) => product.productId)).toEqual([
      "com.duna.player.premium.monthly",
      "com.duna.player.premium.yearly",
      "com.duna.player.premiumplus.monthly",
      "com.duna.player.premiumplus.yearly",
    ]);
    const premium = premiumIapProductFor("premium", "month");
    const plus = premiumIapProductFor("premium-plus", "month");
    expect(premiumIapChange(premium, plus)).toBe("upgrade");
    expect(premiumIapChange(plus, premium)).toBe("downgrade");
    expect(
      premiumIapChange(premium, premiumIapProductFor("premium", "year")),
    ).toBe("crossgrade");
  });
});
