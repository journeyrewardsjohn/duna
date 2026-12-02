# Duna Pay onboarding (Stripe Connect account) and payouts

**Kind today:** mixed (explicit six-value `organization_pay_accounts.status`, derived by a pure function; a second, older boolean on `organizations` gates checkout). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `organization_pay_accounts.status` (`not-started`, `in-progress`, `verifying`, `action-needed`, `restricted`, `ready`), `charges_enabled`, `payouts_enabled`, `card_payments_active`, `requirements_due`, `requirements_due_by`, `disabled_reason`, `bank_status` (`missing`, `pending`, `verified`, `errored`), `onboarding_method` (`hosted`, `embedded`), `first_payout_not_before`, `sales_suspended_at`, `closure_notice_at`, `synced_at`. DB check: `ready` requires charges and payouts enabled. `packages/db/src/schema/pay.ts`.
- `organizations.stripe_account_id`, `stripe_account_type`, `stripe_charges_enabled`, `stripe_tax_enabled`, `tax_registration_status`.
- Staff: `staff_connected_accounts.status` (same six), `staff_contractor_payouts.status` (`pending`, `processing`, `paid`, `failed`, `cancelled`). `packages/db/src/schema/team-payouts.ts`.
- Club payouts: `payouts.status` (varchar, Stripe's value), `payment_fund_schedules.status` (`pending-clearance`, `held`, `available`, `payout-pending`, `paid-out`, `partially-refunded`, `refunded`, `disputed`).
- Card-present collections: `operator_payment_collections.status` (`created`, `awaiting-reader`, `processing`, `succeeded`, `declined`, `failed`, `cancelled`) in `operator-payments.ts` (not traced further).
- Writers: `packages/api/src/services/pay/account.ts` `syncPayAccount`, `derivePayAccountStatus`; `workflows.ts` `synchronizeConnectAccount`; `payments.ts` `createConnectOnboarding`, `createConnectAccountSession`, `retrieveConnectAccountFacts`; `money-service.ts` `synchronizeMoneyPayout`, `processAutomaticOrganizationPayouts`, `createManualOrganizationPayout`, `releaseEligibleFunds`.
- Pure helpers: `stripe-connect.ts` `connectAccountMoneyReady`, `connectAccountSupportsOnBehalfOf`. Setup checklist: `organization-setup.ts` `getOrganizationSetupReadiness` (six steps, one of them payments). `organization-onboarding.ts` provisions the organisation and plan choice (no pay status).

## States

| State         | Meaning                               | Rule (`derivePayAccountStatus`)                         |
| ------------- | ------------------------------------- | ------------------------------------------------------- |
| not-started   | No connected account                  | no facts                                                |
| restricted    | Past-due requirements or disabled     | `pastDue` not empty or `disabledReason` (checked first) |
| in-progress   | Account exists, details not submitted | `!detailsSubmitted`                                     |
| action-needed | Requirements due now                  | `currentlyDue` not empty                                |
| ready         | Can charge and pay out                | charges and payouts enabled                             |
| verifying     | Submitted, processor checking         | otherwise                                               |

Fallback when no synced row exists (`loadPayAccount`): `verifying` if `organizations.stripe_charges_enabled`, else `in-progress` if an account id exists, else `not-started`.

## Events

| Event                                                         | Source         |
| ------------------------------------------------------------- | -------------- |
| start / continue onboarding (hosted link or embedded session) | owner          |
| `account.updated`                                             | webhook        |
| manual sync                                                   | staff / system |
| `payout.*`                                                    | webhook        |
| automatic payout run                                          | cron           |

## Transitions

| From           | Event                                    | Guard                            | To                         | Side effects                                                                                                                                                                                                          |
| -------------- | ---------------------------------------- | -------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| not-started    | create account                           | owner                            | in-progress                | `stripe_account_id` stored                                                                                                                                                                                            |
| any            | `account.updated`                        | account maps to the organisation | derived                    | step 1 batch: `organizations.stripe_charges_enabled`, `stripe_tax_enabled`, `tax_registration_status`, audit; step 2 `syncPayAccount` (reads Stripe again, upserts the row); step 2 failure is reported and swallowed |
| ready          | requirement falls due / account disabled |                                  | action-needed / restricted |                                                                                                                                                                                                                       |
| payout pending | `payout.paid`                            |                                  | paid                       | funds `paid-out`                                                                                                                                                                                                      |
| payout pending | `payout.failed` / `canceled`             |                                  | failed / canceled          | `returnFailedPayoutTranches`; funds back to `available`                                                                                                                                                               |

## Who may cause each transition

Owner (onboarding); staff with `payments:write` (manual payout, settings); webhook; cron.

## Invariants

1. `ready` implies charges and payouts enabled (DB check). 2. Bank last four is four digits (DB check). 3. An organisation maps to one connected account (code: throws on a conflicting id). 4. Checkout is refused unless `organizations.stripe_account_id` and `stripe_charges_enabled` are set (code in `startCatalogCheckout`; same idea in the other checkouts). 5. The two status sources agree: not enforced (gap 1).

## Terminal states

None.

## Timeouts and background jobs

- `/api/cron/money-payouts` hourly (`apps/hq/vercel.json`): automatic payouts.
- `/api/cron/money-reconciliation` every 10 min: lineage and balances, fund release.
- `requirements_due_by` is stored and shown; nothing acts on it.

## What the user sees

| State     | Player web                                                              | Player native           | HQ                                                                                                  | Pro           |
| --------- | ----------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------- | ------------- |
| not ready | "This organization is not ready to accept online payments." at checkout | same error from the API | six-status account view (`loadPayAccount`) and the setup step "complete secure payout verification" | not inspected |
| ready     | checkout works                                                          | checkout works          | ready                                                                                               | not inspected |

## Interactions with other machines

- Orders: checkout gate reads `organizations.stripe_charges_enabled`, not `organization_pay_accounts.status`.
- Organisation billing: fee metadata is synced to this account.
- Refunds and disputes: `payment_fund_schedules.status` is written by payout, refund and dispute handlers independently.

## If implicit: the explicit machine it should be

Make `organization_pay_accounts.status` the only gate, written in the same statement as the organisation flags, and drop the boolean as a decision input. Today `stripe_charges_enabled` is set by `synchronizeConnectAccount` from the webhook payload (`connectAccountMoneyReady`: charges and payouts both enabled) and read by `startCatalogCheckout`, `loadPayAccount` and the setup checklist; the status row is set by `syncPayAccount` from a fresh Stripe read.

## Gaps and risks noticed

1. Two sources of "can sell". The boolean comes from the webhook payload; the status row from a second API read whose failure is swallowed. Scenario: the second read fails; checkout opens (boolean true) while HQ still shows `verifying` or `in-progress`, or the reverse after a restriction. Surfaces disagree. Confirmed in code.
2. `restricted` or `action-needed` with charges still enabled does not stop sales; `sales_suspended_at` and `closure_notice_at` exist but no writer was found in the files read. Possible; not confirmed.
3. No ordering guard on `account.updated`: the boolean is taken from whichever event is processed last. Possible.
4. `payment_fund_schedules.status` has three independent writers with no precedence: `synchronizeMoneyPayout` sets `available` for every fund on a failed payout (even one since refunded or disputed); `synchronizeMoneyRefund` sets `refunded` over `paid-out`; `synchronizeMoneyDispute` sets `disputed` or recomputes on a win. Scenario: refund, then the payout that contained the fund fails: the fund is `available` again and can be paid out. Money loss. Possible, not confirmed.
5. `payouts.status` is free text from Stripe with no constraint; `synchronizeMoneyPayout` returns silently when the payout id is unknown (a payout created outside Duna). Confusing.
6. `staff_connected_accounts` and `staff_contractor_payouts`: no writer found under `packages/api/src` by name search. Likely schema ahead of code. Not confirmed (services directory not fully searched).
7. `requirements_due_by` has no reminder or deadline action. Missing timeout. Confirmed by search in the files read.
