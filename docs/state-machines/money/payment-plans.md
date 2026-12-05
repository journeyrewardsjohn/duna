# Payment plans (instalments)

**Kind today:** explicit (two status columns with CHECK constraints), driven by Stripe subscription invoices. **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `payment_schedules.status` (`scheduled`, `active`, `past-due`, `completed`, `cancelled`, `refunded`), `kind` (`installment`, `membership`), `paid_minor`, `refunded_minor`, `stripe_subscription_id`, `stripe_subscription_schedule_id`, `order_id` (unique).
- `payment_schedule_installments.status` (`scheduled`, `processing`, `paid`, `failed`, `refunded`, `cancelled`), `sequence`, `due_at`, `stripe_invoice_id` (unique), `attempt_count`, `failure_message`.
- Writers: `packages/api/src/payment-schedules.ts` `createInstallmentPaymentSchedule`, `attachInstallmentSubscription`, `recordInstallmentPayment`, `markInstallmentFailed`; `workflows.ts` `projectSubscriptionOrderPaid` (caps the subscription, adjusts first instalment for tax), `applyCatalogInstallmentInvoice`, `markMembershipPaymentFailed`; `payments.ts` `capCatalogInstallmentSubscription`.
- Readers: `payment-schedules.ts` `loadCustomerPaymentSchedule(s)`; `catalog-checkout.ts` `getCatalogCheckoutStatus`; `apps/web/components/checkout/catalog-checkout-panel.tsx`.

## States

| Schedule state      | Meaning                                            | Data                                                        |
| ------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| scheduled           | Created at checkout start, not yet paid            | default                                                     |
| active              | Subscription attached, instalments being collected | `attachInstallmentSubscription`, `recordInstallmentPayment` |
| past-due            | An instalment invoice failed                       | `markInstallmentFailed`                                     |
| completed           | `paid_minor ≥ total_minor`                         | `recordInstallmentPayment`                                  |
| cancelled, refunded | In the CHECK; no writer found                      | none                                                        |

| Instalment state                | Data                       |
| ------------------------------- | -------------------------- |
| scheduled                       | default                    |
| paid                            | `recordInstallmentPayment` |
| failed                          | `markInstallmentFailed`    |
| processing, refunded, cancelled | no writer found            |

## Events

| Event                                                                          | Source  |
| ------------------------------------------------------------------------------ | ------- |
| start checkout with `paymentOption='installments'` (2 to 24 payments, monthly) | user    |
| `checkout.session.completed` (subscription) or native first invoice paid       | webhook |
| `invoice.payment_succeeded`                                                    | webhook |
| `invoice.payment_failed`                                                       | webhook |
| Stripe retries the invoice (Stripe's own dunning)                              | Stripe  |

## Transitions

| From              | Event                   | Guard                          | To                 | Side effects                                                                           |
| ----------------- | ----------------------- | ------------------------------ | ------------------ | -------------------------------------------------------------------------------------- |
| (none)            | checkout start          | count 2..24                    | scheduled          | rows for every instalment; first = instalment + service fee                            |
| scheduled         | first charge settled    | subscription id present        | active             | Stripe subscription capped to N payments (key `installment-cap:<orderId>`); order paid |
| active / past-due | invoice paid            | instalment found               | active / completed | `payments` row (`stripe-installment`), lineage, fund schedule, journal                 |
| active            | invoice failed          | first `scheduled` instalment   | past-due           | instalment `failed`, `attempt_count + 1`, message                                      |
| past-due          | same invoice later paid | instalment found by invoice id | active / completed | instalment `paid`                                                                      |

## Who may cause each transition

Player starts the plan. Everything after is webhook-driven. No staff or player action exists to cancel a plan, pay an instalment early, or change the card other than the Stripe billing portal (`membership.ts` `openPlayerBillingPortal`, not verified for instalment subscriptions).

## Invariants

1. One schedule per order (DB unique). 2. One instalment per (schedule, sequence) and per Stripe invoice (DB unique). 3. `paid_minor ≤ total_minor` (DB check). 4. The Stripe subscription ends after N invoices (Stripe subscription schedule; set once in `projectSubscriptionOrderPaid`). 5. Every paid invoice marks exactly one instalment paid: not held (gap 1).

## Terminal states

completed. (`cancelled` / `refunded` unreachable.)

## Timeouts and background jobs

None in Duna. Retries of a failed invoice are Stripe's. There is no reminder, no end of grace, and no rule for what happens to the purchase when an instalment stays unpaid.

## What the user sees

| State     | Player web                                                                     | Player native                                                       | HQ            | Pro  |
| --------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------- | ---- |
| active    | schedule card "Automatic", per-instalment chips (`catalog-checkout-panel.tsx`) | charge shows "payment 1 of N" at purchase; later view not inspected | not inspected | none |
| past-due  | "Needs attention" chip; instalment "failed"                                    | not inspected                                                       | not inspected | none |
| completed | paid total                                                                     | not inspected                                                       | not inspected | none |

## Interactions with other machines

- Orders: the order becomes `paid` on the first instalment only (`projectSubscriptionOrderPaid`). Later failures never change the order or the fulfilment.
- Club memberships: both use `invoice.*` events; `applyMembershipCycleBenefits` tries the schedule first, then memberships.
- Refunds: none (gap 4).

## If implicit: the explicit machine it should be

Already explicit. Missing transitions to add: `past-due → defaulted` (with what is revoked), `active → cancelled` (staff or buyer), `* → refunded`, and an instalment `processing` state if it is to be kept.

## Gaps and risks noticed

1. **Fixed (G1).** An invoice with no instalment of its own now pays the next instalment still due, in order; the instalment and the schedule's `paid_minor` move together in one statement that only acts on an unpaid instalment, so replays and concurrent events count it once, and a failed instalment paid on retry is the one marked paid. Test: `money-findings.integration.test.ts` "G1: a family on a four-part plan…". Rows written before the fix are listed (read only) by `packages/api/scripts/money-findings-diagnostic.ts`. Before the fix: a normally paid instalment was never marked paid. `recordInstallmentPayment` looks the instalment up by `stripe_invoice_id` whenever an invoice id is passed, and `applyCatalogInstallmentInvoice` always passes one; an instalment only carries an invoice id after a failure. So the lookup returns nothing, the function finds the `payments` row the caller inserted a few lines earlier and returns that payment's id as the "instalment id". Scenario: a 4-payment plan, all four paid on time: all four instalments stay `scheduled`, `paid_minor` stays 0, the schedule never reaches `completed`. Wrong result. Confirmed by reading the code (`payment-schedules.ts` `recordInstallmentPayment`; `workflows.ts` `applyCatalogInstallmentInvoice`); not executed.
2. Following from 1: that payment id is passed as `installmentId` to `recordPaymentFundSchedule`, which writes it to `payment_fund_schedules.installment_id`, a foreign key to `payment_schedule_installments`. The insert should fail, so the `invoice.payment_succeeded` job would retry 8 times and end `failed`, leaving lineage, fund schedule and journal unwritten for instalment money. Money records lost. Confirmed by reading; not executed.
3. Following from 1: `getCatalogCheckoutStatus.complete` requires `paymentSchedule.paidMinor > 0`, so the hosted return page never reports an instalment purchase as complete. Stuck user. Confirmed by reading.
4. Refund of a plan order: `refundOrganizationOrder` needs `orders.stripe_payment_intent_id`; a hosted subscription checkout never sets it, so it throws "This order has no original payment to refund". Even where it works it does not stop the subscription, so later instalments keep charging. `refunded_minor` has no writer. Money loss / stuck staff. Confirmed in code.
5. Default: after `past-due` nothing ever revokes the registration, booking or membership, and nothing moves the schedule out of `past-due` if Stripe gives up and cancels the subscription (`customer.subscription.deleted` is routed to `synchronizeMembership`, which does not look at schedules). Wrong result. Confirmed that no handler exists.
6. `markInstallmentFailed` always picks the first `scheduled` instalment. On a second failed attempt of the same invoice the first instalment is already `failed`, so it takes the next one and writes the same `stripe_invoice_id` to it, which the unique index should reject (job fails), or, for a different invoice, marks the wrong instalment. Wrong result. Confirmed by reading; not executed.
7. Event order: an `invoice.payment_succeeded` processed before `checkout.session.completed` finds no schedule by subscription id and falls through to the membership branch, which throws "not synchronized yet" and retries. Works by retry; fragile. Confirmed in code.
