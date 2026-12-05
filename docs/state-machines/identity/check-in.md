# Check-in (pass, resolve, confirm, self, arrival, override)

**Kind today:** mixed (the pass is explicit; "checked in" is implicit, derived from four attendance stores plus a ledger). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing                   | Where                                                                                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pass                    | `member_passes.status` (`active`, `revoked`), `pass_key`, `signing_secret`; one active pass per person (`member_pass_person_active_unique`). `packages/db/src/schema/check-in.ts` |
| Legacy credential       | `people.membership_qr_token` (`duna:member:v1:<token>`), `people.duna_member_id` (typed six characters)                                                                           |
| Club settings           | `check_in_settings` (`opens_minutes_before` 60, `closes_minutes_after_end` 0, `auto_confirm` false, `self_check_in` false, `arrival_check_in` true, `arrival_radius_meters` 150)  |
| Arrival ledger          | `check_ins`, unique `(organization_id, person_id, target_kind, target_id)`; `target_kind` in `catalog-session`, `session`, `court-booking`, `match`, `member-entry`               |
| Coach arrival           | `staff_arrivals`, unique `(organization_id, person_id, local_date)`                                                                                                               |
| Idempotency             | `idempotency_records`, unique `(procedure, key)`, 24 h TTL. `packages/api/src/idempotency.ts` `executeIdempotent`                                                                 |
| Code format             | `packages/core/src/pass-code.ts` (`DP1` + key 26 + window 6 + signature 13; 30 s windows)                                                                                         |
| Issue / read / replace  | `packages/api/src/services/check-in/pass.ts` `ensureMemberPass`, `issuePassCode`, `readPassCode`, `replaceMemberPass`                                                             |
| Rules (pure)            | `packages/api/src/services/check-in/model.ts` `checkInWindowState`, `orderBlockers`, `rankMatches`, `autoConfirmTarget`                                                           |
| Candidates and blockers | `packages/api/src/services/check-in/candidates.ts` `loadCheckInCandidates`, `loadClubStanding`, `loadCheckInSettings`                                                             |
| Handlers                | `packages/api/src/services/check-in/index.ts` `resolveCheckIn`, `confirmCheckIn`, `selfCheckIn`, `recordArrival`, `writeAttendance`; `packages/api/src/routers/check-in.ts`       |
| Older one-step scan     | `packages/api/src/attendance-service.ts` `scanDunaMember` (still mounted for older Pro builds; does not write `check_ins`)                                                        |
| Clients                 | `apps/hq/components/check-in/use-check-in.ts`, `scan-station.tsx`; `apps/pro/src/features/checkin/CheckInScreen.tsx`; `apps/player/src/features/arrival/ArrivalSheet.tsx`         |

`packages/api/src/admission-service.ts` and `packages/core/src/admission.ts` are the event admission passes (registration and fan-ticket QR), not this machine; see `tickets.md`.

## States

Per (person, target) match, as `loadCheckInCandidates` `build` computes it:

| State        | Meaning                              | How it is represented in data                                                                                                                                                                                                                                                                                    |
| ------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| not listed   | Not on it, cancelled, or far in time | No candidate row (start more than 6 h ahead or ended more than 2 h ago relative to `at`; `from` / `until` in `loadCheckInCandidates`)                                                                                                                                                                            |
| `blocked`    | Something is in the way              | `blockers[]` non-empty: `membership-lapsed`, `payment-owed`, `desk-hold`, `waiver-unsigned`, `too-late`, `too-early`                                                                                                                                                                                             |
| `ready`      | Can be checked in now                | No blockers                                                                                                                                                                                                                                                                                                      |
| `checked-in` | Arrived                              | By kind: `catalog-session` = `participation_attendance.status = 'attended'`; `session` = `registrations.status = 'checked-in'`; `court-booking` / `match` = `activity_attendance.status = 'attended'`; `member-entry` = a `check_ins` row in the last 36 h; `staff-arrival` = a `staff_arrivals` row for the day |

Pass: `active` → `revoked` (row kept; a new `active` row is issued). Code freshness (reported, never a gate): `fresh` (within 90 s), `stale`, `static` (window `000000`), `legacy`.

## Events

| Event                                | Source                                          |
| ------------------------------------ | ----------------------------------------------- |
| Scan / search / typed code (resolve) | staff: desk or coach (HQ, Pro)                  |
| Confirm                              | staff: desk or coach                            |
| Confirm with override                | staff with `sessions:write`                     |
| Auto-confirm countdown ends          | system (client timer, HQ station), then confirm |
| Self check-in by arrival / by tap    | player, or verified guardian with `forPersonId` |
| Kept scan retried                    | retry (HQ station, same idempotency key)        |
| Replace pass                         | staff with `sessions:write`                     |
| Attendance changed elsewhere         | staff (attendance writers; see `attendance.md`) |
| Booking cancelled / refunded         | user, staff, webhook (other machines)           |

## Transitions

| From        | Event                                          | Guard                                                                  | To                                | Side effects                                                                                        |
| ----------- | ---------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------- |
| ready       | confirm                                        | role may see the target (`visibleTo`)                                  | checked-in                        | attendance writer for the kind; `check_ins` row; audit `check-in.confirmed`; coach Lock Screen push |
| blocked     | confirm                                        | no override                                                            | blocked (`BLOCKED`)               | none                                                                                                |
| blocked     | confirm + override                             | `sessions:write`; reason 3 to 300 characters                           | checked-in                        | as confirm; `overridden_blockers`, `override_reason`; audit `check-in.confirmed_with_override`      |
| blocked     | confirm + override                             | coach                                                                  | blocked (`OVERRIDE_NOT_ALLOWED`)  | none                                                                                                |
| checked-in  | confirm / self                                 |                                                                        | checked-in (`already-checked-in`) | none                                                                                                |
| any         | confirm                                        | target not among candidates                                            | refused `TARGET_NOT_AVAILABLE`    | none                                                                                                |
| ready       | self                                           | club allows a way in; junior rules; position verdict ok or tap allowed | checked-in                        | as confirm with `surface = self`, `method = arrival` or `app`                                       |
| blocked     | self                                           |                                                                        | blocked (`refused` + `todo[]`)    | none                                                                                                |
| checked-in  | attendance set to no-show / scheduled / absent | staff, other screens                                                   | see `attendance.md`               | `check_ins` row is never removed                                                                    |
| pass active | replacePass                                    | `sessions:write`                                                       | revoked + new active              | `people.membership_qr_token` rotated; audit `check-in.pass_replaced`                                |

### The window rule (exact)

`checkInWindowState`: open iff `startsAt - opensMinutesBefore <= at <= endsAt + closesMinutesAfterEnd` (both ends included); earlier is `too-early`, later is `too-late`. `at` is the device's scan time from the request, accepted when `now - 24 h <= at <= now + 5 min` (`assertScanTime`) for the desk; self check-in ignores it and uses the server's `now` (F26 fix). A coach's arrival has no window (local day).

### Blockers and who can override

| Blocker             | Raised when (`candidates.ts`)                                                                                 | Desk override   | Coach | Self |
| ------------------- | ------------------------------------------------------------------------------------------------------------- | --------------- | ----- | ---- |
| `payment-owed`      | linked order in `draft` / `pending` / `failed` with total > 0; unpaid court share; viewer sees paid state     | yes             | no    | no   |
| `desk-hold`         | same condition, viewer has no payment scope                                                                   | yes             | no    | n/a  |
| `waiver-unsigned`   | a required assignment of an `active` waiver document with no unexpired execution for the person (any version) | yes             | no    | no   |
| `membership-lapsed` | member-entry on a lapsed plan (and offerings that need a membership)                                          | yes             | no    | no   |
| `too-early`         | before the window                                                                                             | yes             | no    | no   |
| `too-late`          | after the window                                                                                              | yes (see gap 6) | no    | no   |

## Step lists (reads and writes in order)

**`operator.checkIn.resolve`** (`resolveCheckIn`): no write, no transaction.

1. `staffAccess` (scopes), `assertScanTime`.
2. `loadCheckInSettings` (read `check_in_settings`).
3. `readPassCode`: read `member_passes` by key, verify HMAC, check `status`, read `people` (active). Legacy: read `people` by token or member number.
4. `loadPerson` (read `people`).
5. `loadFor`: `loadCheckInSettings`, `loadClubClock`, `loadClubStanding` in parallel; then `loadCheckInCandidates` (reads bookings and orders per kind, `check_ins` last 36 h, `staff_arrivals`, waiver assignments and executions, `activity_attendance`).
6. `visibleTo`, `rankMatches`, `redactMoney`.

**`operator.checkIn.confirm`** (router `idempotent` → `confirmCheckIn`):

1. `executeIdempotent` claim: delete expired row, insert `idempotency_records` `onConflictDoNothing`; an existing row answers replay / `CONFLICT` / `TOO_MANY_REQUESTS` (in progress).
2. `staffAccess`, `assertScanTime`, `loadPerson`, `loadFor` (all reads, as resolve step 5). **Check.**
3. Find the candidate; answer `already-checked-in`, `BLOCKED`, `OVERRIDE_NOT_ALLOWED` or `TARGET_NOT_AVAILABLE` from that read.
4. `recordArrival` → `writeAttendance`, by kind. **Act, in the writer's own boundary:**
   - `catalog-session`: `recordParticipationAttendance` (`services/participation/operator.ts`): read occurrence, check `now` against `opensAt` and `endsAt + 1440 min`, read `participation_attendance`, upsert it (unique `booking_id`), update `catalog_fulfillments` to `fulfilled`, insert audit. Separate statements, no transaction.
   - `session`: `recordSessionAttendance` (`people-service.ts`): read registration; one `database.batch` of upsert `session_attendance`, update `registrations.status = 'checked-in'` (no guard on the current status), insert audit.
   - `court-booking` / `match`: `recordActivityAttendance` (`attendance-service.ts`): `resolveActivityParticipant` re-checks the booking is confirmed; one transaction: upsert `activity_attendance`, set `pickup_participants.status = 'checked-in'` for a match, insert audit.
   - `staff-arrival`: insert `staff_arrivals` `onConflictDoNothing`; audit only if a row was inserted.
   - `member-entry`: nothing.
5. Insert `check_ins` `onConflictDoNothing` (autocommit).
6. If a row came back, insert `audit_log` (autocommit).
7. `afterCheckIn` → `pushArrivalActivity` for `session` / `catalog-session` (errors swallowed).
8. `executeIdempotent` `complete`: store the answer on the idempotency row.

There is **no transaction across steps 2 to 8**. Steps 4, 5 and 6 commit separately.

**`player.checkIn.self`** (`selfCheckIn`): as confirm, with before step 4: guardianship read (`guardedJunior`), junior's `location_preferences.arrival_check_in` read, `judgeArrivalEvidence` against `venues` positions (`loadArrivalPlaces`). The recorder is the member with a synthetic `sessions:write` scope. The position is not stored; the idempotency request hash replaces it with `"sent"`.

**`operator.checkIn.replacePass`** (`replaceMemberPass`): update `member_passes` to `revoked`; update `people.membership_qr_token`; `ensureMemberPass` (insert `onConflictDoNothing`, then read); insert audit. Four separate statements.

## Idempotency and concurrency

| Case                                             | What happens                                                                                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same key, same request                           | First answer replayed (a refusal is replayed too)                                                                                                                                                  |
| Same key, different request                      | `CONFLICT`                                                                                                                                                                                         |
| Same key while the first is still running        | `TOO_MANY_REQUESTS`                                                                                                                                                                                |
| New key, already checked in (sequential)         | `already-checked-in`; a missing ledger row is written (`writeLedger`, audit `check-in.ledger_repaired`), else nothing                                                                              |
| Two staff (or staff and self) at the same moment | Both pass step 2 as `ready`. Both writers run (upserts; two audit rows). One `check_ins` row (unique index + `onConflictDoNothing`). **Both are answered `checked-in`**; only one ledger audit row |
| Double scan on one device                        | Second resolve shows `checked-in`; a second confirm answers `already-checked-in`                                                                                                                   |
| Code replay                                      | A stale rotating code, a screenshot and a static wallet code all resolve to the person; the desk sees `codeFreshness`. Only `replacePass` stops a copied code                                      |

## Who may cause each transition

| Role                                     | Resolve / confirm                              | Override | Replace pass | Settings |
| ---------------------------------------- | ---------------------------------------------- | -------- | ------------ | -------- |
| Owner, manager, front desk               | anyone at the club (`sessions:write`)          | yes      | yes          | yes      |
| Coach (`sessions:read` + `members:read`) | people on sessions the coach runs; own arrival | no       | no           | read     |
| Scorekeeper, accountant                  | `FORBIDDEN`                                    | no       | no           | no       |
| Player                                   | self only (`player.checkIn.self`)              | no       | no           | no       |
| Guardian (verified)                      | self for the junior (`forPersonId`)            | no       | no           | no       |
| Webhook, cron                            | none                                           |          |              |          |

## Invariants

1. At most one `check_ins` row per (club, person, kind, target). DB unique index.
2. At most one active pass per person. DB partial unique index.
3. `status = 'revoked'` iff `revoked_at` is set. DB check.
4. A ledger row with overridden blockers has a reason of at least 3 characters. DB check.
5. At most one `staff_arrivals` row per coach per club per local day. DB unique index.
6. A `check_ins` row for a booked kind implies the owning attendance store says attended. **Not enforced**: the ledger and the attendance write are separate commits, and attendance can be changed later without touching the ledger.
7. A coach never overrides. Code (`confirmCheckIn`).
8. Self check-in never overrides and never offers `staff-arrival`. Code (`selfCheckIn`).
9. A club learns who a pass belongs to only if the person has a relationship with the club. Code (`resolveCheckIn`).

## Terminal states

None for attendance (it can be changed). The ledger row is permanent: nothing deletes `check_ins` or `staff_arrivals` (no delete found in `packages` or `apps`). A revoked pass is terminal.

## Timeouts and background jobs

| What                              | Value                                       | Where                                            |
| --------------------------------- | ------------------------------------------- | ------------------------------------------------ |
| Code window / "fresh"             | 30 s / 90 s                                 | `pass-code.ts`, `pass.ts` `FRESH_SECONDS`        |
| Scan time accepted                | 24 h old to 5 min ahead                     | `index.ts` `assertScanTime`                      |
| Listed too early / too late       | 6 h / 2 h                                   | `model.ts`, `candidates.ts`                      |
| Ledger look-back for "checked in" | 36 h                                        | `candidates.ts`                                  |
| Idempotency record                | 24 h                                        | `idempotency.ts`                                 |
| Auto-confirm countdown            | 3 s (2 to 10)                               | `check_in_settings.auto_confirm_seconds`, client |
| Rate limits                       | 600 / min per club; self 20 burst, 10 / min | `routers/check-in.ts`                            |

No cron touches check-in.

## What the user sees

| State                                  | Player web | Player native                                | HQ                                                    | Pro                                         |
| -------------------------------------- | ---------- | -------------------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| ready                                  | none       | Arrival sheet "Check in now?"                | Card with "Check in" (green path)                     | Checks in without another tap when only one |
| blocked                                | none       | Sheet steps: pay, sign, wait, not here, desk | Amber card, blocker and its action, override for desk | "Not checked in yet" with the reason        |
| checked-in                             | none       | Sheet "done" (already or new)                | Green card; row in "Checked in today"                 | Confirmation                                |
| not found / revoked / not at this club | none       | none                                         | Red card                                              | Message                                     |
| stale code                             | none       | none                                         | "Old code (a screenshot?)"                            | not traced                                  |

## Interactions with other machines

| Other machine        | Direction                              | Where                                   | One transaction?           |
| -------------------- | -------------------------------------- | --------------------------------------- | -------------------------- |
| Attendance           | writes                                 | `writeAttendance`                       | no                         |
| Registration status  | writes `checked-in`                    | `recordSessionAttendance`               | batch with attendance only |
| Catalog fulfilment   | writes `fulfilled`                     | `recordParticipationAttendance`         | no                         |
| Pickup participant   | writes `checked-in`                    | `recordActivityAttendance`              | yes, with attendance       |
| Orders / payments    | reads (payment blocker)                | `loadCheckInCandidates`                 | no                         |
| Waivers              | reads                                  | `loadCheckInCandidates` `waiverBlocker` | no                         |
| Membership           | reads                                  | `loadClubStanding`                      | no                         |
| Guardian links       | reads                                  | `guardedJunior`                         | no                         |
| Arrival and ETA      | reads the ledger; pushed after confirm | `statesFor`, `pushArrivalActivity`      | no                         |
| Member card / wallet | issues the code                        | `issuePassCode`                         | no                         |

## If implicit: the explicit machine it should be

One per (person, target): `not-listed → blocked ⇄ ready → checked-in → (undone)`, held in one place. Today the fields are:

| Field                                                  | Set by                                                                | Read by                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `participation_attendance.status`                      | `recordParticipationAttendance`                                       | `loadCheckInCandidates`, Schedule roster                                      |
| `registrations.status = 'checked-in'`, `checked_in_at` | `recordSessionAttendance`, `scanDunaMember`, `scanPlayerRegistration` | `loadCheckInCandidates`, admission passes                                     |
| `activity_attendance.status`                           | `recordActivityAttendance`, `scanDunaMember`                          | `loadCheckInCandidates`, reliability                                          |
| `pickup_participants.status = 'checked-in'`            | `recordActivityAttendance`                                            | match screens                                                                 |
| `check_ins` row                                        | `recordArrival`                                                       | `loadCheckInsToday`, `statesFor`, `loadCheckInCandidates` (member-entry only) |
| `staff_arrivals` row                                   | `writeAttendance`                                                     | `loadCheckInsToday`, `loadCheckInCandidates`                                  |

Proposed: make the ledger row and the attendance write one transaction, give the ledger an `undone_at`, and derive "checked in" for every kind from one function.

## Gaps and risks noticed

1. **Fixed by repair (F24).** The "already checked in" answer (desk `confirmCheckIn` and `selfCheckIn`) now writes a missing `check_ins` row (`writeLedger`, idempotent on the unique index, audited `check-in.ledger_repaired`), so the next attempt for that person completes the list. The two writes are still separate commits: after a crash the list is short until that next attempt. Test: `check-in.integration.test.ts` "F24: …". CheckIn.tla: new `FixRepairOnRetry` and property `RetryRepairsLedger`. Was: **Attendance and ledger are not atomic.** `recordArrival` commits the attendance write, then inserts `check_ins`. If the insert fails, the next confirm sees `checked-in` and returns early, so the ledger row is never written: the person is attended but missing from "Checked in today" and from the arrival board's ledger read. Severity: wrong result. Confirmed in code.
2. **Fixed (F26).** `selfCheckIn` now judges the window, ranks and records at the server's `now`; the client's `at` is ignored. Test: `check-in.integration.test.ts` "F26: a member missed yesterday's session …". CheckIn.tla as-built configs use `FixSelfUsesServerTime`. Was: **A member can back-date a self check-in.** `selfCheckIn` judges the window with the client's `at`, which may be up to 24 h old; the position is judged against `now`. A member at the club today (or with tap check-in on) can check in to yesterday's session they missed. `recordSessionAttendance` and `recordActivityAttendance` have no time check of their own. Severity: wrong result. Confirmed in code.
3. **A cancelled or refunded registration can be set back to `checked-in`.** `confirmCheckIn` reads the candidate, then `recordSessionAttendance` updates `registrations.status` with no status guard. A cancel or refund between the two leaves a refunded entry checked in. Severity: wrong result (money adjacent). Confirmed in code (the race window is small).
4. **No undo.** Nothing removes a `check_ins` or `staff_arrivals` row. Marking the person a no-show later leaves them in "Checked in today" and "here" on the arrival board. A wrong `member-entry` or coach arrival cannot be corrected at all. Severity: wrong result. Confirmed in code.
5. **`replacePass` does not check the person belongs to the club.** `routers/check-in.ts` `replacePass` requires `sessions:write` only, and `replaceMemberPass` takes any `personId`. Desk staff at one club can revoke the Duna-wide pass of anyone whose id they hold. Severity: stuck user (their wallet codes stop working everywhere). Confirmed in code.
6. **Overriding `too-late` can throw for a catalog session.** The override passes `opensAt = new Date(0)` but `recordParticipationAttendance` still refuses after `endsAt + 24 h`, and it compares the server's `now` while the window used `at`; a kept scan sent late becomes `BAD_REQUEST`. Severity: confusing. Confirmed in code.
7. **"This booking was cancelled" is said for other reasons.** `recordParticipationAttendance` returns `recorded = 0` for `newer-mark-exists` as well; `confirmCheckIn` then answers `TARGET_NOT_AVAILABLE` "This booking was cancelled. Nothing was recorded." Severity: confusing. Confirmed in code.
8. **An idempotency claim with no result blocks its key for 24 h.** If the function dies between claim and `complete`, the HQ station's kept scan retries the same key (`use-check-in.ts`) and gets `TOO_MANY_REQUESTS` until the record expires; the write may or may not have happened. Severity: stuck user. Possible, not confirmed in production.
9. **Concurrent confirms both say `checked-in`.** Neither gets `already-checked-in`; attendance is audited twice and `registrations.checked_in_at` takes the later time. Severity: confusing. Confirmed in code.
10. **`member-entry` to a long-lived session can silently not record.** The ledger look-back is 36 h but the unique index has no date. A second visit to the same `sessions.id` after 36 h is `ready`, the insert conflicts, and the answer is still `checked-in` with no row and no audit. Severity: wrong result. Possible, not confirmed (depends on whether open play reuses one session row).
11. **The waiver blocker accepts any unexpired signature of the document**, not the current version or the signer roles a junior needs; see `waivers-and-agreements.md`. Severity: wrong result. Confirmed in code.
12. **Two code paths check people in.** `scanDunaMember` writes attendance but no ledger row and applies no blockers or window. Severity: surfaces disagree. Confirmed in code.
