# Arrival and ETA (location permission, switches, on the way, arrived, check-in by arrival)

**Kind today:** mixed (switches and ETA rows are explicit; the permission flow and the sheet are client state; the coach's "here / on the way" is derived). **Area:** identity. **Modelled in TLA+:** see README

There is **no automatic check-in**. Arriving raises a notification and a sheet; the member taps, and `player.checkIn.self` records it (`check-in.md`).

## Where it lives

| Thing                   | Where                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Switches                | `location_preferences` (`arrival_check_in`, `share_eta`, `nearby_suggestions`; no row = all off). `packages/db/src/schema/arrival.ts`                                                                                                                                                                       |
| ETA                     | `arrival_etas.status` (`on-the-way`, `arrived`), `eta_minutes` in 5, 10, 15, 20, 30, 45, 60 (CHECK), `expires_at`; unique `(person_id, target_kind, target_id)`                                                                                                                                             |
| Older trip card         | `session_arrival_signals` (read only here, in `statesFor`)                                                                                                                                                                                                                                                  |
| Nearby area             | `nearby_areas` (one row per person)                                                                                                                                                                                                                                                                         |
| Lock Screen bookkeeping | `arrival_activity_updates`, unique `(target_kind, target_id)`                                                                                                                                                                                                                                               |
| Club side               | `check_in_settings.arrival_check_in`, `self_check_in`, `arrival_radius_meters`                                                                                                                                                                                                                              |
| Pure rules              | `packages/core/src/arrival.ts` `judgeArrivalEvidence`, `planEtaReport`, `etaBucket`, `locationSwitchRule`, `summarizeArrivals`, `arrivalActivityUpdateDue`, `teamArrivalState`                                                                                                                              |
| Server                  | `packages/api/src/services/arrival/index.ts` `setLocationPreference`, `loadArrivalToday`, `reportArrivalEta`, `stopArrivalEtas`, `statesFor`, `loadWhoIsComing`, `pushArrivalActivity`, `loadEventDeskArrivals`, `reportNearbyArea`, `purgeExpiredArrivalData`, `runArrivalRetention`; `routers/arrival.ts` |
| Client (Player)         | `apps/player/src/features/arrival/arrival-model.ts` `locationStep`, `sheetStep`, `planRegions`, `arrivalPrompts`; `ArrivalSheet.tsx`; `ArrivalContext.tsx`; `arrival-device.ts`; `arrival-store.ts` (AsyncStorage)                                                                                          |
| Cron                    | `apps/web/app/api/cron/arrival-retention/route.ts`, `*/15 * * * *` in `apps/web/vercel.json`                                                                                                                                                                                                                |

## States

**A. System location permission (device only, `arrival-model.ts`).** `whenInUse` and `always` are each `undetermined`, `granted` or `denied`. The step shown (`LocationStep`): `intro`, `ask-when-in-use`, `explain-always`, `ask-always`, `settings`, `done`. Remembered on the device: `introAnswered`, `alwaysDeclined`, `remindedAt`.

**B. A switch (server).** `off` (no row or false) / `on`. Reach on the device (`switchReach`): `off`, `full`, `open-only`, `blocked`.

**C. ETA for one person and one commitment.**

| State        | Meaning                                | Data                                                                       |
| ------------ | -------------------------------------- | -------------------------------------------------------------------------- |
| none         | Nothing shared                         | no `arrival_etas` row                                                      |
| `on-the-way` | About N minutes                        | row, `status = 'on-the-way'`, bucket                                       |
| `arrived`    | The phone says it is inside the radius | row, `status = 'arrived'`, `eta_minutes` null                              |
| expired      | The commitment ended                   | row with `expires_at <= now` (ignored by reads, deleted by the next purge) |

**D. What a coach or desk sees per person (`statesFor`, derived).** `here` (a `check_ins` row, or the roster says checked in, or ETA `arrived`), `on-the-way`, `no-signal` (sharing on, nothing reported), `not-sharing`.

**E. A team at the event desk (`teamArrivalState`).** `here` (every member checked in), `on-the-way`, `not-yet`.

**F. The arrival sheet (`SheetStep`, component state).** `offer`, `choose`, `pay`, `sign`, `wait`, `not-here`, `desk`, `closed`, `done`.

## Events

| Event                                 | Source                                                               |
| ------------------------------------- | -------------------------------------------------------------------- |
| Intro continue / not now              | player                                                               |
| System permission answer              | player (OS dialog)                                                   |
| Switch on / off                       | player, or verified guardian for a junior                            |
| Region entered                        | system (iOS region monitoring, at most 8 regions, never under 100 m) |
| Move of 250 m or more / bucket change | system (low-power location task)                                     |
| Report ETA                            | system (the phone), `player.arrival.reportEta`                       |
| Stop sharing now                      | player or guardian, `stopEta`                                        |
| Tap "Check in"                        | player or guardian                                                   |
| Commitment ends                       | time                                                                 |
| Retention run                         | cron                                                                 |
| Check-in confirmed (any surface)      | staff or player (pushes the coach's Lock Screen)                     |

## Transitions

| From                    | Event                                                        | Guard                                                                                                                   | To                                                           | Side effects                                                                                       |
| ----------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| permission undetermined | continue on intro                                            |                                                                                                                         | ask-when-in-use                                              | OS dialog                                                                                          |
| when-in-use granted     | a background switch is on, Always undetermined, not declined |                                                                                                                         | explain-always → ask-always                                  | OS dialog                                                                                          |
| when-in-use denied      | any                                                          |                                                                                                                         | settings                                                     | never asked again; link to system Settings                                                         |
| switch off              | turn on                                                      | `locationSwitchRule`: adult yes; 13 to 17 yes, but nearby only by a guardian; under 13 only by a guardian, nearby never | on                                                           | upsert `location_preferences`; audit `arrival.preference_changed`                                  |
| switch on               | turn off                                                     | always allowed                                                                                                          | off                                                          | `shareEta` off deletes the person's `arrival_etas`; `nearbySuggestions` off deletes `nearby_areas` |
| ETA none / any          | report                                                       | `share_eta` on; booked on the target (`loadSelfMatches`); `startsAt - 60 min <= now < endsAt`                           | on-the-way / arrived                                         | upsert row, `expires_at = endsAt`; `pushArrivalActivity` for sessions                              |
| ETA any                 | report                                                       | sharing off, or outside the hour-before window                                                                          | unchanged (`not-shared`)                                     | none                                                                                               |
| ETA any                 | stop sharing now                                             |                                                                                                                         | none                                                         | delete all the person's rows                                                                       |
| ETA any                 | commitment ends                                              | `expires_at <= now`                                                                                                     | expired → none                                               | deleted by `purgeExpiredArrivalData` (cron)                                                        |
| sheet offer             | tap, server answers                                          | see `sheetStep`                                                                                                         | done / choose / pay / sign / wait / not-here / desk / closed | each tap is a new idempotency key                                                                  |
| sheet pay / sign        | returns from paying or signing                               |                                                                                                                         | asks the server again                                        | none                                                                                               |

Check-in by arrival (the write) is `selfCheckIn`; its guard on the position is `judgeArrivalEvidence`: captured at most 120 s ago and at most 30 s ahead, accuracy 100 m or better, within `arrivalRadiusMeters` of the thing's place (or any mapped club place when the thing has no place or the place is unmapped).

## Step lists (reads and writes in order)

**`player.arrival.setPreference`** (`setLocationPreference`), router wraps it in `executeIdempotent`:

1. Read the subject (`loadPeople`, or `juniorsOf` for a guardian).
2. `locationSwitchRule` (pure).
3. Read `location_preferences` (`switchesOf`).
4. Upsert `location_preferences`: a new row takes all three switches (`next = { ...before, [key]: value }`); an existing row has only the changed switch written (F27).
5. If `shareEta` went off: delete `arrival_etas` for the person. If `nearbySuggestions` went off: delete `nearby_areas`.
6. If the value changed: insert `audit_log`.

No transaction; steps 4, 5 and 6 commit separately.

**`player.arrival.reportEta`** (`reportArrivalEta`), rate limited, no idempotency key:

1. Read the subject.
2. Read `location_preferences`; off answers `not-shared`.
3. `loadSelfMatches` (the check-in candidate reads); not booked throws `NOT_FOUND`.
4. Window check against `now`.
5. Upsert `arrival_etas` (`onConflictDoUpdate` on the unique index).
6. `pushArrivalActivity` (session kinds): `loadRoster`, `statesFor`, read `arrival_activity_updates`, `arrivalActivityUpdateDue` (changed and at least 60 s since the last), upsert `arrival_activity_updates`, `publishLiveActivity`. Errors swallowed.

No transaction.

**`player.checkIn.self` by arrival**: see `check-in.md` (`selfCheckIn`). The position is read from the request, compared, and dropped.

**Retention** (`runArrivalRetention`): delete `arrival_etas` and `arrival_activity_updates` where `expires_at <= now`; delete `nearby_areas` not reported for 30 days.

## Who may cause each transition

| Role                       | May                                                                               |
| -------------------------- | --------------------------------------------------------------------------------- |
| Player                     | own permission, switches (within the age rule), ETA, check-in tap                 |
| Guardian (verified)        | a junior's switches, ETA and check-in from the guardian's phone                   |
| Coach                      | reads Who's coming for sessions they run                                          |
| Front desk, manager, owner | reads any session and the event desk; sets the club's arrival switches and radius |
| Scorekeeper, accountant    | nothing                                                                           |
| Cron                       | purge                                                                             |
| Webhook                    | none                                                                              |

## Invariants

1. No coordinate is stored. Schema (no such column); `selfCheckIn` drops the position; the idempotency hash replaces it with `"sent"`.
2. One ETA row per person per commitment. DB unique index.
3. `arrived` has no minutes; `on-the-way` has a bucket. DB CHECK.
4. An ETA exists only while `share_eta` is on. Code, **not atomic** (gap 2).
5. Nearby suggestions are never on for an under-13. Code (`locationSwitchRule`); not a DB constraint.
6. An ETA does not outlive its commitment by more than the purge gap (15 minutes). Cron.
7. The Lock Screen summary is sent at most once a minute per session. Code (read then write; not atomic).
8. A team is "here" only when every member is checked in. Code (`teamArrivalState`).

## Terminal states

None. Everything here is overwritten or deleted.

## Timeouts and background jobs

| What                          | Value                      | Where                         |
| ----------------------------- | -------------------------- | ----------------------------- |
| ETA horizon                   | 60 min before the start    | `ARRIVAL_ETA_HORIZON_MINUTES` |
| ETA not sent beyond           | 75 min away                | `ARRIVAL_ETA_MAX_MINUTES`     |
| Minimum move between reports  | 250 m                      | `ARRIVAL_TRAVEL_MIN_METERS`   |
| Position freshness / accuracy | 120 s (30 s ahead) / 100 m | `ARRIVAL_EVIDENCE`            |
| Radius                        | 150 m default, 50 to 1000  | `check_in_settings`           |
| Lock Screen minimum gap       | 60 s                       | `ARRIVAL_ACTIVITY_MIN_GAP_MS` |
| Retention run                 | every 15 minutes           | `apps/web/vercel.json`        |
| Nearby area kept              | 30 days without a report   | `runArrivalRetention`         |
| Client refresh throttle       | 45 s                       | `ArrivalContext.tsx`          |
| Reminder                      | once ever per device       | `locationReminderDue`         |

## What the user sees

| State                       | Player web | Player native                                         | HQ                                                       | Pro                                        |
| --------------------------- | ---------- | ----------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------ |
| permission undetermined     | none       | "Arrive and you're in" intro                          | none                                                     | none                                       |
| permission denied           | none       | Settings link; one reminder card                      | none                                                     | none                                       |
| switch on, when-in-use only | none       | works while the app is open (`open-only`)             | none                                                     | none                                       |
| on the way                  | none       | own Live Activity (if on)                             | desk arrivals: "on the way"                              | Who's coming: minutes; Lock Screen summary |
| arrived (phone says)        | none       | notification and sheet "It looks like you've arrived" | counted as here on the session board; **not** for a team | "here"                                     |
| checked in                  | none       | sheet done                                            | "Checked in today"; team here                            | "here"                                     |
| no signal / not sharing     | none       | none                                                  | shown as such                                            | shown as such                              |

## Interactions with other machines

| Other machine     | Direction | Where                                                                   | One transaction? |
| ----------------- | --------- | ----------------------------------------------------------------------- | ---------------- |
| Check-in          | calls     | `ArrivalSheet` → `selfCheckIn`; `statesFor` reads `check_ins`           | no               |
| Guardian links    | reads     | `juniorsOf`, `guardedJunior`                                            | no               |
| Age bands         | reads     | `currentAgeBand` in `setLocationPreference`                             | no               |
| Live Activities   | writes    | `pushArrivalActivity` → `publishLiveActivity`                           | no               |
| Payments, waivers | hands off | sheet `pay` and `sign` steps open the existing flows                    | no               |
| Messaging         | drafts    | event desk "Message … about check-in" (`operator.live.messageEntrants`) | no               |

## If implicit: the explicit machine it should be

The per-person board state should be one function of four inputs with a stated precedence: checked in > phone arrived > on the way > no signal > not sharing. Today `statesFor` computes it from `check_ins`, the roster's own flag (`loadRoster`), `arrival_etas`, `session_arrival_signals` and `location_preferences`. The device flow should be one reducer over (permission, asked, switches): today it is split between `locationStep`, `switchReach`, `locationReminderDue` and component state in `LocationIntroSheet.tsx` and `ArrivalSheet.tsx`.

## Gaps and risks noticed

1. Fixed (F27). Was: `setLocationPreference` wrote all three switches, so two changes to different switches at once could revert one. Now the update writes only the changed column. Remaining: the audit row's before/after hashes come from the read before the write, so under such a race they describe that person's view, not the other change.
2. **An ETA can survive turning sharing off.** `reportArrivalEta` reads the switch, then upserts; `setLocationPreference` deletes in between. The row stays until the commitment ends. `statesFor` hides it (`not-sharing`), `loadArrivalToday` may still return it. Severity: confusing (privacy promise "deletes what it shared"). Possible, not confirmed.
3. **"Here" means two things.** The session board counts a phone-reported `arrived` as here; the team board and attendance need a check-in. A coach sees "14 of 20 here" while the desk has 11 checked in. Severity: confusing. Confirmed in code.
4. **An adult's own arrival switch is enforced only on the phone.** `selfCheckIn` reads `location_preferences.arrival_check_in` for juniors only; for an adult the client decides whether to send a position. Severity: confusing. Confirmed in code.
5. **`arrived` can outlast the person being there.** It is replaced only by a later report from the phone. `planEtaReport` sends `on-the-way` again after a move of 250 m, but sends nothing when the phone is more than 75 minutes away, has no background permission, or the app was closed; the row then says "here" until the session ends. Severity: wrong result. Possible, not confirmed (device behaviour not run).
6. **`setLocationPreference` is three commits.** A failure after the upsert leaves the switch off with the shared data still there until the purge. Severity: confusing. Confirmed in code.
7. **Catalog sessions get no server push with Pro closed** (documented): the Lock Screen goes stale. Severity: confusing. Confirmed in `docs/product/arrival.md`.
8. **Payment from the sheet exists only for court bookings.** Other kinds name the amount and open Plans; the member can be stuck at `pay`. Severity: stuck user. Confirmed in `docs/product/arrival.md`; client not traced.
9. **The sheet's steps live in component state.** Closing the sheet loses `seen` and the chosen target; reopening starts at `offer`. Severity: confusing. Confirmed in code (`ArrivalSheet.tsx`).
10. **Rescheduling does not move `expires_at`.** The row keeps the end time of the moment it was reported; a session moved later loses its ETAs early. Severity: confusing. Possible, not confirmed.
