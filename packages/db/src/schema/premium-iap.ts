/**
 * Schema: Duna Premium bought through Apple's in-app purchase (owner:
 * PREMIUM-IAP). docs/product/premium-in-app-purchase.md.
 *
 * - `apple_subscriptions`: one row per App Store subscription (Apple's
 *   original transaction id, unique). It attaches to one Duna account and
 *   never moves. Everything in it comes from data Apple signed and the
 *   server verified; nothing from the app is stored on trust. No receipt, no
 *   signed payload, no price and no storefront is kept.
 * - `apple_notifications`: the App Store Server Notifications already
 *   handled, by Apple's notification id, so a repeated delivery changes
 *   nothing. No payload is kept.
 *
 * Stripe subscriptions stay where they are (`memberships`). The entitlement
 * read (`getDunaPlusEntitlement`) looks at both.
 *
 * Additive only. Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { people } from "../schema";
import {
  at,
  createdAtColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
} from "./_columns";

export const appleSubscriptionEnvironments = ["sandbox", "production"] as const;
export type AppleSubscriptionEnvironment =
  (typeof appleSubscriptionEnvironments)[number];

/**
 * - `active`: paid up to `expires_at`.
 * - `grace_period`: a renewal failed and Apple keeps access on until
 *   `grace_period_expires_at` while it retries.
 * - `billing_retry`: a renewal failed and there is no access; Apple is still
 *   retrying.
 * - `expired`: ended.
 * - `refunded`: Apple refunded it; access ended at `revoked_at`.
 * - `revoked`: access through Family Sharing was withdrawn.
 */
export const appleSubscriptionStatuses = [
  "active",
  "grace_period",
  "billing_retry",
  "expired",
  "refunded",
  "revoked",
] as const;
export type AppleSubscriptionStatus =
  (typeof appleSubscriptionStatuses)[number];

export const applePriceIncreaseStatuses = ["pending", "accepted"] as const;

export const appleNotificationOutcomes = [
  "applied",
  "stale",
  "ignored",
] as const;

export const appleSubscriptions = pgTable(
  "apple_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * The Duna account it belongs to. Empty only while Apple has told the
     * server about a subscription no account has presented yet.
     */
    personId: uuid("person_id").references(() => people.id, {
      onDelete: "cascade",
    }),
    originalTransactionId: varchar("original_transaction_id", {
      length: 64,
    }).notNull(),
    latestTransactionId: varchar("latest_transaction_id", { length: 64 }),
    productId: varchar("product_id", { length: 128 }).notNull(),
    environment: varchar("environment", { length: 12 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    purchasedAt: at("purchased_at"),
    expiresAt: at("expires_at"),
    gracePeriodExpiresAt: at("grace_period_expires_at"),
    /** Renewal state: whether it renews, and to which product. */
    autoRenew: boolean("auto_renew").notNull().default(true),
    autoRenewProductId: varchar("auto_renew_product_id", { length: 128 }),
    /** A price increase that needs the person's consent, and their answer. */
    priceIncreaseStatus: varchar("price_increase_status", { length: 12 }),
    revokedAt: at("revoked_at"),
    /** The account the purchase was made for, as the app told StoreKit. */
    appAccountToken: uuid("app_account_token"),
    /** When Apple signed the state this row holds; older news is ignored. */
    stateSignedAt: at("state_signed_at").notNull(),
    lastNotificationType: varchar("last_notification_type", { length: 48 }),
    lastNotificationSubtype: varchar("last_notification_subtype", {
      length: 48,
    }),
    lastNotificationId: varchar("last_notification_id", { length: 64 }),
    lastNotificationAt: at("last_notification_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("apple_subscription_original_transaction_unique").on(
      table.originalTransactionId,
    ),
    index("apple_subscription_person_idx").on(
      table.personId,
      table.environment,
      table.status,
    ),
    check(
      "apple_subscription_environment_valid",
      oneOf(table.environment, appleSubscriptionEnvironments),
    ),
    check(
      "apple_subscription_status_valid",
      oneOf(table.status, appleSubscriptionStatuses),
    ),
    check(
      "apple_subscription_price_increase_valid",
      nullOrOneOf(table.priceIncreaseStatus, applePriceIncreaseStatuses),
    ),
    check(
      "apple_subscription_revoked_has_date",
      sql`${table.status} NOT IN ('refunded', 'revoked') OR ${table.revokedAt} IS NOT NULL`,
    ),
  ],
);

export const appleNotifications = pgTable(
  "apple_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Apple's `notificationUUID`: the same for every retry of one notice. */
    notificationId: varchar("notification_id", { length: 64 }).notNull(),
    notificationType: varchar("notification_type", { length: 48 }).notNull(),
    subtype: varchar("subtype", { length: 48 }),
    environment: varchar("environment", { length: 12 }).notNull(),
    originalTransactionId: varchar("original_transaction_id", { length: 64 }),
    outcome: varchar("outcome", { length: 12 }).notNull(),
    signedAt: at("signed_at").notNull(),
    receivedAt: at("received_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("apple_notification_id_unique").on(table.notificationId),
    index("apple_notification_transaction_idx").on(
      table.originalTransactionId,
      table.signedAt,
    ),
    check(
      "apple_notification_environment_valid",
      oneOf(table.environment, appleSubscriptionEnvironments),
    ),
    check(
      "apple_notification_outcome_valid",
      oneOf(table.outcome, appleNotificationOutcomes),
    ),
  ],
);
