# Client purchase flows (native sheet, Apple purchase, hosted return)

**Kind today:** mixed (two typed, pure flow modules in the Player app; the web return pollers are local component state). **Area:** money. **Modelled in TLA+:** see README

## Where it lives

- Native payment sheet (club purchases): `apps/player/src/features/payments/payment-flow.ts` (`settlePayment`, `singleFlight`, `resumePendingPayments`, `PaymentResult`), `use-payments.ts` (`usePaymentRunner`: `pay`, `authorise`, `abandon`, `resume`), `PendingPaymentsResume.tsx` (mounted in `apps/player/src/app/DunaApp.tsx`), `apps/player/native-payments.ts` (`presentNativePayment`, `handlePaymentReturnUrl`). Pending list in AsyncStorage key `duna.payments.pending.v1`.
- Bundle (purchase + required membership): `apps/player/src/features/clubs/page/use-club-page.ts` `pay`; local `checkout` phase (`paying`, `confirming`, …).
- Apple in-app purchase (Premium): `apps/player/src/features/premium/purchase-flow.ts` (`PurchasePhase`, `runPurchase`, `runRestore`, `confirmWithServer`, `purchaseBlock`), `use-premium.ts` (`usePremium`, used only by `PremiumScreen.tsx`), `store.ios.ts` (StoreKit), `store.ts` (no store on other platforms).
- Hosted return (web): `apps/web/components/checkout/catalog-checkout-panel.tsx`, `checkout-panel.tsx` (events), court components under `apps/web/components/discover/` (not read in detail).
- Server ends: `player.paymentOutcome`, `player.cancelCheckout` (`packages/api/src/router.ts` → `native-checkout.ts`), `player.premium.status` / `verify` (`routers/premium-iap.ts`), `getCatalogCheckoutStatus`, `getEventCheckoutStatus`.
- `apps/pro`: no purchase flow found (search for payment sheet and StoreKit calls returned nothing).

## States

Native sheet (`PaymentResult` plus hook phases):

| State                   | Meaning                                    | Data                                |
| ----------------------- | ------------------------------------------ | ----------------------------------- |
| idle                    | Nothing running                            |                                     |
| presenting              | Sheet open (one at a time: `singleFlight`) | in-flight promise                   |
| confirming              | Sheet completed; polling the server        | pending entry saved before the wait |
| paid                    | Server says paid                           | removed from pending                |
| not-charged (cancelled) | Buyer closed the sheet; server cancelled   |                                     |
| not-charged (declined)  | Server says failed / cancelled             |                                     |
| confirming (timed out)  | No answer in 25 s                          | stays in AsyncStorage up to 3 days  |

Apple purchase (`PurchasePhase`): `idle`, `purchasing`, `confirming`, `done` (bought / restored), `pending` (Ask to Buy), `cancelled`, `failed`, `still-confirming`, `refused` (`web`, `complimentary`, `already`, `other_account`, `not_available`, `not_verified`, `test_purchase`, `ended`, `nothing_to_restore`).

Hosted return (web): `processing return` → `complete` | `pending-approval` | error text.

## Events

| Event                                          | Source                                                    |
| ---------------------------------------------- | --------------------------------------------------------- |
| tap pay / buy / restore                        | user                                                      |
| sheet completed / cancelled                    | Stripe SDK / StoreKit                                     |
| server outcome                                 | poll (`paymentOutcome`, `premium.verify`, status actions) |
| app opened or returned to foreground           | system (`AppState`)                                       |
| StoreKit transaction update (approval, replay) | StoreKit listener                                         |
| 3-D Secure return URL                          | system (`Linking`)                                        |

## Transitions

Native sheet (`settlePayment`):

| From       | Event                          | Guard                               | To                                             | Side effects                                                            |
| ---------- | ------------------------------ | ----------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------- |
| idle       | pay                            | client signed in, reference present | presenting                                     | optional tax-total confirmation alert first                             |
| presenting | sheet cancelled                |                                     | not-charged / paid / confirming                | calls `cancelCheckout`; trusts its answer; on error assumes not charged |
| presenting | sheet completed                |                                     | confirming                                     | pending entry written                                                   |
| confirming | outcome `paid`                 |                                     | paid                                           |                                                                         |
| confirming | outcome `failed` / `cancelled` |                                     | not-charged (declined)                         |                                                                         |
| confirming | 25 s pass                      |                                     | confirming (timed out)                         |                                                                         |
| timed out  | app opens, outcome known       |                                     | alert "Payment confirmed" / "Payment not made" | entry removed                                                           |
| timed out  | 3 days pass                    |                                     | dropped silently                               |                                                                         |

Poll rhythm: 700 ms for the first 4 attempts, then 1.5 s (`confirmDelayMs`).

Apple purchase (`runPurchase` / `confirmWithServer`):

| From       | Event                                            | Guard                  | To                                   | Side effects                                      |
| ---------- | ------------------------------------------------ | ---------------------- | ------------------------------------ | ------------------------------------------------- |
| idle       | buy                                              | `purchaseBlock` passes | purchasing                           | StoreKit sheet with `appAccountToken` = person id |
| purchasing | StoreKit cancelled / pending / failed            |                        | cancelled / pending / failed         |                                                   |
| purchasing | purchased                                        |                        | confirming                           | `premium.verify` loop, same rhythm, 25 s          |
| confirming | `active`                                         |                        | done                                 | `finish()` the transaction; refresh entitlement   |
| confirming | `inactive`, `other_account`, `wrong_environment` |                        | refused                              | `finish()`                                        |
| confirming | `invalid`, `unavailable`                         |                        | refused                              | transaction NOT finished (StoreKit replays it)    |
| confirming | `confirming` or no answer for 25 s               |                        | still-confirming                     | not finished                                      |
| idle       | restore                                          |                        | confirming → done / refused / failed | every held subscription is presented              |

## Who may cause each transition

The signed-in player only. Minors are refused Premium purchase on the server (`adult_required`).

## Invariants

1. One sheet per attempt (`singleFlight`).
2. "Paid" is only ever the server's answer, never the SDK's (both flows).
3. A StoreKit transaction is finished only after a definite server answer (`settles`).
4. A payment that was still confirming is asked about again on every app open (while its entry exists).
5. Nothing is offered for purchase when the person already has Premium from the web or as a grant (`offersPurchase`).

## Terminal states

paid, not-charged, done, refused, cancelled, failed. `pending`, `still-confirming` and "confirming (timed out)" end outside the flow (server notification or next app open).

## Timeouts and background jobs

- 25 s confirmation wait (`CONFIRM_WAIT_MS`, both flows).
- Pending payments kept 3 days (`PENDING_KEEP_MS`).
- Web: catalogue return polls 15 × 1.5 s; event return 15 × 2 s; membership activation 18 polls (650 ms then 1.1 s).

## What the user sees

| State                  | Player web                                                                  | Player native                                                   | HQ   | Pro  |
| ---------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------- | ---- | ---- |
| confirming             | "Payment received. Duna is finishing fulfillment." (catalogue)              | "Your payment is being confirmed… You do not need to pay again" | none | none |
| paid                   | "Purchase confirmed…"                                                       | "Confirmed"                                                     | none | none |
| not charged            | "Payment did not complete. Your temporary hold is being released." (events) | "Payment not made" / "Payment did not go through"               | none | none |
| timed out              | "Payment is still processing… refresh shortly." (events)                    | alert on a later open                                           | none | none |
| Apple pending          | none                                                                        | "Waiting for approval"                                          | none | none |
| Apple still-confirming | none                                                                        | "Still confirming"                                              | none | none |

## Interactions with other machines

- Orders and payments: `readPaymentOutcome` (reads Stripe directly and projects), `cancelUnpaidCheckout`.
- Held purchases: `authorise` for the held card purchase, then `pay` for the membership; `abandon` on the membership order if the first sheet is closed.
- Premium entitlement: `verifyApplePurchase`.

## If implicit: the explicit machine it should be

The two Player flows are already explicit. The web return pollers should share one typed state (`returning`, `confirming`, `complete`, `pending-approval`, `not-charged`, `timed-out`) and one server read that reconciles with the processor the way `readPaymentOutcome` does. Today: `catalog-checkout-panel.tsx` keeps `complete`, `notice`, `completionMode`; `checkout-panel.tsx` keeps `completion`, `processingReturn`, `error`.

## Gaps and risks noticed

1. Web catalogue return never ends when the order is not complete: after 15 polls with an OK response the effect just stops, leaving "Payment received. Duna is finishing fulfillment." It shows that text for any non-complete order, including `pending`, `cancelled` and `failed`, because it never reads `orderStatus`. Misleading. Confirmed in code.
2. The web status reads (`getCatalogCheckoutStatus`, event status) do not ask Stripe; only the webhook or the 10-minute sweep can complete a hosted order. The native read does reconcile. Surfaces behave differently when a webhook is slow. Confirmed in code.
3. Hosted cancel: returning from Stripe's page without paying calls nothing; the order and its hold stay `pending` until the session expires (30 min) and the sweep runs. A buyer who retries may meet "A checkout is already active for this participant." (`startEventCheckout`) unless the old session can be resumed. Stuck user. Possible.
4. Sheet closed and `cancelCheckout` fails (offline): the app says "Nothing was charged" without knowing, and does not remember the order for a later check. If the payment had gone through, the buyer learns only from their bookings. Misleading. Confirmed in code (`settlePayment` catch).
5. Pending entries are dropped after 3 days with no message, on the assumption the server ended them; an order stuck `pending` with money taken (orders-and-payments.md gap 1) is then invisible to the buyer. Stuck user. Confirmed in code.
6. Resume reports every outcome other than `paid` or `pending` as "not paid. Nothing was charged." That is only true if the server's `cancelled` / `failed` always mean no money moved, which orders-and-payments.md gap 2 shows is not guaranteed. Possible.
7. Bundle: after the first sheet (authorisation) succeeds and the membership sheet is closed, `pay` relies on `cancelCheckout` for the membership order to release the authorised purchase; if that call fails, the card keeps an authorisation until the 30-minute sweep. Confusing (pending card hold). Possible.
8. The StoreKit transaction listener lives in `usePremium`, mounted only on the Premium screen. A transaction kept unfinished ("still-confirming", `invalid`, `unavailable`) or approved later (Ask to Buy) is only re-presented by the app when that screen is open; otherwise it depends on Apple's server notification. Possible delay; confirmed where the hook is mounted.
9. `invalid` never finishes the transaction, so a transaction the server will always reject is replayed on every listener start. Confusing; by design.
10. `purchaseBlock` only blocks an active web subscription; a past-due or paused web subscriber can buy again in the app (duna-premium-entitlement.md gap 4). Money loss. Confirmed in code.
