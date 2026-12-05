/**
 * What the Player's Premium screen needs from the server: whether Premium
 * can be bought in the app, what the person has and who bills it, and what
 * each plan includes.
 *
 * "Includes" lists only what the server enforces today, with the plan's own
 * hours and the picks grant read from the rule that enforces them. No line
 * is a promise the code does not keep. Picks credits are free-play only and
 * are said to have no cash value.
 */
import {
  MEMBERSHIP_PLANS,
  PAID_MEMBERSHIP_PLAN_IDS,
  PREMIUM_IAP_PRODUCTS,
  premiumIapProduct,
  type PaidMembershipPlanId,
} from "@duna/core";
import type { PremiumStatus } from "../../contracts/premium-iap";
import { getDunaPlusEntitlement } from "../../membership";
import { predictionCreditRules } from "../../prediction-market";
import { appleIapConfigured } from "./config";
import { webPremiumThatCanBill } from "./double-billing";
import { loadAppleEntitlementSafely } from "./index";

function hours(seconds: number): string {
  const value = seconds / 3_600;
  return `${value} ${value === 1 ? "hour" : "hours"}`;
}

export function premiumIncludes(plan: PaidMembershipPlanId): readonly string[] {
  const definition = MEMBERSHIP_PLANS[plan];
  return [
    `${hours(definition.monthlyUploadSeconds)} of uploaded video each month (${hours(MEMBERSHIP_PLANS.free.monthlyUploadSeconds)} without Premium)`,
    `${hours(definition.monthlyLiveSeconds)} of live broadcasting each month`,
    "Add your own stream to any match of an event, and share video of matches you are not playing in",
    "Comment on matches and keep a private match journal",
    `${predictionCreditRules.premiumMonthlyGrantCredits.toLocaleString("en-US")} free-play credits for picks each month (${predictionCreditRules.memberMonthlyGrantCredits} without Premium). Free-play credits have no cash value`,
    "More than one open-court alert at a time",
    "No Duna service fee on eligible bookings",
  ];
}

export const PREMIUM_PURCHASE_UNAVAILABLE = {
  not_configured:
    "Buying Premium in the app is not available yet. Nothing can be charged here.",
  adult_required: "Premium can be bought from an adult account.",
  web_billing:
    "Your Premium on duna.coach is still set up to bill you (it may be paused or retrying a payment). Buying here as well would charge you twice: update or cancel it on duna.coach first.",
} as const;

export function premiumPlans(): PremiumStatus["plans"] {
  return PAID_MEMBERSHIP_PLAN_IDS.map((plan) => ({
    plan,
    name: MEMBERSHIP_PLANS[plan].name,
    includes: [...premiumIncludes(plan)],
  }));
}

export async function loadPremiumStatus(input: {
  readonly personId: string;
  readonly adult: boolean;
  readonly now: Date;
  readonly environment?: NodeJS.ProcessEnv;
}): Promise<PremiumStatus> {
  const [entitlement, apple, webBilling] = await Promise.all([
    getDunaPlusEntitlement(input.personId, input.now),
    process.env.DATABASE_URL
      ? loadAppleEntitlementSafely(input.personId, input.now)
      : Promise.resolve(undefined),
    // A web subscription that can still bill, even while it gives no
    // Premium (paused, or a failed payment being retried): an App Store
    // purchase now would bill twice when it recovers (F9).
    process.env.DATABASE_URL
      ? webPremiumThatCanBill(input.personId)
      : Promise.resolve([]),
  ]);
  const reason = !appleIapConfigured(input.environment)
    ? ("not_configured" as const)
    : !input.adult
      ? ("adult_required" as const)
      : webBilling.length > 0
        ? ("web_billing" as const)
        : undefined;
  const changesTo =
    apple?.autoRenew &&
    apple.autoRenewProductId &&
    apple.autoRenewProductId !== apple.productId
      ? premiumIapProduct(apple.autoRenewProductId)
      : undefined;
  return {
    purchase: reason
      ? {
          available: false,
          reason,
          message: PREMIUM_PURCHASE_UNAVAILABLE[reason],
        }
      : { available: true },
    entitlement: {
      active: entitlement.active,
      plan: entitlement.plan,
      label: entitlement.label,
      source: !entitlement.active
        ? "none"
        : entitlement.kind === "complimentary"
          ? "complimentary"
          : (entitlement.source ?? "web"),
      ...(entitlement.endsAt ? { endsAt: entitlement.endsAt } : {}),
    },
    appStore: apple
      ? {
          productId: apple.productId,
          plan: apple.plan,
          interval: apple.interval,
          inGracePeriod: apple.status === "grace_period",
          endsAt: apple.endsAt?.toISOString() ?? null,
          renews: apple.autoRenew,
          changesTo: changesTo
            ? { plan: changesTo.plan, interval: changesTo.interval }
            : null,
          priceIncreasePending: apple.priceIncreasePending,
          testPurchase: apple.testPurchase,
        }
      : null,
    appAccountToken: input.personId,
    products: PREMIUM_IAP_PRODUCTS.map((product) => ({
      productId: product.productId,
      plan: product.plan,
      interval: product.interval,
      level: product.level,
    })),
    plans: premiumPlans(),
  };
}
