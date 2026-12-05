# Held purchases (bought together with a required membership)

**Kind today:** implicit (no status column; inferred from JSON keys in `catalog_fulfillments.details` plus two orders' statuses and a Stripe authorisation). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- `catalog_fulfillments.details`: `awaitingMembershipOrderId`, `followOnSettledAt`, `followOnReleasedAt`, `paymentMethod`, `creditsApplied`.
- `orders.status` and `orders.expires_at` of the held order; `orders.status` of the membership order; the held order's PaymentIntent (manual capture).
- Writers: `packages/api/src/catalog-checkout.ts` `startMembershipBundleCheckout`, `startCatalogCheckout` (with `awaitingMembershipOrderId`), `settleMembershipFollowOnOrders`, `releaseMembershipFollowOnOrders`, `releaseHeldCatalogOrder`.
- Callers of settle: `workflows.ts` `projectSucceededOrderPayment`, `projectSubscriptionOrderPaid`; `native-checkout.ts` `reconcilePendingOrder`, `expireAbandonedCheckouts`. Callers of release: `workflows.ts` `releaseUnpaidOrder`; `native-checkout.ts` `cancelUnpaidCheckout`, `expireAbandonedCheckouts`.
- Readers: `catalog-checkout.ts` `isHeldForMembership`; `native-checkout.ts` `fulfillmentDetails`, `buildOutcome` (`followOn: "waiting"`, `heldUntil`).
- Client: `apps/player/src/features/clubs/page/use-club-page.ts` `pay`. Doc: `docs/product/native-checkout.md`.

## States

| State                  | Meaning                                                    | Data                                                                                            |
| ---------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| held-card-unauthorised | Held order created, sheet not yet confirmed                | held order `pending`, intent `requires_payment_method`, no settled/released key                 |
| held-card-authorised   | Buyer confirmed the first sheet                            | held order `pending`, intent `requires_capture`                                                 |
| held-credits           | Credits already debited into the held order                | held order `paid`, `paymentMethod='credit'`, no settled/released key                            |
| held-free / held-cash  | Nothing to authorise                                       | held order `pending`, no intent                                                                 |
| settled                | Membership paid; purchase completed (or capture requested) | `followOnSettledAt` set                                                                         |
| released               | Membership not paid; hold undone                           | `followOnReleasedAt` set, fulfilment `cancelled`, order `cancelled` (or `refunded` for credits) |
| orphan-cancelled       | Held order ended by the sweep through `releaseUnpaidOrder` | order `cancelled`, neither key set                                                              |

## Events

| Event                                    | Source                                                  |
| ---------------------------------------- | ------------------------------------------------------- |
| start bundle                             | user (native only; hosted throws `MEMBERSHIP_REQUIRED`) |
| authorise held purchase                  | user (first sheet)                                      |
| membership paid                          | webhook / direct read / sweep                           |
| membership failed, expired, sheet closed | webhook / user / cron                                   |
| held order's own hold expires            | cron                                                    |

## Transitions

| From                 | Event                            | Guard                                                     | To               | Side effects                                                                                                                                                   |
| -------------------- | -------------------------------- | --------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (none)               | start bundle                     | not already a member; item not included in the membership | held-*           | step 1 `startCatalogCheckout` (purchase, key `…:purchase`), step 2 `startCatalogCheckout` (membership, `presetOrderId`)                                        |
| held-*               | membership checkout cannot start |                                                           | released         | `releaseHeldCatalogOrder`                                                                                                                                      |
| held-card-authorised | membership paid                  | membership order `paid`                                   | settled          | `captureAuthorizedPaymentIntent` (key `native-capture:<orderId>`), then set `followOnSettledAt`; the held order's own `payment_intent.succeeded` marks it paid |
| held-credits         | membership paid                  |                                                           | settled          | set key, `fulfillPaidCatalogOrder`, `afterCatalogBookingConfirmed`                                                                                             |
| held-free            | membership paid                  |                                                           | settled          | order → paid (conditional on pending), set key, fulfil                                                                                                         |
| held-cash            | membership paid                  |                                                           | settled          | set key only                                                                                                                                                   |
| held-card-*          | membership not paid              | membership order not `paid`                               | released         | `voidUnpaidPaymentIntent`, release stock and promo, order cancelled, fulfilment cancelled + key                                                                |
| held-credits         | membership not paid              |                                                           | released         | `refundOrganizationOrder` (credits restored) then key                                                                                                          |
| held-card-*          | sweep after `expires_at`         |                                                           | orphan-cancelled | `endUnpaidOrder` → `releaseUnpaidOrder`                                                                                                                        |

## Step list: `startMembershipBundleCheckout`

1. Load both catalogue items; validate the membership belongs to the club.
2. If already a member: plain `startCatalogCheckout`.
3. Refuse non-native surfaces.
4. `startCatalogCheckout` for the purchase with `awaitingMembershipOrderId` (credits are redeemed here; a card intent is created with `captureLater`).
5. `startCatalogCheckout` for the membership with `presetOrderId`. On error: `releaseHeldCatalogOrder` and rethrow.
6. If the membership order is already `paid` (nothing due): `settleMembershipFollowOnOrders`.
7. Return both sheets. Client then: authorise the purchase sheet, then pay the membership sheet (`use-club-page.ts` `pay`).

No transaction spans steps 4 to 6.

## Who may cause each transition

Player (adult, for themselves only: `PARTICIPANT_NOT_ALLOWED` otherwise); webhook; cron. Staff have no action on a hold.

## Invariants

1. A held purchase is fulfilled only after its membership order is `paid` (code: `settleMembershipFollowOnOrders` first line).
2. A hold is never released once its membership order is `paid` (code: `releaseHeldCatalogOrder`).
3. Credits in a held order cannot be spent elsewhere (enforced by the SQL redemption).
4. Buyer ends with both or neither. Enforced for the sweep since the F1 fix; gaps 1 to 3 remain for a failed capture.

## Terminal states

settled, released, orphan-cancelled.

## Timeouts and background jobs

Held order `expires_at` = now + 30 min; membership order the same. `expireAbandonedCheckouts` (every 10 min, 5 min grace) handles: pending held orders (skips while the membership is still pending and there is no intent), and `paid` credit-held orders past `expires_at`.

## What the user sees

| State                       | Player web                    | Player native                                                | HQ            | Pro  |
| --------------------------- | ----------------------------- | ------------------------------------------------------------ | ------------- | ---- |
| held-*                      | none (hosted refuses bundles) | outcome `pending` with `followOn: "waiting"` and `heldUntil` | not inspected | none |
| settled                     | none                          | paid                                                         | not inspected | none |
| released / orphan-cancelled | none                          | cancelled                                                    | not inspected | none |

## Interactions with other machines

- Orders and payments: both orders; settle and release are called from the order handlers, outside their transactions.
- Credits: `duna_redeem_organization_credits` at hold; `refundOrganizationOrder` at release.
- Club memberships: the membership order's subscription; held purchases cannot themselves be subscriptions (`startCatalogCheckout` throws when `subscription && heldForMembership`).

## If implicit: the explicit machine it should be

A `hold_status` column on the fulfilment (or a `purchase_holds` table): `held`, `authorised`, `settling`, `settled`, `released`, with `membership_order_id`, `held_until`, `settled_at`, `released_at`. Today: `awaitingMembershipOrderId` is written by `startCatalogCheckout`; `followOnSettledAt` by `settleMembershipFollowOnOrders`; `followOnReleasedAt` by `releaseHeldCatalogOrder`; all three are read by `isHeldForMembership`, `fulfillmentDetails`, `buildOutcome` and the two raw-SQL filters in `expireAbandonedCheckouts`.

## Gaps and risks noticed

1. Membership paid but the held card purchase is lost when capture fails. `settleMembershipFollowOnOrders` calls `captureAuthorizedPaymentIntent` with no error handling; if the authorisation was cancelled by the sweep, or never confirmed, capture throws inside the membership's payment job. Scenario: the 10-minute sweep voids the authorisation of a held order at minute 36 while the membership payment (3-D Secure) completes at minute 37. Buyer has a membership and no booking. Wrong result. Possible, not confirmed.
2. A throw in settle fails the membership's own webhook job after the membership order is already `paid`; on retry the capture is attempted again and can never succeed. The job ends `failed`. Stuck. Confirmed in code (no catch).
3. `followOnSettledAt` is written right after requesting capture, before the held order is paid. If the held order's `payment_intent.succeeded` projection fails, the fulfilment says settled while the order is `pending`, and `isHeldForMembership` is now false so no sweep branch treats it as held. Possible.
4. **Fixed (F1).** The sweep now sends every held purchase, with or without its own card payment, through its membership order: it waits while that payment is pending or payable, completes it when the membership is paid, and releases it (with `followOnReleasedAt`) when the membership ended; settle never marks an ended purchase settled. Tests: `native-checkout.integration.test.ts` "F1: …". Before: the sweep's `releaseUnpaidOrder` path left neither key set, so `isHeldForMembership` stays true on a cancelled order and `readPaymentOutcome` keeps reconciling it; a later settle writes `followOnSettledAt` onto a cancelled order. Confusing. Confirmed in code.
5. `releaseHeldCatalogOrder` checks "membership order paid?" then voids the intent with no lock; a membership payment landing between the check and the void releases a hold whose membership is paid. Possible race.
6. Refunding or cancelling the membership later does not touch the purchase that needed it, and refunding the purchase does not touch the membership. No reverse link exists. Confirmed (no code found).
7. Hosted checkout cannot do a bundle at all (`MEMBERSHIP_REQUIRED`); the web buyer has to buy the membership first. Confusing; by design.
8. Held cash purchase: settle only sets the key; the order stays `pending` for 24 h and is outside the sweep (`paymentMethod <> 'cash'` filter). No expiry found. Stuck capacity. Possible.
