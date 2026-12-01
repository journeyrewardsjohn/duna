# Paying in the Player app (PAY-NATIVE)

Every Player purchase on iOS and Android is confirmed in the native payment
sheet (Apple Pay, Google Pay, cards, saved methods). The hosted checkout page
is for the web app, and for the one case below.

## What is native

| Purchase                                                                     | How it is charged                                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| One-off catalog purchase (with or without tax, promo codes)                  | PaymentIntent on the club's connected account                                      |
| Membership, other recurring plan                                             | Subscription created `default_incomplete`; the sheet confirms its first invoice    |
| Membership with a free trial                                                 | Same subscription; the sheet saves a payment method (SetupIntent), nothing charged |
| Payment plan (installments)                                                  | Subscription capped at its number of payments; the sheet confirms the first        |
| Court booking, organizer or split share                                      | PaymentIntent                                                                      |
| Event entry, ticket, pickup, team shares, a place promoted from the waitlist | PaymentIntent                                                                      |

Routing (destination, application fee, on-behalf-of), metadata and what the
webhooks do afterwards are the hosted path's; `native-checkout.integration.test.ts`
compares the two on the same inputs.

**Still hosted, chosen by the server:** physical goods. Their delivery address
is collected on the hosted page and their tax depends on it.

**Not sold through this at all:** Duna Premium and anything purely digital
(app-store rules; a separate package), and Duna Pro sign-up (web).

## Tax

- One-off payments: the tax calculation API, with the same lines, tax codes
  and tax behaviour the hosted page sends, for the buyer's billing location.
  The calculation is stored on `order_tax_contexts`; when the payment
  succeeds a tax transaction is recorded once (reference: the order), the tax
  is withheld from the club's transfer once, and a refund reverses it.
- Subscriptions: `automatic_tax` on the subscription, as hosted.
- The billing location (country and postal code) is asked once in the app
  when tax applies and saved on the buyer's payment customer. The hosted
  catalog page asks for a full billing address; with the same location the
  totals are the same, but a street address can place a buyer in a different
  local jurisdiction than a postal code alone.

## A purchase that needs a membership

One confirmation lists both lines and both charges. The order of events:

1. The purchase is checked and held as if the buyer were a member: price
   and place. Credits are **reserved with the hold**: they leave the wallet
   into the held order, so nothing else can spend them. A card purchase is
   only authorised. Anything that would stop the purchase stops here, before
   a charge exists.
2. The membership is charged in the sheet.
3. Paid: the same step that records the membership as paid completes the
   held purchase (`settleMembershipFollowOnOrders`). It asks the wallet for
   nothing and does not wait for the membership to show as active: the paid
   membership order is the proof. Not paid (sheet closed, declined, or the
   hold ran out): the hold is released, the reserved credits return to the
   wallet, the place and any authorisation are given back.

While it is held, an order with reserved credits reads `paid` in `orders`
(the redemption is the existing ledger function); `catalog_fulfillments.details`
says it is held (`awaitingMembershipOrderId` without `followOnSettledAt` or
`followOnReleasedAt`), and `player.paymentOutcome` answers `pending` until
the membership is paid. A released one reads `refunded` with the credits
restored, and answers `cancelled`.

## Kill switch: `pay.nativeCheckout`

On by default. To turn native checkout off without an app release: HQ, Admin,
Feature flags (`/admin/flags`), "Create a flag", key `pay.nativeCheckout`,
"All organizations" (or one organization), "Create it on" switched off, a
reason, confirm. It takes effect on the next purchase. To turn it back on,
switch that row on.

Off, a `paymentSurface: "native"` request is answered as before PAY-NATIVE:
the payment sheet only for a one-off purchase with no tax, promo code or
payment plan, and the hosted page for memberships and everything else. A
purchase bought with its required membership is still held first (credits
reserved); the membership is paid on the hosted page and the held purchase
completes when that payment is recorded, or is released when the page
expires unpaid. A held card purchase that the old code would have sent to
the hosted page is refused before any charge ("Add the membership first").

## After the sheet

The app shows "Confirming your payment" and reads `player.paymentOutcome`,
which answers from the order and, when the webhook has not landed, reads the
payment processor and runs the same projection. Closing the sheet calls
`player.cancelCheckout`: the payment is made unpayable first, then the order
and everything it held are released. A payment still unknown after 25
seconds is remembered on the device and asked about on the next open.

A decline inside the sheet does not end a native order: the buyer can pay
with another method on the same payment.

## Abandoned attempts

`/api/cron/checkout-cleanup` (web, every 10 minutes, `CRON_SECRET`) ends
unpaid checkouts whose hold ran out, hosted and native. An order is cancelled
only after the processor confirms it can no longer be paid; one that was paid
is recorded as paid instead.

## A lesson bought without a time (PAY-FOLLOW)

A service sold "from your coaches' availability" (`sessionSchedule.mode:
"flexible"`) is paid first and scheduled after. `player.lessons.toSchedule`
returns the coaches and open times: every half hour of the next three weeks
at which enough of the offer's coaches are free by their schedules,
blackouts, time off and calendar busy blocks, minus every session a coach is
already assigned to. `player.lessons.schedule` books one: it checks the time
again under a per-club lock, creates the session, assigns the coach and
attaches the paid purchase. No money or credits move. Coach choice follows
the club's `customerCoachSelection`; a club set to "players ask, and a coach
confirms" is answered `club-arranges` and nothing can be picked. One limit:
an offer has one session per start time, so a start taken for an offer is
gone for that offer even when a second coach is free then.

The app (club page, "Pick a time") and the web (`/app/lessons/[orderId]`)
show coach, day, time on one screen and end on the booking with add to
calendar and directions. `player.lessons.unscheduled` lists paid lessons
still waiting for a time; the app's club page shows them.

## Pay button and confirmations (PAY-FOLLOW)

The rule is `@duna/tideline-core/pay-button`: while something is required
the button stays tappable, names it, and a tap scrolls to it, outlines it and
says what to do (app: club products, events, courts, the group-session
sheet's late-cancel line, the lesson picker; web: catalog, event and court
checkouts, the lesson picker). Where a confirmation ends is
`@duna/tideline-core/purchase-confirmation`, shared by the app and the web
catalog checkout's success return.
