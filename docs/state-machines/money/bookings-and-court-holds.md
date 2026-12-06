# Court bookings and court holds

**Kind today:** mixed (explicit `booking_status` and participant status; "hold is live" is implicit: `status='held'` and `hold_expires_at > now`, expired lazily). **Area:** money. **Modelled in TLA+:** see README

## Shared bookings from 5 December 2026

A split booking made with the owner guarantee (a `shared_booking_terms` row) follows [`shared-booking-settlement.md`](shared-booking-settlement.md) and `docs/product/shared-bookings.md`: the owner's own payment confirms the court at once (`held → confirmed`), invited shares are paid against the confirmed booking until the late window closes, and the deadline settles what is unpaid to the owner. The rest of this page still describes bookings paid in full and split bookings made before that date (no terms row), which keep their rule: confirmed when every share is paid, paid shares refunded when the hold runs out (G3).

## Where it lives

- `court_bookings.status` (`booking_status`: `held`, `confirmed`, `cancelled`, `expired`, `refunded`), `hold_expires_at`, `payment_mode` (`full`, `split`), `total_amount_minor`, `funded_amount_minor`, `participant_target`, `order_id`, `policy_snapshot`, `idempotency_key` (unique).
- `court_booking_participants.status` (`organizer`, `invited`, `accepted`, `payment-pending`, `paid`, `declined`, `cancelled`), `order_id`, `share_amount_minor`.
- `resource_reservations.status` (`resource_reservation_status`: `held`, `confirmed`, `released`, `cancelled`) for sessions' courts and coaches.
- Exclusion constraint `court_bookings_no_overlap` (court + time range with buffers, for `held` and `confirmed`): `packages/db/drizzle/0016_broad_mole_man.sql`.
- Writers: `packages/api/src/commerce.ts` `createCourtHold`; `court-checkout.ts` `startCourtCheckout`, `resumeCourtBookingCheckout`, `startParticipantShareCheckout`; SQL `duna_project_order_payment`; `workflows.ts` `releaseUnpaidOrder`; `player-bookings.ts` `cancelPlayerBooking`; `services/schedule/bookings.ts` `moveCourtBooking`, `cancelCourtBooking`, `recordDeskPayment`; `catalog-service.ts` (resource reservations: `released`, `confirmed`).
- Readers: `court-checkout.ts` `loadCourtAvailability`, `getCourtCheckoutStatus`, `loadCourtBookingInvite`; `services/schedule/court-situation.ts`; `attendance-service.ts`; `court-schedule-changes.ts` `applyCourtScheduleChanges` (pure opening-hours changes, no status).

## States

| State             | Meaning                                                             | Data                                                                                                                  |
| ----------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| held (live)       | Slot reserved while paying                                          | `status='held'`, `hold_expires_at > now`                                                                              |
| held (lapsed)     | Hold time passed, nobody has cleaned up                             | `status='held'`, `hold_expires_at ≤ now`; hidden from availability; still blocks the exclusion constraint until swept |
| held, part-funded | Split booking, some shares paid                                     | `funded_amount_minor < total_amount_minor`                                                                            |
| confirmed         | Paid in full (or free)                                              | `status='confirmed'`, `hold_expires_at` null                                                                          |
| cancelled         | Payment failed, buyer closed the sheet, player or staff cancelled   | `status='cancelled'`                                                                                                  |
| expired           | Checkout expired or lapsed hold swept                               | `status='expired'`                                                                                                    |
| refunded          | In the enum; read by `services/schedule/blocks.ts`; no writer found | none                                                                                                                  |

## Events

| Event                                                 | Source                        |
| ----------------------------------------------------- | ----------------------------- |
| pick a time (hold)                                    | player / guardian             |
| start court checkout (full or split)                  | player                        |
| invitee starts share checkout                         | player (invite token)         |
| payment succeeded                                     | webhook / direct read / sweep |
| payment failed, checkout expired, sheet closed, sweep | webhook / user / cron         |
| another hold request on the same court                | player (lazy expiry)          |
| cancel                                                | player / staff                |
| move, record desk payment                             | staff                         |

## Transitions

| From             | Event                                       | Guard                                      | To                | Side effects                                                                                                                     |
| ---------------- | ------------------------------------------- | ------------------------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| (none)           | hold                                        | no overlap (DB), notice and advance limits | held              | `createCourtHold`: first sets lapsed holds on that court `expired`, then inserts (one batch); hold = min(now + 1..35 min, start) |
| held             | start checkout, price 0                     |                                            | confirmed         |                                                                                                                                  |
| held             | start checkout                              |                                            | held              | order `pending`; hold extended to checkout expiry + 5 min (30 min full, 115 min split)                                           |
| held             | invitee share checkout                      | hold live                                  | held              | participant `payment-pending`; hold extended again to that checkout's expiry + 5 min                                             |
| held             | full payment projected                      | hold live at `p_paid_at`                   | confirmed         | organiser `paid`; funded = total                                                                                                 |
| held             | share payment projected                     | hold live                                  | held or confirmed | confirmed when funded ≥ total and paid participants ≥ target                                                                     |
| held             | organiser's order `checkout_expired`        |                                            | expired           | participants on that order cancelled                                                                                             |
| held             | organiser's order `payment_failed` (hosted) |                                            | cancelled         |                                                                                                                                  |
| held (lapsed)    | next hold on the court                      |                                            | expired           | no refund step                                                                                                                   |
| held / confirmed | player cancel                               | before start                               | cancelled         | `review-required` if funded                                                                                                      |
| held / confirmed | staff cancel                                | `payments:write` if money moves            | cancelled         | optional refund through `refundOrganizationOrder`                                                                                |

## Who may cause each transition

- Player or verified guardian: hold, pay, cancel own booking. Invitee: pay a share.
- Front desk / manager (schedule permissions; `payments:write` when money moves): move, cancel, desk payment.
- Webhook and cron: confirm, expire, cancel.

## Invariants

1. No two `held`/`confirmed` bookings overlap on a court including buffers (DB exclusion constraint).
2. A `held` booking has `hold_expires_at` (DB check).
3. `0 ≤ funded ≤ total`; `participant_target > 0` (DB checks).
4. A booking is confirmed only by a payment that arrives while the hold is live (SQL function).
5. A lapsed hold never shows as taken (code: availability filter) but does occupy the constraint (see gap 3).
6. Money paid toward a booking that does not confirm is returned: not enforced (gaps 1 and 2).

## Terminal states

cancelled, expired, confirmed (until cancelled).

## Timeouts and background jobs

- Hold before checkout: 10 min default, 1 to 35 min (`createCourtHold` `holdMinutes`).
- Checkout: 30 min (full), 115 min (split), hold = that + 5 min (`startCourtCheckout`).
- No job sweeps lapsed holds; they are expired by the next `createCourtHold` on the same court, or by the order sweep (`expireAbandonedCheckouts`, every 10 min) through `releaseUnpaidOrder` when the organiser's order is still pending.

## What the user sees

| State         | Player web                                                         | Player native             | HQ                                                               | Pro           |
| ------------- | ------------------------------------------------------------------ | ------------------------- | ---------------------------------------------------------------- | ------------- |
| held (live)   | checkout / resume; invite view                                     | payment sheet             | on the schedule as held (`court-situation.ts`)                   | not inspected |
| held (lapsed) | "This court hold has expired. Choose the time again…" on resume    | same message from the API | not inspected                                                    | not inspected |
| part-funded   | invite view with shares                                            | not inspected             | not inspected                                                    | not inspected |
| confirmed     | booking                                                            | booking                   | schedule                                                         | not inspected |
| expired       | invite view treats `expired` as closed (`booking-invite-view.tsx`) | not inspected             | hidden from some lists (`ne(status,'expired')` in `bookings.ts`) | none          |

## Interactions with other machines

- Orders and payments: `duna_project_order_payment` (same transaction as the order); `releaseUnpaidOrder` (same batch).
- Refunds: `cancelCourtBooking` → `refundOrganizationOrder` (separate statements).
- Matches: `ensureCourtBookingMatchForOrder` after payment (separate).
- Sessions: `resource_reservations` released and re-created when a session is cancelled or rescheduled (`catalog-service.ts`).

## If implicit: the explicit machine it should be

Add a real expiry transition run by a job (`held → expired` when `hold_expires_at ≤ now`), a `part-funded` state for split bookings with its own deadline and an automatic refund of paid shares on expiry, and a `refunded` writer or remove the value. Fields read today: `hold_expires_at` in `loadCourtAvailability`, `resumeCourtBookingCheckout`, `canAcceptCourtBookingInvite`, `duna_project_order_payment`, `createCourtHold`; `funded_amount_minor` in `duna_project_order_payment`, `recordDeskPayment`, `cancelPlayerBooking`.

## Gaps and risks noticed

1. **Fixed (G3), default for the owner to confirm.** The checkout sweep (`expireAbandonedCheckouts` → `split-bookings.ts` `refundUnfilledSplitBookings`, every 10 minutes) ends a split booking whose hold ran out unfilled (or that a new hold already expired) and refunds every paid share in full through `automatic-refunds.ts`, once per share payment, telling each payer. No product document states another rule (such as asking the organiser to cover the rest first). Test: `money-findings.integration.test.ts` "G3: four friends split a court…". Before: split booking that never fills: the organiser (and any invitee) has paid, the hold lapses, and the next hold request on that court sets the booking `expired` (`createCourtHold`, unconditional on funding). No refund or notice exists for the shares already paid; no code reads `funded_amount_minor` on expiry. Scenario: 4-way split, 2 pay, 2 hours pass. Money loss. Confirmed in code (no handler found).
2. **Fixed (F3).** A payment that lands after its hold lapsed re-takes the hold when the court is still free (one statement; the no-overlap constraint refuses it otherwise) and is applied; if the court is gone, or the order already ended, it is refunded in full automatically through `automatic-refunds.ts` (pending refund record first, keyed by the payment), the order is cancelled and the payer is e-mailed. Tests: `money-findings.integration.test.ts` "F3: …". Before the fix: payment after the hold lapsed was taken and not applied (`court_booking_hold_expired`).
3. A lapsed hold keeps blocking the slot at the database level until someone tries to hold that court: `loadCourtAvailability` shows the slot free, `createCourtHold` then frees it in the same batch as the insert. Works for the player path; any other writer that inserts or moves bookings without that sweep (`moveCourtBooking`, not verified) can hit the exclusion constraint on a slot shown as free. Possible.
4. An invitee whose share checkout expires or fails is set `cancelled` by `releaseUnpaidOrder` (all participants on that order) and has no path back to `invited`; the catch block in `startParticipantShareCheckout` resets to `invited` only for errors during start. Stuck user. Possible, not confirmed.
5. Every share checkout pushes `hold_expires_at` forward by up to 35 min, so a split hold can be kept alive indefinitely by repeated starts. Possible abuse / blocked court.
6. Player cancelling a paid court gets no refund and no staff task (refunds.md gap 5). Stuck user. Confirmed.
7. `refunded` is never written; a refunded court booking reads `cancelled`. `resource_reservations`: only `confirmed` and `released` writers found; `held` and `cancelled` appear unused. Dead states. Confirmed by search in `packages/api/src`.
8. `cancelPlayerBooking` lets the organiser cancel a `held` booking whose order is still payable without voiding the payment: a later success hits `court_booking_hold_expired` (status no longer `held`). Money loss. Possible.
