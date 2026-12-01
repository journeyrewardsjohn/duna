/**
 * The Premium screen's data and actions: what the server says the person
 * has (`player.premium.status`), the plans as StoreKit prices them, and the
 * purchase, restore and manage actions around Apple's sheets.
 *
 * Logs say what happened (a phase name), never what was bought, for how
 * much or by whom.
 */
import { PREMIUM_IAP_PRODUCT_IDS } from "@duna/core";
import { log, report } from "@duna/observability";
import { useHaptics } from "@duna/ui/native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import type { DunaApiClient } from "../../../mobile-api";
import { usePlayerRuntime } from "../../../runtime";
import { singleFlight } from "../payments/payment-flow";
import {
  confirmWithServer,
  offersPurchase,
  runPurchase,
  runRestore,
  type PremiumStanding,
  type PurchasePhase,
  type ServerVerdict,
  type StoreProduct,
} from "./purchase-flow";
import { premiumStore } from "./store";

export type PremiumStatus = Awaited<
  ReturnType<DunaApiClient["player"]["premium"]["status"]["query"]>
>;

export interface PremiumData {
  /** `signed-out`: a preview build with no account; nothing to show or buy. */
  readonly load: "loading" | "ready" | "failed" | "signed-out";
  readonly reference?: string;
  readonly offline: boolean;
  readonly status?: PremiumStatus;
  readonly standing?: PremiumStanding;
  /** Whether this build can open Apple's purchase sheet at all. */
  readonly hasStore: boolean;
  readonly offers: boolean;
  readonly prices: "idle" | "loading" | "ready" | "failed";
  readonly price: (productId: string) => string | undefined;
  readonly phase: PurchasePhase;
  readonly busy: boolean;
  readonly buy: (productId: string) => void;
  readonly restore: () => void;
  readonly manage: () => void;
  readonly dismiss: () => void;
  readonly refresh: () => void;
}

export function standingOf(status: PremiumStatus): PremiumStanding {
  return {
    purchaseAvailable: status.purchase.available,
    ...(status.purchase.message
      ? { unavailableMessage: status.purchase.message }
      : {}),
    active: status.entitlement.active,
    plan: status.entitlement.plan,
    source: status.entitlement.source,
    ...(status.appStore
      ? { appStoreProductId: status.appStore.productId }
      : {}),
  };
}

export function usePremium(): PremiumData {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const client = runtime.client;
  const store = Platform.OS === "ios" ? premiumStore : null;
  const [held, setHeld] = useState<{
    readonly load: PremiumData["load"];
    readonly status?: PremiumStatus;
    readonly reference?: string;
  }>({ load: "loading" });
  const [products, setProducts] = useState<readonly StoreProduct[]>([]);
  const [prices, setPrices] = useState<PremiumData["prices"]>("idle");
  const [phase, setPhase] = useState<PurchasePhase>({ phase: "idle" });
  const flight = useRef(singleFlight<PurchasePhase>());
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const read = useCallback(async () => {
    if (!client) {
      // A preview build has no account and no store: nothing can be bought.
      setHeld({ load: "signed-out" });
      return;
    }
    try {
      const status = await client.player.premium.status.query();
      if (alive.current) setHeld({ load: "ready", status });
    } catch (error) {
      const reference = report(error, {
        event: "player.premium.status_failed",
      });
      if (alive.current) {
        setHeld((current) =>
          current.status ? current : { load: "failed", reference },
        );
      }
    }
  }, [client]);

  useEffect(() => {
    void read();
  }, [read]);

  const standing = useMemo(
    () => (held.status ? standingOf(held.status) : undefined),
    [held.status],
  );
  const offers = Boolean(store && standing && offersPurchase(standing));

  // The plans as the App Store prices them for this person's storefront.
  useEffect(() => {
    if (!store || !offers) return;
    let stale = false;
    setPrices("loading");
    store
      .products(PREMIUM_IAP_PRODUCT_IDS)
      .then((found) => {
        if (stale) return;
        setProducts(found);
        setPrices(found.length > 0 ? "ready" : "failed");
      })
      .catch((error: unknown) => {
        report(error, { event: "player.premium.products_failed" });
        if (!stale) setPrices("failed");
      });
    return () => {
      stale = true;
    };
  }, [store, offers, held.status]);

  const verify = useCallback(
    async (signedTransaction: string): Promise<ServerVerdict> => {
      if (!client) throw new Error("not signed in");
      return client.player.premium.verify.mutate({ signedTransaction });
    },
    [client],
  );

  const settle = useCallback(
    async (result: PurchasePhase) => {
      log.info("player.premium.flow", { result: result.phase });
      if (result.phase === "done") {
        haptics.confirmed(2);
        // Everything that reads the plan (film, streams, picks) sees it now.
        await Promise.allSettled([read(), runtime.refresh()]);
      } else if (result.phase !== "cancelled") {
        haptics.refused();
      }
      if (alive.current) setPhase(result);
    },
    [haptics, read, runtime],
  );

  const buy = useCallback(
    (productId: string) => {
      if (!store || !standing || !held.status) return;
      const status = held.status;
      void flight
        .current(() =>
          runPurchase({
            store,
            standing,
            productId,
            appAccountToken: status.appAccountToken,
            verify,
            onPhase: (next) => alive.current && setPhase(next),
          }),
        )
        .then(settle);
    },
    [held.status, settle, standing, store, verify],
  );

  const restore = useCallback(() => {
    if (!store) return;
    void flight
      .current(() =>
        runRestore({
          store,
          verify,
          onPhase: (next) => alive.current && setPhase(next),
        }),
      )
      .then(settle);
  }, [settle, store, verify]);

  const manage = useCallback(() => {
    if (!store) return;
    void store
      .manage()
      .then(() => read())
      .catch((error: unknown) => {
        report(error, { event: "player.premium.manage_failed" });
      });
  }, [read, store]);

  // An approval that arrives later (Ask to Buy), or a purchase StoreKit kept
  // because the server could not confirm it, is checked the same way.
  useEffect(() => {
    if (!store || !client) return;
    return store.subscribe((purchase) => {
      void flight
        .current(() => confirmWithServer({ purchase, verify, how: "bought" }))
        .then((result) => {
          if (result.phase === "done") void settle(result);
        });
    });
  }, [client, settle, store, verify]);

  const busy = phase.phase === "purchasing" || phase.phase === "confirming";
  return {
    load: held.load,
    reference: held.reference,
    offline: runtime.isOffline === true,
    status: held.status,
    standing,
    hasStore: Boolean(store),
    offers,
    prices,
    price: (productId) =>
      products.find((product) => product.productId === productId)?.displayPrice,
    phase,
    busy,
    buy,
    restore,
    manage,
    dismiss: () => setPhase({ phase: "idle" }),
    refresh: () => {
      setHeld((current) => (current.status ? current : { load: "loading" }));
      void read();
    },
  };
}
