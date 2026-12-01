# Duna Premium as an Apple in-app purchase

Duna Premium and Premium+ can be bought in the Duna Player iPhone app through Apple's in-app
purchase. The web keeps selling them through Duna Pay. Club purchases (courts, lessons, credits,
club memberships) are not in-app purchases and stay on the native payment sheet. Duna Pro sign-up
stays on the website.

Nothing can be bought until the owner has done the steps in "What the owner does" below. Until
then the server answers "in-app purchase is not available" and the app shows the plans without a
purchase.

The values in this document come from one file, `packages/core/src/premium-iap.ts`. If a product
id changes there, it must change in App Store Connect too.

## How it works

- **One entitlement, two sources.** `getDunaPlusEntitlement` (`packages/api/src/membership.ts`) is
  still the only read. It is active when a Duna Pay subscription is active **or** an App Store
  subscription is active. Each is judged by itself: one ending never ends the other, and holding
  both gives one plan (the higher one).
- **App Store subscriptions have their own table**, `apple_subscriptions` (migration `0132`): the
  account, the product, Apple's original transaction id (unique), the Apple environment, the
  expiry, the renewal state, revocation and the last notification. No receipt, signed payload,
  price or storefront is stored. `apple_notifications` lists the notifications already handled.
- **The app is never believed.** The app presents the transaction Apple signed. The server checks
  the signature and that the certificate chain ends at Apple Root CA - G3 (pinned in
  `services/premium-iap/jws.ts`), then reads the subscription back from Apple's App Store Server
  API, and only then records it.
- **A subscription belongs to one Duna account.** The app tells StoreKit which account a purchase
  is for (`appAccountToken`, the account's id). A different account presenting the same
  transaction is refused: "This App Store subscription already belongs to another Duna account.
  Sign in to that account and choose Restore purchases." Restore on the right account works.
- **Apple's test environment works against production.** App Review and every TestFlight tester
  buy in Apple's sandbox against the production server. The server tells the two apart from the
  environment in the data Apple signed, checks a sandbox transaction with Apple's sandbox service,
  records it with `environment = sandbox`, and gives Premium for exactly as long as Apple says the
  test subscription is active (it renews on Apple's fast clock and ends by itself within about an
  hour). A test purchase is shown as "Test purchase" on the Premium screen, and is never revenue:
  no price is stored for any App Store subscription, and anything that counts paying members must
  leave out `environment = sandbox` (`testPurchase` on the entitlement). HQ does not show the
  entitlement today.
- **`APPLE_IAP_ALLOW_SANDBOX`** is on unless set to `false`. With it off, a production server
  refuses a test purchase: "This purchase was made in Apple's test environment, and test purchases
  are turned off here, so it does not turn on Premium. Nothing was charged." It must be on during
  App Review and for TestFlight; the owner may turn it off afterwards. A Preview deployment accepts
  test purchases only, whatever the setting.
- **Notifications.** Apple posts App Store Server Notifications (version 2) to
  `/api/apple/app-store/notifications`. Each is signature-checked, handled once, and ignored if it
  is older than what is stored.

| Apple says                                    | What Duna does                                               |
| --------------------------------------------- | ------------------------------------------------------------ |
| `SUBSCRIBED`, `DID_RENEW`, `RENEWAL_EXTENDED` | Premium on to the new end date                               |
| `DID_CHANGE_RENEWAL_PREF` `UPGRADE`           | Premium+ at once                                             |
| `DID_CHANGE_RENEWAL_PREF` `DOWNGRADE`         | Stays on the higher plan; changes at the next renewal        |
| `DID_CHANGE_RENEWAL_STATUS`                   | Records whether it renews; access unchanged until the end    |
| `DID_FAIL_TO_RENEW` `GRACE_PERIOD`            | Premium stays on until the grace period ends                 |
| `DID_FAIL_TO_RENEW` (no grace period)         | Premium off (billing retry); back on with `BILLING_RECOVERY` |
| `GRACE_PERIOD_EXPIRED`, `EXPIRED`             | Premium off                                                  |
| `REFUND`                                      | Premium off at once; `REFUND_REVERSED` turns it back on      |
| `REVOKE` (Family Sharing withdrawn)           | Premium off at once                                          |
| `PRICE_INCREASE`                              | Records that consent is pending or given; the app says so    |
| `TEST` and anything else                      | Acknowledged, nothing changes                                |

## What the owner does

### 1. App Store Connect: agreements

Agreements, Tax and Banking must show the **Paid Apps** agreement as Active. Without it StoreKit
returns no products and the app shows "Plans are not available".

### 2. App Store Connect: the subscription group and the four products

App **Duna Player** (`com.duna.player`) › Monetization › Subscriptions.

Create one subscription group with the reference name **`Duna Premium`**. In it create four
auto-renewable subscriptions:

| Reference name        | Product ID                            | Duration | Level |
| --------------------- | ------------------------------------- | -------- | ----- |
| Duna Premium+ Monthly | `com.duna.player.premiumplus.monthly` | 1 month  | 1     |
| Duna Premium+ Yearly  | `com.duna.player.premiumplus.yearly`  | 1 year   | 1     |
| Duna Premium Monthly  | `com.duna.player.premium.monthly`     | 1 month  | 2     |
| Duna Premium Yearly   | `com.duna.player.premium.yearly`      | 1 year   | 2     |

Level 1 is the top of the list in App Store Connect. Put both Premium+ products on level 1 and
both Premium products on level 2 (drag a product onto another to share its level). That is what
makes Premium to Premium+ an **upgrade** (it starts at once and Apple refunds the unused part of
Premium) and Premium+ to Premium a **downgrade** (it starts at the next renewal). Monthly to yearly
of the same plan is a crossgrade.

For each product:

- **Localization (English, U.S.)**: display name `Premium Monthly`, `Premium Yearly`,
  `Premium+ Monthly`, `Premium+ Yearly`; description, for Premium: "More recording and live time,
  your own stream on any match, and a private match journal." For Premium+: "The most recording and
  live time, for coaches, teams and creators."
- **Group localization**: display name `Duna Premium`.
- **Family Sharing**: leave off. (The server handles it being withdrawn, but a subscription is tied
  to one Duna account.)
- **Introductory and promotional offers**: none. The web has none.
- **Billing Grace Period** (App › Subscriptions › Billing Grace Period): recommended on, 16 days,
  for renewals in both environments. The server keeps Premium on during it.
- **Availability**: the countries where the app is sold.

### 3. The price ("the same as the web")

The web prices are the amounts in `packages/core/src/membership-plans.ts` (the amount Duna Pay
actually charges is the price behind each `STRIPE_DUNA_PREMIUM_*_PRICE_ID`; check they match):

| Product          | Web price (USD) | Apple price to pick                             |
| ---------------- | --------------- | ----------------------------------------------- |
| Premium Monthly  | $9.99           | $9.99                                           |
| Premium Yearly   | $99.00          | $99.00 if listed; otherwise $98.99 or $99.99    |
| Premium+ Monthly | $29.99          | $29.99                                          |
| Premium+ Yearly  | $299.00         | $299.00 if listed; otherwise $294.99 or $299.99 |

$9.99 and $29.99 are standard Apple price points. Apple's price list could not be read from the
build machine, so whether the U.S. list has the exact `.00` amounts for the two yearly plans is
**not confirmed**: pick the U.S. price in App Store Connect and look for $99.00 and $299.00. If one
is missing, the two nearest are named above; $99.99 and $299.99 keep the familiar ending and are
99 cents above the web. Let Apple set the other countries from the U.S. price.

The production environment list in `docs/plan/production-readiness.md` shows price ids for Premium
only (`STRIPE_DUNA_PLUS_*`), not for Premium+. If Premium+ is not on sale on the web yet, creating
it in the app first makes the app the only place to buy it.

The app never shows a price of its own: it shows the string StoreKit returns for the person's
storefront, so whatever is picked here is what people see.

### 4. Review information (per product)

- **Screenshot**: one screenshot of the Premium screen in the app with a plan and "Monthly"
  selected and the "Subscribe to Premium" button and the terms under it in view (Profile ›
  Memberships and billing › See Duna Premium). Any iPhone size; App Store Connect wants at least 640 x 920.
- **Review notes** (the same for all four):

  > Duna Premium is an auto-renewable subscription for players. Open the app, sign in with the demo
  > account in App Review Information, then Profile › Memberships and billing › See Duna Premium. Choose Premium or Premium+ and
  > Monthly or Yearly and tap Subscribe. The screen shows the length, the price per period, the
  > auto-renewal terms, how to cancel, and links to the Terms of Use and Privacy Policy. "Restore
  > purchases" and "Manage subscription" are on the same screen. Court bookings, lessons and club
  > memberships in the app are real-world services sold by clubs and are paid with the club's own
  > payment sheet, not in-app purchase. A purchase made in the sandbox turns Premium on in the app
  > and is labelled "Test purchase".

- App Review Information must have a working demo account (an adult account: a junior account
  cannot buy).

### 5. The server notification address

App › App Information › App Store Server Notifications. Choose **Version 2** for both.

- Production Server URL: `https://duna.coach/api/apple/app-store/notifications`
- Sandbox Server URL: the same address, `https://duna.coach/api/apple/app-store/notifications`.
  Test purchases are made against production, so their notifications belong there.

### 6. Credentials the server needs

App Store Connect › Users and Access › Integrations › **In-App Purchase** › generate a key. Then
set these on the **web** project in Duna Hosting (Production). The
Player API is served by the web project.

| Name                      | What goes in it                                                               |
| ------------------------- | ----------------------------------------------------------------------------- |
| `APPLE_IAP_ISSUER_ID`     | The Issuer ID shown at the top of the In-App Purchase keys page               |
| `APPLE_IAP_KEY_ID`        | The Key ID of the key just generated                                          |
| `APPLE_IAP_PRIVATE_KEY`   | The whole downloaded `.p8` file as text (it can be downloaded once)           |
| `APPLE_IAP_APP_APPLE_ID`  | Optional. The app's numeric Apple ID (App Information). Stricter checks       |
| `APPLE_IAP_ALLOW_SANDBOX` | Not needed. On by default; set `false` to refuse test purchases in production |
| `APPLE_IAP_BUNDLE_ID`     | Not needed. Defaults to `com.duna.player`                                     |

The values are read in `packages/api/src/services/premium-iap/config.ts`. They are never logged or
returned. Until the first three are set, in-app purchase is off.

### 7. Database and build

- Migration `0132_premium_iap` adds the two tables. The production HQ build applies migrations;
  if the web deploys first, the entitlement read treats the missing table as "no App Store
  subscription" and reports it, so nobody loses access.
- `expo-iap` is a new native library, so the feature needs a new native build of Duna Player
  (TestFlight). An over-the-air update is not enough.

## Decisions waiting for the owner

1. **Turn test purchases off after review?** `APPLE_IAP_ALLOW_SANDBOX=false` stops sandbox
   purchases giving Premium in production. It also stops TestFlight testers and any later App
   Review of an update from buying, so the default (on) is the safe one to keep.
2. **Picks credits are listed.** The server gives Premium 1,000 free-play credits for picks each
   month (100 without). The Premium screen says so, with "Free-play credits have no cash value".
   App Review's rules on contests apply to that line; remove it in
   `services/premium-iap/status.ts` if review objects.
3. **The video studio** (`apps/player/video-studio.tsx`) still says "Live needs Premium+" with no
   way to the Premium screen. That file is outside this package. Premium is reachable from the
   profile (Memberships and billing) and from Performance in depth.

## Sandbox test script

Works against production. Needs: the products created (they work in the sandbox before review),
the credentials set on web Production, a TestFlight build, and a Sandbox Apple Account (Users and
Access › Sandbox; a TestFlight build also buys in the sandbox with a normal Apple Account). In the
sandbox a monthly subscription renews every 5 minutes and ends by itself after about 12 renewals.
Every purchase in this script shows "Test purchase" and charges nothing.

1. **Not configured.** Before setting the credentials, open Profile › Memberships and billing › See Duna Premium. Expect: the
   plans and what they include, "Not available yet", no price and no Subscribe button.
2. **Prices.** With the credentials set, open the screen. Expect: Premium and Premium+, Monthly and
   Yearly, each with the price from App Store Connect, and the terms under the button.
3. **Buy Premium Monthly.** Expect: Apple's sheet, then "Confirming with Apple", then "Premium is
   on" with a button that leads on (from a match's Streams card: "Back to …", and "Add a stream by
   link" is now offered there).
4. **Close Apple's sheet** on a second account. Expect: "Purchase not made. You closed Apple's
   sheet. Nothing was charged."
5. **Renewal.** Wait 5 minutes and reopen the screen. Expect: a later "Renews on" date.
6. **Upgrade.** Choose Premium+ and tap "Change to Premium+". Expect: Premium+ at once.
7. **Downgrade.** Choose Premium again. Expect: still Premium+, with "Changes to Premium (monthly)
   at that renewal."
8. **Cancel.** Manage subscription › cancel. Expect: "It will not renew. Premium stays on until …",
   and after the period ends the free plan.
9. **Restore.** Delete and reinstall the app, sign in to the same Duna account, tap Restore
   purchases. Expect: "Premium is on … restored".
10. **Another account.** Sign in to a different Duna account on the same phone and tap Restore
    purchases. Expect: "This subscription belongs to another account", and no Premium.
11. **Ask to Buy** (a sandbox child account in a family): expect "Waiting for approval"; approve it
    and expect Premium on without buying again.
12. **Billing problem** (Sandbox account › "Interrupted Purchases" and the billing retry setting):
    expect Premium to stay on during the grace period with the message about the payment method,
    then off.
13. **Refund** (a refund request in the sandbox): expect Premium off within a minute.
14. **Test purchases turned off.** Set `APPLE_IAP_ALLOW_SANDBOX=false` on a Preview-of-production
    or briefly on production, and buy. Expect: "This purchase was made in Apple's test environment,
    and test purchases are turned off here…". Set it back.
15. **Web subscriber.** Sign in with an account that has Premium from the web. Expect: its plan,
    "Billed through duna.coach", and no Subscribe button.
16. **Web guard.** With an App Store subscription active, try to start Premium checkout on the web.
    Expect: "You already have Premium through the App Store."
17. **Notification test.** App Store Connect › App Store Server Notifications › request a test
    notification. Expect HTTP 200 (and a row in `apple_notifications` with outcome `ignored`).

## What is not verified

- No purchase has been made: the products and credentials do not exist yet. Steps 2 to 17 above
  are untested on a device.
- The signature check is tested against a certificate chain made in the tests, and the pinned root
  is checked against Apple's published fingerprint. No real Apple-signed payload has been through
  it.
- The App Store Server API client is tested against a stand-in for Apple, not Apple.
- `expo-iap` 6.7.1 has not been compiled into a native build here (no EAS build was run). The iOS
  JavaScript bundle builds with it.
- Certificate revocation (OCSP) is not checked. What a subscription is worth is always read from
  Apple's server, so a revoked signing certificate alone cannot grant access for long.

## Where the code is

| Part                         | Path                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| Product ids, group, levels   | `packages/core/src/premium-iap.ts`                                      |
| Tables                       | `packages/db/src/schema/premium-iap.ts`, `drizzle/0132_premium_iap.sql` |
| Signature check              | `packages/api/src/services/premium-iap/jws.ts`                          |
| State from Apple's data      | `packages/api/src/services/premium-iap/state.ts`                        |
| Verify, notifications, read  | `packages/api/src/services/premium-iap/index.ts`                        |
| App Store Server API client  | `packages/api/src/services/premium-iap/app-store-api.ts`                |
| `player.premium.*`           | `packages/api/src/routers/premium-iap.ts`                               |
| Notification route           | `apps/web/app/api/apple/app-store/notifications/route.ts`               |
| Purchase flow (pure, tested) | `apps/player/src/features/premium/purchase-flow.ts`                     |
| StoreKit (iOS only)          | `apps/player/src/features/premium/store.ios.ts`                         |
| Premium screen               | `apps/player/src/features/premium/PremiumScreen.tsx`                    |
