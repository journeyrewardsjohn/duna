# Capacity, waitlist and promotion

**Kind today:** mixed (three separate waitlists: one explicit with offers, two implicit). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Waitlist                    | Data                                                                                                                                                                   | Code                                                                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Group sessions (catalog) | `participation_waitlist_entries.status` (waiting, offered, accepted, expired, cancelled), `position`, `quantity`, `offered_at`, `hold_expires_at`                      | `packages/api/src/services/participation/waitlist.ts`; capacity in `services/participation/engine.ts` `claimOccurrencePlace`                                            |
| B. Event sessions           | `registrations.status = waitlisted` (`registration_status`) plus `waitlist_entries` (waiting, offered, accepted, expired, cancelled; `promoted_at`, `hold_expires_at`) | SQL `duna_hold_session_registration` (`packages/db/drizzle/0009_glossy_shooting_star.sql`); division places via `planDivisionSelection` (`event-operations-service.ts`) |
| C. Pickups                  | `pickup_participants.status` (`registration_status`: waitlisted → invited)                                                                                             | SQL `duna_join_pickup`, `duna_offer_pickup_waitlist` (`drizzle/0062_next_lucky_pierre.sql`); `pickup-service.ts` `leavePickup`                                          |

Readers: `catalogSessionPicture`, `myWaitlistEntry`, `countWaiting` (A); `loadDivisionRecord`, `checkout.ts` `getEventCheckoutStatus` (B); `loadPickupManagement` (C).

## States

| Machine | State             | Meaning                                        | Data                                                                    |
| ------- | ----------------- | ---------------------------------------------- | ----------------------------------------------------------------------- |
| A       | waiting           | in line                                        | `status = waiting`                                                      |
| A       | offered           | a place is held for this person                | `status = offered`, `hold_expires_at > now`                             |
| A       | accepted          | they booked                                    | `status = accepted`, `accepted_at`                                      |
| A       | expired           | hold ran out                                   | `status = expired`                                                      |
| A       | cancelled         | left or declined                               | `status = cancelled`                                                    |
| B       | waitlisted        | event full when they tried to enter            | registration `waitlisted`, `waitlist_entries.waiting`                   |
| B       | (team) waitlisted | paid team ranked outside the division's places | `team_entries.selection_status = waitlisted`, registration `waitlisted` |
| C       | waitlisted        | pickup full                                    | participant `waitlisted`                                                |
| C       | invited           | a place opened; may confirm (and pay)          | participant `invited`, no hold                                          |

## Events

| Event                              | Source                                                      |
| ---------------------------------- | ----------------------------------------------------------- |
| join, leave                        | player, guardian                                            |
| place opens (cancellation, expiry) | another player; cron                                        |
| offer                              | system (`offerOpenPlaces`, `duna_offer_pickup_waitlist`)    |
| offer expires                      | cron `/api/cron/catalog-participation` (`*/5`)              |
| book (accept)                      | player through normal checkout                              |
| reconcile division selection       | payment webhook, team claim, staff, cron `event-operations` |

## Transitions

| Machine | From              | Event              | Guard                                                                                                      | To         | Side effects                                                                     |
| ------- | ----------------- | ------------------ | ---------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------- |
| A       | none              | join               | occurrence `scheduled`, in the future; rule has waitlist; not already booked; fewer open places than asked | waiting    | `position = max + 1` (retry ×3 on conflict)                                      |
| A       | waiting           | offer              | open = capacity − confirmed − held − live offers > 0; entry `quantity ≤ open`; never skips a larger entry  | offered    | `hold_expires_at = min(now + 120 min, startsAt)`; "waitlist-offer" notice queued |
| A       | offered           | book               | `claimOccurrencePlace` succeeds (own offer not counted against them)                                       | accepted   | `acceptWaitlistOnBooking`                                                        |
| A       | offered           | hold passes        | `hold_expires_at ≤ now`                                                                                    | expired    | next cron run offers to the next person                                          |
| A       | waiting / offered | leave              | own entry or requested by them                                                                             | cancelled  | a declined offer triggers `offerOpenPlaces`                                      |
| B       | none              | enter a full event | occupied (confirmed, checked-in, live pending) ≥ `sessions.capacity`                                       | waitlisted | `waitlist_entries` row `waiting`                                                 |
| B       | waitlisted        | enter again        | occupied < capacity                                                                                        | pending    | `waitlist_entries` row deleted, hold created                                     |
| B       | (team) waitlisted | reconcile          | fully paid, ranked inside `maximumTeams`, `promotable`                                                     | confirmed  | registration `confirmed`, team created                                           |
| C       | none              | join a full pickup | waitlist enabled                                                                                           | waitlisted |                                                                                  |
| C       | waitlisted        | a place opens      | `leavePickup` of a place-holding participant; capacity − occupied > 0                                      | invited    | oldest first (`created_at`), audit row                                           |

### Step list: taking a place (A, with or without a waitlist offer)

`startCatalogCheckout` (`catalog-checkout.ts`), **not one transaction**:

1. `assertNotAlreadyBooked` (read; releases a stale expired hold).
2. Unlocked count of active bookings; refuse if `reserved + quantity > capacity` (does not count waitlist holds).
3. `insertCheckout()` = `database.batch([... orders, order_items, catalog_fulfillments(details.placeClaimPending = true)])`. The 0118 partial unique index refuses a duplicate here.
4. `claimOccurrencePlace` (`engine.ts`), **its own transaction**: `SELECT capacity … FOR UPDATE` on the occurrence; sum every other active booking that is not `placeClaimPending`; add live offers held for **other** people; if `taken + held + quantity > capacity` return false; else clear `placeClaimPending`, set `placeClaimedAt`.
5. On false: `batch` cancels the fulfilment and the order; error "no longer has enough open places". Nothing was charged yet.
6. Payment follows (credits now; card via the provider with `orders.expires_at`).
7. On confirmation `afterCatalogBookingConfirmed`: `acceptWaitlistOnBooking`, notices, or `settleRefilledPlaces` after the decision.

So capacity is a check-then-insert made safe by an insert-then-claim under a row lock. There is no DB constraint on the count.

Promotion with payment: an offered person pays through the same checkout; the hold is honoured only in step 4. Expiry: `expireWaitlistOffers` (one `UPDATE … WHERE status='offered' AND hold_expires_at <= now`), then `offerOpenPlaces`.

Event entry (B), one SQL function = one transaction: `FOR UPDATE` on the session row; cancel expired pending holds and their orders; count occupied; insert / update the registration as `pending` (with `hold_expires_at`, 35 min from `checkout.ts`) or `waitlisted`.

## Who may cause each transition

| Role             | May                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| Player, guardian | join, leave, book an offered place; a guardian for a managed child                                    |
| Staff            | (B) confirm or waitlist a team by hand (`setTeamSelection`), expand the field (`expandDivisionField`) |
| Cron             | expire offers, make offers (A); rating qualification (B)                                              |
| Webhook          | payment → `reconcilePaidOrderDivisionSelections` (B)                                                  |
| System           | offers after a cancellation (A, C)                                                                    |

## Invariants

1. (A) Claimed places + live offers for others ≤ capacity at each claim. Code under row lock.
2. (A) One live entry per person per session: checked by a read in `joinParticipationWaitlist`; a DB unique on position (`onConflictDoNothing`). A unique on (subject, person, live status) was not verified.
3. (A) An offer never skips a larger party ahead of it. Code (`break` in `offerOpenPlaces`).
4. (A) A hold never outlives the start. Code.
5. (B) Occupied ≤ `sessions.capacity`: SQL function under the session row lock.
6. (B) `waitlist_session_person_unique`, `waitlist_session_position_unique`: DB.
7. (B) `registration_pending_hold_required`: a pending registration has an order and a hold. DB check.
8. (C) Offers ≤ open places: SQL function under the pickup row lock.

## Terminal states

A: accepted, expired, cancelled. B: confirmed / cancelled / refunded. C: confirmed / cancelled.

## Timeouts and background jobs

| Timer                      | Value                                                                       | Where                                                                  |
| -------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| (A) offer hold             | 120 min, never past start                                                   | `PARTICIPATION_WAITLIST_HOLD_MINUTES` (`core/participation/policy.ts`) |
| (A) expiry and offer sweep | every 5 min, 200 subjects per run                                           | `processDueParticipation` → `expireWaitlistOffers`, `offerOpenPlaces`  |
| (B) entry checkout hold    | 35 min                                                                      | `checkout.ts` (`holdExpiresAt`)                                        |
| (B) hold release           | on the next entry attempt for that session, and `checkout-cleanup` (`*/10`) | SQL function; cron not traced in detail                                |
| (C) invited after waitlist | none                                                                        | —                                                                      |

## What the user sees

| State          | Player web                                                          | Player native                                              | HQ                         | Pro        |
| -------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------- | ---------- |
| (A) waiting    | "3 waiting" / own position (`components/player/play/play-view.tsx`) | `find/SessionDetailScreen.tsx`, `booking/BookingSheet.tsx` | "Full · 3 waiting"         | not traced |
| (A) offered    | offer with the hold time (`myWaitlistEntry.holdExpiresAt`)          | same                                                       | none found                 | none found |
| (A) expired    | none (no notice kind for expiry)                                    | none                                                       | none                       | none       |
| (B) waitlisted | checkout status "waitlisted"                                        | not traced                                                 | division list "Waitlisted" | not traced |
| (C) invited    | not traced                                                          | `match-host-panel.tsx`                                     | none                       | not traced |

## Interactions with other machines

- Sessions and offerings: capacity and the decision (`claimOccurrencePlace`, `afterCatalogBookingConfirmed`).
- Registrations and teams (B): `reconcileDivisionSelection` rewrites `team_entries` and `registrations` in one transaction.
- Payments: an offered place is paid by the ordinary checkout; no payment is taken at offer time.
- Notices: `participation_notices` rows (queued; sending not built, see sessions file gap 8).

## If implicit: the explicit machine it should be

B and C should use A's states. B today: `waitlist_entries` supports `offered` / `promoted_at` / `hold_expires_at` but only `waiting` is ever written (by `duna_hold_session_registration`; the row is deleted on entry) and nothing reads it for promotion; the real state is `registrations.status`. C today: "offered" is spelled `invited` with no hold and no expiry (`duna_offer_pickup_waitlist`). Proposed for all three: waiting → offered(hold) → accepted | expired | cancelled, with one promotion job.

## Gaps and risks noticed

1. **Two concurrent offer runs can over-offer and then deadlock both people.** `offerOpenPlaces` computes `open` without a lock; `leaveParticipationWaitlist` and the cron can run it at once for one session, each offering the single open place to a different entry (each update is conditional only on its own row). Then each person's `claimOccurrencePlace` counts the other's hold and refuses: neither can book until one hold expires (up to 2 h). Stuck user. Possible, not confirmed.
2. **Event waitlist (B) has no promotion.** A cancellation never offers the place; a waitlisted person gets it only by trying to enter again, and nobody tells them. `waitlist_entries.offered` / `promoted_at` are never written. Stuck user. Confirmed in code.
3. **Pickup offer never expires (C).** `waitlisted → invited` has no hold; if that person ignores it, the next person in line is not offered until someone else leaves. Stuck user. Confirmed in code.
4. **Stale `waiting` entries are never closed.** Nothing cancels entries when the session starts or is cancelled; the global sweep takes 200 distinct subjects with a `waiting` entry and skips started ones, so old sessions can crowd out live ones. Stuck user at scale. Confirmed in code (no writer); the crowding is possible.
5. **Expiry is silent.** No notice kind for an expired offer; the person drops out of line (`expired` is terminal) and must rejoin at the back. Confusing. Confirmed in code.
6. **Offers are told by a queued notice only.** With sending not built, a 2-hour hold can pass unseen. Stuck user. Confirmed in doc.
7. **The unlocked pre-check ignores waitlist holds** (step 2), so the UI can say "book" and the claim refuses. Confusing. Confirmed in code.
8. **Capacity raise does not offer** (doc "Not built yet"); the next cron run does offer because `offerOpenPlaces` recomputes `open`. Up to 5 min delay. Low.
9. **(B) Session capacity counts people, division places count teams**; a team can hold a session place while `waitlisted` for its division. Surfaces may disagree about "full". Possible, not confirmed.
