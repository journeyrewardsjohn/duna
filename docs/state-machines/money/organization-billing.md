# Organisation billing (the club's own Duna plan and website add-on)

**Kind today:** implicit (free-text Stripe status on `organizations`, combined with `plan` and an admin override at read time). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `organizations.plan` (default `coach`; plan ids `coach`, `small-club`, `club`: `packages/core/src/organization-plans.ts`), `admin_plan_override` (CHECK: those three or null), `stripe_subscription_id`, `stripe_subscription_status` (varchar, mirrors Stripe), `plan_billing_interval`, `plan_current_period_starts_at/ends_at`, `plan_cancel_at_period_end`, discount columns, `stripe_fee_metadata_status` (`not-connected`, `pending`, `synced`, `failed`).
- Writers: `packages/api/src/workflows.ts` `synchronizeOrganizationSubscription`, `markMembershipPaymentFailed` (organisation branch), `applyMembershipCycleBenefits` (organisation branch); `organization-billing.ts` `updateOrganizationPlanPolicy`, `updateOrganizationCommissionOverride`, `synchronizeOrganizationFeeMetadata`, `startOrganizationPlanCheckout`, `openOrganizationBillingPortal`; `payments.ts` `createOrganizationPlanCheckout`, `updateOrganizationPlanSubscription`.
- The read rule: `organization-billing.ts` `effectiveOrganizationPlan`, `organizationSubscriptionIsActive`, `resolveOrganizationPlanPolicy`, `resolveOrganizationCommissionPolicy`.
- Website add-on: `website-billing.ts` `startWebsiteCheckout`, `cancelWebsiteSubscription`, `processWebsiteStripeEvent` (runs first for every Stripe event), credit reserve / settle / release (`reserveWebsiteCredits`, `settleWebsiteCredits`, `releaseWebsiteCredits`).

## States

| State            | Meaning                | Data                                                                   |
| ---------------- | ---------------------- | ---------------------------------------------------------------------- |
| free (coach)     | No paid plan           | `plan='coach'`                                                         |
| paid, active     | Paid plan in force     | `plan` paid and status `active` or `trialing`                          |
| paid, cancelling | Ends at period end     | `plan_cancel_at_period_end=true`                                       |
| paid, past due   | Invoice failed         | status `past_due`; effective plan drops to `coach` at once             |
| ended            | Subscription cancelled | status `canceled`; `plan` keeps its paid value; effective plan `coach` |
| overridden       | Super admin set a plan | `admin_plan_override` not null; ignores Stripe                         |

Effective plan = override, else `coach` if `plan='coach'`, else `plan` when the status is `active`/`trialing`, else `coach`.

## Events

| Event                                                                                                     | Source      |
| --------------------------------------------------------------------------------------------------------- | ----------- |
| start plan checkout, open billing portal                                                                  | owner       |
| `customer.subscription.created/updated/deleted` (metadata `product='duna-hq'` or a known subscription id) | webhook     |
| `invoice.payment_failed` / `invoice.payment_succeeded`                                                    | webhook     |
| plan override, discount, commission override                                                              | super admin |

## Transitions

| From         | Event                         | Guard                                                                     | To                    | Side effects                                                                                             |
| ------------ | ----------------------------- | ------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------- |
| free         | checkout + subscription event | price maps to a plan; organisation not bound to another live subscription | paid, active          | plan, status, period written; audit                                                                      |
| paid, active | invoice failed                |                                                                           | past due              | fee metadata set `pending` and re-synced to the connected account: Free-plan transaction pricing applies |
| past due     | invoice paid                  | status was `past_due`/`unpaid`/`incomplete`                               | paid, active          | fee metadata re-synced                                                                                   |
| paid         | subscription deleted          |                                                                           | ended                 | status written                                                                                           |
| any          | override set / cleared        | super admin                                                               | overridden / computed |                                                                                                          |

## Who may cause each transition

Owner (checkout, portal); super admin (override, discount, commission); webhook.

## Invariants

1. Override is one of the three plans (DB check). 2. Discount columns are consistent (DB check). 3. An organisation is bound to one live subscription (code: throws "bound to another subscription"). 4. Fees charged on a sale match the effective plan: depends on `stripe_fee_metadata_status` reaching `synced` (not enforced; `failed` exists).

## Terminal states

None: an ended organisation can subscribe again.

## Timeouts and background jobs

None found for plan state. Stripe's dunning decides when `past_due` becomes `canceled`. `/api/cron/websites` exists for the website product (not traced).

## What the user sees

| State | Player web                                    | Player native | HQ                               | Pro           |
| ----- | --------------------------------------------- | ------------- | -------------------------------- | ------------- |
| any   | none (affects the service fee the buyer pays) | none          | billing settings (not inspected) | not inspected |

## Interactions with other machines

- Orders: commission and fees at checkout read the effective plan (`resolveOrganizationCommissionPolicy` in `checkout.ts`, `court-checkout.ts`, `catalog-checkout.ts`).
- Duna Pay onboarding: fee metadata is written to the connected account.
- Memberships: shares the `customer.subscription.*` and `invoice.*` handlers; the organisation branch is chosen first by subscription id.

## If implicit: the explicit machine it should be

`organization_plan_status` enum (`free`, `trialing`, `active`, `past-due`, `cancelling`, `ended`, `overridden`) written by one function, with the last Stripe event time stored. Fields set today: `plan`, `stripe_subscription_status`, period, `plan_cancel_at_period_end` in `synchronizeOrganizationSubscription`; `stripe_subscription_status='past_due'` in `markMembershipPaymentFailed`; `'active'` in `applyMembershipCycleBenefits`; override in `updateOrganizationPlanPolicy`.

## Gaps and risks noticed

1. No grace: one failed invoice moves the club to Free-plan fees immediately (audit text says so). Buyers and the club see different fees mid-dunning. Confusing; by design, confirmed in code.
2. No ordering guard, same as memberships: `markMembershipPaymentFailed` sets `past_due` and `applyMembershipCycleBenefits` only restores `active` when the stored status is one of three values; a late `subscription.updated` can overwrite either. Possible.
3. `plan` keeps the paid value after cancellation; anything that reads `organizations.plan` directly instead of `effectiveOrganizationPlan` shows the wrong plan. Not audited; possible.
4. `stripe_fee_metadata_status='failed'` has no retry found; the connected account keeps old fee metadata. Wrong fees. Possible, not confirmed.
5. `applyMembershipCycleBenefits` sets status `active` from an invoice event without checking the subscription is not already `canceled` (the guard list is `past_due`, `unpaid`, `incomplete`, so `canceled` is safe; `incomplete` paid by a first invoice becomes `active` before the subscription event). Low risk.
6. Website add-on is handled before everything else for every Stripe event (`processWebsiteStripeEvent` returns true to stop further handling); a mis-classified event would skip the membership or order handler. Not traced; possible.
