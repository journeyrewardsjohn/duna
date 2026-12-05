# Result confirmation, corrections and bracket advancement

**Kind today:** implicit (the "result standing" of a match is computed from four sources; advancement is recomputed from scratch each time). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Thing                  | Data                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reported score         | `matches.status = pending-verification`, `winner_team_id`, the folded `rally_events`                                                                                                  |
| Players' confirmations | `match_confirmations` (confirmed / disputed)                                                                                                                                          |
| The result that stands | highest `live_match_results.revision` (kind score, forfeit, scorer, void), append-only (`schema/live.ts`)                                                                             |
| Correction log         | `live_result_corrections` (`from_revision`, `to_revision`, `before`, `after`, `choices[] {matchId, choice: replay / stand}`, `effects`, `rating_recomputed`, `predictions_resettled`) |
| Marks                  | `live_match_state.corrected_at`, `corrected_after_play` ("let it stand"), `replay_of_match_id`                                                                                        |
| A result set aside     | `matches.status = cancelled` + `format.voided {at, correctionId, replayMatchId}` + a `void` revision                                                                                  |
| Who plays next         | `matches.team_a_id` / `team_b_id` of later matches, rewritten from `resolveDivision`                                                                                                  |
| Flags                  | `match_history_disputes.status = pending`                                                                                                                                             |
| Event lock             | `live_event_state.results_confirmed_at`                                                                                                                                               |

Code: `packages/api/src/services/live/advance.ts` (`recordMatchResult`, `recordScorerResult`, `advanceDivision`, `writeResolution`, `downstreamOf`, `simulate`, `lockDivision`), `services/live/corrections.ts` (`planCorrection`, `previewCorrection`, `applyCorrection`), `services/live/hooks.ts` (`onMatchScoreSubmitted`, `onMatchVerified`, `settleAfterResult`), `match-service.ts` (`confirmMatchResult`, `reapplyCorrectedMatchRating`), `packages/league-engine/src/competition.ts` `resolveCompetition` (assignments and conflicts), `brackets.ts`, `standings.ts`, `prediction-market.ts` `resettleMatchPredictionMarket`.

## States (of one event match's result)

| State                     | Meaning                                                    | Data                                                            |
| ------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| none                      | not decided                                                | no `live_match_results` row; status scheduled / live            |
| reported                  | a player or member finished scoring; waits                 | `pending-verification`, no official row (card "result-pending") |
| disputed                  | a player said no                                           | `disputed`, no official row                                     |
| standing (official)       | staff / officiating team scored it, or the desk entered it | latest revision kind `scorer` / `score` / `forfeit`             |
| standing (teams)          | both teams confirmed                                       | `verified`, no official row                                     |
| corrected                 | a later revision replaced an earlier one                   | revision ≥ 2, `corrected_at`                                    |
| stands after a correction | played with teams a correction would have changed, kept    | `corrected_after_play = true`                                   |
| set aside                 | voided for a replay                                        | `cancelled` + `format.voided`, latest revision `void`           |
| flagged                   | a player flagged it wrong                                  | pending `match_history_disputes` row                            |

## Events

| Event                                   | Source                                  |
| --------------------------------------- | --------------------------------------- |
| final point by an official scorer       | staff / officiating team                |
| final point by a player or member       | entrant / member                        |
| confirm / dispute                       | a player of either team                 |
| desk result / forfeit / override result | manager, director, owner                |
| correction with choices                 | manager, director, owner                |
| flag; review flag                       | player; platform admin                  |
| resolve division (repair)               | staff (`operator.live.resolveDivision`) |

## Transitions

| From                             | Event                                 | Guard                                                                                                            | To                        | Side effects                                                                              |
| -------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| none                             | official final point                  | open turn capacity ∈ `officialCapacities`, or `official` (override)                                              | standing (official)       | `recordScorerResult` rev 1 (only if no row yet); `advanceDivision`; `settleAfterResult`   |
| none                             | player / member final point           | —                                                                                                                | reported                  | nothing advances                                                                          |
| reported                         | the other team confirms               | a confirmation on each side, no dispute                                                                          | standing (teams)          | rating; `onMatchVerified` → `advanceDivision`                                             |
| reported                         | 30 minutes, no dispute (cron)         | no official row; results not confirmed; latest draw                                                              | standing (auto-accepted)  | `verified` / `auto-accepted`, no rating; `onMatchVerified` → `advanceDivision`            |
| reported                         | dispute                               | —                                                                                                                | disputed                  | waits for the desk                                                                        |
| none / reported / disputed       | desk result                           | results not confirmed; latest draw; `previewHash` equal; **no downstream conflict** (`simulate().blocked` empty) | standing (official)       | rev n+1; status complete / forfeit; turn ended; `writeResolution`                         |
| standing                         | desk result again (simple correction) | same guards: refused when a later match has started or been played with the old teams                            | corrected                 | same                                                                                      |
| standing                         | correction (`applyCorrection`)        | results not confirmed; latest draw; a choice for **every** later match in conflict; `previewHash` equal          | corrected                 | see step list                                                                             |
| standing / in play (later match) | choice `stand`                        | part of a correction                                                                                             | stands after a correction | `corrected_after_play`, `corrected_at`; the match keeps its teams and its result          |
| standing / in play (later match) | choice `replay`                       | part of a correction                                                                                             | set aside                 | `void` revision; status `cancelled`; turn ended; a new `scheduled` match in the same slot |

### What "replay" and "let stand" do downstream

- The engine (`resolveCompetition`) compares each match's current teams with the teams the results now imply. A `scheduled` match is simply re-seated (an assignment). A match that is `live` or `decided` with different teams is a **conflict** ("started" or "decided").
- `recordMatchResult` refuses on any conflict. `applyCorrection` requires a choice per conflict and loops (`planCorrection`, up to matches + 1 rounds) because a replay can create a new conflict one round later.
- **Stand:** the played match keeps `team_a_id` / `team_b_id` and its recorded winner; the engine uses "the result as recorded, not the flow a standing match pinned", so whoever won that match still advances from it. The team the correction says should have been there does not play it.
- **Replay:** the played (or in-play) match is cancelled and voided, its scorekeeper ended, its rating reversed (`voidedRated`), its prediction market voided; a fresh `scheduled` row takes its logical slot and is seated by `writeResolution` with the corrected teams. Matches after it are then re-evaluated in the same loop.
- The advancing team is never stored: after every write `resolveDivision(reloaded division)` recomputes all assignments and `writeResolution` updates only matches still `scheduled` (`WHERE status = 'scheduled'`).

### Step list: `applyCorrection` (`services/live/corrections.ts`)

One transaction:

1. `ownedMatch` (outside). `lockDivision`: `SELECT id FROM divisions … FOR UPDATE`.
2. `latestBracket` check; `loadLiveEvent`; refuse if `resultsConfirmedAt`.
3. `planCorrection` (pure); refuse if `needsChoice` non-empty; refuse if `previewHash` differs.
4. `INSERT live_match_results` (rev n+1); `UPDATE matches` (complete / forfeit, desk); upsert `live_match_state.corrected_at`; `markMatchActivity('result-corrected')`.
5. For each choice: `stand` → upsert `corrected_after_play`. `replay` → read the old match; insert a `void` revision; `endScorekeeper('match_ended')`; `UPDATE matches SET status='cancelled', format.voided`; `INSERT matches` (replay, scheduled, no teams); `INSERT live_match_state (replay_of_match_id)`.
6. `INSERT live_result_corrections`; `audit`; `bumpRevision`.
7. Reload the event; `writeResolution(resolveDivision(division))`. Commit.

After the commit, each in its own try / catch, failures only reported: 8. `reapplyCorrectedMatchRating` (the corrected match and every voided rated match) → may `rebuildSandRatingProjection`. 9. `resettleMatchPredictionMarket` for the corrected match (winner) and each voided match (void). 10. `UPDATE live_result_corrections SET rating_recomputed, predictions_resettled`. 11. `applyCourtProposals` when auto-assign is on; `queueLiveNotices('result-corrected')` to the affected teams, guardians and followers; `queueUpSoon`; `deliverQuietly`.

### Step list: an official final point

`appendMatchEvents` (no transaction) → `batch([UPDATE matches SET status='pending-verification' …])` → `onMatchScoreSubmitted`: read the open turn's capacity → `recordScorerResult` (transaction: `lockDivision`, insert rev 1 unless a row exists) → `advanceDivision` (transaction: `lockDivision`, `ensurePlayoff`, `writeResolution`) → `settleAfterResult` (auto-assign, notices). Three separate transactions; the hook never throws.

## Who may cause each transition

| Role                                   | May                                                        |
| -------------------------------------- | ---------------------------------------------------------- |
| Staff scorer / officiating team        | make a score stand at once by finishing it                 |
| Player in the match                    | confirm, dispute, flag                                     |
| Manager / director / owner (`results`) | desk result, forfeit, correction with choices, override    |
| Front desk (`sessions:write`)          | `resolveDivision` (repair), see the correction log         |
| Owner                                  | reopen confirmed results so corrections are possible again |
| Platform admin                         | review a flag                                              |
| Cron (event-operations, every minute)  | accept an undisputed reported score after 30 minutes (F4)  |

## Invariants

1. Results are append-only; `(match_id, revision)` unique; a winner unless `void`: DB.
2. No result or correction while `results_confirmed_at` is set: code.
3. A match that has started is never re-seated: `WHERE status = 'scheduled'` in `writeResolution`. Code.
4. A correction is applied only against the division state the person reviewed: `previewHash` over `basisOf(division)`. Code, under the division lock.
5. Every played match whose teams a correction changes carries an explicit choice: code (`needsChoice` must be empty).
6. One writer per division at a time for results: `lockDivision`. The point log and the scorekeeper claim do **not** take this lock.

## Terminal states

None before the event's results are confirmed; after confirmation every result is frozen until the owner reopens.

## Timeouts and background jobs

Since the F4 fix the event-operations cron (`apps/hq/app/api/cron/event-operations`) runs `match-service.ts` `autoAcceptReportedResults`: a `pending-verification` event match on its division's draw with a winner, no dispute, no official `live_match_results` row and results not confirmed, reported more than `LIVE_POLICY.reportedResultAcceptMinutes` (30, a default for the owner to confirm) ago, becomes `verified` / `auto-accepted` with no rating weight (one conditional update plus audit `match.result_auto_accepted` in one transaction), then `onMatchVerified` advances the bracket. No job resolves a dispute or retries a failed advancement (F11).

## What the user sees

| State                   | Player web                              | Player native             | HQ                                                         | Pro                       |
| ----------------------- | --------------------------------------- | ------------------------- | ---------------------------------------------------------- | ------------------------- |
| reported                | "confirm the result"                    | `ResultScreen.tsx`        | "result pending" under needs decision (`event-finish.tsx`) | card state result-pending |
| disputed                | disputed copy                           | same                      | "disputed"                                                 | same                      |
| standing                | final score; next match shows the teams | event day                 | decided                                                    | decided                   |
| corrected               | corrected mark and time                 | not traced                | correction log (`operator.live.corrections`)               | `CorrectSheet.tsx`        |
| stands after correction | mark on the later match                 | not traced                | shown in the correction preview                            | same                      |
| set aside / replay      | replay appears as a new scheduled match | notice "result-corrected" | "replay" in the log                                        | same                      |

## Interactions with other machines

- Matches and scorekeeper turn: see those files.
- Sand Rating: step 8, after commit, may fail silently (reported).
- Prediction markets: step 9, after commit, per market advisory lock.
- Prize awards: nothing until results are confirmed again (`writePrizeAwards` flags `paid_before_correction`).
- Courts: a replay has no court or time until auto-assign or the desk gives one.

## If implicit: the explicit machine it should be

Store the result standing per match: `result_state ∈ {none, reported, disputed, standing, set_aside}` with `standing_source ∈ {official_scorer, both_teams, desk}`, `corrected_after_play`, written only inside the division lock. Today it is assembled by `standingResult` (`services/live/model.ts`) from: `live_match_results` (`recordScorerResult`, `recordMatchResult`, `applyCorrection`), `matches.status` + `winner_team_id` (`appendMatchEvents`, `confirmMatchResult`, `flagMatchHistoryInaccurate`, `reviewMatchHistoryDispute`, `recordMatchResult`, `applyCorrection`), `format.voided` (`applyCorrection`; read in `loadScoringContext`, `load.ts`), `live_match_state.corrected_after_play` (`applyCorrection`).

## Gaps and risks noticed

1. **Fixed (F4).** An undisputed reported score stands after 30 minutes (`autoAcceptReportedResults`), and a dispute every player has since confirmed is verified. Tests: `live-scoring.integration.test.ts` "F4: …" (two). Was: **A reported score can wait for ever.** No timer, and the other team is prompted only by the match status. The bracket does not move; `confirmResults` is blocked. Stuck users at an event with player scoring (the default `anyone_signed_in`). Confirmed in code.
2. **Advancement after a score is best-effort.** `onMatchScoreSubmitted` / `onMatchVerified` catch and report every error; `recordScorerResult` and `advanceDivision` are separate transactions, so the result can stand while the next match has no teams. The only repair is the manual `resolveDivision` or the next result in the division. Stuck users. Confirmed in code.
3. **A later match can start while a correction is being applied.** `applyCorrection` locks the division row; `claimScoring` locks only the match row. A scheduled later match can go `live` between `planCorrection` and `writeResolution`; the re-seat silently skips it (`WHERE status='scheduled'`), so it is played with the old teams and no choice was recorded. Wrong result. Possible, not confirmed.
4. **Both-teams confirmation of the wrong score cannot be undone by the players**; only staff with `results` can correct, and a player "flag" changes the status without changing the bracket input consistently (see `matches.md` gap 2). Wrong result. Confirmed in code.
5. **Rating and predictions are corrected outside the transaction** and their failure is only logged; `live_result_corrections.rating_recomputed` then stays false with nothing retrying. Wrong rating / credits. Confirmed in code.
6. **"Let it stand" has no undo.** `corrected_after_play` is only ever set to true; a later second correction of the same upstream match treats the standing match as pinned. Confusing. Confirmed in code (no writer sets it false).
7. **A replay inherits no court, time or officiating team** (`INSERT matches` copies division, bracket, venue and format only). With auto-assign off it sits unscheduled until the desk notices. Stuck users. Confirmed in code.
8. **A simple desk re-entry (`recordMatchResult`) is refused whenever any later match started**, with a message telling staff to stop that match; the path that works is `correctMatchResult`. Two procedures for one job. Confusing. Confirmed in code.
9. **`recordScorerResult` does nothing if any revision exists**, so an official scorer finishing a replayed-in-place match after a desk entry is ignored silently. Low. Confirmed in code.
10. **Disputing an officially standing match** flips `matches.status` to `disputed` while the bracket keeps the official result; the desk sees "decided", the players see "disputed". Surfaces disagree. Confirmed in code.
