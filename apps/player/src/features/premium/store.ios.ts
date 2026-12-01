/**
 * StoreKit 2 for Duna Premium, through `expo-iap`. iOS only (see store.ts).
 *
 * The library reports a purchase through listeners, not through the call
 * that starts it; this file turns that into one answer per attempt and hands
 * anything that arrives outside an attempt (an Ask to Buy approval, a
 * transaction StoreKit replays at launch) to whoever subscribed.
 *
 * Nothing here decides that Premium is on: a purchase is only the signed
 * transaction to present to the server.
 */
import {
  ErrorCode,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  restorePurchases,
  showManageSubscriptionsIOS,
  type Purchase,
  type PurchaseError,
} from "expo-iap";
import type { PremiumStore, StorePurchase } from "./purchase-flow";

type Bought = Extract<StorePurchase, { kind: "purchased" }>;

let connection: Promise<void> | undefined;
let waiting: ((purchase: StorePurchase) => void) | undefined;
const listeners = new Set<(purchase: Bought) => void>();

function fromStore(purchase: Purchase): StorePurchase {
  if (purchase.purchaseState === "pending") return { kind: "pending" };
  const signedTransaction = purchase.purchaseToken;
  if (!signedTransaction)
    return { kind: "failed", code: "no-signed-transaction" };
  return {
    kind: "purchased",
    signedTransaction,
    productId: purchase.productId,
    finish: async () => {
      await finishTransaction({ purchase, isConsumable: false });
    },
  };
}

function fromError(error: PurchaseError | { code?: unknown }): StorePurchase {
  const code = typeof error.code === "string" ? error.code : undefined;
  if (code === ErrorCode.UserCancelled) return { kind: "cancelled" };
  if (code === ErrorCode.DeferredPayment || code === ErrorCode.Pending) {
    return { kind: "pending" };
  }
  return { kind: "failed", ...(code ? { code } : {}) };
}

function connect(): Promise<void> {
  connection ??= initConnection()
    .then(() => {
      purchaseUpdatedListener((purchase) => {
        const result = fromStore(purchase);
        if (waiting) {
          const answer = waiting;
          waiting = undefined;
          answer(result);
        } else if (result.kind === "purchased") {
          for (const listener of listeners) listener(result);
        }
      });
      purchaseErrorListener((error) => {
        // A second tap while the sheet is open is not the first one failing.
        if (error.code === ErrorCode.PurchaseInProgress) return;
        const answer = waiting;
        waiting = undefined;
        answer?.(fromError(error));
      });
    })
    .catch((error: unknown) => {
      connection = undefined;
      throw error;
    });
  return connection;
}

export const premiumStore: PremiumStore | null = {
  async products(productIds) {
    await connect();
    const found = await fetchProducts({ skus: [...productIds], type: "subs" });
    return (found ?? []).map((product) => ({
      productId: product.id,
      displayPrice: product.displayPrice,
    }));
  },

  async purchase({ productId, appAccountToken }) {
    await connect();
    if (waiting) return { kind: "failed", code: ErrorCode.PurchaseInProgress };
    const answer = new Promise<StorePurchase>((resolve) => {
      waiting = resolve;
    });
    try {
      await requestPurchase({
        type: "subs",
        request: { apple: { sku: productId, appAccountToken } },
      });
    } catch (error) {
      if (waiting) {
        waiting = undefined;
        return fromError((error ?? {}) as { code?: unknown });
      }
    }
    return answer;
  },

  async restore() {
    await connect();
    await restorePurchases();
    const held = await getAvailablePurchases();
    return held
      .map(fromStore)
      .filter((purchase): purchase is Bought => purchase.kind === "purchased");
  },

  async manage() {
    await connect();
    await showManageSubscriptionsIOS();
  },

  subscribe(listener) {
    listeners.add(listener);
    void connect().catch(() => undefined);
    return () => {
      listeners.delete(listener);
    };
  },
};
