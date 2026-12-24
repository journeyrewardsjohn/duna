# Orders and payments

**Kind today:** mixed (explicit `order_status` enum; the real lifecycle also depends on Stripe object state, `orders.expires_at`, `checkout_surface` and JSON flags in `catalog_fulfillments.details`). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `orders.status` (`order_status`: `draft`, `pending`, `paid`, `partially-refunded`, `refunded`, `failed`, `disputed`, `cancelled`), `orders.expires_at`, `orders.stripe_payment_intent_id` (unique), `orders.stripe_checkout_session_id` (unique), `orders.checkout_surface` (`hosted` | `native`), `orders.idempotency_key` (unique). `packages/db/src/schema.ts` `orders`.
- `payments` (`status` free varchar; `stripe_charge_id` unique), `order_tax_contexts.status`, `webhook_events.status` (`received`/`queued`/`processed`), `workflow_jobs.status` (`queued`/`running`/`retry`/`succeeded`/`failed`), `idempotency_records`.
- Writers: `packages/api/src/catalog-checkout.ts` `startCatalogCheckout`; `checkout.ts` `startEventCheckout`, `replaceUnpaidHostedCheckoutWithNativePayment`; `court-checkout.ts` `startCourtCheckout`, `startParticipantShareCheckout`; `workflows.ts` `projectSucceededOrderPayment`, `projectSubscriptionOrderPaid`, `releaseUnpaidOrder`, `processStripeWorkflow`; SQL function `duna_project_order_payment` (latest: `packages/db/drizzle/0105_absurd_shard.sql`); `duna_redeem_organization_credits` (`0031_open_morgan_stark.sql`); `native-checkout.ts` `cancelUnpaidCheckout`, `expireAbandonedCheckouts`; `catalog-service.ts` `refundOrganizationOrder`; `services/schedule/bookings.ts` `recordDeskPayment`.
- Readers: `native-checkout.ts` `readPaymentOutcome` / `buildOutcome`; `catalog-checkout.ts` `getCatalogCheckoutStatus`; `checkout.ts` `getEventCheckoutStatus`; `court-checkout.ts` `getCourtCheckoutStatus`.
- Webhook intake: `apps/web/app/api/stripe/webhook/route.ts` → `webhooks.ts` `processStripeWebhook` → `workflows.ts` `processWorkflowJobById` → `processStripeWorkflow`.

## States

| State                         | Meaning                                                                                                                            | Data                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| draft                         | Enum default. No TypeScript writer found; `duna_project_order_payment` accepts it as payable                                       | `status='draft'`                                                                           |
| pending                       | Created, capacity held, awaiting payment                                                                                           | `status='pending'`, usually `expires_at` set (30 min card; 24 h cash; 115 min split court) |
| paid                          | Payment projected (or free / credits redeemed)                                                                                     | `status='paid'`                                                                            |
| partially-refunded / refunded | Staff or policy refund recorded                                                                                                    | `status`, `refund_records`                                                                 |
| failed                        | Hosted `payment_intent.payment_failed`                                                                                             | `status='failed'`                                                                          |
| cancelled                     | Checkout expired, buyer closed the sheet, sweep, or start-up failure                                                               | `status='cancelled'`                                                                       |
| disputed                      | In enum; no writer found in `packages/api/src` (disputes live in `disputes`, `pay_dispute_cases`, `payment_fund_schedules.status`) | none                                                                                       |

## Events

| Event                                                               | Source             |
| ------------------------------------------------------------------- | ------------------ |
| start checkout (hosted / native)                                    | user               |
| `payment_intent.succeeded`                                          | webhook            |
| `payment_intent.payment_failed`                                     | webhook            |
| `checkout.session.completed` (acts only when `mode='subscription'`) | webhook            |
| `checkout.session.expired`                                          | webhook            |
| read outcome (`player.paymentOutcome`)                              | user / client poll |
| close sheet (`player.cancelCheckout`)                               | user               |
| sweep (`/api/cron/checkout-cleanup`)                                | cron               |
| refund                                                              | staff / policy     |
| record desk payment                                                 | staff              |

## Transitions

| From                      | Event                                                                  | Guard                                                 | To                            | Side effects                                                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (none)                    | start checkout                                                         | eligibility, capacity                                 | pending                       | order + items + fulfilment + tax context inserted in one `database.batch`; then place claim, promo reservation, stock hold, Stripe object, each as separate statements |
| pending                   | start fails after insert                                               |                                                       | cancelled                     | best-effort release (see gap 7)                                                                                                                                        |
| pending                   | credits cover it                                                       | `duna_redeem_organization_credits`                    | paid                          | one SQL function: grants debited, journals, order paid                                                                                                                 |
| pending                   | amount is 0                                                            |                                                       | paid                          | `fulfillPaidCatalogOrder`                                                                                                                                              |
| pending/draft             | payment succeeded                                                      | amount ≥ total, same currency; court hold not expired | paid                          | `duna_project_order_payment` (one transaction) then non-transactional fulfilment steps                                                                                 |
| pending                   | subscription checkout completed / native first invoice / trial started |                                                       | paid                          | `projectSubscriptionOrderPaid`                                                                                                                                         |
| pending                   | hosted `payment_failed`                                                | no hosted page, no expiry and not native (else kept)  | failed                        | `releaseUnpaidOrder` with `onlyIfPending` (fixed F2, F12)                                                                                                              |
| any (no guard)            | `checkout.session.expired`                                             |                                                       | cancelled                     | `releaseUnpaidOrder`                                                                                                                                                   |
| pending                   | close sheet / sweep                                                    | processor confirms unpayable                          | cancelled                     | `releaseUnpaidOrder` with `onlyIfPending`                                                                                                                              |
| pending                   | desk payment                                                           |                                                       | paid                          | `recordDeskPayment` (one transaction, conditional update)                                                                                                              |
| paid / partially-refunded | refund                                                                 | sum ≤ total                                           | partially-refunded / refunded | see refunds.md                                                                                                                                                         |

## Handler step lists (order of writes)

**A. `startCatalogCheckout` (card, native).** 1 Stripe customer + tax location (before any write). 2 `insertCheckout` batch: participants, `orders` (pending), `order_items`, `catalog_fulfillments`, `catalog_booking_attendees` (who each place is for), `order_tax_contexts`, policy acceptance, `applied_fees`. 3 `claimOccurrencePlace`. 4 `recordCheckoutFeeQuote`. 5 `reservePromoRedemption`. 6 `holdSaleInventory`. 7 `createCatalogNativePayment` (Stripe; `captureLater` when held for a membership). 8 batch: `orders.stripe_payment_intent_id`, `expires_at = now+30 min`, fulfilment `nativeSubscriptionId`. 9 `createInstallmentPaymentSchedule` if a plan. Hosted is the same with `createCatalogCheckoutSession` at step 7 and `stripe_checkout_session_id` at step 8. No database transaction spans these steps.

**B. `processStripeWebhook`.** 1 look up `webhook_events` by provider event id; if found return duplicate. 2 one batch: insert `webhook_events` (queued) and `workflow_jobs` (`stripe.<action>`, idempotency key `stripe:<event id>`), both `onConflictDoNothing`. 3 the route sends an Inngest event; if that fails it runs `processWorkflowJobById` inline.

**C. `projectSucceededOrderPayment` (webhook, direct read and sweep all end here).** 1 find order by metadata `dunaOrderId` or PaymentIntent id. 2 if a native subscription: delegate to D and return. 3 reject if `amount_received < total` or currency differs. 4 if `amount_received ≠ total`: `withholdDestinationChargeTax` (Stripe), then batch update `orders.tax_total_minor/total_minor` and `order_tax_contexts` (committed). 5 `duna_project_order_payment`: locks the order; returns if already `paid`; raises `order_not_payable` unless `draft`/`pending`; raises `court_booking_hold_expired` if the court hold is not live; sets order paid, inserts `payments`, confirms registrations / pickup places, court booking and participants, issues tickets, writes audit. 6 `ensureCourtBookingMatchForOrder`. 7 terminal collection rows if any. 8 `recordStripePaymentLineage`. 9 `fulfillPaidCatalogOrder`. 10 `redeemPromoCodeForOrder`. 11 `reconcileTeamEntryPayment`. 12 `reconcilePaidOrderDivisionSelections`. 13 `recordPaymentFundSchedule`. 14 `postReconciledPaymentJournal`. 15 `commitNativeOrderTax`. 16 `settleMembershipFollowOnOrders`. 17 (caller) `webhook_events.status='processed'`.

**D. `projectSubscriptionOrderPaid`.** 1 load order; `alreadyPaid` if paid/refunded/disputed. 2 instalments: `capCatalogInstallmentSubscription` (Stripe) + `attachInstallmentSubscription`, once. 3 if not already paid: check amount, batch update order paid + tax context; adjust schedule tax; insert `payments` (`stripe-subscription-checkout`) unless a plan. 4 `fulfillPaidCatalogOrder`, `redeemPromoCodeForOrder`, `reconcileTeamEntryPayment`, `reconcilePaidOrderDivisionSelections`, `recordPaymentFundSchedule`, `settleMembershipFollowOnOrders`. The order update has no `status='pending'` condition.

**E. `releaseUnpaidOrder`.** 1 read order; with `onlyIfPending`, stop unless pending. 2 `releaseCatalogOrderInventory`. 3 `releasePromoCodeForOrder`. 4 one batch: order → `failed`/`cancelled` (conditional on pending only with `onlyIfPending`), registrations cancelled, pickup places cancelled, tickets void, court booking `cancelled`/`expired`, booking participants cancelled, fulfilments cancelled, audit. 5 `releaseMembershipFollowOnOrders`. Steps 2 and 3 run before the conditional update in 4.

**F. `cancelUnpaidCheckout` / `endUnpaidOrder`.** 1 load own order. 2 if held for a membership, act on the membership order instead. 3 `voidOrderPayment`: cancel subscription / PaymentIntent / expire Checkout Session; false if the processor says paid or processing. 4 if false: `reconcilePendingOrder` (may project paid). 5 else E with `onlyIfPending`.

**G. `expireAbandonedCheckouts`.** Selects `pending` orders with `expires_at` between 14 days ago and 5 minutes ago that carry a payment reference; for each: settle or skip held purchases, read a hosted session's PaymentIntent and project if succeeded, re-read the order, then F. Also completes or releases `paid` credit-held purchases past `expires_at`.

## Who may cause each transition

- Player / guardian: start, close sheet, read outcome (own orders only: `loadOwnOrder`).
- Staff with `payments:write`: refund (`operator.refundOrganizationOrder`); desk payment (`recordDeskPayment`).
- Webhook: paid, failed, cancelled. Cron: cancelled or paid (recovery).

## Invariants

1. One order per idempotency key, one per PaymentIntent, one per Checkout Session (DB unique).
2. Amounts are non-negative (DB check).
3. A webhook event is processed at most once per provider event id (DB unique on `webhook_events`, unique on `workflow_jobs(kind, idempotency_key)`).
4. An order is cancelled by the buyer or sweep only after the processor confirms it cannot be paid (code: `voidOrderPayment`).
5. `paid` is only reached from `draft`/`pending` on the one-off path (code: SQL function). Not enforced on the subscription path (D) or on webhook-driven `failed`/`cancelled` (E without `onlyIfPending`).
6. A paid order always has its capacity confirmed. Not enforced: see gaps 1 and 2.

## Terminal states

`refunded`, `failed`, `cancelled`. In practice `cancelled`/`failed` are not terminal for path D (gap 4).

## Timeouts and background jobs

- Card checkout hold: 30 min (`checkoutExpiresAt` in `startCatalogCheckout`, `startEventCheckout`, `startCourtCheckout`); split court 115 min; cash 24 h.
- Registration hold 35 min; court hold = checkout expiry + 5 min.
- Sweep: `apps/web/vercel.json` `/api/cron/checkout-cleanup` every 10 min, limit 50, grace 5 min, look-back 14 days.
- Workflow recovery: Inngest cron every minute (`apps/web/app/api/inngest/client.ts` `recoverWorkflowJobs`) and `apps/hq/vercel.json` `/api/cron/workflows` every minute; picks `queued`/`retry` only. Retry delay `retryDelayMilliseconds`: 5 s doubling to 15 min; 8 attempts.
- Idempotency records: 24 h (`executeIdempotent`).

## What the user sees

| State              | Player web                                                     | Player native                                                 | HQ            | Pro           |
| ------------------ | -------------------------------------------------------------- | ------------------------------------------------------------- | ------------- | ------------- |
| pending            | checkout panel polls 15 × 1.5 s (`catalog-checkout-panel.tsx`) | "confirming", then remembered and resumed (`payment-flow.ts`) | not inspected | not inspected |
| paid               | complete                                                       | "Confirmed"                                                   | not inspected | not inspected |
| failed / cancelled | not inspected                                                  | "Payment did not go through" / "Payment not made"             | not inspected | not inspected |
| disputed, draft    | none                                                           | none                                                          | none          | none          |

## Interactions with other machines

- Held purchases: `settleMembershipFollowOnOrders` / `releaseMembershipFollowOnOrders` called from C, D, E, F, G; not in one transaction.
- Bookings and court holds: inside `duna_project_order_payment` (one transaction) and E step 4 (one batch).
- Credits: `duna_redeem_organization_credits` (one transaction with the order).
- Payment plans: D step 2 and `applyCatalogInstallmentInvoice`.
- Refunds: `refundOrganizationOrder`.

## If implicit: the explicit machine it should be

Add the states the code already distinguishes by other fields: `pending-hosted`, `pending-native`, `authorized-held` (manual-capture intent for a membership bundle), `paid-unfulfilled` (step C5 done, C9 not), and `paid-undeliverable` (money taken, capacity gone). Fields read today: `checkout_surface` (`processStripeWorkflow`), `details.nativeSubscriptionId` / `nativeTrial` / `awaitingMembershipOrderId` / `followOnSettledAt` / `followOnReleasedAt` (`native-checkout.ts` `fulfillmentDetails`), `expires_at` (`expireAbandonedCheckouts`).

## Gaps and risks noticed

1. **Fixed (F3, and F2's second half).** `projectSucceededOrderPayment` now catches `court_booking_hold_expired` and `order_not_payable`: a lapsed court hold is re-taken when the court is still free and the payment applied; otherwise the payment is refunded in full automatically (`automatic-refunds.ts` `refundUnappliedPayment`), the order is ended and the payer told. Before: Court payment that lands after the hold expires is taken and never applied. `duna_project_order_payment` raises `court_booking_hold_expired`; nothing catches it (no match for that string outside SQL). The hold ends at 35 min; the sweep only cancels the intent between 35 and 45 min. Scenario: buyer pays in the native sheet at minute 36; webhook job fails 8 times; sweep read also throws; order stays `pending`, card charged, no refund. Money loss. Confirmed in code.
2. **Fixed (F2).** A decline no longer ends a pending order that can still be paid (hosted page, native sheet, or any order with an expiry): it ends at `checkout.session.expired`, a buyer's cancel or the sweep. Test: `native-checkout.integration.test.ts` "F2: a parent pays on the web…". Before the fix: a declined card on the hosted page ended the order, and a second card that succeeds is then refused. The hosted PaymentIntent carries `dunaOrderId` (`payments.ts` `createEventCheckoutSession`, `catalogPaymentMetadata`), so `payment_intent.payment_failed` runs `releaseUnpaidOrder` for every hosted order (only native pending orders are exempt): order `failed`, registration and hold cancelled, while Stripe's page stays open. The buyer tries another card; `payment_intent.succeeded` reaches `duna_project_order_payment`, which raises `order_not_payable`; nothing catches it, the job fails 8 times. Charged, nothing delivered, no refund. Money loss. Confirmed in code; not executed.
3. Step C4 runs before the payability check: tax is withheld at Stripe and `total_minor` rewritten even when C5 then refuses. Wrong result. Confirmed in code.
4. **Fixed (F12).** Both webhooks now pass `onlyIfPending`. Before: `releaseUnpaidOrder` from webhooks had no status guard: a late `checkout.session.expired` or hosted `payment_failed` turns a `paid` order into `cancelled`/`failed` and cancels its registrations, tickets and court. Stripe does not normally send expired after completed, so: possible, not confirmed. Path D likewise sets `paid` from `cancelled`.
5. **Fixed (G4).** Jobs have a 15-minute lease (`WORKFLOW_JOB_LEASE_MINUTES`, longer than any function that runs them): a `running` job past its lease is reclaimed by the claim and by `recoverReadyWorkflowJobs` (the workflows cron) and retried idempotently; one cut off on its last attempt is marked `failed` with the log line `workflow.job_lease_exhausted`; a reclaim logs `workflow.job_lease_reclaimed`. Tests: `money-findings.integration.test.ts` "G4: …". Before: a workflow job left `running` (function timeout or crash) was never reclaimed: `claimWorkflowJob` and `recoverReadyWorkflowJobs` only take `queued`/`retry`, and the webhook was already acknowledged. Stuck user. Confirmed in code.
6. Fulfilment after C5 is not transactional: a failure between C5 and C16 leaves a paid order unfulfilled; on retry C5 returns early and the rest re-runs, which relies on every later step being idempotent. Possible.
7. Start-up failure branches cancel the order but not the fulfilment (promo reservation failure and stock-hold failure in `startCatalogCheckout`; "not ready to accept online payments" branch), while the comment elsewhere says an unpaid booking must not keep its place. Scenario: an invalid promo code on a session booking leaves a `pending` fulfilment holding a place. Wrong result. Confirmed in code.
8. `disputed` and `draft` are never written by TypeScript; a chargeback leaves the order `paid`. Confusing. Confirmed for `packages/api/src`.
9. `releaseUnpaidOrder` releases stock and promo (steps 2 and 3) before the conditional status update; two concurrent callers both release. Possible double release, depends on those helpers being idempotent (not verified).
10. Orders with no `expires_at` or no payment reference (credit / free paths that fail midway, cash after 24 h) are outside the sweep query. A cash reservation is never expired by this job (`paymentMethod <> 'cash'` only covers held purchases; a plain cash order has no payment reference). Stuck capacity. Possible, not confirmed.
