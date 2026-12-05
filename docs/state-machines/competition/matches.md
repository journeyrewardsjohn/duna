# Matches (`match_status` and `match_verification`)

**Kind today:** mixed (an explicit enum whose meaning also depends on `live_match_results`, `format.voided`, `match_confirmations` and `match_history_disputes`). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Thing               | Data                                                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status              | `matches.status` (`match_status`: scheduled, warmup, live, not-finished, pending-verification, verified, disputed, complete, forfeit, cancelled)                                                    |
| How it was verified | `matches.verification` (`match_verification`: live-scored, desk, both-confirmed, auto-accepted, self-reported, imported-professional, imported-amateur, group-confirmed), `verification_weight_bps` |
| Result              | `winner_team_id`, `completed_at`; for event matches the standing result is the highest `live_match_results.revision` (kind score, forfeit, scorer, void)                                            |
| Set aside           | `matches.format.voided` (JSON) with `status = cancelled`; the replay is a new row with `live_match_state.replay_of_match_id`                                                                        |
| Point log           | `rally_events` (unique `(match_id, sequence)`)                                                                                                                                                      |
| Confirmations       | `match_confirmations.decision` (confirmed, disputed), one per person per match                                                                                                                      |
| Flags               | `match_history_disputes.status` (pending, upheld, rejected, withdrawn)                                                                                                                              |
| Rating              | `rating_eligible`, `rating_applied_at`, `rating_evidence`                                                                                                                                           |
| Guest players       | `match_participant_invitations.status` (pending, claimed, expired, cancelled), `expires_at`                                                                                                         |
| Anonymous draft     | `score_drafts.status` (draft, claiming, claimed) (`schema/add-score.ts`)                                                                                                                            |

## Who writes each `match_status`

| Value                | Writer (file `function`)                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scheduled            | default on insert: `event-operations-service.ts` `persistDivisionBracket` / `advanceIndividualKobStage`, `services/live/advance.ts` `ensurePlayoff`, `services/live/corrections.ts` `applyCorrection` (replay) |
| warmup               | **none** (read by `scorekeeper.ts` `PLAYABLE`, `load.ts`, `venue-layout-service.ts`, `prediction-market.ts`)                                                                                                   |
| live                 | `services/live/scorekeeper.ts` `claimScoring`; `match-service.ts` `startSelfReportedMatch`, `startOperatorMatchScoring`; `event-operations-service.ts` `adjustKobHeatScore`                                    |
| not-finished         | **none** (read by `services/live/model.ts` `cardState` as "stopped")                                                                                                                                           |
| pending-verification | `match-service.ts` `appendMatchEvents` (final point), `recordCompletedMatch`; `sand-data/service.ts` (imports)                                                                                                 |
| verified             | `match-service.ts` `applyVerifiedRatings`, `confirmMatchResult` (unrated formats), `reviewMatchHistoryDispute` (rejected)                                                                                      |
| disputed             | `match-service.ts` `confirmMatchResult` (decision disputed), `flagMatchHistoryInaccurate`, `reviewMatchHistoryDispute` (upheld)                                                                                |
| complete             | `services/live/advance.ts` `recordMatchResult`, `corrections.ts` `applyCorrection`, `event-operations-service.ts` `completeKobHeat`                                                                            |
| forfeit              | `recordMatchResult`, `applyCorrection` (kind forfeit)                                                                                                                                                          |
| cancelled            | `match-service.ts` `removeSelfReportedMatch`; `applyCorrection` (a result set aside for a replay)                                                                                                              |

## Who writes each `match_verification`

| Value                                    | Writer                                                     |
| ---------------------------------------- | ---------------------------------------------------------- |
| self-reported                            | `appendMatchEvents`, `recordCompletedMatch`                |
| both-confirmed                           | `applyVerifiedRatings`, `confirmMatchResult`               |
| desk                                     | `recordMatchResult`, `applyCorrection`                     |
| imported-professional / imported-amateur | `sand-data/service.ts`; `applyApprovedImportedMatchRating` |
| auto-accepted                            | `match-service.ts` `autoAcceptReportedResults` (F4)        |
| live-scored, group-confirmed             | **none** (only read in `database-repository.ts`)           |

## States (event match, as people see it)

`services/live/model.ts` `cardState` derives the card: waiting (teams unknown), ready, called (a `live_court_calls` row), live, result-pending (`pending-verification` with no official result), disputed, stopped (`not-finished`), decided, walkover, not-needed, cancelled. `standingResult`: an official `live_match_results` row wins; otherwise status ∈ {verified, complete, forfeit} with a winner.

## Events

| Event                                      | Source                                     |
| ------------------------------------------ | ------------------------------------------ |
| claim scoring (starts the match)           | any eligible signed-in person; staff       |
| point / undo / end set / end match         | scorekeeper                                |
| final point reached                        | system (fold of the log)                   |
| confirm / dispute                          | a player in the match                      |
| desk result, forfeit, override, correction | staff (`matches:score` + `sessions:write`) |
| flag as inaccurate                         | a player in the match                      |
| review a flag                              | platform admin                             |
| remove own unrated self-report             | creator                                    |
| import                                     | Sand data jobs                             |

## Transitions

| From                                  | Event                          | Guard                                                                                          | To                                                                                    | Side effects                                                                                             |
| ------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| scheduled                             | claim                          | `claimRefusal` passes (see scorekeeper file)                                                   | live                                                                                  | `started_at`, first `rally_events` row, weather snapshot                                                 |
| live                                  | final point                    | fold says complete / forfeit; `WHERE status='live'`                                            | pending-verification, self-reported                                                   | winner; scorer's own confirmation if they play; `onMatchScoreSubmitted`; scorekeeper ended `match_ended` |
| pending-verification (event)          | scorer was staff / officiating | `LIVE_POLICY.officialCapacities` or `official`                                                 | decided (status stays pending-verification; `live_match_results` kind `scorer` rev 1) | `advanceDivision`, `settleAfterResult`                                                                   |
| pending-verification                  | other side confirms            | one confirmation from each side, none disputed; rated needs all four claimed                   | verified, both-confirmed                                                              | rating applied (doubles, not friendly); `onMatchVerified` → `advanceDivision`                            |
| pending-verification / disputed       | a player disputes              | player in the match                                                                            | disputed                                                                              | `rating_eligible = false`                                                                                |
| scheduled / live / pending / disputed | desk result                    | results not confirmed; `previewHash`; no downstream match started or played with the old teams | complete / forfeit, desk                                                              | `live_match_results` rev n+1; scorekeeper ended; bracket re-seated in the same transaction               |
| decided                               | correction                     | see `result-confirmation-and-corrections.md`                                                   | complete / forfeit                                                                    | later matches: stand or replay                                                                           |
| decided / in play                     | set aside for a replay         | part of a correction                                                                           | cancelled (`format.voided`)                                                           | new scheduled match                                                                                      |
| any                                   | flag inaccurate                | player in the match; **no status guard**                                                       | disputed                                                                              | rating projection rebuilt                                                                                |
| disputed                              | admin rejects every flag       | platform admin                                                                                 | verified                                                                              | `rating_eligible = true`; projection rebuilt                                                             |
| pending-verification                  | creator removes                | self-reported, unrated, creator                                                                | cancelled                                                                             |                                                                                                          |

## Who may cause each transition

| Role                                      | May                                                 |
| ----------------------------------------- | --------------------------------------------------- |
| Player in the match                       | start a casual match, score, confirm, dispute, flag |
| Any signed-in person / officiating team   | score an event match when the event's rule allows   |
| Coach, scorekeeper role (`matches:score`) | score as staff (their final score stands at once)   |
| Manager / director / owner                | desk result, forfeit, override, correction          |
| Platform admin, super admin               | review flags                                        |
| Guardian                                  | nothing on a match directly                         |
| Cron / webhook                            | none (no timer changes a match)                     |

## Invariants

1. `rally_events (match_id, sequence)` unique: DB. Sequences are gap-free: code (`appendMatchEvents`).
2. Team A ≠ team B: DB check `match_team_distinct`.
3. `live_match_results` revisions unique and positive; a winner unless kind `void`: DB.
4. One confirmation per person per match: DB.
5. Rating applied at most once per person per match: DB unique `rating_event_match_person_unique`. The match row's own update is guarded by `WHERE status='pending-verification'`, but the rating rows in the same batch are not tied to that guard (gap 1).
6. A decided event match has a winner on one of its two teams: code (`normalizeResult`).

## Terminal states

cancelled. verified / complete / forfeit are final unless corrected or flagged.

## Timeouts and background jobs

None change `matches.status`. `match_participant_invitations.expires_at` is compared on read (`loadMatchParticipantInvitation`). `score_drafts` are deleted 7 days after they start by `/api/cron/add-score-cleanup` (daily 05:25); a `claiming` draft older than `STALE_CLAIM_MS` can be claimed again by the same person (`services/add-score/service.ts` `claimScoreDraft`).

## What the user sees

| State                         | Player web                                                                                                       | Player native                     | HQ                                | Pro                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------- | ------------------------ |
| scheduled / ready / called    | match card on the live pages (`components/live`)                                                                 | event day                         | desk queue (`desk-model.ts`)      | courts (`features/live`) |
| live                          | live score                                                                                                       | score sheet / watching            | desk, "live"                      | score sheet              |
| pending-verification          | "confirm the result" (`components/player/result-copy.ts`)                                                        | `features/score/ResultScreen.tsx` | "result pending" (needs decision) | same card state          |
| disputed                      | disputed copy                                                                                                    | same                              | "disputed" (needs decision)       | same                     |
| verified / complete / forfeit | final score, corrected mark if any                                                                               | same                              | decided                           | decided                  |
| cancelled (voided)            | hidden from the draw; replay shown                                                                               | not traced                        | correction log                    | not traced               |
| warmup, not-finished          | designed in the score card contract (AGENTS.md "one designed state for every `match_status`") but never produced | same                              | same                              | same                     |

## Interactions with other machines

- Scorekeeper turn: `appendMatchEvents` → `scorekeeperGate`; the final point ends the turn (separate statement).
- Bracket: `onMatchScoreSubmitted` / `onMatchVerified` (`services/live/hooks.ts`) run after the match write, never throw, failures only reported.
- Rating: `applyVerifiedRatings` (one `batch`), `reapplyCorrectedMatchRating`, `rebuildSandRatingProjection`.
- Prediction markets: settle on verified / complete / forfeit (`settleResolvedPredictionMarkets`).
- Event finish: pending, disputed and flagged matches block confirming results.

## If implicit: the explicit machine it should be

Split the two things `status` mixes: **play** (scheduled → live → ended | set-aside) and **result standing** (none → reported → standing(by: official | both-teams | desk) → disputed → corrected). Today "decided" is computed in `standingResult` from `live_match_results` first and `status` second, so a `pending-verification` match with an official `scorer` row is decided while its status says otherwise; `verification` stays `self-reported` for it. Fields and writers: `status` (table above); `live_match_results` (`recordMatchResult`, `recordScorerResult`, `applyCorrection`); `format.voided` (`applyCorrection`); `match_confirmations` (`appendMatchEvents`, `confirmMatchResult`); `match_history_disputes` (`flagMatchHistoryInaccurate`, `reviewMatchHistoryDispute`).

## Gaps and risks noticed

1. **Fixed (F4).** Both status guards in `confirmMatchResult` / `applyVerifiedRatings` now accept `disputed`, so a dispute every player has since confirmed becomes `verified`. Was: **Confirming a disputed match applies ratings but leaves the match disputed.** `confirmMatchResult` accepts status `disputed`; when the disputer changes to "confirmed", both sides are confirmed and `applyVerifiedRatings` runs a batch whose match update is guarded by `status='pending-verification'` (no row changes) while the `ratings` upserts and `rating_events` inserts in the same batch are unguarded. The function returns `{status: "verified", ratingApplied: true}`; the row stays `disputed` with `rating_applied_at` null. A later confirmation then fails on the DB unique index `rating_event_match_person_unique` and is re-thrown, so the match can never reach `verified` by confirmation. For unrated formats the same path returns "verified" and writes nothing. Wrong result / data. Confirmed by reading the code; not executed.
2. **A flag can un-decide a bracket match.** `flagMatchHistoryInaccurate` sets `disputed` on any status. For an event match decided by both teams (no `live_match_results` row) `standingResult` then returns nothing, the engine sees it as in play, and the next `advanceDivision` can clear the teams of a not-yet-started later match. Wrong result. Possible, not confirmed.
3. **Rejecting a flag always sets `verified`**, whatever the status was before the flag (`complete`, `forfeit`, `pending-verification`). Wrong status; a desk result becomes "verified" with `rating_eligible = true`. Confirmed in code.
4. **Fixed (F4): `autoAcceptReportedResults` on the event-operations cron writes `auto-accepted` after 30 undisputed minutes (event matches only, no rating).** Was: **No auto-confirm timer.** `auto-accepted` has no writer; a player-scored event match waits for the other team or the desk for ever and blocks `confirmResults`. Stuck user. Confirmed by search.
5. **`warmup`, `not-finished`, `live-scored`, `auto-accepted`, `group-confirmed` are never written.** Dead values with designed UI states. Confirmed by search.
6. **An officially scored match keeps `status = pending-verification` and `verification = self-reported`.** Players are still asked to confirm (`confirmMatchResult` accepts it), and a "dispute" flips the status while the bracket has moved on. Surfaces disagree. Confirmed in code.
7. **`appendMatchEvents` is not a transaction.** Inserts, the status update and the hooks are separate statements; a failure after the final point's insert leaves a `live` match whose log is complete (the next append is refused "no longer accepting" only after status moves). Recovery: any retry re-folds the log. Stuck user. Possible, not confirmed.
8. **Bracket hooks swallow errors.** A failed `advanceDivision` after a final score is only reported; the next round shows no teams until another result or a manual `resolveDivision`. Stuck user. Confirmed in code.
9. **`removeSelfReportedMatch` and a concurrent confirmation** are unguarded against each other (plain update). Low. Possible.
10. **Guest invitations expire only on read**; `expired` is computed (`match-service.ts` ~1915), so lists filtered by stored status show them pending. Confusing. Confirmed in code.
