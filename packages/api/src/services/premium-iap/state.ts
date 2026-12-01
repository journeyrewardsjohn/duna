/**
 * What an App Store subscription is worth, worked out from data Apple signed.
 * Pure: no database, no network, no clock but the one passed in.
 *
 * The facts come from three places, all verified before they reach here: a
 * signed transaction, a signed renewal record, and (from the App Store
 * Server API or a notification) Apple's own status number.
 */
import { premiumIapProduct } from "@duna/core";

export type AppleEnvironment = "sandbox" | "production";

export type AppleSubscriptionState =
  | "active"
  | "grace_period"
  | "billing_retry"
  | "expired"
  | "refunded"
  | "revoked";

export class AppleFactsError extends Error {
  constructor(
    readonly reason:
      | "transaction_shape"
      | "renewal_shape"
      | "not_a_subscription"
      | "environment"
      | "notification_shape",
  ) {
    super(`Apple data could not be read (${reason}).`);
    this.name = "AppleFactsError";
  }
}

export interface AppleTransaction {
  readonly originalTransactionId: string;
  readonly transactionId: string;
  readonly productId: string;
  readonly bundleId: string;
  readonly environment: AppleEnvironment;
  readonly purchasedAt?: Date;
  readonly expiresAt?: Date;
  readonly revokedAt?: Date;
  /** The account the app named at purchase (a Duna person id), lower case. */
  readonly appAccountToken?: string;
  readonly familyShared: boolean;
  readonly signedAt: Date;
}

export interface AppleRenewal {
  readonly originalTransactionId: string;
  readonly autoRenew: boolean;
  readonly autoRenewProductId?: string;
  readonly gracePeriodExpiresAt?: Date;
  readonly inBillingRetry: boolean;
  readonly priceIncrease?: "pending" | "accepted";
  readonly signedAt: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function text(value: unknown, maximum: number): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maximum
    ? value
    : undefined;
}

function date(value: unknown): Date | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? new Date(value)
    : undefined;
}

export function appleEnvironment(value: unknown): AppleEnvironment {
  if (value === "Production") return "production";
  if (value === "Sandbox") return "sandbox";
  // "Xcode" and "LocalTesting" are a developer's machine, never a purchase.
  throw new AppleFactsError("environment");
}

export function parseAppleTransaction(
  payload: Record<string, unknown>,
): AppleTransaction {
  const originalTransactionId = text(payload.originalTransactionId, 64);
  const transactionId = text(payload.transactionId, 64);
  const productId = text(payload.productId, 128);
  const bundleId = text(payload.bundleId, 255);
  const signedAt = date(payload.signedDate);
  if (
    !originalTransactionId ||
    !transactionId ||
    !productId ||
    !bundleId ||
    !signedAt
  ) {
    throw new AppleFactsError("transaction_shape");
  }
  if (payload.type !== "Auto-Renewable Subscription") {
    throw new AppleFactsError("not_a_subscription");
  }
  const token = text(payload.appAccountToken, 36)?.toLowerCase();
  return {
    originalTransactionId,
    transactionId,
    productId,
    bundleId,
    environment: appleEnvironment(payload.environment),
    purchasedAt: date(payload.originalPurchaseDate),
    expiresAt: date(payload.expiresDate),
    revokedAt: date(payload.revocationDate),
    ...(token && UUID.test(token) ? { appAccountToken: token } : {}),
    familyShared: payload.inAppOwnershipType === "FAMILY_SHARED",
    signedAt,
  };
}

export function parseAppleRenewal(
  payload: Record<string, unknown>,
): AppleRenewal {
  const originalTransactionId = text(payload.originalTransactionId, 64);
  const signedAt = date(payload.signedDate);
  if (!originalTransactionId || !signedAt) {
    throw new AppleFactsError("renewal_shape");
  }
  return {
    originalTransactionId,
    autoRenew: payload.autoRenewStatus === 1,
    autoRenewProductId: text(payload.autoRenewProductId, 128),
    gracePeriodExpiresAt: date(payload.gracePeriodExpiresDate),
    inBillingRetry: payload.isInBillingRetryPeriod === true,
    ...(payload.priceIncreaseStatus === 0
      ? { priceIncrease: "pending" as const }
      : payload.priceIncreaseStatus === 1
        ? { priceIncrease: "accepted" as const }
        : {}),
    signedAt,
  };
}

/**
 * The notification types that say something about a subscription's state.
 * Every other type (TEST, CONSUMPTION_REQUEST, ONE_TIME_CHARGE, …) is
 * acknowledged and changes nothing.
 */
export const APPLE_STATE_NOTIFICATIONS = [
  "SUBSCRIBED",
  "DID_RENEW",
  "DID_CHANGE_RENEWAL_PREF",
  "DID_CHANGE_RENEWAL_STATUS",
  "DID_FAIL_TO_RENEW",
  "EXPIRED",
  "GRACE_PERIOD_EXPIRED",
  "OFFER_REDEEMED",
  "PRICE_INCREASE",
  "REFUND",
  "REFUND_DECLINED",
  "REFUND_REVERSED",
  "RENEWAL_EXTENDED",
  "REVOKE",
] as const;
export type AppleStateNotification = (typeof APPLE_STATE_NOTIFICATIONS)[number];

export function isAppleStateNotification(
  type: string,
): type is AppleStateNotification {
  return (APPLE_STATE_NOTIFICATIONS as readonly string[]).includes(type);
}

export interface AppleDerivedState {
  readonly status: AppleSubscriptionState;
  readonly productId: string;
  readonly latestTransactionId: string;
  readonly purchasedAt: Date | null;
  readonly expiresAt: Date | null;
  readonly gracePeriodExpiresAt: Date | null;
  readonly autoRenew: boolean;
  readonly autoRenewProductId: string | null;
  readonly priceIncreaseStatus: "pending" | "accepted" | null;
  readonly revokedAt: Date | null;
}

function byDates(
  transaction: AppleTransaction,
  renewal: AppleRenewal | undefined,
  now: Date,
): AppleSubscriptionState {
  if (transaction.expiresAt && transaction.expiresAt > now) return "active";
  if (renewal?.gracePeriodExpiresAt && renewal.gracePeriodExpiresAt > now) {
    return "grace_period";
  }
  return renewal?.inBillingRetry ? "billing_retry" : "expired";
}

/**
 * Apple's status number (1 active, 2 expired, 3 billing retry, 4 grace
 * period, 5 revoked), when Apple sent one.
 */
function byAppleStatus(status: number): AppleSubscriptionState | undefined {
  switch (status) {
    case 1:
      return "active";
    case 2:
      return "expired";
    case 3:
      return "billing_retry";
    case 4:
      return "grace_period";
    case 5:
      return "revoked";
    default:
      return undefined;
  }
}

export function deriveAppleState(input: {
  readonly transaction: AppleTransaction;
  readonly renewal?: AppleRenewal;
  readonly appleStatus?: number;
  readonly notification?: {
    readonly type: AppleStateNotification;
    readonly subtype?: string;
  };
  readonly now: Date;
}): AppleDerivedState {
  const { transaction, renewal, notification, now } = input;
  const type = notification?.type;
  let status: AppleSubscriptionState;
  let revokedAt: Date | null = null;

  const withdrawn =
    transaction.revokedAt !== undefined ||
    type === "REFUND" ||
    type === "REVOKE" ||
    input.appleStatus === 5;
  if (withdrawn) {
    // A refund ends the buyer's access; REVOKE ends a family member's.
    status =
      type === "REVOKE" || (type !== "REFUND" && transaction.familyShared)
        ? "revoked"
        : "refunded";
    revokedAt = transaction.revokedAt ?? transaction.signedAt;
  } else if (type === "EXPIRED") {
    status = "expired";
  } else if (type === "DID_FAIL_TO_RENEW") {
    status =
      notification?.subtype === "GRACE_PERIOD"
        ? "grace_period"
        : "billing_retry";
  } else {
    status =
      (input.appleStatus === undefined
        ? undefined
        : byAppleStatus(input.appleStatus)) ??
      byDates(transaction, renewal, now);
  }

  // The dates are the last word: "active" past its end, or a grace period
  // past its own end, is whatever the dates still support.
  if (
    status === "active" &&
    !(transaction.expiresAt && transaction.expiresAt > now)
  ) {
    status = byDates(transaction, renewal, now);
  }
  if (
    status === "grace_period" &&
    !(renewal?.gracePeriodExpiresAt && renewal.gracePeriodExpiresAt > now)
  ) {
    status = renewal?.inBillingRetry ? "billing_retry" : "expired";
  }

  return {
    status,
    productId: transaction.productId,
    latestTransactionId: transaction.transactionId,
    purchasedAt: transaction.purchasedAt ?? null,
    expiresAt: transaction.expiresAt ?? null,
    gracePeriodExpiresAt: renewal?.gracePeriodExpiresAt ?? null,
    autoRenew: renewal?.autoRenew ?? false,
    autoRenewProductId: renewal?.autoRenewProductId ?? null,
    priceIncreaseStatus: renewal?.priceIncrease ?? null,
    revokedAt,
  };
}

/**
 * Whether a stored subscription gives Premium on this server right now.
 *
 * `environment` must be one this server grants (./config.ts): a production
 * server grants the sandbox only while that is allowed, and a test server
 * never grants a real purchase.
 */
export function appleSubscriptionGrants(
  subscription: {
    readonly personId: string | null;
    readonly productId: string;
    readonly environment: string;
    readonly status: string;
    readonly expiresAt: Date | null;
    readonly gracePeriodExpiresAt: Date | null;
    readonly revokedAt: Date | null;
  },
  context: {
    readonly now: Date;
    readonly grants: readonly AppleEnvironment[];
  },
): boolean {
  if (!subscription.personId) return false;
  if (
    !(context.grants as readonly string[]).includes(subscription.environment)
  ) {
    return false;
  }
  if (subscription.revokedAt) return false;
  if (!premiumIapProduct(subscription.productId)) return false;
  if (subscription.status === "active") {
    return Boolean(
      subscription.expiresAt && subscription.expiresAt > context.now,
    );
  }
  if (subscription.status === "grace_period") {
    return Boolean(
      subscription.gracePeriodExpiresAt &&
      subscription.gracePeriodExpiresAt > context.now,
    );
  }
  return false;
}
