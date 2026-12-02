# Courts and the match queue (event day)

**Kind today:** implicit (nothing stores "on court", "on deck" or "called"; all are derived on every read). **Area:** competition. **Modelled in TLA+:** see README

Note: the `queue_status` enum (open, triaged, investigating, held, resolved, dismissed; `packages/db/src/schema.ts` lines 200 and 9608 / 11133) belongs to the operations / trust review queues, not to courts. It is not part of this machine and was not inventoried here.

## Where it lives

| Fact               | Data                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| Court of a match   | `matches.court_id`, `matches.scheduled_at`                                                                      |
| A court            | `courts` row (`status` uses `venue_status`: draft, active, maintenance, seasonal, closed)                       |
| Call to court      | `live_court_calls` (match, court, caller, time), `live_court_call_recipients.opened_at`                         |
| Moves and delays   | `live_schedule_changes` (`kind`: court, time, delay; `source`: director, auto-assign; `delay_minutes` 1 to 720) |
| Auto-assign switch | `live_event_state.auto_assign_courts` (default false)                                                           |
| Change counter     | `live_event_state.revision`                                                                                     |

Derivations: `packages/api/src/services/live/model.ts` `cardState`, `deskIndex`, desk view; `packages/league-engine/src/competition.ts` `deriveOnDeckQueue`, `proposeCourtAssignments`. Writers: `services/live/courts.ts` (`assignMatchToCourt`, `applyCourtProposals`, `setAutoAssign`, `callTeamsToCourt`, `openCourtCall`), `services/live/advance.ts` `delayMatch`, `event-operations-service.ts` `updateDivisionMatchSchedule` (before the day), `services/live/hooks.ts` `settleAfterResult` (auto-assign after each result). Notices: `services/live/notify.ts` (`queueUpSoon`, `queueMatchNotice`).

## States

Match, as the desk sees it (`DeskMatch.state`):

| State     | Meaning                                                     | Derived from                                |
| --------- | ----------------------------------------------------------- | ------------------------------------------- |
| waiting   | a team is not known yet                                     | engine status `waiting`                     |
| ready     | both teams known, not started, not called                   | engine `ready`, no `live_court_calls` row   |
| on-court  | called, or in play                                          | card `called` (a call row exists) or `live` |
| decided   | has a result, **or is result-pending / disputed / stopped** | everything else that is not cancelled       |
| cancelled | set aside                                                   | `matches.status = cancelled`                |

Queue entry (`deriveOnDeckQueue`, ready matches in plan order): `free`, or `waitingOn` ∈ held (a delay still running), team-on-court, team-ahead-in-queue.

Court: free (no on-court match with this `court_id`) or occupied. Court proposals: `planned` (the match's own court is free) or `next-in-queue`.

## Events

| Event                                   | Source                               |
| --------------------------------------- | ------------------------------------ |
| assign / move a match                   | staff (`sessions:write`)             |
| apply proposals                         | staff; system when auto-assign is on |
| switch auto-assign                      | staff                                |
| delay (optionally cascade on the court) | staff                                |
| call teams                              | staff                                |
| open the call                           | a called player or guardian          |
| match starts / result recorded          | scorekeeper / staff                  |

## Transitions

| From               | Event              | Guard (all in `courts.ts`)                                                                                                                                                               | To                 | Side effects                                                                                    |
| ------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------- |
| ready / waiting    | assign             | latest draw; not decided / cancelled; `status = scheduled`; court at the venue; court not occupied now (unless a time is given); no same-slot clash; no team on a court or double-booked | same, with a court | `live_schedule_changes` rows; "court-changed" / "time-changed" notices to players and followers |
| ready              | auto-assign        | `auto_assign_courts`; same guards; a refused proposal is skipped silently                                                                                                                | ready on a court   | source `auto-assign`                                                                            |
| scheduled          | delay              | `status = scheduled`; 1 to 240 minutes                                                                                                                                                   | held               | `scheduled_at` moved; with cascade every later scheduled match on the court moves               |
| ready (with court) | call teams         | event not finished; state ready or on-court; `status = scheduled`; court free                                                                                                            | on-court (called)  | call + recipients (players, verified guardians of juniors); "called-to-court" notice            |
| called             | open               | recipient                                                                                                                                                                                | called             | `opened_at`                                                                                     |
| called             | scorekeeper claims | see scorekeeper file                                                                                                                                                                     | on-court (live)    |                                                                                                 |
| live               | result             | —                                                                                                                                                                                        | decided            | court free; `settleAfterResult`: auto-assign, "result-next", "up-soon"                          |

## Who may cause each transition

| Role                                          | May                                               |
| --------------------------------------------- | ------------------------------------------------- |
| Front desk, manager, owner (`sessions:write`) | assign, apply proposals, auto-assign, delay, call |
| Coach / scorekeeper role                      | none of these (they keep score)                   |
| Player, guardian                              | open their own call; follow a team                |
| System                                        | auto-assign after a result or a correction        |
| Cron, webhook                                 | none                                              |

## Invariants

1. A court holds one on-court match: code only, in `assignInTransaction` and `callTeamsToCourt`, under `SELECT … FROM sessions FOR UPDATE` (`lockEvent`). Not enforced when a match is **started** (`claimScoring` takes a different lock and has no court check).
2. A team plays one match at a time: same, code only.
3. A started match is never moved: `WHERE status = 'scheduled'` on the update.
4. Delay between 1 and 720 minutes: DB check (service allows up to 240).
5. One notice per person per change: DB unique `(person_id, dedupe_key)` on `live_notifications`.

## Terminal states

None for a court. A call row is never deleted or closed.

## Timeouts and background jobs

None. "You're up soon" goes out when `LIVE_POLICY.upSoonMatchesAhead` (2) or fewer matches are ahead on the court, evaluated after each result. A delay ends by the clock (`heldUntil` compared with now on read). There is no no-show timer after a call.

## What the user sees

| State           | Player web                                       | Player native               | HQ (`components/events/desk-model.ts`) | Pro (`features/live/CourtsScreen.tsx`, `CourtActions.tsx`) |
| --------------- | ------------------------------------------------ | --------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| waiting         | "waiting" on the match card                      | event day                   | not in the queue                       | same                                                       |
| ready / on deck | court and time if public (`spectatorsSeeCourts`) | "up soon" notice            | queue position, `free` or why it waits | same                                                       |
| called          | "called to court" with the call                  | notice + call card; open it | call with opened / called counts       | same                                                       |
| on court        | live score                                       | live                        | court tile                             | court tile                                                 |
| held            | new time                                         | "time-changed" notice       | delays list                            | not traced                                                 |

## Interactions with other machines

- Scorekeeper turn / matches: starting and ending a match changes court occupancy without touching this module.
- Result confirmation: `settleAfterResult` runs auto-assign and notices after each decided result, errors swallowed.
- Corrections: a replay arrives with no court.
- Event lifecycle: calls stop once the event is finished.
- Facility court bookings: not consulted; an event match and a public court booking on the same court are separate systems (not traced further).

## If implicit: the explicit machine it should be

Per match: `court_state ∈ {unassigned, assigned, on_deck, called(at, by), on_court, off_court}` with `called` able to end (`call_withdrawn`, `no_show`). Per court: `free | occupied(match)` maintained transactionally with the match start. Today each is recomputed from: `matches.status`, `court_id`, `scheduled_at` (written by `assignInTransaction`, `delayMatch`, `updateDivisionMatchSchedule`, `claimScoring`), `live_court_calls` (`callTeamsToCourt`), `live_schedule_changes` kind delay (`delayMatch`), engine status (`resolveDivision`).

## Gaps and risks noticed

1. **A call can never be withdrawn and never expires.** Any `live_court_calls` row makes the match `called` → on-court, so its court is occupied until the match is played or moved. Teams that do not show hold the court; the desk's only tool is moving the match. Stuck court. Confirmed in code (no delete or close of a call).
2. **A match left `live` holds its court for ever.** If the scorekeeper walks away mid-match nothing times it out; auto-assign skips that court and the event cannot be finished until staff enter a result. Stuck court. Confirmed in code.
3. **Starting a match ignores the court and the teams' other matches** (see scorekeeper file gap 7): two live matches on one court, or one team in two live matches, are possible because the court rule is only checked on assign and call. Wrong state. Confirmed in code.
4. **Different locks.** Courts lock the session row, results lock the division row, scoring locks the match row. An assign and a claim on the same match interleave; the assign is protected by `WHERE status='scheduled'` ("This match started a moment ago"), but an assign of match B to a court can commit while match A is being started on it. Wrong state. Possible, not confirmed.
5. **Court status is not read on the day.** A court marked `maintenance` or `closed` is still offered by `proposeCourtAssignments` if it belongs to the venue (no filter found in `services/live/load.ts`). Wrong assignment. Possible, not confirmed.
6. **Auto-assign failures are silent.** Refused proposals are skipped and `settleAfterResult` swallows errors, so a ready match can sit without a court and without any message to the desk. Stuck users. Confirmed in code.
7. **Moving a called match keeps the old call.** The call row names the old court; players get "court-changed" but the match still reads `called` without a new call. Confusing. Confirmed in code.
8. **Result-pending matches count as "decided" for the desk** (the court frees, good) while the bracket treats them as in play (teams not advanced); the queue then shows the next round as waiting with no reason given. Confusing. Confirmed in code.
9. **`delayMatch` checks `status = scheduled` before its transaction**; safe because the update re-checks, but the error then is a silent skip (`continue`), reported as zero changed matches. Low. Confirmed in code.
