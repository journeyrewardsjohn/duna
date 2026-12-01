import { describe, expect, it, vi } from "vitest";
import {
  PURCHASE_WORDS,
  confirmWithServer,
  disclosure,
  nextStep,
  offersPurchase,
  premiumReason,
  priceLine,
  purchaseBlock,
  resultCopy,
  runPurchase,
  runRestore,
  type PremiumStanding,
  type PremiumStore,
  type PurchasePhase,
  type ServerVerdict,
  type StorePurchase,
} from "./purchase-flow";

const MONTHLY = "com.duna.player.premium.monthly";
const PLUS = "com.duna.player.premiumplus.monthly";
const me = "13000000-0000-4000-8000-0000000000a1";

const free: PremiumStanding = {
  purchaseAvailable: true,
  active: false,
  plan: "free",
  source: "none",
};
const active: ServerVerdict = {
  outcome: "active",
  message: "Premium is on.",
  plan: "premium",
  interval: "month",
  expiresAt: "2026-12-20T10:00:00.000Z",
};

function bought(productId = MONTHLY, jws = `jws-${productId}`) {
  const finish = vi.fn(async () => undefined);
  const purchase: Extract<StorePurchase, { kind: "purchased" }> = {
    kind: "purchased",
    signedTransaction: jws,
    productId,
    finish,
  };
  return { purchase, finish };
}

function store(overrides: Partial<PremiumStore> = {}): PremiumStore {
  return {
    products: async () => [],
    purchase: async () => ({ kind: "cancelled" }),
    restore: async () => [],
    manage: async () => undefined,
    subscribe: () => () => undefined,
    ...overrides,
  };
}

/** A clock the test moves: every sleep advances it. */
function clock() {
  let time = 0;
  return {
    now: () => time,
    sleep: async (milliseconds: number) => {
      time += milliseconds;
    },
  };
}

describe("buying Premium", () => {
  it("tap, Apple's sheet, the server's check, then on", async () => {
    const { purchase, finish } = bought();
    const phases: PurchasePhase[] = [];
    const purchaseCall = vi.fn(async () => purchase);
    const verify = vi.fn(async () => active);
    const result = await runPurchase({
      store: store({ purchase: purchaseCall }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify,
      onPhase: (phase) => phases.push(phase),
    });
    expect(phases).toEqual([
      { phase: "purchasing", productId: MONTHLY },
      { phase: "confirming" },
    ]);
    // The purchase is made for this account, and the signed transaction goes to the server.
    expect(purchaseCall).toHaveBeenCalledWith({
      productId: MONTHLY,
      appAccountToken: me,
    });
    expect(verify).toHaveBeenCalledWith("jws-" + MONTHLY);
    expect(result).toEqual({
      phase: "done",
      how: "bought",
      plan: "premium",
      interval: "month",
      expiresAt: "2026-12-20T10:00:00.000Z",
    });
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("a test purchase (App Review, TestFlight) turns on and says nothing was charged", async () => {
    const { purchase } = bought();
    const result = await runPurchase({
      store: store({ purchase: async () => purchase }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify: async () => ({ ...active, testPurchase: true }),
    });
    expect(result).toMatchObject({ phase: "done", testPurchase: true });
    const copy = resultCopy(result, () => "Premium")!;
    expect(copy.heading).toBe("Premium is on");
    expect(copy.body).toMatch(/Test purchase.*Nothing was charged/);
  });

  it("is never 'on' because StoreKit said purchased: only the server's answer counts", async () => {
    const { purchase, finish } = bought();
    const result = await runPurchase({
      store: store({ purchase: async () => purchase }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify: async () => ({
        outcome: "invalid",
        message: "Could not be verified.",
      }),
    });
    expect(result).toMatchObject({ phase: "refused", why: "not_verified" });
    // Not settled: StoreKit keeps it to present again.
    expect(finish).not.toHaveBeenCalled();
  });

  it("closing Apple's sheet charges nothing and asks the server nothing", async () => {
    const verify = vi.fn();
    const result = await runPurchase({
      store: store({ purchase: async () => ({ kind: "cancelled" }) }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify,
    });
    expect(result).toEqual({ phase: "cancelled" });
    expect(verify).not.toHaveBeenCalled();
    expect(resultCopy(result, () => "Premium")?.body).toBe(
      PURCHASE_WORDS.cancelled,
    );
  });

  it("Ask to Buy: waiting for approval, nothing charged, no second purchase needed", async () => {
    const result = await runPurchase({
      store: store({ purchase: async () => ({ kind: "pending" }) }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify: vi.fn(),
    });
    expect(result).toEqual({ phase: "pending" });
    const copy = resultCopy(result, () => "Premium")!;
    expect(copy.heading).toBe("Waiting for approval");
    expect(copy.body).toMatch(/do not need to buy again/);
  });

  it("a failed purchase, and a store that throws, both say nothing was charged", async () => {
    for (const purchase of [
      async (): Promise<StorePurchase> => ({
        kind: "failed",
        code: "network-error",
      }),
      async (): Promise<StorePurchase> => {
        throw new Error("StoreKit");
      },
    ]) {
      const result = await runPurchase({
        store: store({ purchase }),
        standing: free,
        productId: MONTHLY,
        appAccountToken: me,
        verify: vi.fn(),
      });
      expect(result).toEqual({
        phase: "failed",
        message: PURCHASE_WORDS.failed,
      });
    }
  });

  it("keeps asking while the server is confirming, then turns on", async () => {
    const { purchase, finish } = bought();
    const answers: (ServerVerdict | Error)[] = [
      { outcome: "confirming", message: "…" },
      new Error("offline"),
      { outcome: "confirming", message: "…" },
      active,
    ];
    const verify = vi.fn(async () => {
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return next;
    });
    const result = await runPurchase({
      store: store({ purchase: async () => purchase }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify,
      ...clock(),
    });
    expect(verify).toHaveBeenCalledTimes(4);
    expect(result.phase).toBe("done");
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("after a bounded wait says 'still confirming' and leaves the transaction with StoreKit", async () => {
    const { purchase, finish } = bought();
    const time = clock();
    const verify = vi.fn(async (): Promise<ServerVerdict> => ({
      outcome: "confirming",
      message: "…",
    }));
    const result = await runPurchase({
      store: store({ purchase: async () => purchase }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify,
      maxWaitMs: 5_000,
      ...time,
    });
    expect(result).toEqual({
      phase: "still-confirming",
      message: PURCHASE_WORDS.still_confirming,
    });
    expect(time.now()).toBeLessThanOrEqual(5_000);
    expect(verify.mock.calls.length).toBeGreaterThan(2);
    expect(finish).not.toHaveBeenCalled();
    expect(resultCopy(result, () => "Premium")?.body).toMatch(
      /do not need to buy again/,
    );
  });

  it("another account's subscription is refused in the server's words and settled", async () => {
    const { purchase, finish } = bought();
    const message =
      "This App Store subscription already belongs to another Duna account.";
    const result = await runPurchase({
      store: store({ purchase: async () => purchase }),
      standing: free,
      productId: MONTHLY,
      appAccountToken: me,
      verify: async () => ({ outcome: "other_account", message }),
    });
    expect(result).toEqual({ phase: "refused", why: "other_account", message });
    expect(finish).toHaveBeenCalledTimes(1);
    expect(resultCopy(result, () => "Premium")?.heading).toBe(
      "This subscription belongs to another account",
    );
  });

  it("a test-environment purchase and 'not available' each say what happened", async () => {
    for (const [outcome, why, finished] of [
      ["wrong_environment", "test_purchase", 1],
      ["unavailable", "not_available", 0],
      ["inactive", "ended", 1],
    ] as const) {
      const { purchase, finish } = bought();
      const result = await runPurchase({
        store: store({ purchase: async () => purchase }),
        standing: free,
        productId: MONTHLY,
        appAccountToken: me,
        verify: async () => ({ outcome, message: `said ${outcome}` }),
      });
      expect(result).toEqual({
        phase: "refused",
        why,
        message: `said ${outcome}`,
      });
      expect(finish).toHaveBeenCalledTimes(finished);
    }
  });
});

describe("who is offered a purchase", () => {
  const web: PremiumStanding = {
    purchaseAvailable: true,
    active: true,
    plan: "premium",
    source: "web",
  };
  const complimentary: PremiumStanding = {
    ...web,
    plan: "premium-plus",
    source: "complimentary",
  };
  const appStore: PremiumStanding = {
    ...web,
    source: "app_store",
    appStoreProductId: MONTHLY,
  };

  it("someone Premium through the web is not offered a second purchase, and one cannot start", async () => {
    expect(offersPurchase(web)).toBe(false);
    const purchase = vi.fn();
    const result = await runPurchase({
      store: store({ purchase }),
      standing: web,
      productId: MONTHLY,
      appAccountToken: me,
      verify: vi.fn(),
    });
    expect(result).toEqual({
      phase: "refused",
      why: "web",
      message: PURCHASE_WORDS.web,
    });
    expect(purchase).not.toHaveBeenCalled();
    expect(result.phase === "refused" && result.message).toMatch(/duna\.coach/);
  });

  it("complimentary Premium+ is not offered one either", () => {
    expect(offersPurchase(complimentary)).toBe(false);
    expect(purchaseBlock(complimentary, PLUS)?.why).toBe("complimentary");
  });

  it("an App Store subscriber can change plan, but not buy the plan they hold", () => {
    expect(offersPurchase(appStore)).toBe(true);
    expect(purchaseBlock(appStore, MONTHLY)?.why).toBe("already");
    expect(purchaseBlock(appStore, PLUS)).toBeUndefined();
  });

  it("nothing is offered while in-app purchase is not available, in the server's words", () => {
    const off: PremiumStanding = {
      ...free,
      purchaseAvailable: false,
      unavailableMessage: "Not available yet.",
    };
    expect(offersPurchase(off)).toBe(false);
    expect(purchaseBlock(off, MONTHLY)).toEqual({
      phase: "refused",
      why: "not_available",
      message: "Not available yet.",
    });
    expect(offersPurchase(free)).toBe(true);
    expect(purchaseBlock(free, MONTHLY)).toBeUndefined();
  });

  it("a lapsed web subscriber is offered the purchase again", () => {
    expect(
      offersPurchase({ ...web, active: false, plan: "free", source: "none" }),
    ).toBe(true);
  });
});

describe("restore purchases", () => {
  it("turns Premium on from a subscription this account holds", async () => {
    const { purchase, finish } = bought();
    const phases: PurchasePhase[] = [];
    const result = await runRestore({
      store: store({ restore: async () => [purchase] }),
      verify: async () => active,
      onPhase: (phase) => phases.push(phase),
    });
    expect(phases).toEqual([{ phase: "confirming" }]);
    expect(result).toMatchObject({
      phase: "done",
      how: "restored",
      plan: "premium",
    });
    expect(finish).toHaveBeenCalled();
    expect(resultCopy(result, () => "Premium")?.body).toMatch(/restored/);
  });

  it("says so when there is nothing to restore, or Apple cannot be reached", async () => {
    expect(await runRestore({ store: store(), verify: vi.fn() })).toEqual({
      phase: "refused",
      why: "nothing_to_restore",
      message: PURCHASE_WORDS.nothing_to_restore,
    });
    expect(
      await runRestore({
        store: store({
          restore: async () => {
            throw new Error("offline");
          },
        }),
        verify: vi.fn(),
      }),
    ).toEqual({ phase: "failed", message: PURCHASE_WORDS.restore_failed });
  });

  it("finds the active one among several, and otherwise leads with another account's", async () => {
    const ended = bought(MONTHLY, "ended").purchase;
    const other = bought(PLUS, "other").purchase;
    const good = bought(PLUS, "good").purchase;
    const verify = async (jws: string): Promise<ServerVerdict> =>
      jws === "good"
        ? { ...active, plan: "premium-plus" }
        : jws === "other"
          ? { outcome: "other_account", message: "another account" }
          : { outcome: "inactive", message: "ended" };
    expect(
      await runRestore({
        store: store({ restore: async () => [ended, other, good] }),
        verify,
      }),
    ).toMatchObject({ phase: "done", plan: "premium-plus" });
    expect(
      await runRestore({
        store: store({ restore: async () => [ended, other] }),
        verify,
      }),
    ).toEqual({
      phase: "refused",
      why: "other_account",
      message: "another account",
    });
    expect(
      await runRestore({
        store: store({ restore: async () => [ended] }),
        verify,
      }),
    ).toEqual({ phase: "refused", why: "ended", message: "ended" });
  });

  it("a transaction that arrives later (an approval) goes through the same check", async () => {
    const { purchase, finish } = bought();
    expect(
      await confirmWithServer({
        purchase,
        verify: async () => active,
        how: "bought",
      }),
    ).toMatchObject({ phase: "done", how: "bought" });
    expect(finish).toHaveBeenCalledTimes(1);
  });
});

describe("the words beside the button", () => {
  it("uses StoreKit's price string as it is, with the period", () => {
    expect(priceLine("$9.99", "month")).toBe("$9.99 a month");
    expect(priceLine("99,00 €", "year")).toBe("99,00 € a year");
  });

  it("states the length, the price per period, that it renews and how to cancel", () => {
    const text = disclosure({
      planName: "Premium+",
      interval: "year",
      displayPrice: "$299.00",
    });
    expect(text).toContain("Premium+, 1 year: $299.00 a year");
    expect(text).toMatch(/renews automatically at the same price every year/);
    expect(text).toMatch(
      /Cancel at least 24 hours before the end of the period/,
    );
    expect(text).toMatch(/Apple Account/);
    expect(
      disclosure({
        planName: "Premium",
        interval: "month",
        displayPrice: "$9.99",
      }),
    ).toContain("Premium, 1 month: $9.99 a month");
  });

  it("the confirmation leads on to what the person was doing", () => {
    expect(nextStep("stream", "Match")).toEqual({
      label: "Back to Match",
      line: "You can add your stream to this match now.",
      go: "back",
    });
    expect(nextStep("picks", "Match").go).toBe("predictions");
    expect(nextStep(undefined, "Profile")).toMatchObject({
      label: "Open Film",
      go: "video",
    });
    expect(premiumReason("stream")).toBe("stream");
    expect(premiumReason("anything")).toBeUndefined();
  });
});
