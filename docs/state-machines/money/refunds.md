# Refunds

**Kind today:** mixed (explicit `refund_records.status`; what a refund reverses is spread across callers). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `refund_records.status` (`pending`, `succeeded`, `failed`, `reversed`), `disposition` (`original-payment`, `organization-credit`, `organization-credit-restoration`), `stripe_refund_id` (unique). `orders.status` (`partially-refunded`, `refunded`). `catalog_fulfillments.status='refunded'`. `payment_fund_schedules.refunded_minor` / `status`. `membership_invoice_transactions.status`. `pay_obligation_refunds` (`packages/db/src/schema/pay.ts`, not traced here).
- Main writer: `packages/api/src/catalog-service.ts` `refundOrganizationOrder` (with `restoreRedeemedOrganizationCredits`, `reverseUnusedCreditPackGrant`, `postFullCatalogOrderReversal`, `postMoneyRefundJournal`); `payments.ts` `refundPayment`.
- Second path: `payments.ts` `cancelMembershipSubscription` creates a Stripe refund itself; `membership.ts` `changeOrganizationMembership` then updates `membership_invoice_transactions`, `orders.status` and `payment_fund_schedules`.
- Webhook: `refund.*` → `money-service.ts` `synchronizeMoneyRefund`, then `workflows.ts` `reverseNativeOrderTaxForRefund`.
- Callers of `refundOrganizationOrder`: `router.ts` `operator.refundOrganizationOrder` (`payments:write`); `player-bookings.ts` `cancelPlayerBooking`; `services/schedule/bookings.ts` `cancelCourtBooking`; `catalog-session-bookings.ts`; `catalog-participation.ts`; `services/participation/engine.ts` and `subjects.ts`; `event-operations-service.ts`; `super-admin-people-service.ts`; `catalog-checkout.ts` `releaseHeldCatalogOrder`.

## States

| State       | Meaning                                       | Data                                           |
| ----------- | --------------------------------------------- | ---------------------------------------------- |
| (requested) | Stripe refund being created                   | nothing stored yet                             |
| pending     | Stripe accepted, not final                    | `refund_records.status='pending'`              |
| succeeded   | Final                                         | `status='succeeded'`                           |
| failed      | Stripe returned failed / canceled at creation | `status='failed'`, audit `order.refund_failed` |
| reversed    | In the CHECK; no writer found                 | none                                           |

## Events

| Event                                                 | Source                   |
| ----------------------------------------------------- | ------------------------ |
| staff refund (amount, disposition)                    | staff (`payments:write`) |
| automatic policy refund on cancel                     | player / system          |
| membership cancellation with refund policy            | member                   |
| `refund.created` / `refund.updated` / `refund.failed` | webhook                  |
| refund made in the Stripe dashboard                   | outside Duna             |

## Transitions

| From       | Event                      | Guard                                                                        | To                              | Side effects                                                                                                                              |
| ---------- | -------------------------- | ---------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| order paid | refund, credits-paid order | full amount only                                                             | credits restored                | `restoreRedeemedOrganizationCredits`; returns succeeded                                                                                   |
| order paid | refund as club credit      | credits > 0                                                                  | succeeded                       | `issueOrganizationCredits`, then batch: refund row, order status, fulfilment `refunded` if full, audit                                    |
| order paid | refund to card             | order has a PaymentIntent; sum of pending+succeeded refunds + amount ≤ total | pending / succeeded / failed    | Stripe refund (key = request id, reverse transfer + application fee on destination charges); pack grant reversed; journal; batch as above |
| pending    | webhook                    |                                                                              | (no change to `refund_records`) | fund schedule `refunded_minor += amount`                                                                                                  |

## Step list: `refundOrganizationOrder` (card)

1. Load order (must belong to the actor's organisation), credit applications, fulfilment, catalogue item.
2. Validate amount; sum earlier `pending`/`succeeded` refunds; reject if over the total.
3. Credit pack: must be a full refund, `assertUnusedCreditPackIsRefundable`.
4. Write `refund_records` as `pending` with idempotency key `order-refund:<org>:<request>` (a retried request resumes it), then `refundPayment` with that key and the record id in the refund metadata; store the refund id and status (fixed G2).
5. If Stripe says failed: the record is `failed`; audit; return.
6. Credit pack: `reverseUnusedCreditPackGrant`.
7. Journal: `postFullCatalogOrderReversal` for a first full refund, else `postMoneyRefundJournal`.
8. One batch: link the journal to the record, set `orders.status`, set fulfilment `refunded` (full only), audit.

Stripe is called at step 4; the database record is step 8. No transaction spans them.

## What a refund reverses, and what it does not

| Reversed by `refundOrganizationOrder`            | Not reversed by it                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| `orders.status`                                  | event registration, pickup place, tickets (callers cancel those before or after) |
| `catalog_fulfillments.status` (full refund only) | court booking status (set by the caller)                                         |
| unused credit-pack grant                         | Stripe subscription of a membership or plan (keeps billing)                      |
| credits spent on the order (credits-paid orders) | `payment_schedules` / instalments                                                |
| ledger journal                                   | promo code redemption                                                            |
| native tax (webhook)                             | a purchase that was held for the refunded membership                             |
| fund schedule (webhook)                          | `pay_obligations` (handled in `services/pay`, not traced)                        |

## Who may cause each transition

- Staff with `payments:write`: any amount up to the remaining total.
- Player: indirectly, by cancelling inside the policy window (`cancelPlayerBooking` refunds event registrations automatically when before the cutoff and not non-refundable).
- Member: by cancelling a membership whose policy is `prorated` or `full-within-window`.
- Super admin: `super-admin-people-service.ts`.
- System: session cancelled by the club or under the minimum (`catalog-participation.ts`, `services/participation/engine.ts`).

## Invariants

1. Refunds never exceed the order total (code check on `pending`+`succeeded`; not locked; Stripe is the backstop).
2. Disposition and credit columns are consistent (DB check).
3. One `refund_records` row per Stripe refund (DB unique).
4. Credit packs are refunded in full and only if untouched (code).
5. Every Stripe refund has a `refund_records` row: not enforced (gaps 1 and 4).

## Terminal states

succeeded, failed. `pending` is terminal in practice (gap 2).

## Timeouts and background jobs

None. Automatic refund cutoff for events: `freeCancellationHours` from `event_blueprints.registration_settings.smartRules`, default 24 h (`cancelPlayerBooking`).

## What the user sees

| State           | Player web                                                                 | Player native          | HQ                                     | Pro           |
| --------------- | -------------------------------------------------------------------------- | ---------------------- | -------------------------------------- | ------------- |
| submitted       | "Your refund was submitted automatically…" (`cancelPlayerBooking` message) | same text from the API | refund result status                   | not inspected |
| review-required | "The automatic refund needs organizer attention."                          | same                   | no queue found for these               | not inspected |
| failed          | none for the player                                                        | none                   | status `failed` on the mutation result | none          |

## Interactions with other machines

- Orders: status set in the final batch.
- Credits: restore, issue, reverse.
- Bookings: `cancelCourtBooking`, `cancelPlayerBooking` cancel first, refund second, separate statements.
- Held purchases: release of a credit-held order goes through this function with a synthetic player actor.
- Duna Pay funds: `synchronizeMoneyRefund`.

## If implicit: the explicit machine it should be

One refund record created `requested` before the Stripe call (so a crash is visible), moved to `pending`/`succeeded`/`failed` by the response and then by the `refund.updated` webhook keyed on `stripe_refund_id`; a declared list of reversals per order kind executed by one function, replacing the per-caller cancel-then-refund sequences.

## Gaps and risks noticed

1. **Fixed (G2).** The record is written as `pending` before the processor is asked; a crash is resumed by the same key and never refunds twice. Test: `money-findings.integration.test.ts` "G2: a crash after the processor call…". Before: money left before the record existed. A crash or thrown error between step 4 and step 8 (the journal step can throw) leaves a Stripe refund with no `refund_records` row and an order still `paid`. A retry with a new request id passes the sum check and refunds again up to the Stripe limit. Money loss. Confirmed in code (ordering); crash is possible.
2. **Fixed (G2).** The refund webhook resolves a Duna record (by the record id in the refund's metadata, or the refund id). Before: `pending` refunds were never resolved: `synchronizeMoneyRefund` does not read or write `refund_records`. A refund that later fails at the bank stays `pending`, still counts against the refundable balance, and the order stays `refunded`. Wrong result. Confirmed in code.
3. **Fixed (G2).** `synchronizeMoneyRefund` stores the processor's amount and status per refund id in `processor_refunds` (newest event wins) and sets the fund's refunded total to the sum of that payment's pending and succeeded refunds: replays and `refund.failed` change nothing, partial refunds add up. Test: "G2: staff refund 40 of a 100 order…". Before: it added the refund amount on every `refund.*` event (dedup is per event id, not per refund id), so `refund.created` + `refund.updated` double-count, and a `refund.failed` is counted as money refunded. Wrong result in club balances. Confirmed in code.
4. A refund made in the Stripe dashboard changes only the fund schedule: order, fulfilment, registration and `refund_records` are untouched. Surfaces disagree. Confirmed in code.
5. Player cancels a paid court: `cancelPlayerBooking` sets the booking `cancelled` and returns `review-required`; no refund is attempted even though the booking stores `policy_snapshot.refundBeforeHours`, and no staff task is created. Stuck user. Confirmed in code.
6. `cancelPlayerBooking` swallows a refund error (`catch {}`) and reports `review-required`; nothing is logged or queued. Stuck. Confirmed in code.
7. Refund of a membership or plan order does not stop its subscription; a plan order usually cannot be refunded at all (no PaymentIntent on the order; see payment-plans.md gap 4). Money loss / stuck staff. Confirmed in code.
8. No order status guard: the function does not check the order is `paid`. Stripe rejects most misuse; a `pending` native order with an authorised intent is an untested case. Possible.
9. Two refund code paths (`refundOrganizationOrder` and membership cancellation) write different tables: the membership path writes no `refund_records` row. Reports that read only `refund_records` miss it. Confirmed by search.
