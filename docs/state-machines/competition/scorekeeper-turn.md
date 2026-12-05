# Scorekeeper turn (who keeps score of an event match)

**Kind today:** explicit (one row per turn with an end reason; "stale" is derived). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Thing               | Data (`packages/db/src/schema/live.ts`)                                                                                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The turn            | `live_scorekeepers`: `match_id`, `person_id`, `capacity` (staff, officiating_team, entrant, member), `surface` (player, pro, hq, web), `device_id`, `claimed_at`, `last_seen_at`, `ended_at`, `ended_reason` (released, taken_over, removed, replaced_stale, locked_to_staff, match_ended, event_finished), `ended_by_person_id` |
| Mirror on the match | `matches.authoritative_device_id`, `matches.assigned_scorekeeper_person_id`                                                                                                                                                                                                                                                      |
| Per-match rule      | `live_match_state.scoring_locked_to_staff`, `officiating_team_id`, `activity_kind` / `activity_capacity` / `activity_at`                                                                                                                                                                                                         |
| Per-event rule      | `live_event_state.score_access` (staff_only, entrants_and_officials, anyone_signed_in; default anyone_signed_in), `finished_at`                                                                                                                                                                                                  |
| The point log       | `rally_events`: `sequence`, `device_id`, `monotonic_counter`, `event_type`, `payload` (carries the event `id`)                                                                                                                                                                                                                   |

Code: `packages/api/src/services/live/scorekeeper.ts` (`claimScoring`, `releaseScoring`, `scoringHeartbeat`, `scorekeeperGate`, `endScorekeeper`, `endScorekeeperForMatch`, `removeScorekeeper`, `lockScoringToStaff`, `setScoreAccess`, `assignOfficiatingTeam`), `services/live/scoring.ts` (`claimMatchScoring`, `recordPoints`, `undoPoint`, `endSet`, `endMatch`, `takeOverScoring`, `overrideScore`, `loadScoringState`), `match-service.ts` `appendMatchEvents`, router `routers/live-event.ts`. Constants: `LIVE_POLICY.scorekeeperStaleMinutes = 3`, `officialCapacities = [staff, officiating_team]` (`services/live/types.ts`), `SCORING_HEARTBEAT_SECONDS = 30` (`scoring.ts`).

## States

| State           | Meaning                              | Data                                               |
| --------------- | ------------------------------------ | -------------------------------------------------- |
| Unheld          | nobody keeps score                   | no row with `ended_at IS NULL`                     |
| Held (fresh)    | one person on one device             | one open row, `now − last_seen_at ≤ 3 min`         |
| Held (stale)    | open row, silent for more than 3 min | derived by `isStale`; nothing is written           |
| Ended           | history                              | `ended_at` + `ended_reason`                        |
| Locked to staff | only staff may hold it               | `scoring_locked_to_staff = true` (orthogonal flag) |

## Events

| Event                                                            | Source                                       |
| ---------------------------------------------------------------- | -------------------------------------------- |
| claim                                                            | any signed-in person the rule allows         |
| (removed) implicit claim by sending                              | nobody: since the F6 fix a send never claims |
| heartbeat (every 30 s) / any entry                               | scorekeeper's device                         |
| release                                                          | scorekeeper                                  |
| takeover                                                         | staff with `matches:score`                   |
| remove, lock / unlock, set score access, assign officiating team | staff                                        |
| override score (current set or result)                           | manager / director / owner                   |
| final point, desk result                                         | system / staff                               |
| event finished                                                   | staff                                        |

## Transitions

| From             | Event                              | Guard                                                                                                                                                                                                                   | To                     | Side effects                                                                                   |
| ---------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------- |
| Unheld           | claim                              | `claimRefusal`: event not finished; status ∈ scheduled / warmup / live; both teams; not a KOB heat; not locked (unless staff); `score_access` allows the capacity; junior division needs an adult for capacity `member` | Held                   | starting a scheduled match sets `live` and inserts `rally_events` sequence 1 (`match-started`) |
| Held (fresh)     | claim by another person            | —                                                                                                                                                                                                                       | refused `taken`        |                                                                                                |
| Held (stale)     | claim by another person            | `isStale(last_seen_at)`                                                                                                                                                                                                 | Held by the new person | old row `replaced_stale`; "scorekeeper-displaced" notice                                       |
| Held             | takeover                           | capacity `staff`                                                                                                                                                                                                        | Held by staff          | old row `taken_over`; notice; activity `scoring-taken-over`                                    |
| Held             | same person, same device           | —                                                                                                                                                                                                                       | Held                   | `last_seen_at = now` only                                                                      |
| Held             | same person, other device          | —                                                                                                                                                                                                                       | Held on the new device | row updated in place (`device_id`, `surface`); `authoritative_device_id` moved; no end reason  |
| Held             | heartbeat / entry                  | person + device match the open row                                                                                                                                                                                      | Held                   | `last_seen_at = now`                                                                           |
| Held             | release                            | own row                                                                                                                                                                                                                 | Unheld                 | `released`; mirror cleared; match stays `live`                                                 |
| Held             | remove                             | staff                                                                                                                                                                                                                   | Unheld                 | `removed`; mirror cleared; notice                                                              |
| Held (non-staff) | lock to staff                      | staff                                                                                                                                                                                                                   | Unheld + locked        | `locked_to_staff`; notice                                                                      |
| Held             | final point / desk result / replay | —                                                                                                                                                                                                                       | Ended                  | `match_ended`                                                                                  |
| Held             | event finished                     | —                                                                                                                                                                                                                       | Ended                  | `event_finished`                                                                               |

### Step lists (model-check focus)

**`claimScoring`** (one transaction):

1. `SELECT id FROM matches WHERE id = ? FOR UPDATE` (the match row is the lock).
2. `loadScoringContext` (match, division, session, `live_event_state`, `live_match_state`, open scorekeeper row, team members).
3. `capacityOf`; refuse a non-staff takeover.
4. `claimRefusal`.
5. If an open row exists: same person + same device → touch and return; same person, other device → update row and `matches.authoritative_device_id`, audit, return; other person → need `takeover` or `isStale`, else refuse `taken`; `endScorekeeper(reason)`.
6. If the match is not `live`: `UPDATE matches SET status='live', started_at, authoritative_device_id, assigned_scorekeeper_person_id`; insert `rally_events` sequence 1 if none. Else update the two mirror columns.
7. `INSERT live_scorekeepers` (the partial unique index `live_scorekeeper_active_unique` is the last line of defence).
8. `setActivity`, `audit`, `bumpRevision`. Commit. Then (outside) weather snapshot and `tellDisplaced`.

**Sending points, `recordPoints` → `appendMatchEvents`** (no transaction):

1. `scorekeeperGate` (plain reads): not an event match → older rules; no open row → `CONFLICT` with the sender's own end reason (or "Nobody is keeping score"); a send never claims (F6 fix, Scoring.tla `FixNoImplicitClaim`); open row for another person → `CONFLICT` with the sender's own end reason; other device → `CONFLICT`; event finished → refuse; else `UPDATE last_seen_at`.
2. Read the match; refuse unless `status = 'live'`; refuse unless `authoritative_device_id = deviceId` (skipped for `staffOverride`).
3. Read all `rally_events` for the match.
4. For each entry in sequence order: if a row with the same `(sequence, device_id)` exists and counter, type and payload hash match → skip (idempotent replay), if they differ → `EVENT_SEQUENCE_CONFLICT`; else require `sequence = last + 1` and a larger `monotonic_counter`, then `INSERT … ON CONFLICT DO NOTHING` and treat an empty result as `EVENT_SEQUENCE_CONFLICT`.
5. Re-read the log, `foldScore`.
6. If complete / forfeit: `batch([UPDATE matches … WHERE status='live', upsert match_confirmations, audit])`, then `onMatchScoreSubmitted`, then `endScorekeeperForMatch('match_ended')`.

So two devices are reconciled by **sequence numbers with a DB unique index, first writer wins**, plus payload-hash idempotency per `(sequence, device)`. On top of that every mutating procedure (`claim`, `release`, `recordPoint`, …) is wrapped in `idempotent(ctx, procedure, input.idempotencyKey, …)` → `executeIdempotent` (`routers/live-event.ts`, `idempotency.ts`): a batch keeps its key until answered, and the same key with a different body is refused. The single-entry calls (`undoPoint`, `endSet`, `endMatch`) are also idempotent on the event `id`. `heartbeat` has no key (one conditional update).

**Club override of the set in play, `overrideScore` (current-set)**: load context; require `live`; `loadPointLog`; `appendMatchEvents({ staffOverride: true, deviceId: 'override:<person>' })` with one `set-score-recorded` entry at `nextSequence`; then one transaction for activity + audit. **The turn is not ended.** The scorekeeper's next batch collides on the sequence and gets `CONFLICT`; the client then reads the state, re-bases and resends its unsent points after the override (`packages/tideline-core/src/scorekeeper.ts` `rebaseQueue`, `packages/ui/src/native/event-day/use-scorekeeper.ts`).

**Takeover / remove / lock**: the first device's next call fails in `scorekeeperGate` with the end reason; its unsent entries "can only be put aside" (`putEntriesAside` stores them under `scorekeeperAsideKey`). They never reach the server.

## Who may cause each transition

| Role                                                                                                   | May                                                                              |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Any signed-in adult / entrant / officiating team                                                       | claim (by the event's `score_access`), release, score                            |
| Junior account                                                                                         | claim as entrant or officiating team; not as plain `member` in a junior division |
| Coach, scorekeeper role, manager, owner (`matches:score`, also by membership when signed in to Player) | claim as `staff`; `claimScoring(mode: takeover)`                                 |
| Manager / director / owner (`results`)                                                                 | `takeOverScoring`, `removeScorekeeper`, `lockScoringToStaff`, `overrideScore`    |
| Front desk / manager (`sessions:write`)                                                                | `setScoreAccess`, `assignOfficiatingTeam`                                        |
| Cron, webhook                                                                                          | none: staleness is evaluated only when someone claims                            |

## Invariants

1. At most one open turn per match: DB partial unique index `live_scorekeeper_active_unique`.
2. `ended_at` and `ended_reason` are both null or both set, reason from the list: DB check.
3. Open turn ⇒ `matches.authoritative_device_id = device_id` of that turn: code only (two tables).
4. Only the open turn's person and device append (except a staff override): code (`scorekeeperGate` + device check), no DB constraint.
5. `rally_events` sequences are unique and gap-free per match: DB unique + code.
6. A finished event has no open turn: code at finish time only.

## Terminal states

A turn row with `ended_at` is final; a new claim always inserts a new row (except a device move by the same person).

## Timeouts and background jobs

| Timer               | Value                                | Where                                                                           |
| ------------------- | ------------------------------------ | ------------------------------------------------------------------------------- |
| Heartbeat           | every 30 s while the sheet is open   | `SCORING_HEARTBEAT_SECONDS`; web `score-sheet.tsx`, native `use-scorekeeper.ts` |
| Stale               | > 3 min since `last_seen_at`         | `LIVE_POLICY.scorekeeperStaleMinutes`, `isStale`                                |
| Send retry back-off | `BACKOFF_MS` in `use-scorekeeper.ts` | client                                                                          |

No job ends a stale turn: it stays open until another person claims.

## What the user sees

| State                    | Player web (`components/live/score-sheet.tsx`)     | Player native (`event-day/EventScoreScreen.tsx`) | HQ (`components/events/desk-scoring.tsx`) | Pro (`features/live/ScoreSheetScreen.tsx`, `ScorekeeperPanel.tsx`) |
| ------------------------ | -------------------------------------------------- | ------------------------------------------------ | ----------------------------------------- | ------------------------------------------------------------------ |
| Unheld                   | "Keep score" when allowed, else the refusal words  | same (`refusalWords`)                            | take over / lock controls                 | same                                                               |
| Held by me               | score sheet; "Sent / Sending / Waiting to send: n" | phase `keeping`                                  | n/a                                       | phase `keeping`                                                    |
| Held by someone else     | "{Name} is keeping score" or capacity words        | phase `watching`                                 | who holds it, capacity, surface           | same                                                               |
| Ended with unsent points | ended words; "can only be put aside"               | phase `displaced`                                | activity line "scoring taken over"        | phase `displaced`                                                  |
| Stale                    | none (others simply become able to claim)          | none                                             | not traced                                | not traced                                                         |
| Locked to staff          | refusal "The club has locked this match"           | same                                             | lock toggle                               | lock toggle                                                        |

## Interactions with other machines

- Matches: a claim starts the match (same transaction); the final point ends the turn (separate statement after the status batch).
- Result confirmation: the capacity of the open turn at the final point decides whether the score stands at once (`onMatchScoreSubmitted` reads `live_scorekeepers` before the turn is ended).
- Event lifecycle: `finishEvent` ends every turn in its transaction.
- Corrections: a replay ends the turn of the match set aside (same transaction as the correction).
- Notices: `scorekeeper-displaced`, one in-app notice, after commit.

## If implicit: the explicit machine it should be

Already explicit. Two derived pieces should become stored or at least shared: "stale" (today `isStale` at claim time only) and "the device that may send" (today duplicated in `matches.authoritative_device_id`, written by `claimScoring`, `releaseScoring`, `removeScorekeeper`, `lockScoringToStaff`, `applyCorrection`, and read by `appendMatchEvents`).

## Gaps and risks noticed

1. **Fixed (F6).** `scorekeeperGate` no longer claims: a send with no open turn is refused with the sender's end reason, so removal is effective on its own. Test: `live-scoring.integration.test.ts` "F6: staff remove a scorer …". Was: **A removed or released scorekeeper is put back by their next send.** After `removeScorekeeper` (or `released`, or a stale replacement that later released) there is no open row, and `scorekeeperGate` claims for whoever sends next while the match is `live`. A device still flushing its queue silently becomes the scorekeeper again unless the match is also locked. Removal is not effective on its own. Wrong result / confusing. Confirmed in code (server); the client usually stops after a heartbeat says "ended", so the window is the gap between the removal and that heartbeat.
2. **Partly fixed (F5): the offline words are now honest** (`sendWords` on Player / Pro, `waitingWords` on the web: after the server's `staleAfterMinutes` without signal someone else can take over and unsent points stay on the device only). The put-aside rule itself is unchanged because `docs/product/duna-live.md` states it ("unsent entries can only be put aside", including "replaced after three silent minutes"; "kept under `duna.scorekeeper.aside.v1:<match>`, never sent"); keeping those points for review needs the owner's decision. Was: **Three minutes of no signal forfeits the turn and the whole offline queue.** The sheet tells an offline scorer "Points are kept on this phone and sent in order when it returns. Keep scoring." (`sendWords`), but after 3 minutes any eligible person can claim (`replaced_stale`), and every unsent point can then only be put aside. On a beach with poor signal the two promises contradict. Data loss / stuck user. Confirmed in code.
3. **A club override plus an offline queue double-counts.** `overrideScore` writes the set score the club sees; the device then re-bases its unsent points on top of it. If those points were played before the override (the club typed the real score), they are added again. Wrong result. Confirmed in code that the points are re-sent; whether the club's number already included them depends on the moment. Possible.
4. **The override does not end or pause the turn and takes no lock**: it races the scorekeeper for the same sequence; the loser gets `CONFLICT` (safe), but the club's override can be the loser and must be retried by hand. Confusing. Possible.
5. **Moving to another device has no end reason and no notice.** The first device learns only by a `CONFLICT` ("being scored from your other device") and its unsent points are lost. Confusing / data loss. Confirmed in code.
6. **`scoringHeartbeat` and `scorekeeperGate` write `last_seen_at` outside the claim lock.** A heartbeat arriving just after a stale replacement updates nothing (the row is ended) and correctly answers "ended"; no bug found, but the stale check and the heartbeat are not serialised, so a turn can be replaced milliseconds before its heartbeat lands. Confusing. Possible.
7. **A claim does not check the court or the teams.** Two matches assigned to the same court, or two matches of the same team, can both be started (`claimRefusal` has no such guard; the desk's guards live in `courts.ts`). Wrong state on the day. Confirmed in code.
8. **`matches.authoritative_device_id` can disagree with the open turn** if a statement between them fails (they are in one transaction in `claimScoring`, but `endScorekeeperForMatch` after the final point is a separate statement and does not clear the mirror). Low. Confirmed in code.
9. **A stale turn is never closed by a job**; the public activity line and the desk keep showing a scorekeeper who left until someone else claims. Misleading. Confirmed in code.
10. **`surface` defaults to `player`** in `appendMatchEvents` when the older procedures arrive without one, so history can name the wrong surface. Low. Confirmed in code.
