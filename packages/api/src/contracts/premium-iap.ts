/**
 * Contract: Duna Premium through Apple's in-app purchase (owner:
 * PREMIUM-IAP), mounted at `player.premium`.
 *
 * No price is in this contract. The app shows the price string StoreKit
 * returns for the person's storefront.
 */
import { z } from "zod";

const plan = z.enum(["premium", "premium-plus"]);
const interval = z.enum(["month", "year"]);

export const premiumStatusSchema = z.object({
  /** Whether Premium can be bought in the iOS app right now, and why not. */
  purchase: z.object({
    available: z.boolean(),
    reason: z
      .enum(["not_configured", "adult_required", "web_billing"])
      .optional(),
    message: z.string().optional(),
  }),
  entitlement: z.object({
    active: z.boolean(),
    plan: z.enum(["free", "premium", "premium-plus"]),
    label: z.string(),
    /** Who bills it: the web, the App Store, or nobody (complimentary). */
    source: z.enum(["web", "app_store", "complimentary", "none"]),
    endsAt: z.iso.datetime().optional(),
  }),
  /** The person's App Store subscription, when it is what gives Premium. */
  appStore: z
    .object({
      productId: z.string(),
      plan,
      interval,
      inGracePeriod: z.boolean(),
      endsAt: z.iso.datetime().nullable(),
      renews: z.boolean(),
      /** The product it changes to at the next renewal, when not the same. */
      changesTo: z.object({ plan, interval }).nullable(),
      priceIncreasePending: z.boolean(),
      /** Bought in Apple's test environment: shown as "Test purchase". */
      testPurchase: z.boolean(),
    })
    .nullable(),
  /** What StoreKit is told this purchase is for (the account, as a UUID). */
  appAccountToken: z.uuid(),
  products: z.array(
    z.object({
      productId: z.string(),
      plan,
      interval,
      level: z.number().int(),
    }),
  ),
  /** What each plan includes: only what the server enforces. */
  plans: z.array(
    z.object({
      plan,
      name: z.string(),
      includes: z.array(z.string()),
    }),
  ),
});
export type PremiumStatus = z.infer<typeof premiumStatusSchema>;

export const premiumVerifyInputSchema = z.object({
  /** The transaction as Apple signed it (StoreKit 2's JWS representation). */
  signedTransaction: z.string().min(20).max(20_000),
});

export const premiumVerifyResultSchema = z.object({
  outcome: z.enum([
    "active",
    "inactive",
    "confirming",
    "other_account",
    "invalid",
    "unavailable",
    "wrong_environment",
  ]),
  message: z.string(),
  plan: plan.optional(),
  interval: interval.optional(),
  productId: z.string().optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
  inGracePeriod: z.boolean().optional(),
  testPurchase: z.boolean().optional(),
  reason: z
    .enum(["expired", "billing_retry", "refunded", "revoked"])
    .optional(),
});
export type PremiumVerifyResult = z.infer<typeof premiumVerifyResultSchema>;
