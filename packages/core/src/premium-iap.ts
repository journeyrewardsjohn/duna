/**
 * Duna Premium as an Apple in-app purchase: the one place the product
 * identifiers, the subscription group, the durations and the levels are
 * written down. The server, the Player app and
 * docs/product/premium-in-app-purchase.md all read this file; the owner
 * creates exactly these values in App Store Connect.
 *
 * Prices are not here. In the app the price is the string StoreKit returns
 * for the person's storefront; the owner picks the price in App Store
 * Connect ("the same as the web": `MEMBERSHIP_PLANS` holds the web prices).
 */
import {
  MEMBERSHIP_PLANS,
  membershipPriceMinor,
  type MembershipBillingInterval,
  type PaidMembershipPlanId,
} from "./membership-plans";

/** The Player app's bundle identifier; every product id starts with it. */
export const PREMIUM_IAP_BUNDLE_ID = "com.duna.player";

/**
 * The subscription group's reference name in App Store Connect. One group:
 * a person holds at most one of its products at a time, and moving between
 * them is an upgrade, a downgrade or a crossgrade that Apple prorates.
 */
export const PREMIUM_IAP_SUBSCRIPTION_GROUP = "Duna Premium";

export interface PremiumIapProduct {
  readonly productId: string;
  readonly plan: PaidMembershipPlanId;
  readonly interval: MembershipBillingInterval;
  /**
   * The level in the subscription group. 1 is the highest: Premium+ is
   * level 1 and Premium is level 2, so Premium to Premium+ is an upgrade
   * (immediate) and Premium+ to Premium is a downgrade (at the next renewal).
   * Monthly and yearly of one plan share a level (a crossgrade).
   */
  readonly level: 1 | 2;
  /** The duration to choose in App Store Connect. */
  readonly duration: "1 month" | "1 year";
  /** The reference name to type in App Store Connect. */
  readonly referenceName: string;
}

export const PREMIUM_IAP_PRODUCTS = [
  {
    productId: "com.duna.player.premium.monthly",
    plan: "premium",
    interval: "month",
    level: 2,
    duration: "1 month",
    referenceName: "Duna Premium Monthly",
  },
  {
    productId: "com.duna.player.premium.yearly",
    plan: "premium",
    interval: "year",
    level: 2,
    duration: "1 year",
    referenceName: "Duna Premium Yearly",
  },
  {
    productId: "com.duna.player.premiumplus.monthly",
    plan: "premium-plus",
    interval: "month",
    level: 1,
    duration: "1 month",
    referenceName: "Duna Premium+ Monthly",
  },
  {
    productId: "com.duna.player.premiumplus.yearly",
    plan: "premium-plus",
    interval: "year",
    level: 1,
    duration: "1 year",
    referenceName: "Duna Premium+ Yearly",
  },
] as const satisfies readonly PremiumIapProduct[];

export type PremiumIapProductId =
  (typeof PREMIUM_IAP_PRODUCTS)[number]["productId"];

export const PREMIUM_IAP_PRODUCT_IDS: readonly PremiumIapProductId[] =
  PREMIUM_IAP_PRODUCTS.map((product) => product.productId);

export function premiumIapProduct(
  productId: string | null | undefined,
): PremiumIapProduct | undefined {
  return PREMIUM_IAP_PRODUCTS.find(
    (product) => product.productId === productId,
  );
}

export function premiumIapProductFor(
  plan: PaidMembershipPlanId,
  interval: MembershipBillingInterval,
): PremiumIapProduct {
  return PREMIUM_IAP_PRODUCTS.find(
    (product) => product.plan === plan && product.interval === interval,
  )!;
}

/** Whether moving from one product to another is an upgrade in the group. */
export function premiumIapChange(
  from: PremiumIapProduct,
  to: PremiumIapProduct,
): "upgrade" | "downgrade" | "crossgrade" | "same" {
  if (from.productId === to.productId) return "same";
  if (to.level < from.level) return "upgrade";
  if (to.level > from.level) return "downgrade";
  return "crossgrade";
}

/**
 * The web price of each product, in US cents, for the owner's document:
 * the price to pick in App Store Connect so the app and the web match.
 */
export function premiumIapWebPrices(): readonly {
  readonly product: PremiumIapProduct;
  readonly planName: string;
  readonly priceMinor: number;
  readonly currency: "USD";
}[] {
  return PREMIUM_IAP_PRODUCTS.map((product) => ({
    product,
    planName: MEMBERSHIP_PLANS[product.plan].name,
    priceMinor: membershipPriceMinor(product.plan, product.interval),
    currency: "USD" as const,
  }));
}
