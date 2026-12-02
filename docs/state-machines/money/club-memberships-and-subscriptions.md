# Club memberships and subscriptions (Stripe)

**Kind today:** implicit (a free-text `memberships.status` that mirrors Stripe's subscription status, plus timestamps and flags). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `memberships.status` (varchar, no CHECK; holds whatever Stripe sends: `incomplete`, `incomplete_expired`, `trialing`, `active`, `past_due`, `unpaid`, `canceled`, `paused`, or `unknown`), `current_period_starts_at/ends_at`, `paused_until`, `pause_months_used` (0..4, DB check), `cancel_at_period_end`, `trial_ends_at`, `initial_term_ends_at`, `cancellation_requested_at`, `cancellation_effective_at`, `stripe_subscription_id` (unique), `stripe_subscription_schedule_id`, `subscription_policy_snapshot`.
- `membership_tiers` (`organization_id` null = Duna Premium tier), `membership_policy_acceptances`, `membership_invoice_transactions.status` (`paid`, `failed`, refund statuses).
- Writers: `packages/api/src/workflows.ts` `synchronizeMembership`, `markMembershipPaymentFailed`, `applyMembershipCycleBenefits`; `membership.ts` `changeOrganizationMembership`, `changeDunaPlusMembership`; `payments.ts` `cancelMembershipSubscription`, `resumeMembershipSubscription`, `ensureMembershipSubscriptionSchedule`.
- Readers: `catalog-checkout.ts` `hasOrganizationMembership`, `membershipIncludedOffer`; `court-checkout.ts` `hasOrganizationMembership`; `membership.ts` `getDunaPlusEntitlement`; `organization-membership-policy.ts` `organizationHasActiveMembershipOffer`.
- Core: `packages/core/src/membership-plans.ts` and the other `membership-*.ts` files (plan and policy definitions; not state).

## States

| State                                  | Meaning                                      | Data                                                     |
| -------------------------------------- | -------------------------------------------- | -------------------------------------------------------- |
| (order pending)                        | Membership checkout started                  | catalogue order `pending`, no `memberships` row yet      |
| incomplete                             | Subscription created, first payment not done | `status='incomplete'`                                    |
| trialing                               | Free trial                                   | `status='trialing'`, `trial_ends_at`                     |
| active                                 | Paid up                                      | `status='active'`                                        |
| active, cancelling                     | Will end at period or term end               | `cancel_at_period_end=true`, `cancellation_effective_at` |
| paused (Premium only)                  | Billing paused one month                     | `paused_until > now`; Stripe status stays `active`       |
| past_due                               | Renewal failed, Stripe retrying              | `status='past_due'`                                      |
| unpaid / canceled / incomplete_expired | Ended                                        | status                                                   |

## Events

| Event                                           | Source       |
| ----------------------------------------------- | ------------ |
| `customer.subscription.created/updated/deleted` | webhook      |
| `invoice.payment_succeeded`                     | webhook      |
| `invoice.payment_failed`                        | webhook      |
| cancel / resume                                 | member       |
| pause (Premium, max 4 months lifetime)          | member       |
| renewal reminder, policy acknowledgment         | workflow job |

## Transitions

| From                | Event              | Guard                                         | To                        | Side effects                                                                                                                            |
| ------------------- | ------------------ | --------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| any / none          | subscription event | metadata `dunaPersonId`; price maps to a tier | whatever the payload says | upsert by subscription id; schedule for an initial term; reminder job; trial settles its order; fulfilment set `fulfilled` or `pending` |
| active              | invoice failed     |                                               | past_due                  | `membership_invoice_transactions` failed (club tiers)                                                                                   |
| any                 | invoice paid       | membership row exists (else throw and retry)  | unchanged                 | tax and fee withheld, renewal order + payment rows, cycle credits issued                                                                |
| active              | cancel             | policy                                        | cancelling or canceled    | Stripe update or cancel; optional refund (`full-within-window`, `prorated`)                                                             |
| cancelling / paused | resume             |                                               | active                    | Stripe update                                                                                                                           |
| active              | pause              | `pause_months_used < 4`                       | paused                    | Stripe `pause_collection` with `resumes_at`                                                                                             |

## Who may cause each transition

Member (own membership); webhook; workflow jobs. Guardian or staff actions on a member's subscription: not found.

## Invariants

1. One row per Stripe subscription (DB unique). 2. A subscription never changes person (code: throws "bound to a different Duna person"). 3. Pause months 0..4 (DB check). 4. Stored state equals Stripe's latest state: not enforced (gap 1). 5. A person has at most one live membership per club: not enforced by the schema.

## Terminal states

`canceled`, `incomplete_expired`, `unpaid` (Stripe may still revive `unpaid`).

## Timeouts and background jobs

- Reminder job `membership.renewal-reminder` at period or trial end minus `renewalReminderDays` (clamped 15..45 days for annual or 12-month terms, 3..21 for trials over 31 days): `synchronizeMembership`.
- Dunning: Stripe's retry schedule only. No Duna grace period: `past_due` is simply not `active`.
- No job closes memberships whose `current_period_ends_at` has passed without a webhook.

## What the user sees

| State                        | Player web                                                                                                                       | Player native  | HQ            | Pro  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------- | ---- |
| activating                   | "Membership paid. Activating your club access…" polls 18 times, then "still activating. Refresh…" (`catalog-checkout-panel.tsx`) | bundle outcome | not inspected | none |
| active / cancelling / paused | settings page (not inspected in detail)                                                                                          | not inspected  | not inspected | none |
| past_due                     | no dedicated state found                                                                                                         | not inspected  | not inspected | none |

## Interactions with other machines

- Orders: trial start calls `projectSubscriptionOrderPaid`; each paid renewal inserts a `paid` order (`applyMembershipCycleBenefits`).
- Held purchases: a paid membership order settles them.
- Credits: cycle credits through `issueOrganizationCredits`.
- Duna Premium: the same table and handlers, tier with no organisation.
- Payment plans: same `invoice.*` events, checked first.

## If implicit: the explicit machine it should be

An enum `membership_status` (`pending-payment`, `trialing`, `active`, `paused`, `past-due`, `cancelling`, `ended`) derived in one function from the Stripe payload, with `last_event_at` stored and compared so older events are ignored. Fields set today: `status`, period dates, `paused_until`, `cancel_at_period_end`, `trial_ends_at` by `synchronizeMembership`; `status='past_due'` by `markMembershipPaymentFailed`; `paused_until`, `pause_months_used`, `cancel_at_period_end` by `changeDunaPlusMembership`; cancellation timestamps by `changeOrganizationMembership`.

## Gaps and risks noticed

1. No ordering guard. `synchronizeMembership` writes the payload of whichever event is processed last; it never compares `event.created` with what is stored. Jobs run concurrently and failed ones retry after up to 15 minutes. Scenario: `subscription.updated` (active) fails once, `subscription.deleted` is processed, the retry then writes `active` back: a cancelled member keeps access until some later event. Wrong result. Confirmed in code (no guard); ordering possible.
2. `markMembershipPaymentFailed` sets `past_due` unconditionally. If it is processed after the recovery `subscription.updated`, the member stays `past_due` (no access) although paid; `applyMembershipCycleBenefits` does not set the status back. Stuck until the next subscription event. Possible.
3. For any non-active status, `synchronizeMembership` sets the catalogue fulfilment to `pending` with `fulfilledAt = null`, including on `canceled`. A cancelled membership shows as a pending purchase. Confusing. Confirmed in code.
4. `status` has no constraint and can be `unknown`. Readers compare to literal lists that differ: entitlement uses `active`,`trialing`; `connectedMembership` uses five values; the Premium checkout guard treats everything except `cancelled`/`canceled`/`incomplete_expired` as "already exists", so a person stuck in `incomplete`, `unpaid` or `paused` cannot start a new Premium checkout on the web. Stuck user. Confirmed in code (`router.ts` `player.startDunaPlusCheckout`).
5. Pause is Premium-only and writes `paused_until` locally right after the Stripe call; the following webhook overwrites it from `pause_collection.resumes_at`. Two writers of one field. Possible mismatch.
6. `invoice.payment_succeeded` before the membership row exists throws and retries (documented in a comment). After 8 attempts the cycle's credits and renewal order are lost with no alert. Possible.
7. Refunding the membership's order through `refundOrganizationOrder` does not cancel the subscription, and cancelling does not go through `refund_records`. See refunds.md gaps 7 and 9.
