# Credits, credit packs, wallets and the ledger

**Kind today:** mixed (explicit statuses on wallets, grants and journals; "reserved" credits are implicit). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- Club credits: `organization_wallets.status` (`active`, `frozen`, `closed`) and `cached_available_credits`; `organization_credit_grants.status` (`active`, `exhausted`, `expired`, `reversed`), `remaining_credits`, `expires_at`; `organization_credit_applications.restored_at`; `family_credit_transfers` (unique idempotency key). `packages/db/src/schema.ts`.
- Ledger: `ledger_journals.status` (`journal_status`: `draft`, `posted`; DB check ties `posted` to `posted_at`), `ledger_entries`, `ledger_accounts`.
- Money wallet: `wallet_accounts.kyc_status`, `wallet_ledger.kind` (`wallet_entry_kind`: `load`, `booking`, `refund`, `prize`, `coach-earning`, `withdrawal`, `affiliate`, `adjustment`, `chargeback`) and `wallet_ledger.status` (`ledger_status`: `pending`, `available`, `complete`, `held`, `reversed`).
- Writers: SQL `duna_redeem_organization_credits` (`packages/db/drizzle/0031_open_morgan_stark.sql`), `duna_transfer_family_credits`, `duna_operator_wallet_cash_payment` (`0049_melodic_ink.sql`); `packages/api/src/catalog-checkout.ts` `redeemCreditsForCatalogOrder`; `catalog-service.ts` `issueOrganizationCredits`, `restoreRedeemedOrganizationCredits`, `reverseUnusedCreditPackGrant`; `family-wallet.ts` `transferFamilyCredits`; `catalog-participation.ts` (restores credits on a cancelled session).
- Readers: `credit-packs.ts` `loadCreditPacks`; `family-wallet.ts` `loadFamilyWallets`; `packages/core/src/wallet.ts` `foldWalletLedger`, `authorizeWalletSpend`.
- Prediction credits are a separate ledger (`prediction_credit_accounts`, `prediction_credit_ledger`) and do not share these tables.

## States

Credit grant:

| State     | Meaning                  | Data                                                                          |
| --------- | ------------------------ | ----------------------------------------------------------------------------- |
| active    | Has credits to spend     | `status='active'`, `remaining_credits > 0`                                    |
| exhausted | Fully spent              | set inside `duna_redeem_organization_credits`                                 |
| expired   | Past `expires_at`        | enum value; no writer found. Expiry is applied only as a filter at redemption |
| reversed  | Pack refunded before use | `reverseUnusedCreditPackGrant`                                                |

Credit "hold" (implicit): reserved = redeemed into an order that is not yet fulfilled (held purchase). Captured = that order's fulfilment is completed. Released = `restoreRedeemedOrganizationCredits` sets `restored_at` on the applications and adds the credits back.

Journal: `draft` → `posted` (posting function in `0029_nervous_tombstone.sql` refuses a non-draft journal).

Money wallet entry: `pending`, `available`, `complete`, `held`, `reversed`; balance fold in `foldWalletLedger` (`available` + `complete` are spendable, `reversed` ignored).

## Events

| Event                                                      | Source                              |
| ---------------------------------------------------------- | ----------------------------------- |
| buy a credit pack (order paid)                             | webhook → `fulfillPaidCatalogOrder` |
| staff issues credits / refund as credit                    | staff (`issueOrganizationCredits`)  |
| spend credits at checkout                                  | user                                |
| restore credits (refund, released hold, cancelled session) | staff / system                      |
| refund an unused pack                                      | staff                               |
| guardian transfers credits to a child                      | guardian                            |

## Transitions

| From               | Event                      | Guard                                                                 | To                 | Side effects                                                                     |
| ------------------ | -------------------------- | --------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------- |
| (none)             | pack paid / credits issued |                                                                       | grant active       | journal posted, `cached_available_credits` + n                                   |
| active             | redeem                     | wallet `active`, cached ≥ n, enough unexpired grants, order `pending` | active / exhausted | one SQL function: journals, applications, grant rows, wallet cache, order `paid` |
| applied            | restore                    | full order amount only                                                | grant credits back | `restored_at` set, wallet cache + n                                              |
| active (untouched) | refund pack                | `remaining = initial`                                                 | reversed           | Stripe refund first, then grant reversed, wallet cache − initial                 |
| guardian wallet    | family transfer            | verified guardian with `canApproveSpending`                           | child wallet       | one SQL function, idempotent by key                                              |

## Who may cause each transition

- Player: redeem own credits. Guardian (adult, verified): transfer to a dependant.
- Staff with `payments:write`: issue, refund, restore.
- Webhook: grant on pack payment. Cron: none found for expiry.

## Invariants

1. `cached_available_credits ≥ 0` (DB check). 2. `0 ≤ remaining_credits ≤ initial_credits` (DB check). 3. A journal is `posted` iff `posted_at` is set (DB check). 4. Redemption is all-or-nothing and locks order, wallet and grants (SQL function). 5. Wallet cache equals the sum of spendable grant credits: not enforced (see gap 1). 6. One family transfer per idempotency key (DB unique).

## Terminal states

Grant: exhausted (until restored), reversed. Journal: posted.

## Timeouts and background jobs

Grant expiry has no job. `/api/cron/money-reconciliation` (every 10 min, `apps/hq/vercel.json`) reconciles Stripe lineage and balances (`money-service.ts` `reconcileStripePaymentLineage`, `reconcileDunaPayBalances`), not credit expiry.

## What the user sees

| State                  | Player web                                                       | Player native | HQ            | Pro           |
| ---------------------- | ---------------------------------------------------------------- | ------------- | ------------- | ------------- |
| balance                | credit count from `cached_available_credits` (`loadCreditPacks`) | same          | not inspected | not inspected |
| expired grant          | none: still counted in the balance                               | same          | not inspected | none          |
| frozen / closed wallet | wallet not found (reads filter `status='active'`)                | same          | not inspected | none          |

## Interactions with other machines

- Orders: redemption marks the order paid in the same SQL transaction.
- Held purchases: credits are debited at hold time, restored on release through `refundOrganizationOrder`.
- Refunds: `refundOrganizationOrder` (`restoresCredits`, `isCreditPack`, `organization-credit` disposition).

## If implicit: the explicit machine it should be

A `credit_holds` row per reservation (`reserved`, `captured`, `released`, with `order_id`, `expires_at`) instead of inferring it from `orders.status='paid'` + `details.awaitingMembershipOrderId` + missing `followOnSettledAt` (read in `catalog-checkout.ts` `releaseHeldCatalogOrder` and `native-checkout.ts` `expireAbandonedCheckouts`). Grant expiry should be a written transition (`active → expired`) that also reduces the wallet cache.

## Gaps and risks noticed

1. Expired credits stay in the displayed balance. The redemption excludes grants with `expires_at ≤ now` but nothing sets `status='expired'` or lowers `cached_available_credits`. Scenario: wallet shows 10 credits, 6 expired; checkout passes the cached check and then fails with `insufficient_unexpired_organization_credits`. Confusing / stuck. Confirmed in code (no writer of `expired`).
2. Two checks of "enough credits" exist: `allocateOrganizationCredits` in `startCatalogCheckout` (given each grant's `expiresAt`) and the SQL function (cached total, then unexpired grants). Screens that show only `cached_available_credits` use neither. Surfaces can disagree. Possible.
3. Pack refund race: `assertUnusedCreditPackIsRefundable` runs before the Stripe refund and `reverseUnusedCreditPackGrant` after, with no lock. Scenario: the buyer spends a credit between the two; money is refunded and the wallet cache is reduced by `initialCredits` with `Math.max(0, …)`. Money loss. Possible, not confirmed.
4. `frozen` and `closed` wallet statuses and the `held` / `pending` money-wallet entry statuses have no writer found in `packages/api/src` (only `duna_operator_wallet_cash_payment` inserts `wallet_ledger` rows). Dead states. Confirmed for TypeScript; SQL functions not exhaustively read.
5. `wallet_entry_kind` values `prize`, `coach-earning`, `withdrawal`, `affiliate`, `chargeback`: no writer found. The money wallet is mostly schema today. Confirmed by search.
