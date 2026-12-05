# Event (tournament) lifecycle

**Kind today:** implicit (seven visible stages derived from one enum plus six scattered fields). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Fact                   | Column                                                                                                              | Written by                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stored status          | `sessions.status` (`session_status`: draft, published, registration-open, live, weather-hold, completed, cancelled) | `operator-service.ts` (insert `draft`; publish sets `registration-open`), `event-operations-service.ts` `closeEventRegistration` (`registration-open` → `published`), `publishTournamentLive` (`live`), `services/live/finish.ts` `finishEvent` (`completed`), `reopenResults` (`live`), `unpublishEvent` (`draft`), `catalog-service.ts` `cancelCalendarSession` (`cancelled`) |
| Registration closed    | `event_blueprints.registration_settings.registrationClosesAt`, `directorClosedAt`                                   | `closeEventRegistration`, `updateEventSession`                                                                                                                                                                                                                                                                                                                                  |
| Seeded                 | `divisions.settings.seedingFinalizedAt`                                                                             | `finalizeDivisionSeeding`                                                                                                                                                                                                                                                                                                                                                       |
| Drawn                  | `brackets.structure.lifecycle.drawFinalizedAt` (latest `brackets.version`)                                          | `finalizeDivisionDraw`                                                                                                                                                                                                                                                                                                                                                          |
| Scheduled              | every match of the latest bracket has `matches.scheduled_at`                                                        | `updateDivisionMatchSchedule`                                                                                                                                                                                                                                                                                                                                                   |
| Draw live              | `brackets.live_at`                                                                                                  | `publishTournamentLive`                                                                                                                                                                                                                                                                                                                                                         |
| Finished / confirmed   | `live_event_state.finished_at`, `results_confirmed_at`, `results_version`                                           | `finishEvent`, `confirmResults`, `reopenResults` (`services/live/finish.ts`)                                                                                                                                                                                                                                                                                                    |
| Final placings, prizes | `live_final_results`, `live_prize_awards` (`owed`, `marked_paid`, `void`)                                           | `confirmResults` → `services/live/prizes.ts` `writePrizeAwards`; `markPrizeAward`, `editPrizeSplit`                                                                                                                                                                                                                                                                             |

Readers: `services/live/model.ts` `eventPhase` (upcoming / live / finished / confirmed), `packages/core/src/event-lifecycle.ts` `eventPhase` (a different, clock-based phase: upcoming / live / completed / cancelled), `apps/hq/components/events/stage-model.ts` (the seven stages), `tournamentPublishReadiness` (`event-operations-service.ts`).

## States

| State                         | Meaning                                 | Data                                                                                   |
| ----------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------- |
| Draft                         | Not public                              | `status = draft`                                                                       |
| Published (registration open) | Public, taking entries                  | `status = registration-open`, or `published` with `registrationClosesAt` in the future |
| Registration closed           | No new entries                          | `registrationClosesAt <= now` (status `published` or `registration-open`)              |
| Seeded and drawn              | Every division seeded with a final draw | `seedingFinalizedAt` and `drawFinalizedAt` on every division                           |
| Scheduled                     | Every match has a time                  | derived                                                                                |
| Live                          | Play in progress                        | `status = live` and every latest bracket has `live_at`                                 |
| Weather hold                  | Paused                                  | `status = weather-hold`: **read in 14 files, written by none**                         |
| Finished (results open)       | Scoring closed, results correctable     | `finished_at` set or `status = completed`, `results_confirmed_at` null                 |
| Results confirmed             | Locked, placings stored                 | `results_confirmed_at` set                                                             |
| Cancelled                     | Called off, refunds run                 | `status = cancelled`                                                                   |

## Events

| Event                                          | Source                                                      |
| ---------------------------------------------- | ----------------------------------------------------------- |
| publish, close registration, unpublish, update | staff                                                       |
| finalize seeding / draw, schedule              | staff                                                       |
| go live (`publishTournamentLive`)              | staff                                                       |
| finish, confirm results                        | staff                                                       |
| reopen results (optionally resume play)        | owner                                                       |
| cancel with refunds                            | staff                                                       |
| rating qualification reconcile                 | cron `apps/hq/app/api/cron/event-operations` (every minute) |

## Transitions

| From                 | Event               | Guard                                                                                                                                | To                  | Side effects                                                                                                                     |
| -------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Draft                | publish             | not in the past; paid needs payment setup (`operator-service.ts` ~7170)                                                              | Published           | `publishedAt`; programme set public                                                                                              |
| Published            | unpublish           | status `published` or `registration-open`; no registration other than cancelled / refunded; no team entry; no bracket with `live_at` | Draft               | programme back to draft if no other public session                                                                               |
| Published            | close registration  | not cancelled / completed                                                                                                            | Registration closed | `registrationClosesAt = now`; `registration-open` → `published`                                                                  |
| Registration closed  | finalize seeding    | registration closed; status not `live`                                                                                               | Seeded              | `reconcileDivisionSelection(force)` then `seedingFinalizedAt`                                                                    |
| Seeded               | finalize draw       | seeding final; bracket newer than the seeding                                                                                        | Drawn               | `drawFinalizedAt`                                                                                                                |
| Drawn + scheduled    | go live             | `tournamentPublishReadiness.ready`                                                                                                   | Live                | `status = live`, `brackets.live_at`, queued "tournament-live" messages, `onTournamentPublished` → `advanceDivision` per division |
| Live                 | finish              | phase `live`; `previewHash` matches; no match in play; undecided matches only with `leaveUndecided`                                  | Finished            | `status = completed`, `finished_at`, every active scorekeeper ended `event_finished`                                             |
| Finished             | confirm results     | phase `finished`; no `needsDecision` (pending, disputed, stopped) and no pending `match_history_disputes`; hash matches              | Confirmed           | `live_final_results` at `results_version + 1`; prize awards written; "final-placing" notices                                     |
| Confirmed            | reopen              | owner                                                                                                                                | Finished            | `results_confirmed_at = null`; placings and awards of the old version stay                                                       |
| Confirmed / Finished | reopen, resume play | owner                                                                                                                                | Live                | also clears `finished_at`, `status = live`                                                                                       |
| any but completed    | cancel              | `cancelEventWithRefunds`                                                                                                             | Cancelled           | registrations cancelled / refunded, team entries withdrawn                                                                       |

### Step lists (model-check focus)

`finishEvent` (`services/live/finish.ts`), one transaction:

1. `ownedEvent` (outside the transaction).
2. `SELECT … FROM sessions FOR UPDATE`.
3. `blockersOf` → `loadLiveEvent`, pending `match_history_disputes`, `collectBlockers`.
4. Guards: phase, `finishHash`, `inPlay`, `undecided`.
5. `UPDATE sessions SET status='completed'`; `setFinished` upserts `live_event_state.finished_at`.
6. `UPDATE live_scorekeepers SET ended_at, ended_reason='event_finished'` for the session.
7. `audit`, `bumpRevision`. Commit.

`confirmResults`, one transaction then notices:

1. `FOR UPDATE` on the session row; `blockersOf`; guards; `confirmHash`.
2. `INSERT live_final_results` (new version); `setFinished` (`results_confirmed_at`, `results_version`).
3. `writePrizeAwards`: `fixPools`, load non-void earlier awards, insert one award per placed team (carrying `marked_paid`, flagging `paid_before_correction`), then void every earlier row except a paid one with no successor.
4. `audit`, `bumpRevision`. Commit. Then `queueLiveNotices("final-placing")` and `deliverQuietly` outside the transaction.

`reopenResults`, one transaction: `FOR UPDATE` session; read `live_event_state` and `sessions.status`; `setFinished` clears `results_confirmed_at` (and `finished_at` when `resumePlay`); `UPDATE sessions SET status='live'` when `resumePlay`; audit. **No write to `live_final_results` or `live_prize_awards`.** Since the F18 fix the standing owed awards are on hold while results are open: derived (`prizes.ts` `prizeAwardOnHold`: owed, and its results version is not the current confirmed one), shown to staff as `onHold`, and `markPrizeAward` refuses to mark such an award paid, under the same session `FOR UPDATE` lock.

## Who may cause each transition

| Role                          | May                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| Owner (`*`)                   | everything, and the only one who may `reopenResults` (`routers/live-event.ts` `owner`)                  |
| Manager / director            | publish, close, seed, draw, go live, finish, confirm (`results` = `matches:score` and `sessions:write`) |
| Front desk (`sessions:write`) | previews, unpublish, close registration; not finish / confirm (no `matches:score`)                      |
| Coach, scorekeeper role       | none of these                                                                                           |
| Director (`payments:write`)   | prize settings, `markPrizeAward`, `editPrizeSplit`                                                      |
| Cron                          | `reconcileScheduledDivisionSelections` only (never changes `sessions.status`)                           |

## Invariants

1. `results_confirmed_at` set ⇒ event finished. Code only (`confirmResults` guard); `reopenResults(resumePlay)` clears both together.
2. Finished ⇒ no active `live_scorekeepers` row for the session. Code, in the finish transaction; not re-checked after (see gap 2).
3. At most one standing version of placings: `live_event_state.results_version`. Code.
4. One award per (division, results version, team): DB unique index `live_prize_award_team_unique`.
5. Confirmed ⇒ no result change: `recordMatchResult` and `applyCorrection` refuse while `resultsConfirmedAt` is set. Code.
6. `sessions.capacity >= minimum_capacity > 0`: DB check `session_capacity_valid`.

## Terminal states

Cancelled. Results confirmed is terminal unless the owner reopens.

## Timeouts and background jobs

- `apps/hq/app/api/cron/event-operations` every minute: rating-seeded qualification after the close, and team back-fill. No timer moves an event to live, finished or confirmed.
- The public "live / completed" label from `packages/core/src/event-lifecycle.ts` is clock-based and needs no job.

## What the user sees

| State                 | Player web                                    | Player native | HQ                                         | Pro                                    |
| --------------------- | --------------------------------------------- | ------------- | ------------------------------------------ | -------------------------------------- |
| Draft                 | none                                          | none          | stage 1 of 7 (`stage-model.ts`)            | not traced                             |
| Published … Scheduled | event page with entry                         | event detail  | stages 2 to 5 with one next action         | not traced                             |
| Live                  | live event pages (`apps/web/components/live`) | event day     | stage 6, desk                              | `features/live` courts and score sheet |
| Weather hold          | none (never set)                              | none          | none                                       | none                                   |
| Finished              | results, marked not final                     | not traced    | stage 7 "results open", `event-finish.tsx` | `features/live/event/FinishSheets.tsx` |
| Confirmed             | final placings (`public.live.finalResults`)   | not traced    | stage 7 "confirmed", reopen for owner      | `EventControls.tsx`                    |

## Interactions with other machines

- Registrations: `duna_hold_session_registration` (SQL) admits only while status is `published` / `registration-open`. Separate transaction from every lifecycle write, but both lock the session row.
- Matches / bracket: go-live calls `advanceDivision` per division after its own transaction, errors swallowed (`hooks.ts` `onTournamentPublished`).
- Scorekeeper turn: finish ends every turn in the same transaction.
- Prize awards: written inside the confirm transaction.
- Prediction markets and Sand Rating: not touched by finish, confirm or reopen.

## If implicit: the explicit machine it should be

One stored column `event_stage` ∈ {draft, published, registration_closed, seeded, scheduled, live, finished, confirmed, cancelled} with the table above as the only writer contract, or one pure function `eventStage(session, blueprint, divisions, brackets, liveEventState)` in `packages/core` that HQ, Pro, web and the API all call. Today the scattered fields are set and read by: `sessions.status` (functions listed above; read by `eventPhase` ×2, `duna_hold_session_registration`, `PUBLIC_STATUSES` in `finish.ts`, `streams.ts`, `reads.ts`, `prizes.ts`, `scoring.ts`, `entry-access.ts`); `registrationClosesAt` (`closeEventRegistration`, `updateEventSession`; read by `registrationClose`, `finalizeDivisionSeeding`, `publishTournamentLive`, `prizes.ts` `registrationClosesAt`); `seedingFinalizedAt` (`finalizeDivisionSeeding`; read by `finalizeDivisionDraw`, readiness); `drawFinalizedAt` (`finalizeDivisionDraw`; read by readiness); `brackets.live_at` (`publishTournamentLive`; read by `unpublishEvent`, `finalizeDivisionDraw`); `finished_at` / `results_confirmed_at` (`finish.ts`; read by `eventPhase`, `loadScoringContext`, `callTeamsToCourt`, `recordMatchResult`, `applyCorrection`).

## Gaps and risks noticed

1. **Fixed (F18).** An owed award of reopened (or replaced) results is on hold and cannot be marked paid; test `live-prizes.integration.test.ts` "F18: the owner reopens results …". Event.tla as-built configs now use `FixReopenFreezesAwards`. Was: **Reopening does not reverse prize awards.** `reopenResults` writes nothing to `live_prize_awards`; awards of the reopened version stay `owed` / `marked_paid` and `markPrizeAward` only refuses `void`. Scenario: owner reopens to fix a final, the desk pays the old champion from the still-"owed" list before results are confirmed again. Money (records only; Duna moves none). Confirmed in code.
2. **Finish races a scoring claim.** `finishEvent` locks the session row; `claimScoring` locks only the match row and reads `finishedAt` without it. Scenario: a claim that started just before the finish commits a `live` match and a new scorekeeper into a finished event; every later point is refused (`scorekeeperGate` → `event_finished`) and `confirmResults` does not check `inPlay`, so results can be confirmed with a match still `live`. Stuck user / wrong result. Possible, not confirmed.
3. **`weather-hold` is unreachable.** No code writes it (`rg` over `packages/api/src`, `apps`); 14 readers treat it as live. Dead state; a rain delay has no representation. Confirming. Confirmed in code.
4. **`not-finished` ("stopped") is unreachable**, yet finish says "End or stop them". A match abandoned in play can only be closed by entering a result or a forfeit. Stuck user. Confirmed in code.
5. **Two functions named `eventPhase` disagree.** `core/event-lifecycle.ts` calls an event `completed` once `endsAt` passes; `services/live/model.ts` needs `finished_at`. A tournament running past its end time reads "completed" on clock-based surfaces while scoring is open. Surfaces disagree. Confirmed in code.
6. **Go-live is not locked.** `publishTournamentLive` reads readiness outside its transaction and takes no session lock; `finalizeDivisionSeeding` refuses only status `live`. A draw regenerated between the readiness read and the write goes live unfinalized. Wrong result. Possible, not confirmed.
7. **Bracket resolution at go-live is best-effort.** `onTournamentPublished` swallows `advanceDivision` errors; byes then stay unresolved until the first result. Confusing. Confirmed in code.
8. **`unpublishEvent` checks status before taking the lock** and does not re-read it inside the transaction. Low. Possible.
9. **No reverse of "registration closed" in the service list** other than `updateEventSession` with a later close time; `stage-model.ts` offers "reopen-registration". The server path for it was not found by name. Not found.
10. **Cancel is non-transactional across refunds** (`cancelEventWithRefunds` loops orders then a `batch`); a partial failure leaves `refundStatus = attention` and needs a re-run. Money. Confirmed in code (designed to be re-run).
