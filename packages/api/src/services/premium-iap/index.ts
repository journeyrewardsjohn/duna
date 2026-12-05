/**
 * Duna Premium bought through Apple's in-app purchase (owner: PREMIUM-IAP).
 * docs/product/premium-in-app-purchase.md.
 *
 * - `verifyApplePurchase`: the app presents a transaction Apple signed. The
 *   server checks the signature and the certificate chain, reads the
 *   subscription back from Apple's App Store Server API, and only then
 *   records it against the signed-in account.
 * - `handleAppleNotification`: App Store Server Notifications v2. Signature
 *   checked, handled once however often Apple delivers it, older news never
 *   overwrites newer.
 * - `loadAppleEntitlement`: the Apple half of `getDunaPlusEntitlement`.
 *
 * One subscription (Apple's original transaction id) belongs to one Duna
 * account for good. A subscription from Apple's test environment (App
 * Review, TestFlight) gives Premium only while Apple says it is active and
 * only while `APPLE_IAP_ALLOW_SANDBOX` is on; it is a "Test purchase" and is
 * never revenue.
 *
 * Logs carry an event name and a reason code only: no transaction id, no
 * product, no person, no price.
 */
import type { X509Certificate } from "node:crypto";
import {
  premiumIapProduct,
  type MembershipBillingInterval,
  type PaidMembershipPlanId,
} from "@duna/core";
import {
  appleNotifications,
  appleSubscriptions,
  getDatabase,
  getTransactionalDatabase,
  people,
} from "@duna/db";
import { log, report } from "@duna/observability";
import { and, asc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { appStoreReader, type AppStoreReader } from "./app-store-api";
import { appleGrantingEnvironments, appleIapConfiguration } from "./config";
import {
  queuePremiumDoubleBillingCheck,
  sweepPremiumDoubleBilling,
} from "./double-billing";
import { AppleJwsError, verifyAppleJws } from "./jws";
import {
  AppleFactsError,
  appleEnvironment,
  appleSubscriptionGrants,
  deriveAppleState,
  isAppleStateNotification,
  parseAppleRenewal,
  parseAppleTransaction,
  type AppleDerivedState,
  type AppleEnvironment,
  type AppleRenewal,
  type AppleStateNotification,
  type AppleSubscriptionState,
  type AppleTransaction,
} from "./state";

export { appStoreReader, type AppStoreReader } from "./app-store-api";
export {
  appleGrantingEnvironments,
  appleIapConfiguration,
  appleSandboxAllowed,
  appleIapConfigured,
} from "./config";
export { AppleJwsError } from "./jws";
export { AppleFactsError } from "./state";

type AppleSubscriptionRow = typeof appleSubscriptions.$inferSelect;

/** What the tests replace: Apple's roots, the API reader, the environment. */
export interface AppleIapSeams {
  readonly roots?: readonly X509Certificate[];
  readonly reader?: AppStoreReader;
  readonly environment?: NodeJS.ProcessEnv;
}

export const APPLE_PURCHASE_MESSAGES = {
  unavailable:
    "In-app purchase is not available yet. Nothing was recorded here; if Apple charged you, the purchase is kept by the App Store and will be picked up when in-app purchase opens.",
  invalid:
    "This purchase could not be verified with Apple, so Premium was not turned on. Try Restore purchases.",
  other_account:
    "This App Store subscription already belongs to another Duna account. Sign in to that account and choose Restore purchases. It cannot be moved to this one.",
  confirming:
    "Apple has not confirmed this purchase yet. You do not need to buy again: Premium turns on by itself as soon as Apple confirms it.",
  sandbox_on_production:
    "This purchase was made in Apple's test environment, and test purchases are turned off here, so it does not turn on Premium. Nothing was charged.",
  production_on_test:
    "This is a real App Store purchase, and this is a test server. It is kept by the App Store and turns on Premium in the released app.",
} as const;

export type ApplePurchaseResult =
  | {
      readonly outcome: "active";
      readonly plan: PaidMembershipPlanId;
      readonly interval: MembershipBillingInterval;
      readonly productId: string;
      readonly expiresAt: string | null;
      readonly inGracePeriod: boolean;
      /** Bought in Apple's test environment: no money changed hands. */
      readonly testPurchase: boolean;
      readonly message: string;
    }
  | {
      readonly outcome: "inactive";
      readonly reason: Exclude<
        AppleSubscriptionState,
        "active" | "grace_period"
      >;
      readonly message: string;
    }
  | {
      readonly outcome:
        | "confirming"
        | "other_account"
        | "invalid"
        | "unavailable"
        | "wrong_environment";
      readonly message: string;
    };

const INACTIVE_MESSAGES: Readonly<
  Record<Exclude<AppleSubscriptionState, "active" | "grace_period">, string>
> = {
  expired:
    "This App Store subscription has ended, so there is nothing to restore. You can subscribe again.",
  billing_retry:
    "Apple could not take the last payment for this subscription, so Premium is off. Update your payment method in your Apple Account and it comes back by itself.",
  refunded:
    "Apple refunded this subscription, so Premium is off. You can subscribe again.",
  revoked:
    "Access to this subscription through Family Sharing was withdrawn, so Premium is off.",
};

type Binding =
  | { readonly kind: "person"; readonly personId: string }
  /** A notification: attach to the account the app named at purchase, if any. */
  | { readonly kind: "from_token" };

function tokenOf(
  row: AppleSubscriptionRow | undefined,
  transaction: AppleTransaction,
): string | undefined {
  return row?.appAccountToken ?? transaction.appAccountToken ?? undefined;
}

interface StoredResult {
  readonly result: "applied" | "stale" | "other_account" | "duplicate";
  readonly row?: AppleSubscriptionRow;
}

/**
 * Writes one verified state. In one database transaction, with the row
 * locked: who it belongs to is decided once, and a state Apple signed
 * earlier than the stored one changes nothing.
 */
async function storeAppleState(input: {
  readonly transaction: AppleTransaction;
  readonly state: AppleDerivedState;
  readonly signedAt: Date;
  readonly binding: Binding;
  /**
   * The notification that carried this state. It is written to the ledger
   * in the same database transaction as the state, so it is handled exactly
   * once: a second delivery finds it there and changes nothing.
   */
  readonly notification?: {
    readonly id: string;
    readonly type: string;
    readonly subtype?: string;
    readonly signedAt: Date;
  };
  readonly now: Date;
  /** Decides which App Store environment is real money here. */
  readonly environment?: NodeJS.ProcessEnv;
}): Promise<StoredResult> {
  const { transaction, state, binding } = input;
  return getTransactionalDatabase().transaction(async (database) => {
    // Paid through the App Store now: a web subscription that can still
    // bill is cancelled by a job written in this same transaction (F9).
    const checkWeb = async (row: AppleSubscriptionRow | undefined) => {
      if (row?.personId && row.status === "active") {
        await queuePremiumDoubleBillingCheck({
          personId: row.personId,
          now: input.now,
          environment: input.environment,
          database,
        });
      }
    };
    let ledgerId: string | undefined;
    if (input.notification) {
      ledgerId = (
        await database
          .insert(appleNotifications)
          .values({
            notificationId: input.notification.id,
            notificationType: input.notification.type,
            subtype: input.notification.subtype ?? null,
            environment: transaction.environment,
            originalTransactionId: transaction.originalTransactionId,
            outcome: "applied",
            signedAt: input.notification.signedAt,
            receivedAt: input.now,
          })
          .onConflictDoNothing({ target: appleNotifications.notificationId })
          .returning({ id: appleNotifications.id })
      )[0]?.id;
      if (!ledgerId) return { result: "duplicate" as const };
    }
    const read = async () =>
      (
        await database
          .select()
          .from(appleSubscriptions)
          .where(
            eq(
              appleSubscriptions.originalTransactionId,
              transaction.originalTransactionId,
            ),
          )
          .for("update")
      )[0];

    const personFromToken = async (token: string | undefined) => {
      if (!token) return null;
      const person = await database.query.people.findFirst({
        columns: { id: true },
        where: eq(people.id, token),
      });
      return person?.id ?? null;
    };

    const values = {
      latestTransactionId: state.latestTransactionId,
      productId: state.productId,
      status: state.status,
      purchasedAt: state.purchasedAt,
      expiresAt: state.expiresAt,
      gracePeriodExpiresAt: state.gracePeriodExpiresAt,
      autoRenew: state.autoRenew,
      autoRenewProductId: state.autoRenewProductId,
      priceIncreaseStatus: state.priceIncreaseStatus,
      revokedAt: state.revokedAt,
      stateSignedAt: input.signedAt,
      ...(input.notification
        ? {
            lastNotificationType: input.notification.type,
            lastNotificationSubtype: input.notification.subtype ?? null,
            lastNotificationId: input.notification.id,
            lastNotificationAt: input.notification.signedAt,
          }
        : {}),
      updatedAt: input.now,
    };

    let row = await read();
    if (!row) {
      const token = transaction.appAccountToken;
      if (binding.kind === "person" && token && token !== binding.personId) {
        // Bought while signed in to another Duna account.
        return { result: "other_account" as const };
      }
      const personId =
        binding.kind === "person"
          ? binding.personId
          : await personFromToken(token);
      const inserted = (
        await database
          .insert(appleSubscriptions)
          .values({
            ...values,
            personId,
            originalTransactionId: transaction.originalTransactionId,
            environment: transaction.environment,
            appAccountToken: token ?? null,
            createdAt: input.now,
          })
          .onConflictDoNothing({
            target: appleSubscriptions.originalTransactionId,
          })
          .returning()
      )[0];
      if (inserted) {
        await checkWeb(inserted);
        return { result: "applied" as const, row: inserted };
      }
      // Another request wrote it first; carry on against that row.
      row = await read();
      if (!row) throw new Error("apple subscription row vanished");
    }

    // An original transaction id is unique within one Apple environment.
    if (row.environment !== transaction.environment) {
      return { result: "other_account" as const };
    }

    let personId = row.personId;
    if (binding.kind === "person") {
      if (personId && personId !== binding.personId) {
        return { result: "other_account" as const };
      }
      if (!personId) {
        const token = tokenOf(row, transaction);
        if (token && token !== binding.personId) {
          return { result: "other_account" as const };
        }
        personId = binding.personId;
      }
    } else if (!personId) {
      personId = await personFromToken(tokenOf(row, transaction));
    }

    const stale = input.signedAt.getTime() < row.stateSignedAt.getTime();
    const updated = (
      await database
        .update(appleSubscriptions)
        .set(
          stale
            ? { personId, updatedAt: input.now }
            : {
                ...values,
                personId,
                appAccountToken:
                  row.appAccountToken ?? transaction.appAccountToken ?? null,
              },
        )
        .where(eq(appleSubscriptions.id, row.id))
        .returning()
    )[0];
    if (stale && ledgerId) {
      await database
        .update(appleNotifications)
        .set({ outcome: "stale" })
        .where(eq(appleNotifications.id, ledgerId));
    }
    if (!stale) await checkWeb(updated);
    return {
      result: stale ? ("stale" as const) : ("applied" as const),
      row: updated ?? row,
    };
  });
}

function purchaseResult(
  row: AppleSubscriptionRow,
  context: {
    readonly now: Date;
    readonly grants: readonly AppleEnvironment[];
  },
): ApplePurchaseResult {
  if (!(context.grants as readonly string[]).includes(row.environment)) {
    return {
      outcome: "wrong_environment",
      message:
        row.environment === "sandbox"
          ? APPLE_PURCHASE_MESSAGES.sandbox_on_production
          : APPLE_PURCHASE_MESSAGES.production_on_test,
    };
  }
  const product = premiumIapProduct(row.productId);
  if (product && appleSubscriptionGrants(row, context)) {
    const inGracePeriod = row.status === "grace_period";
    return {
      outcome: "active",
      plan: product.plan,
      interval: product.interval,
      productId: product.productId,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      inGracePeriod,
      testPurchase: row.environment === "sandbox",
      message: inGracePeriod
        ? "Premium is on. Apple could not take the last payment and is trying again: update your payment method in your Apple Account to keep it."
        : "Premium is on.",
    };
  }
  const reason =
    row.status === "active" || row.status === "grace_period"
      ? "expired"
      : (row.status as Exclude<
          AppleSubscriptionState,
          "active" | "grace_period"
        >);
  return { outcome: "inactive", reason, message: INACTIVE_MESSAGES[reason] };
}

/**
 * The app presents a signed transaction (a purchase just made, or one found
 * by "Restore purchases"). Never throws for a refusal: every outcome is a
 * value with the words to show.
 */
export async function verifyApplePurchase(input: {
  readonly personId: string;
  readonly signedTransaction: string;
  readonly now: Date;
  readonly seams?: AppleIapSeams;
}): Promise<ApplePurchaseResult> {
  const environment = input.seams?.environment ?? process.env;
  const configuration = appleIapConfiguration(environment);
  if (!configuration) {
    return {
      outcome: "unavailable",
      message: APPLE_PURCHASE_MESSAGES.unavailable,
    };
  }
  const invalid = (reason: string): ApplePurchaseResult => {
    log.warn("premium.iap.purchase_refused", { reason });
    return { outcome: "invalid", message: APPLE_PURCHASE_MESSAGES.invalid };
  };

  let presented: AppleTransaction;
  try {
    presented = parseAppleTransaction(
      verifyAppleJws(input.signedTransaction, {
        now: input.now,
        roots: input.seams?.roots,
      }),
    );
  } catch (error) {
    if (error instanceof AppleJwsError) return invalid(error.failure);
    if (error instanceof AppleFactsError) return invalid(error.reason);
    throw error;
  }
  if (presented.bundleId !== configuration.bundleId) return invalid("bundle");
  if (!premiumIapProduct(presented.productId)) return invalid("product");

  const grants = appleGrantingEnvironments(environment);
  const context = { now: input.now, grants };

  // Refuse another account's subscription before asking Apple anything.
  const existing = await getDatabase().query.appleSubscriptions.findFirst({
    where: eq(
      appleSubscriptions.originalTransactionId,
      presented.originalTransactionId,
    ),
  });
  const token = tokenOf(existing, presented);
  if (
    (existing?.personId && existing.personId !== input.personId) ||
    (!existing?.personId && token && token !== input.personId)
  ) {
    log.warn("premium.iap.purchase_refused", { reason: "other_account" });
    return {
      outcome: "other_account",
      message: APPLE_PURCHASE_MESSAGES.other_account,
    };
  }

  // What it is worth now comes from Apple, not from what the app holds.
  const reader =
    input.seams?.reader ??
    appStoreReader(configuration, { roots: input.seams?.roots });
  let current: Awaited<ReturnType<AppStoreReader>>;
  try {
    current = await reader({
      transactionId: presented.transactionId,
      originalTransactionId: presented.originalTransactionId,
      environment: presented.environment,
      now: input.now,
    });
  } catch (error) {
    if (error instanceof AppleJwsError) return invalid(error.failure);
    if (error instanceof AppleFactsError) return invalid(error.reason);
    // Apple could not be reached (already recorded by the provider call).
    return {
      outcome: "confirming",
      message: APPLE_PURCHASE_MESSAGES.confirming,
    };
  }
  if (!current) {
    // Apple does not know the transaction yet (it can lag the device briefly).
    return {
      outcome: "confirming",
      message: APPLE_PURCHASE_MESSAGES.confirming,
    };
  }
  if (!premiumIapProduct(current.transaction.productId))
    return invalid("product");

  const stored = await storeAppleState({
    transaction: {
      ...current.transaction,
      appAccountToken:
        current.transaction.appAccountToken ?? presented.appAccountToken,
    },
    state: deriveAppleState({
      transaction: current.transaction,
      renewal: current.renewal,
      appleStatus: current.appleStatus,
      now: input.now,
    }),
    signedAt: current.transaction.signedAt,
    binding: { kind: "person", personId: input.personId },
    now: input.now,
    environment,
  });
  if (stored.result === "other_account" || !stored.row) {
    log.warn("premium.iap.purchase_refused", { reason: "other_account" });
    return {
      outcome: "other_account",
      message: APPLE_PURCHASE_MESSAGES.other_account,
    };
  }
  const result = purchaseResult(stored.row, context);
  log.info("premium.iap.purchase_verified", { outcome: result.outcome });
  return result;
}

export class AppleNotificationError extends Error {
  constructor(
    readonly reason: "not_configured" | "signature" | "shape" | "wrong_app",
  ) {
    super(`App Store notification was not accepted (${reason}).`);
    this.name = "AppleNotificationError";
  }
}

export type AppleNotificationResult =
  "applied" | "duplicate" | "stale" | "ignored";

/**
 * One App Store Server Notification (version 2). Throws
 * `AppleNotificationError` when it must not be acknowledged (Apple then
 * retries, or it was never Apple's); otherwise says what happened.
 */
export async function handleAppleNotification(input: {
  readonly signedPayload: unknown;
  readonly now: Date;
  readonly seams?: AppleIapSeams;
}): Promise<AppleNotificationResult> {
  const environment = input.seams?.environment ?? process.env;
  const configuration = appleIapConfiguration(environment);
  if (!configuration) throw new AppleNotificationError("not_configured");
  if (typeof input.signedPayload !== "string") {
    throw new AppleNotificationError("shape");
  }
  const verify = { now: input.now, roots: input.seams?.roots };

  let payload: Record<string, unknown>;
  try {
    payload = verifyAppleJws(input.signedPayload, verify);
  } catch (error) {
    if (error instanceof AppleJwsError) {
      log.warn("premium.iap.notification_refused", { reason: error.failure });
      throw new AppleNotificationError("signature");
    }
    throw error;
  }

  const notificationId = payload.notificationUUID;
  const type = payload.notificationType;
  const subtype =
    typeof payload.subtype === "string"
      ? payload.subtype.slice(0, 48)
      : undefined;
  const signedAt = new Date(payload.signedDate as number);
  if (
    typeof notificationId !== "string" ||
    notificationId.length === 0 ||
    notificationId.length > 64 ||
    typeof type !== "string" ||
    type.length === 0 ||
    type.length > 48
  ) {
    throw new AppleNotificationError("shape");
  }

  const data =
    payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : undefined;
  let notificationEnvironment: AppleEnvironment | undefined;
  let transaction: AppleTransaction | undefined;
  let renewal: AppleRenewal | undefined;
  if (data) {
    if (data.bundleId !== configuration.bundleId) {
      throw new AppleNotificationError("wrong_app");
    }
    try {
      notificationEnvironment = appleEnvironment(data.environment);
      if (
        notificationEnvironment === "production" &&
        configuration.appAppleId !== undefined &&
        data.appAppleId !== configuration.appAppleId
      ) {
        throw new AppleNotificationError("wrong_app");
      }
      if (typeof data.signedTransactionInfo === "string") {
        transaction = parseAppleTransaction(
          verifyAppleJws(data.signedTransactionInfo, verify),
        );
      }
      if (typeof data.signedRenewalInfo === "string") {
        renewal = parseAppleRenewal(
          verifyAppleJws(data.signedRenewalInfo, verify),
        );
      }
    } catch (error) {
      if (error instanceof AppleJwsError) {
        log.warn("premium.iap.notification_refused", { reason: error.failure });
        throw new AppleNotificationError("signature");
      }
      if (error instanceof AppleFactsError) {
        // Not a subscription of ours, or a developer's local environment.
        transaction = undefined;
      } else {
        throw error;
      }
    }
    if (
      transaction &&
      (transaction.bundleId !== configuration.bundleId ||
        transaction.environment !== notificationEnvironment)
    ) {
      throw new AppleNotificationError("wrong_app");
    }
  }

  const actionable =
    transaction !== undefined &&
    notificationEnvironment !== undefined &&
    isAppleStateNotification(type) &&
    premiumIapProduct(transaction.productId) !== undefined;

  if (!actionable || !transaction) {
    // Nothing to change (a test notice, another product). Still handled once.
    const recorded = await getDatabase()
      .insert(appleNotifications)
      .values({
        notificationId,
        notificationType: type,
        subtype: subtype ?? null,
        environment: notificationEnvironment ?? "sandbox",
        originalTransactionId: transaction?.originalTransactionId ?? null,
        outcome: "ignored",
        signedAt,
        receivedAt: input.now,
      })
      .onConflictDoNothing({ target: appleNotifications.notificationId })
      .returning({ id: appleNotifications.id });
    const ignored = recorded.length > 0 ? "ignored" : "duplicate";
    log.info("premium.iap.notification", { type, result: ignored });
    return ignored;
  }

  const stored = await storeAppleState({
    transaction,
    state: deriveAppleState({
      transaction,
      renewal,
      appleStatus: typeof data?.status === "number" ? data.status : undefined,
      notification: { type: type as AppleStateNotification, subtype },
      now: input.now,
    }),
    signedAt,
    binding: { kind: "from_token" },
    notification: { id: notificationId, type, subtype, signedAt },
    now: input.now,
    environment,
  });
  const result: AppleNotificationResult =
    stored.result === "other_account" ? "stale" : stored.result;
  log.info("premium.iap.notification", { type, result });
  return result;
}

/** How far ahead of its end a subscription is re-read from Apple. */
const RECONCILE_AHEAD_MS = 24 * 60 * 60 * 1_000;

/**
 * Scheduled reconciliation (F10). A renewal notice can be lost (or refused
 * for longer than Apple retries), and Premium is judged by the stored end
 * date, so someone Apple is still charging would lose Premium on the
 * renewal date. This re-reads from Apple's App Store Server API every
 * subscription that is not known to have ended (active, in its grace
 * period, in billing retry; not refunded or revoked) whose stored end has
 * passed or is within a day, least recently updated first, and stores what
 * Apple says through the same guarded `storeAppleState` (older news never
 * overwrites newer). Then it queues the web cancellation for anyone now
 * billed by both (F9). Safe to run any number of times, overlapping too.
 * Logs and the result carry counts only.
 */
export async function reconcileAppleSubscriptions(input: {
  readonly now: Date;
  readonly limit?: number;
  readonly seams?: AppleIapSeams;
}): Promise<{
  readonly configured: boolean;
  readonly checked: number;
  readonly changed: number;
  readonly unchanged: number;
  readonly failed: number;
  readonly doubleBilling: number;
}> {
  const environment = input.seams?.environment ?? process.env;
  const configuration = appleIapConfiguration(environment);
  if (!configuration) {
    return {
      configured: false,
      checked: 0,
      changed: 0,
      unchanged: 0,
      failed: 0,
      doubleBilling: 0,
    };
  }
  const reader =
    input.seams?.reader ??
    appStoreReader(configuration, { roots: input.seams?.roots });
  const due = await getDatabase()
    .select()
    .from(appleSubscriptions)
    .where(
      and(
        inArray(appleSubscriptions.status, [
          "active",
          "grace_period",
          "billing_retry",
        ]),
        isNull(appleSubscriptions.revokedAt),
        or(
          isNull(appleSubscriptions.expiresAt),
          lt(
            appleSubscriptions.expiresAt,
            new Date(input.now.getTime() + RECONCILE_AHEAD_MS),
          ),
        ),
      ),
    )
    .orderBy(asc(appleSubscriptions.updatedAt))
    .limit(Math.min(200, Math.max(1, input.limit ?? 40)));

  let changed = 0;
  let unchanged = 0;
  let failed = 0;
  for (const row of due) {
    try {
      const current = await reader({
        transactionId: row.latestTransactionId ?? row.originalTransactionId,
        originalTransactionId: row.originalTransactionId,
        environment: row.environment as AppleEnvironment,
        now: input.now,
      });
      if (!current || !premiumIapProduct(current.transaction.productId)) {
        unchanged += 1;
        continue;
      }
      const stored = await storeAppleState({
        transaction: current.transaction,
        state: deriveAppleState({
          transaction: current.transaction,
          renewal: current.renewal,
          appleStatus: current.appleStatus,
          now: input.now,
        }),
        signedAt: current.transaction.signedAt,
        binding: { kind: "from_token" },
        now: input.now,
        environment,
      });
      if (stored.result === "applied") changed += 1;
      else unchanged += 1;
    } catch (error) {
      failed += 1;
      report(error, { event: "premium.reconcile.failed" });
    }
  }
  const sweep = await sweepPremiumDoubleBilling({
    now: input.now,
    environment,
  });
  const result = {
    configured: true,
    checked: due.length,
    changed,
    unchanged,
    failed,
    doubleBilling: sweep.queued,
  };
  log.info("premium.reconcile.completed", result);
  return result;
}

export interface AppleEntitlement {
  readonly plan: PaidMembershipPlanId;
  readonly interval: MembershipBillingInterval;
  readonly productId: string;
  readonly status: "active" | "grace_period";
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
  readonly autoRenew: boolean;
  readonly autoRenewProductId: string | null;
  readonly priceIncreasePending: boolean;
  /**
   * From Apple's test environment (App Review, TestFlight): access, but no
   * money. Anything that counts revenue or paying members must leave it out.
   */
  readonly testPurchase: boolean;
}

function entitlementOf(
  row: AppleSubscriptionRow,
): AppleEntitlement | undefined {
  const product = premiumIapProduct(row.productId);
  if (!product) return undefined;
  return {
    plan: product.plan,
    interval: product.interval,
    productId: product.productId,
    status: row.status === "grace_period" ? "grace_period" : "active",
    startsAt: row.purchasedAt,
    endsAt:
      row.status === "grace_period" ? row.gracePeriodExpiresAt : row.expiresAt,
    autoRenew: row.autoRenew,
    autoRenewProductId: row.autoRenewProductId,
    priceIncreasePending: row.priceIncreaseStatus === "pending",
    testPurchase: row.environment === "sandbox",
  };
}

/**
 * The person's App Store subscription that gives Premium on this server
 * now, if there is one. Premium+ wins over Premium when someone holds both.
 */
export async function loadAppleEntitlement(
  personId: string,
  now: Date,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<AppleEntitlement | undefined> {
  const grants = appleGrantingEnvironments(environment);
  const rows = await getDatabase()
    .select()
    .from(appleSubscriptions)
    .where(
      and(
        eq(appleSubscriptions.personId, personId),
        inArray(appleSubscriptions.environment, [...grants]),
        inArray(appleSubscriptions.status, ["active", "grace_period"]),
      ),
    );
  return rows
    .filter((row) => appleSubscriptionGrants(row, { now, grants }))
    .map(entitlementOf)
    .filter((entry): entry is AppleEntitlement => entry !== undefined)
    .sort(
      (a, b) =>
        Number(b.plan === "premium-plus") - Number(a.plan === "premium-plus") ||
        // A real subscription before a test one.
        Number(a.testPurchase) - Number(b.testPurchase) ||
        (b.endsAt?.getTime() ?? 0) - (a.endsAt?.getTime() ?? 0),
    )[0];
}

/**
 * The same read for the entitlement: a failure here (the table not there
 * yet on a new deployment, a dropped connection) is reported and treated as
 * "no App Store subscription", so it can never take away access a person has
 * from another source.
 */
export async function loadAppleEntitlementSafely(
  personId: string,
  now: Date,
): Promise<AppleEntitlement | undefined> {
  try {
    return await loadAppleEntitlement(personId, now);
  } catch (error) {
    report(error, { event: "premium.iap.entitlement_read_failed" });
    return undefined;
  }
}
