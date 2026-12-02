# Attendance

**Kind today:** mixed (three explicit status columns with different vocabularies, plus two mirrored statuses). **Area:** identity. **Modelled in TLA+:** see README

The brief's vocabulary (expected / present / late / no-show / excused) is not what the code has. There is no `late` anywhere; `excused` exists only on training responses.

## Where it lives

| Store                                                                     | Values                                                                                                                | Unique                                       | Written by                                                                                               |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `session_attendance.status` (`packages/db/src/schema.ts`)                 | `scheduled`, `attended`, `no-show`, `cancelled` (CHECK)                                                               | `(session_id, person_id)`; `registration_id` | `packages/api/src/people-service.ts` `recordSessionAttendance`; `attendance-service.ts` `scanDunaMember` |
| `activity_attendance.status`                                              | `scheduled`, `attended`, `no-show`, `cancelled` (CHECK); `source` in `manual`, `member-qr`, `player-report`, `system` | `(activity_type, activity_id, person_id)`    | `packages/api/src/attendance-service.ts` `recordActivityAttendance`                                      |
| `participation_attendance.status` (`schema/participation.ts`)             | `attended`, `absent` (as `recordParticipationAttendance` accepts)                                                     | `booking_id`; `idempotency_key`              | `packages/api/src/services/participation/operator.ts` `recordParticipationAttendance`                    |
| `training_athlete_responses.attendance_status`                            | `planned`, `attended`, `partial`, `excused`, `absent` (CHECK)                                                         | not traced                                   | `packages/api/src/training-service.ts` `submitTrainingAthleteResponse`                                   |
| Mirror: `registrations.status = 'checked-in'`, `checked_in_at`            | part of `registration_status`                                                                                         |                                              | `recordSessionAttendance`, `scanDunaMember`, `scanPlayerRegistration`                                    |
| Mirror: `pickup_participants.status`                                      | `checked-in`, `cancelled`, `confirmed`                                                                                |                                              | `recordActivityAttendance`                                                                               |
| Mirror: `catalog_fulfillments.status = 'fulfilled'`, `details.attendance` | `attended` / `no-show` in JSON                                                                                        |                                              | `recordParticipationAttendance`                                                                          |

Readers: `attendance-service.ts` `loadAttendanceReliability` (session and activity stores only), `loadOperatorActivityDetail`; `services/check-in/candidates.ts` `loadCheckInCandidates`; `services/arrival/index.ts` `loadRoster`.

## States

| State     | Meaning                  | Data                                                             |
| --------- | ------------------------ | ---------------------------------------------------------------- |
| expected  | Booked, nothing recorded | No attendance row (or `scheduled`)                               |
| attended  | Present                  | `attended` in the kind's store                                   |
| no-show   | Did not come             | `no-show` (session, activity) or `absent` (catalog)              |
| cancelled | Attendance voided        | `cancelled` (session, activity); no writer sets it from check-in |

## Events

| Event                                                         | Source                                 |
| ------------------------------------------------------------- | -------------------------------------- |
| Check-in confirmed                                            | staff or player, through `check-in.md` |
| Roster mark (attended / absent / no-show / back to scheduled) | coach or staff, Schedule and Pro       |
| Match host reports attendance                                 | player (host), `allowPickupHost`       |
| Old one-step scan                                             | staff, `scanDunaMember`                |

## Transitions

| From     | Event                                | Guard                                                                                                                 | To                 | Side effects                                                                                                                 |
| -------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| expected | mark attended (session)              | registration is in the actor's club                                                                                   | attended           | `registrations.status = 'checked-in'`, `checked_in_at = now`; audit `session.attendance_recorded`; weather capture attempted |
| attended | mark no-show / scheduled (session)   | same                                                                                                                  | no-show / expected | **registration stays `checked-in`**                                                                                          |
| expected | mark attended (court booking, match) | booking `confirmed`, participant `organizer` / `accepted` / `paid` (court) or `confirmed` / `checked-in` (match)      | attended           | match: participant → `checked-in`; audit                                                                                     |
| any      | mark no-show (match)                 | `now >= startsAt`                                                                                                     | no-show            | participant → `cancelled` (spot released)                                                                                    |
| attended | mark scheduled / cancelled (match)   |                                                                                                                       | expected           | participant `checked-in` → `confirmed`                                                                                       |
| expected | mark attended (catalog)              | actor has `sessions:write` or coaches it; `opensAt <= now <= endsAt + 1440 min`; booking active; no newer device mark | attended           | fulfilment → `fulfilled`, `fulfilled_at`, `details.attendance`                                                               |
| attended | mark absent (catalog)                | same                                                                                                                  | no-show            | **fulfilment status unchanged (stays `fulfilled`)**; `details.attendance = 'no-show'`                                        |
| any      | host report (match)                  | host only; from the start until 72 h after the end                                                                    | as marked          | as above                                                                                                                     |

## Who may cause each transition

| Role                       | May                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------ |
| Front desk, manager, owner | all marks in their club                                                              |
| Coach                      | catalog sessions they coach; others as their scopes allow (not traced per procedure) |
| Player (match host)        | attendance of players on a match they created                                        |
| Player                     | own arrival only, through `player.checkIn.self`                                      |
| Webhook, cron              | none                                                                                 |

## Invariants

1. One attendance row per person per session / activity / booking. DB unique indexes.
2. Status is in the store's list. DB CHECK (session, activity, catalog).
3. A no-show is not recorded before an activity starts. Code (`recordActivityAttendance`); not enforced for sessions.
4. `registrations.status = 'checked-in'` implies `session_attendance.status = 'attended'`. **Not enforced**: reversing attendance does not reverse the registration.
5. A catalog mark is last-writer-wins by device time (`newer-mark-exists`). Code.

## Terminal states

None. Every status can be overwritten by a later mark.

## Timeouts and background jobs

| What                      | Value                       | Where                                                                                 |
| ------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| Catalog attendance closes | 1440 min after the end      | `packages/core/src/participation/policy.ts` `PARTICIPATION_ATTENDANCE_WINDOW_MINUTES` |
| Host report window        | start to 72 h after the end | `attendance-service.ts` `resolveActivityParticipant`                                  |
| Auto no-show              | none found                  |                                                                                       |

No cron marks anyone absent. An unmarked booking stays "expected" for ever.

## What the user sees

| State    | Player web                                       | Player native               | HQ                                | Pro                                |
| -------- | ------------------------------------------------ | --------------------------- | --------------------------------- | ---------------------------------- |
| expected | booking shown as upcoming                        | same; arrival sheet offered | roster row unmarked               | roster row unmarked                |
| attended | pass label "Checked in" (`admission-service.ts`) | sheet "done"                | roster marked; "Checked in today" | roster marked; Who's coming "here" |
| no-show  | not traced                                       | not traced                  | roster marked                     | roster marked                      |

## Interactions with other machines

| Other machine        | Direction     | Where                              | One transaction?         |
| -------------------- | ------------- | ---------------------------------- | ------------------------ |
| Check-in             | is written by | `writeAttendance`                  | no (see `check-in.md`)   |
| Registration         | writes        | `recordSessionAttendance`          | batch                    |
| Pickup participation | writes        | `recordActivityAttendance`         | yes                      |
| Catalog fulfilment   | writes        | `recordParticipationAttendance`    | no (separate statements) |
| Reliability score    | read by       | `loadAttendanceReliability`        | n/a                      |
| Weather              | triggers      | `captureSessionWeatherIfAvailable` | no, failure ignored      |

## If implicit: the explicit machine it should be

One vocabulary for every kind: `expected → attended | no-show | excused`, `attended ⇄ no-show` by staff correction, with the mirrors derived, not stored. Fields to fold in: `registrations.status = 'checked-in'` (set in `recordSessionAttendance`, `scanDunaMember`, `scanPlayerRegistration`), `pickup_participants.status` (set in `recordActivityAttendance`), `catalog_fulfillments.status` and `details.attendance` (set in `recordParticipationAttendance`).

## Gaps and risks noticed

1. **Un-marking a session attendee leaves the registration `checked-in`.** `recordSessionAttendance` sets `checked-in` on `attended` and does nothing on any other status; check-in then still reports them checked in. Severity: wrong result. Confirmed in code.
2. **Catalog attendance does not count toward reliability.** `loadAttendanceReliability` reads `session_attendance` and `activity_attendance` only. A no-show at a lesson or class never shows. Severity: wrong result. Confirmed in code.
3. **Three vocabularies.** `no-show` versus `absent`; `scheduled` and `cancelled` exist in two stores and not the third; `late` and `excused` do not exist for bookings. Severity: confusing. Confirmed in code.
4. **A catalog booking marked absent after attended keeps `fulfilled`.** Readers of the fulfilment status still see it delivered. Severity: wrong result. Confirmed in code.
5. **No-show on a match cancels the participant.** `recordActivityAttendance` sets `pickup_participants.status = 'cancelled'`; correcting to attended later fails in `resolveActivityParticipant` ("not confirmed on the match"). Severity: stuck user. Confirmed in code.
6. **`recordParticipationAttendance` is not transactional.** Attendance upsert and fulfilment update are separate; a failure between leaves them disagreeing. Severity: wrong result. Confirmed in code.
7. **Nobody is ever marked absent automatically.** There is no end-of-session job, so "expected" after the end is indistinguishable from "not marked". Severity: confusing. Confirmed (no job found).
8. **`session_attendance` allows a no-show before the start**; only the activity writer refuses it. Severity: confusing. Confirmed in code.
