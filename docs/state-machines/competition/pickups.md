# Pickup games

**Kind today:** mixed (explicit status columns; "full", "locked" and "ended" are derived). **Area:** competition. **Modelled in TLA+:** see README

## Added 5 December 2026

- **Requests from outside the Sand Rating range** (`match_join_requests`, `match_join_request_votes`): requested → approved / declined (the owner alone, or two confirmed players) / expired (start, or the match filled) / cancelled (match cancelled). An approved request lets that person past the rating check and a private match's door. `services/shared-bookings/join-requests.ts`.
- **Open-match court** (`open_match_courts`): not-held → held → released → held … → locked (final) or cancelled (final, every paid place refunded). `services/shared-bookings/open-match.ts`; modelled in `tla/OpenMatchCourt.tla` (3 checks). Rules in `docs/product/shared-bookings.md`.

## Where it lives

| Thing        | Data (`packages/db/src/schema.ts`)                                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pickup       | `pickup_sessions.status` (active, cancelled, completed), `visibility` (public, unlisted, private), `approval_required`, `capacity` (> 1), `starts_at` / `ends_at`, `smart_rules.waitlistEnabled`, `participation` (group rule), `participation_review_state`, `court_booking_id` |
| Participant  | `pickup_participants.status` (`registration_status`: invited, pending, confirmed, waitlisted, cancelled, refunded, checked-in), `order_id`, `hold_expires_at`, `paid_by_person_id`                                                                                               |
| Join request | `pickup_join_requests.status` (requested, approved, rejected, cancelled, expired), `expires_at`, `reviewed_at`                                                                                                                                                                   |
| Decision     | `participation_decisions` with `subject_type = pickup-session`                                                                                                                                                                                                                   |

Writers: SQL `duna_join_pickup`, `duna_offer_pickup_waitlist` (`packages/db/drizzle/0062_next_lucky_pierre.sql`); `packages/api/src/pickup-service.ts` (`requestPickupJoin`, `reviewPickupJoinRequest`, `updatePickup`, `invitePickupPlayers`, `replacePickupPlayer`, `cancelPickup`, `leavePickup`); `checkout.ts` `startEventCheckout` → `joinPickupGroup`; `player-bookings.ts` `cancelPlayerBooking` (pickup branch); `services/schedule/bookings.ts` (a court booking moved or cancelled takes its pickup with it); `services/participation/subjects.ts` `cancelSubjectHost` (under the minimum). Words: `packages/core/src/pickup-invitation.ts`. Readers: `loadPickupManagement`, discovery.

## States

| Pickup          | Meaning                                           | Data                                           |
| --------------- | ------------------------------------------------- | ---------------------------------------------- |
| active          | open or full, not started                         | `status = active`, `starts_at > now`           |
| in play / ended | started / over                                    | derived from the clock (status stays `active`) |
| cancelled       | host, club, court booking or minimum cancelled it | `status = cancelled`                           |
| completed       | in the check                                      | **no writer found**                            |

| Participant          | Meaning                                                           |
| -------------------- | ----------------------------------------------------------------- |
| invited              | the host invited them, or a waitlist place opened; holds no place |
| pending              | paying; holds a place until `hold_expires_at`                     |
| confirmed            | has a place                                                       |
| waitlisted           | pickup full, waitlist on                                          |
| checked-in           | arrived                                                           |
| cancelled / refunded | left, replaced, or pickup cancelled                               |

Join request: requested → approved / rejected; cancelled when the pickup is cancelled; `expired` has no writer.

## Events

| Event                            | Source                                              |
| -------------------------------- | --------------------------------------------------- |
| create, edit, cancel             | host                                                |
| invite players, replace a player | host or a confirmed player (invite); host (replace) |
| ask to join, join, pay, leave    | player (adult; guardian for a child)                |
| approve / reject a request       | host                                                |
| payment succeeded / hold expired | webhook; next join attempt                          |
| decision time under the minimum  | cron `/api/cron/catalog-participation`              |
| court booking moved or cancelled | staff or the booker                                 |

## Transitions

| From                                          | Event                      | Guard                                                                                             | To                         | Side effects                                                                  |
| --------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------- |
| none                                          | ask to join                | `approval_required`; active; not started; not the host                                            | request `requested`        |                                                                               |
| requested                                     | host reviews               | host; request still `requested`; active; not started                                              | approved / rejected        | audit only: **no participant row is created**                                 |
| none / invited / waitlisted                   | join (free)                | SQL: pickup row `FOR UPDATE`; active; not ended; eligible; occupied < capacity                    | confirmed                  | expired pending holds and their orders cancelled first                        |
| none / invited / waitlisted                   | join (paid)                | same, with an order                                                                               | pending (hold)             | "capacity held while checkout is active" audit                                |
| none                                          | join when full             | waitlist enabled                                                                                  | waitlisted                 | `pickup_full` error when the waitlist is off                                  |
| pending                                       | payment succeeded          | webhook                                                                                           | confirmed                  | not traced in detail                                                          |
| confirmed / checked-in / pending / waitlisted | leave                      | active; not started                                                                               | cancelled                  | if a place was freed: `duna_offer_pickup_waitlist(1)` in the same transaction |
| waitlisted                                    | a place opens              | waitlist enabled; capacity − occupied > 0                                                         | invited                    | oldest first; no hold, no expiry                                              |
| active                                        | host cancels               | host; active; not started; **no other** confirmed / checked-in / pending / waitlisted participant | pickup cancelled           | open requests cancelled                                                       |
| active                                        | host leaves with others in | host has a confirmed / checked-in co-player                                                       | host participant cancelled | pickup stays active; `host_person_id` unchanged                               |
| active                                        | decision under min         | rule says cancel                                                                                  | pickup cancelled           | each paid place refunded; a paid place with no club is flagged to the host    |
| active                                        | court booking cancelled    | `services/schedule/bookings.ts`                                                                   | pickup cancelled           | every participant cancelled; open requests cancelled                          |
| active                                        | edit                       | host; active; not started; capacity ≥ max(2, occupied)                                            | active                     | participation rule marked `changed`                                           |

## Who may cause each transition

| Role             | May                                                               |
| ---------------- | ----------------------------------------------------------------- |
| Host             | edit, invite, replace, review requests, cancel (only while alone) |
| Confirmed player | invite others; leave                                              |
| Player           | ask, join, pay, leave                                             |
| Guardian         | join for a child (`pickupSubjectPersonIds` in `checkout.ts`)      |
| Club staff       | only through the court booking behind the pickup                  |
| Cron             | minimum decision                                                  |
| Webhook          | payment confirmation                                              |

## Invariants

1. Occupied (confirmed, checked-in, live pending) ≤ capacity: SQL function under the pickup row lock. No DB constraint.
2. `capacity > 1`, `ends_at > starts_at`, valid status / visibility / format: DB checks.
3. A pending participant has an order and a hold: DB check.
4. One pickup per court booking: DB unique on `court_booking_id`.
5. The host cannot cancel once another player is in: code (`cancelPickup`).
6. Waitlist offers ≤ open places: SQL (`duna_offer_pickup_waitlist`).

## Terminal states

Pickup: cancelled (`completed` is unreachable; a played pickup stays `active`). Participant: cancelled, refunded. Request: approved, rejected, cancelled.

## Timeouts and background jobs

- Paid join hold: `hold_expires_at` from `startEventCheckout` (35 min); released on the next join attempt (inside `duna_join_pickup`) and by the checkout cleanup cron (`*/10`, not traced for pickups).
- Decision time: the pickup's own rule, evaluated by `processDueSubjectParticipation` every 5 min.
- Invitations and approved requests: no expiry. `pickup_join_requests.expires_at` exists and nothing reads it for expiry.

## What the user sees

| State               | Player web                                                                  | Player native                          | HQ   | Pro                                                    |
| ------------------- | --------------------------------------------------------------------------- | -------------------------------------- | ---- | ------------------------------------------------------ |
| active, places left | pickup page `/events/pickup-<id>` with join                                 | `features/pickup`, `match-details.tsx` | none | `apps/web/components/pro/pickup-actions.tsx` (web Pro) |
| full / waitlisted   | join the waitlist                                                           | same                                   | none | not traced                                             |
| requested           | "request sent"; host sees the request (`match-host-panel.tsx`)              | host panel                             | none | none                                                   |
| approved            | not traced: the requester still has to join                                 | not traced                             | none | none                                                   |
| invited             | invite words from `pickupInviteExplanation` ("Spots stay open until then.") | same                                   | none | none                                                   |
| cancelled           | cancelled in bookings (`components/player/play`)                            | bookings                               | none | none                                                   |
| ended               | clock-derived                                                               | clock-derived                          | none | none                                                   |

## Interactions with other machines

- Court booking: one-to-one; moving or cancelling the booking rewrites the pickup in the same transaction (`services/schedule/bookings.ts`).
- Participation decision: same engine as sessions (`subjects.ts`), separate statements per participant refund.
- Matches: a pickup's score is recorded as a casual match (`startSelfReportedMatch` / `recordCompletedMatch`); no foreign key back to the pickup was found.
- Text invitations: `invite_sms_messages` kind `pickup` (public pickups only).

## If implicit: the explicit machine it should be

Pickup: `active → started → ended` should be stored (or `completed` written by a job) instead of derived; today every reader compares `starts_at` / `ends_at` with the clock (`cancelPickup`, `leavePickup`, `reviewPickupJoinRequest`, `duna_join_pickup`). Join request: add the missing edge `approved → participant confirmed` (or have approval create the place) and write `expired`.

## Gaps and risks noticed

1. **Approving a join request gives no place.** `reviewPickupJoinRequest` only updates the request; the player must come back and join, and may find the pickup full. Nobody is told of the approval in this function. Stuck user. Confirmed in code.
2. **A host can leave and orphan the game.** `leavePickup` cancels the host's participation when co-players exist; `host_person_id` stays, so the only person who may edit, review requests or cancel is no longer playing. Stuck users. Confirmed in code.
3. **Waitlist place offered as `invited` with no hold or expiry**: see `waitlist-and-promotion.md` gap 3. Stuck user. Confirmed in code.
4. **`completed` is never written; `expired` (requests) is never written.** Dead values; history lists must use the clock. Confirmed by search.
5. **The host cannot cancel once anyone has joined**, even hours ahead; the only ways out are leaving (gap 2) or the minimum rule. `docs/product/participation.md` lists hand-cancel of pickups as "Not built yet". Stuck user. Confirmed in code.
6. **Leaving a paid place**: `leavePickup` sets `cancelled` and offers the waitlist but performs no refund itself; the refund lives in `cancelPlayerBooking`'s pickup branch. Two paths with different money outcomes. Money. Possible, not confirmed (the branch was not read end to end).
7. **Leaving after `starts_at` is refused** ("You do not have an active spot"), with a misleading message. Confusing. Confirmed in code.
8. **Requests are not capacity-aware**: any number may be `requested` and approved for one open place. Confusing. Confirmed in code.
