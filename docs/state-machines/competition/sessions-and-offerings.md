# Sessions and offerings (group sessions that fill up)

**Kind today:** mixed (an explicit pure machine in `@duna/core`, driven by facts spread over four tables). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Thing                    | Data                                                                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The machine              | `packages/core/src/participation/state.ts`: `PARTICIPATION_STATES`, `PARTICIPATION_EDGES`, one transition function; policy constants in `participation/policy.ts`                                                                                                                                      |
| One decision per subject | `participation_decisions` (`subject_type` ∈ catalog-session-occurrence, session, division, pickup-session; `outcome` ∈ minimum-met, run-under-minimum, cancel-under-minimum, cancelled-by-club; `forced_outcome` = run; `lock_override_at`; rule snapshot) (`packages/db/src/schema/participation.ts`) |
| Catalog session          | `catalog_session_occurrences.status` (scheduled, cancelled, complete), `participation_outcome`, `participation_decided_at`, `decided_headcount`, `participation_settled_at` (a mirror of the decision)                                                                                                 |
| Booking                  | `catalog_fulfillments.status` (held, pending, ready, fulfilled, cancelled, refunded), `details.quantity`, `details.placeClaimPending` / `placeClaimedAt`; `orders.status`, `orders.expires_at`                                                                                                         |
| Event / calendar session | `sessions.status` (`session_status`), `sessions.capacity`, `minimum_capacity`, `participation`, `participation_review_state` (pending, kept, changed)                                                                                                                                                  |
| Money after the decision | `catalog_participation_settlements`, `participation_adjustments` (late-cancel-final-price, place-refilled, card-group-difference)                                                                                                                                                                      |
| Notices                  | `participation_notices` (queued, sent, failed, skipped)                                                                                                                                                                                                                                                |

Writers: `catalog-checkout.ts` `startCatalogCheckout`, `catalog-session-bookings.ts` `bookCatalogSessions` / `cancelCatalogSessionBooking`, `services/participation/engine.ts` `claimOccurrencePlace` / `afterCatalogBookingConfirmed` / `settleRefilledPlaces`, `catalog-participation.ts` `evaluateCatalogSessionParticipation` / `refundCancelledOccurrenceBookings`, `services/participation/operator.ts` (`extendParticipationLock`, `runParticipationAnyway`, `cancelParticipationSession`, `resolveParticipationCancelRequest`, `decideParticipationNow`), `services/participation/subjects.ts` `evaluateSubjectParticipation` (event sessions, divisions, pickups). Readers: `catalog-participation-rules.ts` `occurrenceParticipationState`, `services/participation/catalog.ts` `catalogSessionPicture`.

## States

| State           | Meaning                                   | Data                                                                                    |
| --------------- | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| needs-players   | before the decision, under the minimum    | `outcome` null, confirmed places < min                                                  |
| minimum-reached | before the decision, min met, places left | `outcome` null, min ≤ confirmed < capacity                                              |
| full            | every place taken                         | confirmed + held + live offers ≥ capacity                                               |
| confirmed       | decided, minimum met                      | `outcome = minimum-met`                                                                 |
| running-small   | decided under the minimum, runs           | `outcome = run-under-minimum` (rule says run, "run anyway", or decided after the start) |
| cancelled-low   | decided under the minimum, cancelled      | `outcome = cancel-under-minimum`, occurrence `cancelled`                                |
| cancelled-club  | a person at the club cancelled            | `outcome = cancelled-by-club`, occurrence `cancelled`                                   |
| done            | ended, attendance open                    | derived: `endsAt` passed (occurrence `complete` is never written)                       |
| settled         | attendance closed                         | derived: `endsAt` + 24 h, `participation_settled_at`                                    |

## Events

| Event                               | Source                                         |
| ----------------------------------- | ---------------------------------------------- |
| booked / cancelled                  | player, guardian; staff at the desk            |
| lock (decision time reached)        | cron `/api/cron/catalog-participation` (`*/5`) |
| run-anyway, extend-lock, decide now | staff                                          |
| club-cancel, coach cancel request   | staff                                          |
| payment confirmed / hold expired    | webhook, `checkout-cleanup` cron (`*/10`)      |
| end, attendance-closed              | clock                                          |

## Transitions

| From                             | Event       | Guard                                                                          | To             | Side effects                                                                                                         |
| -------------------------------- | ----------- | ------------------------------------------------------------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| needs-players / minimum-reached  | booked      | occurrence `scheduled`, start in the future, not already booked, place claimed | recomputed     | rule snapshot at first booking (`ensureCatalogDecision`); "booked-needs-players" and reminder notices                |
| any open                         | cancelled   | before the lock: free; after: "I understand"                                   | recomputed     | before: full return; after: `late-cancel-final-price` adjustment; `offerOpenPlaces`                                  |
| needs-players                    | lock        | `now ≥ effectiveLockAt`; rule cancel; not started; not forced                  | cancelled-low  | occurrence `cancelled`; every booking refunded (`refundCancelledOccurrenceBookings`); notices to bookers and coaches |
| needs-players                    | lock        | rule run, or `forced_outcome = run`, or `now ≥ startsAt`                       | running-small  | settle prices                                                                                                        |
| minimum-reached / full           | lock        |                                                                                | confirmed      | settle each booking to the final tier, return the difference once                                                    |
| open                             | run-anyway  | `outcome` null                                                                 | same (forced)  | `forced_outcome = run`                                                                                               |
| open                             | extend-lock | `outcome` null; valid new time                                                 | same           | `lock_override_at`; "lock-extended" notices                                                                          |
| any not ended, not cancelled-low | club-cancel | `payments:write`; strong confirmation                                          | cancelled-club | occurrence `cancelled`; refunds; notices                                                                             |
| confirmed / running-small        | end         | clock                                                                          | done → settled | attendance window 24 h                                                                                               |

### Step list: the decision at the cutoff (`evaluateCatalogSessionParticipation`, no enclosing transaction)

1. Read occurrence + item (`getDatabase`, primary).
2. `ensureCatalogDecision`: read or insert the `participation_decisions` row.
3. If `outcome` null and `now ≥ effectiveLockAt(decision)` (or `force`): `confirmedOccurrenceHeadcount` (plain read, **no lock on the occurrence**).
4. `decideParticipationMinimum` (pure); late or forced → `run-under-minimum`.
5. **Claim:** `UPDATE participation_decisions SET outcome … WHERE id = ? AND outcome IS NULL RETURNING` (one statement; the loser re-reads).
6. Mirror: `UPDATE catalog_session_occurrences SET participation_outcome, status WHERE status='scheduled' AND participation_outcome IS NULL` (a second statement).
7. Winner only: audit, notices, log.
8. `cancel-under-minimum` → `refundCancelledOccurrenceBookings`: loop over bookings, each with its own writes (`batch` per unpaid booking, `refundOrganizationOrder` per paid one). Otherwise `settleBookingCredits` per booking, each in its own transaction with `FOR UPDATE`.

Re-entrancy: the cron re-selects cancelled sessions that still have active bookings and decided sessions not yet settled (`processDueCatalogParticipation`), so an interrupted run resumes.

## Who may cause each transition

| Role                                | May                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------ |
| Player, guardian                    | book (self, child, guests), cancel own booking                           |
| Coach (assigned)                    | mark attendance; ask to cancel (`requestParticipationCancel`)            |
| Director (`sessions:write`)         | set the rule, extend the lock, run anyway, decide now, decline a request |
| Owner / director (`payments:write`) | cancel with refunds; approve a coach's request                           |
| Cron                                | lock decision, settlement, releasing bookings of cancelled sessions      |
| Webhook                             | confirm a card booking (order paid)                                      |

## Invariants

1. One active booking per person per occurrence: DB partial unique index `catalog_fulfillment_occurrence_person_active_unique`.
2. Claimed places + live waitlist holds ≤ capacity: code, `claimOccurrencePlace` under `FOR UPDATE` on the occurrence row. No DB constraint.
   The same claim refuses a person who already plays in the session, on any place of any booking (`catalog_booking_attendees`). Modelled in `ClinicPlayers`; what counts as a player is in `docs/product/attendees.md`.
3. `outcome` is written once: the conditional update in step 5 (and the same pattern in `cancelParticipationSession`). Code.
4. After the decision, numbers never cancel: `evaluate…` only decides when `outcome` is null. Code.
5. A started session is never auto-cancelled: `decidedLate`. Code.
6. Occurrence mirror equals the decision: nothing enforces it (two statements).
7. `occurrence.capacity > 0`, `sessions.capacity ≥ minimum_capacity > 0`: DB checks.

## Terminal states

cancelled-low, cancelled-club, settled.

## Timeouts and background jobs

| Job / timer                 | Value                                                                 | Defined in                                                                                  |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Decision / free-cancel time | default 24 h before the start, max 7 days                             | `PARTICIPATION_POLICY.defaultLockMinutesBeforeStart`, `MAX_PARTICIPATION_LOCK_MINUTES`      |
| Schedule                    | every 5 min, 50 sessions per run (max 200), start within −14 d … +7 d | `apps/web/vercel.json`, `processDueCatalogParticipation`                                    |
| Reminder                    | 24 h before the lock, once per booking                                | `PARTICIPATION_REMINDER_MINUTES_BEFORE_LOCK`                                                |
| Attendance window           | 24 h after the end                                                    | `PARTICIPATION_ATTENDANCE_WINDOW_MINUTES`                                                   |
| Card / cash checkout hold   | `orders.expires_at`                                                   | `catalog-checkout.ts`; released by `checkout-cleanup` (`*/10`) and `assertNotAlreadyBooked` |

## What the user sees

| State              | Player web                                   | Player native                           | HQ                                                                      | Pro                                  |
| ------------------ | -------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| needs-players      | "Needs 2 more · Confirms Thu 6:00 PM"        | same sentence (`participation/copy.ts`) | "At risk · needs 2 by …" (`components/participation/session-sheet.tsx`) | `features/session/SessionScreen.tsx` |
| minimum-reached    | "Minimum reached"                            | same                                    | "On track · 4 of 12"                                                    | same                                 |
| full               | "Full" · "Join the waitlist"                 | `find/SessionDetailScreen.tsx`          | "Full · 3 waiting"                                                      | same                                 |
| confirmed / small  | "Confirmed · 5 players" / "small group"      | same                                    | "Confirmed · 5" / "Running with 2 of 4"                                 | same                                 |
| cancelled-low/club | "Cancelled · not enough players" / "by club" | same                                    | "Cancelled · 2 of 4 booked"                                             | `CancelSheets.tsx`                   |
| done / settled     | "Done"                                       | "Done"                                  | "Mark attendance" / "Done"                                              | attendance                           |

Words come from `packages/core/src/participation/sentence.ts` and `copy.ts`; per-screen wiring was not traced line by line.

## Interactions with other machines

- Waitlist: `claimOccurrencePlace` counts live offers; `afterCatalogBookingConfirmed` → `acceptWaitlistOnBooking`; a cancellation → `offerOpenPlaces`. Separate statements, no shared transaction.
- Payments / refunds: `refundOrganizationOrder` per booking, outside any session-level transaction.
- Duna Pay delivery: reads the occurrence mirror (`participation_outcome`, `status`).
- Event sessions, divisions, pickups: same decision row through `subjects.ts`; cancelling writes `sessions.status = cancelled` or `pickup_sessions.status = cancelled` (`cancelSubjectHost`), then refunds participant by participant.

## If implicit: the explicit machine it should be

The machine is explicit in `state.ts`; the gap is that no row stores the state. Proposed: store `participation_decisions.state` (the nine values) written by the same functions that today write `outcome`, and derive nothing in readers. Scattered fields today: `outcome` (`evaluateCatalogSessionParticipation`, `cancelParticipationSession`, `evaluateSubjectParticipation`); `forced_outcome` (`runParticipationAnyway`); `lock_override_at` (`extendParticipationLock`); occurrence mirror (`evaluateCatalogSessionParticipation` step 6, `operator.ts` line ~830); full / needs-players (computed in `placesFromRows`, `occurrenceParticipationState`).

## Gaps and risks noticed

1. **The decision reads the headcount without a lock.** Step 3 is a plain read; step 5 claims afterwards. Scenario: the third player of a minimum-3 session pays in the seconds between; the session is cancelled "2 of 3" and that player is refunded although the minimum was met. Wrong result. Possible, not confirmed.
2. **A booking can land on a session already decided "cancel".** `startCatalogCheckout` checks `occurrence.status === 'scheduled'`, and the status flips in step 6, after the claim in step 5. The cron's "cancelled with bookings still to release" sweep later refunds it. Confusing (booked, then cancelled minutes later). Possible, not confirmed.
3. **Crash between the booking insert and `claimOccurrencePlace` leaves a `placeClaimPending` booking.** It is ignored by other claims but counted by the unlocked pre-checks (`catalog-checkout.ts` ~1139, `catalog-session-bookings.ts` ~356), so the session shows one place fewer; a credit order has no `expires_at`, so nothing releases it. Stuck place. Possible, not confirmed.
4. **Cron starvation.** `processDueCatalogParticipation` takes 50 candidates ordered by `startsAt`, including sessions whose lock is not yet due; a session with an early lock (up to 7 days before) can sit behind 50 earlier-starting sessions with later locks. Missed decision → runs under minimum. Wrong result. Possible, not confirmed.
5. **Occurrence mirror and decision can disagree** (two statements, no transaction). Payments read the mirror. Wrong payout timing. Possible.
6. **`catalog_session_occurrences.status = 'complete'` is in the check and in `PlayerCatalogSessionBooking.sessionStatus` but never written.** Dead value. Confirmed in code.
7. **Atomic multi-session booking is compensated, not transactional** (`bookCatalogSessions` books one by one and rolls back by refund); `rollbackIncomplete` leaves "partial". Money / confusing. Confirmed in code (the result says so).
8. **Notices are queued; sending is PART-5** (`docs/product/participation.md` "Not built yet"). A cancelled-low session may tell nobody until a person opens the app. Stuck user. Confirmed in the product doc; the dispatcher was not found.
9. **Declining a coach's cancel request tells nobody** (doc: "no staff inbox yet"). Confusing. Confirmed in doc.
10. **`sessions.status` for ordinary sessions never becomes `completed`** (only `finishEvent` writes it); "done" is clock-derived, so any reader filtering on `status` treats a past clinic as open. Surfaces disagree. Confirmed in code.
