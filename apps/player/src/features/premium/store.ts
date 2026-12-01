/**
 * The store Duna Premium is bought from, on this platform.
 *
 * This file is what Android and the web load: there is no store, so nothing
 * is offered and the Premium screen says where Premium can be bought.
 * `store.ios.ts` is what iOS loads (StoreKit 2). Keeping the StoreKit
 * library out of this file keeps it out of the Android and web bundles.
 */
import type { PremiumStore } from "./purchase-flow";

export const premiumStore: PremiumStore | null = null;
