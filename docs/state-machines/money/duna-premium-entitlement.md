# Duna Premium entitlement (Apple in-app purchase and Stripe)

**Kind today:** mixed (explicit `apple_subscriptions.status` with a pure derivation; the Stripe half is the implicit `memberships.status`; "entitled" is computed on every read from three sources). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- Apple: `apple_subscriptions` (`status`: `active`, `grace_period`, `billing_retry`, `expired`, `refunded`, `revoked`; `environment`: `sandbox`, `production`; `expires_at`, `grace_period_expires_at`, `revoked_at`, `auto_renew`, `auto_renew_product_id`, `price_increase_status`, `person_id` nullable, `app_account_token`, `state_signed_at`, `original_transaction_id` unique) and `apple_notifications` (`notification_id` unique; `outcome`: `applied`, `stale`, `ignored`). `packages/db/src/schema/premium-iap.ts`.
- Stripe: `memberships` rows whose tier has no organisation and a platform tier code (see club-memberships-and-subscriptions.md).
- Complimentary: `duna_plus_grants` (by person or by e-mail).
- Unused: `premium_subscriptions` and `premium_subscription_events` (`packages/db/src/schema/premium.ts`, statuses `trialing` … `refunded`): no reader or writer found outside the schema.
- Apple writers: `packages/api/src/services/premium-iap/index.ts` `verifyApplePurchase`, `handleAppleNotification`, both through `storeAppleState`. Pure rules: `services/premium-iap/state.ts` `deriveAppleState`, `appleSubscriptionGrants`. Environment rule: `services/premium-iap/config.ts` `appleGrantingEnvironments`. HTTP: `services/premium-iap/webhook.ts` `appStoreNotificationResponse`, route `apps/web/app/api/apple/app-store/notifications/route.ts`. tRPC: `routers/premium-iap.ts` `player.premium.status`, `player.premium.verify` (adult only).
- Stripe writers: `workflows.ts` `synchronizeMembership`, `markMembershipPaymentFailed`; `membership.ts` `changeDunaPlusMembership`; start: `router.ts` `player.startDunaPlusCheckout` → `payments.ts` `createDunaPlusCheckout`.
- Never billed twice (F9): `services/premium-iap/double-billing.ts` (`webPremiumThatCanBill`, `appleSubscriptionCanStillBill`, `queuePremiumDoubleBillingCheck`, `sweepPremiumDoubleBilling`, workflow job `premium.web-cancel-for-app-store` → `resolvePremiumDoubleBilling`).
- The one read: `membership.ts` `getDunaPlusEntitlement` (and `hasActiveDunaPlusMembership`); Apple half `loadAppleEntitlement` / `loadAppleEntitlementSafely`; screen data `services/premium-iap/status.ts` `loadPremiumStatus`.
- Products: `packages/core/src/premium-iap.ts`. Doc: `docs/product/premium-in-app-purchase.md`.

## States

Apple subscription (stored):

| State         | Meaning                                | Gives Premium?                            |
| ------------- | -------------------------------------- | ----------------------------------------- |
| active        | Paid to `expires_at`                   | yes while `expires_at > now`              |
| grace_period  | Renewal failed, Apple keeps access     | yes while `grace_period_expires_at > now` |
| billing_retry | Renewal failed, no access              | no                                        |
| expired       | Ended                                  | no                                        |
| refunded      | Apple refunded                         | no (`revoked_at` set; DB check)           |
| revoked       | Family Sharing access withdrawn        | no                                        |
| unbound       | Any of the above with `person_id` null | no                                        |

Entitlement (derived, never stored): `none`, `paid (web)`, `paid (app_store)`, `complimentary`; plan `free` / `premium` / `premium-plus`.

## The rule that derives "entitled" (`getDunaPlusEntitlement`)

1. `web` = newest `memberships` row for the person on a platform tier with `status ∈ {active, trialing}`, and (`paused_until` null or ≤ now), and (`current_period_ends_at` null or ≥ now).
2. `appStore` = best row from `loadAppleEntitlement`: person matches, `environment` in the granting set, `status ∈ {active, grace_period}`, `revoked_at` null, product known, and the relevant date in the future (`appleSubscriptionGrants`). Sort: Premium+ first, real before test, later end first. A failed read counts as none.
3. Both: App Store wins only if it is Premium+ and web is not; otherwise web.
4. One: that one.
5. Neither: an in-date `duna_plus_grants` row by person id or e-mail → complimentary; else free.

Granting environments (`appleGrantingEnvironments`): production deployment (`VERCEL_ENV=production`, or no `VERCEL_ENV` and `NODE_ENV=production`) → `production`, plus `sandbox` unless `APPLE_IAP_ALLOW_SANDBOX` is false/0/off/no (default on). Any other deployment → `sandbox` only.

## Events

| Event                                                        | Source                   |
| ------------------------------------------------------------ | ------------------------ |
| purchase or restore presented (`player.premium.verify`)      | user (app)               |
| App Store Server Notification v2                             | webhook (Apple)          |
| time passing `expires_at` / `grace_period_expires_at`        | clock (read-time only)   |
| scheduled re-read from Apple (`reconcileAppleSubscriptions`) | cron, hourly             |
| Stripe subscription / invoice events                         | webhook (Stripe)         |
| pause, cancel, resume (web)                                  | user                     |
| grant / revoke complimentary                                 | super admin (not traced) |

## How each Apple notification type changes stored state (`deriveAppleState`)

| Notification                                                                                                                                                                                            | Resulting `status`                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REFUND`                                                                                                                                                                                                | `refunded` (always, whatever the transaction says); `revoked_at` = transaction revocation date or its signed date                                                                                        |
| `REVOKE`                                                                                                                                                                                                | `revoked`                                                                                                                                                                                                |
| any type, transaction has `revocationDate` or Apple status 5                                                                                                                                            | `revoked` if family-shared, else `refunded`                                                                                                                                                              |
| `EXPIRED`                                                                                                                                                                                               | `expired`                                                                                                                                                                                                |
| `DID_FAIL_TO_RENEW`                                                                                                                                                                                     | `grace_period` if subtype `GRACE_PERIOD` (and the grace date is in the future), else `billing_retry`                                                                                                     |
| `SUBSCRIBED`, `DID_RENEW`, `DID_CHANGE_RENEWAL_PREF`, `DID_CHANGE_RENEWAL_STATUS`, `GRACE_PERIOD_EXPIRED`, `OFFER_REDEEMED`, `PRICE_INCREASE`, `REFUND_DECLINED`, `REFUND_REVERSED`, `RENEWAL_EXTENDED` | from Apple's status number if present (1 active, 2 expired, 3 billing retry, 4 grace, 5 revoked), else from dates; then "active" past `expiresDate` and "grace" past its date are corrected by the dates |
| anything else (`TEST`, `CONSUMPTION_REQUEST`, `ONE_TIME_CHARGE`, …), another product, no transaction                                                                                                    | recorded as `ignored`, no state change                                                                                                                                                                   |

Every applied notification also overwrites product, latest transaction id, dates, `auto_renew`, `auto_renew_product_id`, `price_increase_status` and `revoked_at` (null unless withdrawn).

## Handler step lists

**`handleAppleNotification`.** 1 Refuse if not configured (503). 2 `verifyAppleJws` on the outer payload (401 on failure). 3 Shape check of id and type (400). 4 Bundle id must match; in production the app's Apple ID must match when configured (400 `wrong_app`). 5 Verify and parse the inner transaction and renewal JWS; a non-subscription or `Xcode`/`LocalTesting` environment makes it non-actionable. 6 Transaction bundle and environment must equal the notification's. 7 Not actionable: insert `apple_notifications` (`ignored`, on conflict do nothing) → `ignored` or `duplicate`. 8 Actionable: `storeAppleState` with `signedAt` = the notification's `signedDate`, binding `from_token`.

**`storeAppleState` (one database transaction, row lock).** 1 If a notification: insert into `apple_notifications` (outcome `applied`); conflict → return `duplicate`. 2 `SELECT … FOR UPDATE` the subscription by original transaction id. 3 No row: refuse if the presenting person differs from the purchase's `appAccountToken`; else insert (person = presenter, or the person whose id equals the token, or null). 4 Row exists: refuse if environments differ (`other_account`). 5 Decide the person once: never changes a set `person_id`; a null one is bound to the presenter (if the token allows) or to the token's person. 6 Stale check: `signedAt < state_signed_at` → write only `person_id`; mark the ledger row `stale`. 7 Otherwise write all state columns and `state_signed_at = signedAt`.

**`verifyApplePurchase`.** 1 Not configured → `unavailable`. 2 Verify and parse the presented JWS; check bundle and product → else `invalid`. 3 Pre-check: existing row or token belongs to someone else → `other_account`. 4 Read the subscription back from Apple's API for the transaction's environment; unreachable or unknown → `confirming`. 5 `storeAppleState` with `signedAt` = the API transaction's `signedDate`, binding `person`. 6 `purchaseResult`: `wrong_environment` if this server does not grant that environment, `active`, or `inactive` with a reason.

**Never billed twice (F9).** The App Store environment that is real money here (production on the production deployment, the sandbox elsewhere) is the only one that counts. 1 `player.premium.status` reports `purchase.available = false`, reason `web_billing`, while a platform-tier web subscription is `active`, `trialing`, `past_due`, `unpaid`, `incomplete` or `paused` (the app's `purchaseBlock` already refuses when `purchaseAvailable` is false). 2 `player.startDunaPlusCheckout` refuses while an App Store row is `active`, `grace_period` or `billing_retry` and not revoked. 3 Whenever an App Store row is stored `active` (purchase, restore, notification; in `storeAppleState`'s transaction) or a web subscription event arrives, and the App Store is paid for the current period while a web subscription can still bill, a workflow job is queued (key per web subscription; a finished or failed one is queued again). 4 The job: writes the `premium.web_cancel_for_app_store.started` audit row (the commitment); refunds the unused part of the web subscription's last paid payment as the processor quotes it for cancelling at the time of that row (`invoices.createPreview`, `refundPayment`, reason `duplicate`, key `premium-web-cancel:<membership>:refund`), unless that payment already has any refund; cancels the subscription at once without proration (`cancelMembershipSubscription`, immediate, no refund) unless the processor says it has ended; marks the row `canceled`; e-mails the person (`sendTransactionalEmail`, key per subscription); writes the `…done` audit row. A crash anywhere repeats the job safely (workflow retries; the reconciliation cron's sweep re-queues).

**Stripe events.** `customer.subscription.*` → `synchronizeMembership` upserts `status`, period, pause, `cancel_at_period_end`, `trial_ends_at` from the payload (no ordering guard). `invoice.payment_failed` → `markMembershipPaymentFailed` sets `past_due`. `invoice.payment_succeeded` → `applyMembershipCycleBenefits` returns early for platform tiers (no organisation). Stripe test and live modes are separated by which keys the deployment holds, not by a stored column.

## Transitions (Apple)

| From          | Event                       | Guard                         | To                                 |
| ------------- | --------------------------- | ----------------------------- | ---------------------------------- |
| none          | verify / first notification | signature, bundle, product    | active (or whatever Apple reports) |
| active        | `DID_RENEW`                 | newer signed date             | active, later `expires_at`         |
| active        | `DID_FAIL_TO_RENEW`         |                               | grace_period / billing_retry       |
| grace_period  | `GRACE_PERIOD_EXPIRED`      |                               | billing_retry / expired            |
| billing_retry | `DID_RENEW`                 |                               | active                             |
| any           | `EXPIRED`                   |                               | expired                            |
| any           | `REFUND`                    |                               | refunded                           |
| refunded      | `REFUND_REVERSED`           | transaction no longer revoked | by status / dates                  |
| any           | `REVOKE`                    |                               | revoked                            |
| any           | older-signed notification   |                               | unchanged (`stale`)                |
| any           | repeated notification id    |                               | unchanged (`duplicate`)            |

## Who may cause each transition

Adult player (verify, restore; minors are refused by `adultProcedure` and `adult_required`); Apple; Stripe; member (web pause, cancel, resume). Staff cannot change an Apple subscription.

## Invariants

1. One row per original transaction id (DB unique). 2. A subscription never moves between Duna accounts (code, under row lock). 3. A notification id is applied at most once (DB unique, same transaction as the state). 4. Older-signed state never overwrites newer (code: `state_signed_at`). 5. `refunded`/`revoked` have `revoked_at` (DB check). 6. A production purchase grants nothing on a non-production server; sandbox grants on production only while allowed (code, at read time). 7. Web and App Store are never both sold to one person: each side refuses while the other can still bill, and if both still end up billing, the web subscription is cancelled and the unused part of its last paid period refunded (code, see "Never billed twice" below).

## Terminal states

`expired`, `refunded`, `revoked` are terminal for a period, but Apple can revive the same original transaction (resubscribe, refund reversed).

## Timeouts and background jobs

Expiry is applied at read time by comparing dates. Apple retries a non-200 notification for up to three days (comment in `webhook.ts`). Client wait: 25 s (`CONFIRM_WAIT_MS`).

- **Apple reconciliation (F10)**, `services/premium-iap/index.ts` `reconcileAppleSubscriptions`, cron `apps/web/app/api/cron/premium-reconcile` (`35 * * * *`, `CRON_SECRET`). Re-reads from the App Store Server API, least recently updated first and at most 40 a run, every row in `active`, `grace_period` or `billing_retry`, not revoked, whose `expires_at` has passed or is within a day; stores Apple's answer through `storeAppleState` (binding from the token, the signed-date guard applies, so it never overwrites newer news). A row Apple cannot answer for is counted and tried on the next run. Then `sweepPremiumDoubleBilling` queues the F9 job for anyone billed by both. Counts only in logs and the response.
- **F9 job** `premium.web-cancel-for-app-store` (workflow jobs, HQ workflows cron): see "Never billed twice".

## What the user sees

| State                                        | Player web                                                              | Player native                                                                                                   | HQ   | Pro           |
| -------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---- | ------------- |
| paid (web)                                   | settings / pricing (not inspected)                                      | "You already have Premium, billed through duna.coach" (purchase refused)                                        | none | not inspected |
| web paused / payment retrying                | settings / pricing (not inspected)                                      | no purchase offered; "Your Premium on duna.coach is still set up to bill you…"                                  | none | not inspected |
| both were billing (resolved)                 | e-mail: the duna.coach subscription was cancelled, refund amount if any | Premium through the App Store                                                                                   | none | not inspected |
| paid (app_store)                             | web checkout refused: "You already have Premium through the App Store…" | plan, renewal, grace notice, "Test purchase" label                                                              | none | not inspected |
| billing_retry / expired / refunded / revoked | none                                                                    | shown only as the answer to a verify or restore (`INACTIVE_MESSAGES`); the status read returns `appStore: null` | none | none          |
| unbound                                      | none                                                                    | none until Restore                                                                                              | none | none          |

## Interactions with other machines

- Club memberships: shares `memberships` and the Stripe handlers.
- Fees and limits read the entitlement: `catalog-checkout.ts` (`hasActiveDunaPlusMembership` for the service fee), `video-service.ts`, `prediction-market.ts`, `services/live/streams.ts`, `match-social-service.ts`.
- Native purchase flow (client): native-purchase-flow-client.md.

## If implicit: the explicit machine it should be

Keep the Apple machine as is. Make the entitlement an explicit projection: `premium_entitlements(person_id, source, plan, status, ends_at, environment)` rewritten by the Apple and Stripe handlers, or delete the unused `premium_subscriptions` tables so there is one model. Today the scattered inputs are: `memberships.status/paused_until/current_period_ends_at` (`synchronizeMembership`, `markMembershipPaymentFailed`, `changeDunaPlusMembership`), `apple_subscriptions.*` (`storeAppleState`), `duna_plus_grants` (not traced), environment variables (`appleGrantingEnvironments`).

## Gaps and risks noticed

1. Fixed (F10). Was: a missed renewal notice turned Premium off for a paying subscriber until Restore. Now the hourly reconciliation re-reads Apple for every subscription not known ended whose end has passed or is within a day. Remaining window: up to an hour after `expires_at` (longer only if more than 40 rows a run are due, or Apple's API is down).
2. `REFUND` marks the whole subscription `refunded` even when Apple refunded one earlier period and the subscription is still running (the notification carries the refunded transaction). Access stays off until the next notification with a newer signed date or a Restore; for a yearly plan that can be months. Wrong result. Possible, not confirmed (depends on Apple's payload for partial-history refunds).
3. The stale guard compares clocks from two kinds of document: a notification's own `signedDate` and, on verify, the API transaction's `signedDate`. A verify that read Apple just before a renewal but is stored just after the renewal notification still passes or fails only on those timestamps; equal timestamps overwrite (`<`, not `≤`). Possible.
4. Fixed (F9). Was: double billing guarded in one direction only (a `past_due` or paused web member could buy in the app; the Stripe retry then charged twice). Now both directions refuse while the other side can still bill, and a double that still happens is cancelled and refunded on the web side automatically (see "Never billed twice"). Not modelled: the few seconds between a purchase and its first store; the automatic cancel and refund cover them.
5. On the web there is no grace: `past_due` ends Premium at once, while Apple's grace period keeps it. Same product, different behaviour. Confusing. Confirmed.
6. A subscription with no known account (`person_id` null: token missing or not a person id) gives nothing and nobody is told; it is only bound if someone presents it. Stuck until Restore. By design, but unseen.
7. Notification refused as `other_account` inside `storeAppleState` (environment mismatch on an existing row) returns `stale`, but its `apple_notifications` row was already written as `applied`. Misleading evidence. Confirmed in code.
8. `ignored` notifications with no environment are stored as `sandbox` (`notificationEnvironment ?? "sandbox"`). Misleading. Confirmed.
9. `premium_subscriptions` / `premium_subscription_events` are dead schema with a different status vocabulary (`grace-period`, `past-due`, `cancel-at-period-end`). Confusing. Confirmed by search.
10. No ordering guard on the Stripe half (club-memberships-and-subscriptions.md gap 1): a late `subscription.updated` can re-activate a cancelled web Premium. Possible.
11. Both sources active: web wins unless Apple is the higher plan, so the screen says "billed through duna.coach" while Apple also bills. Now short-lived: the web subscription is cancelled by the F9 job and the person is told by e-mail.
