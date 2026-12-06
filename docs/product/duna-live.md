# Duna Live (LIVE-API, LIVE-API-2)

How Duna runs a tournament day: which court a player is on, what happens next,
and what the director does about it. Plain words for the owner, support and the
people building the screens. Dated 30 November 2026. This package is the
backend only; the HQ, public, Player and Pro screens call what is listed here.

Code: `packages/league-engine/src/competition.ts` (the engine, pure),
`packages/api/src/services/live/`, router `packages/api/src/routers/live.ts`
(`operator.live.*`, `player.live.*`, `public.live.*`), contract
`packages/api/src/contracts/live.ts`, fixtures `@duna/core/demo/live`, tables
`packages/db/src/schema/live.ts` (migration 0127).

The second package (LIVE-API-2, 30 November 2026) adds scorekeepers and
point-by-point scoring, correcting a past match, members-only entry,
finishing an event and confirming results, and prize money: each has a
"Built" section below, then "For the surfaces" and "Open decisions
defaulted". Its procedures are in `packages/api/src/routers/live-event.ts`
(spread into the same three routers), its contract in
`packages/api/src/contracts/live-event.ts`, its tables in migration 0129.

## The model in one page

- An **event** is a session. Each **division** has one current **draw** (the
  latest bracket version). A draw is a list of **matches**; each side of a
  match is a seed, the winner or loser of an earlier match, a pool finishing
  place ("1st in Pool A"), or a bye.
- A match is **decided** when it has a result that stands:
  1. a result a director recorded or corrected, or a forfeit;
  2. the final score an official scorer sent (the assigned scorekeeper, or
     club staff with `matches:score` who is not playing in it);
  3. a score the players reported themselves, once the other team confirmed
     it (the match is `verified`).
     A score the players reported that nobody confirmed yet does **not** move
     the bracket: it shows on the desk under "needs a decision".
- **One engine** (`resolveCompetition`) reads the draw, the matches and the
  results and answers everything else: pool tables, who advances, the teams
  of every later match, and each team's path. Every screen and every write
  uses it, so they cannot disagree. It makes no predictions.
- **Pool tables** are ranked by matches won, then head-to-head, set ratio,
  point ratio, points for, fewest forfeits, and last a fixed coin flip
  (`computeStandings`). The public draw (`public.tournamentCompetition`) uses
  the same function; its own inline ranking is gone.
- **Pool play into a bracket.** The top `teamsAdvancing` of each pool
  (division settings) play the division's bracket format (single elimination,
  or double elimination). Pool winners take the top seeds; the next rank is
  placed so a pool winner opens against another pool's runner-up and two
  teams from one pool are in opposite halves. The bracket's matches are part
  of the draw from the start (new draws), or are added the first time the
  division is resolved (draws made before this package). A pool's places are
  written into the bracket only when the pool is complete.
- **Double elimination** now drops the loser of the winners' final to the
  contenders' side (before, that team was out after one loss). "True" double
  elimination plays the extra final only if the team from the contenders'
  side wins the first one.

## What happens when a result is in

1. The result is stored (see "decided" above).
2. In the same transaction the division is resolved and every match whose
   sides are now decided gets its teams. A match that already started is
   never changed.
3. If the event allows it, the next match is sent to a free court.
4. Notices are queued and sent (below).

Running the resolution again writes nothing (`operator.live.resolveDivision`
is a safe repair). It also runs once for every division when the event goes
live, so a top seed's bye is carried into the next round.

**A correction.** `recordMatchResultPreview` shows the director what the new
result changes: the matches after it whose teams are set, changed or cleared.
`recordMatchResult` saves exactly the reviewed change (`previewHash`); if
anything moved since the review it is refused and they review again. If a
later match has already started or been played with the old teams, the
correction is refused and the message names that match ("Quarter-final 1 has
already started with the teams from the earlier result…"). Every result is
kept: results are numbered, the highest number stands, and each change is in
the audit log with its reason.

A result entered at the desk does not move Sand Rating. If Sand Rating
already moved on the earlier result, the preview says so
(`ratingAlreadyApplied`); correcting it with `correctMatchResult` reverses
it and applies the new result (see "Correcting a past match").

Only the latest draw advances. A match of an earlier draw version is refused.

## Paths: "what happens next"

For a team, `path` says:

- `next`: its next bracket match, and where a win and a loss send it: another
  match (with court, time and opponent once known, or "Winner of Semi-final
  2" until then), a final place ("5th, shared"), or champion. One further
  step is included (`then`).
- `pool`: its place now, the best and worst place still possible, and
  `standing`: `advances` or `out` only when that is already certain whatever
  the other results are, otherwise `open` (it depends on other results). A tie
  on wins is counted against the team, because tie-breaks turn on scores
  nobody knows yet. `byRank` says where each place still possible leads.
- `heat` (King / Queen of the Beach team heats): how many of how many go
  through, and to which heat.

No odds, no "likely".

## Courts

- Every match has a court and a planned time on the event's schedule; one
  record, read everywhere.
- **The queue** (`eventDesk.queue`) is every match whose teams are known and
  that has not started, in plan order (time, then the draw's order). A match
  is `free` when none of its teams is on a court or in an earlier free match;
  otherwise it says what it waits on.
- **`assignMatchToCourt`** moves a match (court, and a time if given). It
  refuses: a court at another venue; a court that already has a match at that
  time; a court with a match on it when this match has no time; a team that
  has another match at that time, or is on a court when this match has no
  time. Each move is recorded (from, to, who, why).
- **"Next free court"** (`courtProposals`) proposes, for every court with
  nothing on it, the match planned there, else the first free match in the
  queue. Reading it changes nothing. A person applies the ones they pick
  (`applyCourtProposals`). Duna applies them on its own only when the event's
  switch is on (`setAutoAssignCourts`, **default off**), after a result, and
  records them as automatic.
- **`callTeamsToCourt`** is confirmed by a person. It records who was called
  (both teams' players, and the verified guardian of any junior) and, when a
  player opens it (`player.live.openCourtCall`), when. The desk shows called
  and opened counts; staff search shows it per player.
- **`delayMatch`** moves a match that has not started later by 1 to 240
  minutes and, if asked, the later matches planned on the same court. The
  delayed match keeps its place in the queue but is not offered a court
  before its new time.

## Notices

Queued once per person per thing, sent through the Expo push path to the
Player app, with a link to the event's "my day"
(`duna://events/<slug>/my-day`).

| Trigger         | When                                                                                 | Says                                                                    | Kind         |
| --------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------ |
| Event went live | The director publishes the event live                                                | "Pools and match times are live. Open your day for your matches."       | conversation |
| Up soon         | A team's match is at most two matches from playing on its court, once play has begun | "You're up soon on Court 7" + the two teams, the round, the time        | conversation |
| Court changed   | A match that had a court is moved                                                    | "Court changed: Court 7 to Court 9"                                     | operational  |
| Time changed    | A time move or a delay                                                               | "New time: 11:20 AM"                                                    | operational  |
| Called to court | A person calls the teams                                                             | "Go to Court 9 now"                                                     | operational  |
| Result and next | A result is decided                                                                  | "You won · Quarter-final 2" + the next match, the final place, or wait. | conversation |

Rules (the Concierge rules for the Duna channel):

- A person who **blocked the club** gets nothing.
- A **junior** gets a notice only when they have a verified guardian, and
  that guardian gets the same notice, starting with the junior's first name.
  A junior with no verified guardian is not sent anything.
- **Quiet hours** and a **muted club** hold "conversation" notices. A court
  change, a time change and a call to court are operational: they are sent.
  A held notice is not sent later.
- People **following a team** (signed in) get that team's court, time and
  result notices.
- A notice not sent within 20 minutes is recorded as expired, never sent
  late.
- The kill switch is the flag `live.notices` (default on).
- **Not configured:** when push has no production values
  (`EXPO_ACCESS_TOKEN` / `EXPO_PLAYER_ACCESS_TOKEN`, production-readiness
  §1.25), every notice is recorded as `not-configured` and no call is made.
  The call result tells the director how many were sent, skipped and not
  configured.

Each notice is one row in `live_notifications` (person, trigger, outcome and,
if skipped, why). The row and the logs hold no text, name or device address.

The push rows that going live used to leave queued in `messages` now end as
`sent`, `skipped`, `failed` or `not-configured`.

## Privacy

Decided on the server, by who is asking.

| Reader                       | Names                                                             | Photos       | Courts                 | Finds a hidden player   |
| ---------------------------- | ----------------------------------------------------------------- | ------------ | ---------------------- | ----------------------- |
| Public (signed out)          | Adults in full; a junior is "First L." and their team is named so | Adults only  | Yes (policy, one flag) | Only through their team |
| Player or guardian           | Same as public                                                    | Adults only  | Always                 | Only through their team |
| Club staff (`sessions:read`) | Full names                                                        | not returned | Always                 | Yes                     |

- Public search matches the start of a first name, a last name or a team
  name, from two letters. A **junior is found by first name or team only**: a
  surname search would confirm a surname letter by letter.
- A public result carries a `playerKey` that works inside that event only.
  No person id, handle, contact detail, date of birth, health or money is in
  any public or player answer.
- **"Hide me from event search"** (`player.live.setHideFromEventSearch`; a
  verified guardian can set it for their junior): the person is not found by
  name and has no player page; their matches still show under the team name.
- `player.live.eventDay` works for yourself, or for a junior you are a
  verified guardian of. Anyone else is refused.
- **Money** never appears on the day's screens: no desk, day, search or
  snapshot field is a money field, for any role.

## Roles

| Procedure (`operator.live.`)                                                                                            | Scope                              | Owner | Director | Manager | Coach | Front desk | Scorekeeper | Accountant |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----- | -------- | ------- | ----- | ---------- | ----------- | ---------- |
| `eventDesk`, `eventPlayers`, `courtProposals`                                                                           | `sessions:read`                    | all   | all      | all     | all   | all        | own court   | all        |
| `recordMatchResultPreview`, `recordMatchResult`, `forfeitMatch`                                                         | `matches:score` + `sessions:write` | yes   | yes      | yes     | no    | no         | no          | no         |
| `assignMatchToCourt`, `applyCourtProposals`, `setAutoAssignCourts`, `callTeamsToCourt`, `delayMatch`, `resolveDivision` | `sessions:write`                   | yes   | yes      | yes     | no    | yes        | no          | no         |
| `messageEntrants`                                                                                                       | `messages:propose`                 | yes   | yes      | yes     | yes   | no         | no          | no         |
| `changeDivisionFeePreview`, `changeDivisionFee`                                                                         | `payments:write`                   | yes   | yes      | no      | no    | no         | no          | no         |

A scorekeeper's desk holds only the courts of the matches assigned to them,
and nothing to manage. Another club's ids answer "not found". Every change
needs `confirmed: true`, an idempotency key, and (where it alters the day) a
reason; each is in the audit log.

## Procedures

**Public** (`public.live`)

- `snapshot({ slug, version? })`: the whole event for the public page: courts
  with now and next, every division's pool tables and matches. Send back the
  `version` you hold: if nothing changed the answer is `{ changed: false }`
  and costs one query. The version changes with any match, any score in play
  and any live change.
- `eventPlayers({ slug, query })`: the search. Each result has the team, the
  division and the status (on court now, called, next, waiting, done) with
  the court. Built for typing: prefix match, 20 results, rate-limited.
- `eventPlayerDay({ slug, subject })`: a player's (`playerKey`) or a team's
  day: matches in order, the next one, the path.

**Player** (`player.live`)

- `eventDay({ sessionId, personId? })`: my day (or my junior's), plus the
  latest call to court and the teams I follow.
- `openCourtCall`, `follows`, `followTeam`, `unfollowTeam`, `settings`,
  `setHideFromEventSearch`.

**Following a team.** The owner has not decided whether following needs an
account, so both work: a signed-out visitor pins teams on their own device
(the public reads need no account and nothing is stored for them); a signed-in
person's follow is stored (`live_team_follows`, up to 30 teams an event) and
brings that team's notices. One constant (`LIVE_POLICY`) holds this, whether
spectators see courts, and the "up soon" distance.

**Operator** (`operator.live`): the table above, and:

- `messageEntrants({ sessionId, divisionId?, text, kind })` hands the text to
  Concierge and returns its Send review (`sent: false`). Nothing is sent
  until a person confirms that review in Concierge, which applies consent,
  quiet hours, blocks and the guardian rule. A division with a junior who has
  no verified guardian is refused by Concierge in its own words.
- `changeDivisionFeePreview` / `changeDivisionFee` change the fee for entries
  from now on, after showing each entrant, what they paid for the entry
  (before any service fee or tax), what was refunded and the difference to
  the new fee. **No money moves**: the answer says how many entrants paid
  more or less than the new fee, for a person to refund or collect.

**In HQ Events (H-LIVE).** The three capability switches in
`apps/hq/components/events/events-capabilities.ts` point at
`operator.live.recordMatchResult`, `operator.live.messageEntrants` and
`operator.live.changeDivisionFee`, and the event workspace's actions call
them: a result and a fee change are saved only with the `previewHash` of the
review the person read; "Message entrants" creates the Send review and opens
the Inbox.

## HQ: from ready to live, and the event-day desk (H-LIVE)

Code: `apps/hq/components/events/stage-model.ts` (the stages, pure),
`event-stages.tsx`, `desk-model.ts` (the desk's words, pure),
`event-desk.tsx`, actions `apps/hq/app/(next)/(hq)/events/live-actions.ts`,
route `/events/<id>/desk`.

**Stages.** Every event's header shows where it is and the one next action.
A tournament or league has seven; a simple event has no seeding or
scheduling stage.

| Stage               | Reached when                                  | The action that gets there                                                    | Undo                                                                                                                                                                                |
| ------------------- | --------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft               | The event exists                              | The setup flow                                                                | Anything can change                                                                                                                                                                 |
| Published           | It is not a draft                             | Publish (`publishSession`): restates what becomes public                      | Cannot be undone; cancelling the event (with refunds) takes it down                                                                                                                 |
| Registration closed | Its closing time has passed                   | Close registration (`closeEventRegistration`)                                 | Reopen with a new closing time (`updateEventSession`) until any division's seeds are final                                                                                          |
| Seeded and drawn    | Every division's seeds and draw are final     | Per division, on its page (`finalizeDivisionSeeding`, `finalizeDivisionDraw`) | Redo until the event is live                                                                                                                                                        |
| Scheduled           | Every match has a court and a time            | Schedule and courts (`updateDivisionMatchSchedule`)                           | Move anything until the event is live; nobody has been told, unless the schedule was published (LIVE-FINISH): then each entered player was told once and publishing can't be undone |
| Live                | Every division is live                        | Go live (`publishTournamentLive`): says who is told                           | Cannot be undone; courts and times change on the desk and the teams affected are told each time                                                                                     |
| Finished            | A person finishes it (or its time has passed) | Finish event (`operator.live.finishEvent`), then Confirm results              | Results stay open until confirmed; the owner can reopen confirmed results (see H-LIVE-2 below)                                                                                      |

A stage is reached only after the one before it, so one division behind
holds the whole event back and is the one the action names.

**Publish schedule (LIVE-FINISH)** is a step of its own beside Go live, once
the event is Scheduled and not live (`event-publish.tsx`): a review with each
division's counts, how many people are told, what they see and what blocks it
in the server's words (`operator.live.publishSchedulePreview`), then one
confirmation (`publishSchedule`). The header then says "Schedule published
<time>", the stage can no longer be undone (each entered player was told
once; courts and times can still be moved), and Go live stays the next
action. An event that goes live without it publishes its schedule by going
live, as before. The same steps beside the next action (Publish schedule,
Finish event, Confirm results, Reopen results, Unpublish) are in the open
event's More menu and in a row's menu on the Events list, for the roles the
stage header offers them to (`event-more.tsx`; the row asks what the event
allows when its menu opens).

**The desk** is the approved board's three columns: waiting for a court
(the queue, with why each match waits), the courts (live, up next, open,
delayed), and the selected court (score steppers, move, delay, forfeit, end
match). It asks `public.live.snapshot` whether the version changed every
five seconds and reads `eventDesk` again only when it has. Offline it keeps
the last answer with its time. Ending a match shows `recordMatchResultPreview`
(what advances) before `recordMatchResult`. Court proposals are a card with
Approve / Not now; automatic assignment is a switch, off by default. Find a
player (`eventPlayers`) offers Call to court and check-in (the event's
attendance record). On a phone it is the courts list, then the court.
A scorer sees only their court; a role without `sessions:write` reads the
desk and has no controls; the header leaves the event's money out on this
tab. The steppers are "Enter final score"; point by point is in H-LIVE-2
below. People who can assign courts also have the "Spectators see court
numbers" switch (`operator.live.setSpectatorCourts`; it is in the setup's
Registration step too): each change asks once and says "Signed-out visitors
will / won't see court numbers. Players and staff always do." Team arrivals
drafts its check-in message for the missing teams only (their ids go as
`teamIds`), and the confirmation says how many teams.

**Keep score here (LIVE-FINISH).** When nobody keeps score of the selected
court's match, the desk claims it for this browser as club staff
(`player.live.scoring.claim`, surface `hq`), with no takeover: one large
button per team, a timeout per team, Undo, End set, and End match through
`endMatchPreview` (the final score and who advances) before `endMatch`. A
point that would end the match shows the same preview before it is recorded.
The sheet says "still here" every 30 seconds and gives the match back when
the court's panel closes. While someone else keeps score, Take over stays the
way in.

**States the demo day adds.** The Duna Live demo day has no delayed court,
no forfeit and no camera that lost signal, so the demo club's desk marks one
of each on the answer it shows (`live-demo-map.ts`, demo club only).

In demo mode the demo club's live event opens the Duna Live demo day
("Golden Hour Open") and its finished event the confirmed one ("Golden Hour
Classic"); `apps/hq/components/events/live-demo-map.ts` holds the mapping. A
sixteen-court fixture is in the component gallery at `/tideline/event-desk`
(development only).

## HQ: scorekeepers, corrections, entry, finishing and prize money (H-LIVE-2)

Code, all under `apps/hq/components/events/`: `live-words.ts` (pure: every
sentence, and the refusal mapping), `studio-live.ts` (pure: the setup's
draft), `desk-scoring.tsx`, `desk-members.tsx`, `event-correction.tsx`,
`event-finish.tsx`, `event-prizes.tsx`, `event-results.tsx`; actions
`apps/hq/app/(next)/(hq)/events/live-event-actions.ts`. Each screen below is
one of the "For the surfaces: HQ" items.

| Where                                               | What it shows                                                                                                                                                                                                                                                                                                                                               | Procedures                                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup, step 2 Divisions, "More"                     | Who can enter this division: same as the event, or its own rule (everyone / members only, chosen plans, every player / captain only). Prize money (advanced, not offered for a division with an age cap): none / fixed per place / a percentage of entry fees with a live sum to 100%. The saved table, pool and "projected at N entries" are the server's. | `entryAccess`, `setEntryAccess`, `prizes`, `setDivisionPrizes`                                                                                              |
| Setup, step 5 Registration                          | The event's entry rule, and "Who may keep score" with one sentence each                                                                                                                                                                                                                                                                                     | `setEntryAccess`, `scoreAccess`, `setScoreAccess`                                                                                                           |
| Setup, step 6 Review                                | Both, with a fix row when a prize division got an age cap or a table does not add up (publishing waits)                                                                                                                                                                                                                                                     |                                                                                                                                                             |
| Desk, each court and the court's panel              | Who keeps score, the capacity, the surface, last heard; the staff lock; the activity line; the point-by-point log; the officiating team. Take over scoring, Remove scorekeeper, Lock to staff, Override score: each confirmed in words that quote what the other person's score sheet will say. After a takeover HQ enters points itself.                   | `takeOverScoring`, `removeScorekeeper`, `lockScoringToStaff`, `overrideScore`, `assignOfficiatingTeam`, `public.live.matchScoring`, `player.live.scoring.*` |
| Desk, "Let a non-member enter"                      | A person search, a reason, and the people already let in (Take back)                                                                                                                                                                                                                                                                                        | `allowNonMemberEntry`, `entryAccess`                                                                                                                        |
| Desk "Decided matches", Schedule, a division's page | Correct result: the corrected score, then the server's preview (standings, later matches, a Replay / Let it stand choice per match already played), who is told and what, a reason. Refused because the division moved: the preview is read again.                                                                                                          | `correctMatchResultPreview`, `correctMatchResult`                                                                                                           |
| Desk and Brackets and results                       | The corrections log (with reasons, staff only). A corrected match carries a small mark wherever HQ lists it.                                                                                                                                                                                                                                                | `corrections`                                                                                                                                               |
| The stage header                                    | Finish event (what blocks it, what is left unplayed); Confirm results (placings per division, what an entrant is told, what blocks it); Reopen results (owner, reason, "also go back to live"); Unpublish (published, nobody entered)                                                                                                                       | `finishEventPreview`, `finishEvent`, `confirmResultsPreview`, `confirmResults`, `reopenResults`, `unpublishEvent`, `public.live.finalResults`               |
| Overview                                            | Where the results stand, the final placings, the published prize tables and the event's total pool; for `payments:read` the fee totals behind a percentage pool and the prize awards (mark paid with "how", mark owed again, edit the split). It says the club pays winners itself.                                                                         | `prizes`, `markPrizeAward`, `editPrizeSplit`                                                                                                                |

**How the setup saves.** Entry rules, who may keep score and prize money are
kept in the draft and sent after each save of the draft, only for what
changed (`liveChanges`). A setting the server refuses does not fail the
draft: the step says which one was not stored, in the server's words, with
the reference. An event not saved yet has no prize table to show; plans can
be chosen once it is saved.

**Money.** HQ formats amounts the server returned and nothing else: the pool,
each place of a percentage table, the total and the awards are never added
up, split or projected in the browser. The fee totals and the awards are
absent from the answer for a role without `payments:read`, so a coach, the
front desk and a scorer see the prize table alone
(`live-words.test.ts` asks the server as each role).

**Refusals** (`refusalWords`): a role refusal says who can do it; Duna
Live's own sentences are shown as written; a validator's answer or a fault
becomes a plain sentence for the code. Each carries the request's reference.

**Two reads added for HQ:** `operator.live.scoreAccess({ sessionId })`
(`sessions:read`) answers the event's "Who may keep score", and a staff match
card carries `officiatingTeam`.

**Not built in HQ.** Voiding an award by hand (the server voids an award
only when results are confirmed again). A result override of the whole match
from the Override dialog (the desk's End match records a whole result;
Override sets the set in play). In demo mode the Schedule and Brackets tabs
are HQ fixtures that Duna Live does not know, so "Correct result" there keeps
the simple form; the desk uses the server's preview.

## Demo mode

Without a database every procedure answers from one demo event (a four-team
bracket part-way through, two courts) through the same model. A change
returns what it would have done and saves nothing; the demo club never sends.

LIVE-API-2 adds every new state to the demo
(`services/live/demo-event.ts`, tested in `routers/live-event.test.ts`):

- On `golden-hour-open`: a scorekeeper on two courts (Court 4 by club staff
  from Pro, Court 7 by a player in the match); a fourth division, **Men's
  Open**, played out before the day's courts (it holds no court now), which
  is members only and has prize money (60% of its entry fees); its first
  semi-final carries a corrected mark, and correcting it again asks the
  director to **replay the final or let it stand**.
- A third demo event, `golden-hour-classic`: finished and confirmed, with
  stored final placings and prize awards (the winners marked paid, "Cash at
  the event"). It is reached by its address and is not in the demo listings.

## On the web (SITE-LIVE)

The public pages and the signed-in player's day, in `apps/web`
(`components/live/**`, styles `components/live/live.css`, browser tests
`tests/e2e/site-live.spec.ts`).

| Address                               | What it shows                                                                                   |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `/events/[slug]`                      | The event: photograph and title, the section index, and on event day the match in play on glass |
| `/events/[slug]/schedule`             | A division's matches in playing order, with court and result                                    |
| `/events/[slug]/pools`                | Pool tables with who advances                                                                   |
| `/events/[slug]/bracket`              | The bracket; a followed team's path first on a phone                                            |
| `/events/[slug]/courts`               | Every court, now and next; the court map when the venue has a published layout                  |
| `/events/[slug]/players`              | Find a player or a team (`?q=` is answered by the server too)                                   |
| `/events/[slug]/players/[id]`         | A player's or a team's day: right now, today, what happens next, results                        |
| `/app/events/[slug]`                  | My day: the court as the answer, the courts with mine lit, the day in order, paths, my pool     |
| `/events/[slug]/my-day`, `/live/[id]` | Old and printed addresses: redirect to the pages above (a match outside an event keeps `/live`) |

- **Complete without script.** Every page is rendered whole on the server
  from one snapshot. These routes have no `loading.tsx`: a streamed page
  needs script to show its content.
- **Polling.** One request per poll with the version held
  (`/api/live/[slug]/snapshot`, `/api/live/[slug]/day`), every 5 s on event
  day and every 30 s otherwise; none while the tab is hidden, one at once
  when it is shown again; the wait doubles after each failure up to a
  minute. A change is applied in place (digits roll, rows warm). The page
  says "Offline. Showing 10:32 AM" or "Could not load" with a reference and
  keeps what it has (`components/live/poller.ts`).
- **Following.** Signed out, a team is pinned in the browser's storage for
  that event and no request is made; signed in, the follow is stored and the
  button says it brings court, time and result notices.
- **Privacy.** Names, photos and courts are shown exactly as the server
  returns them; nothing is rebuilt in the browser. No player or team page is
  indexable (`noindex`) or in the sitemap: the page cannot tell an adult
  from a junior, so none is.
- **Venue.** The snapshot's `event.venueId` (sent only when spectators see
  courts) reads the venue's public layout for the court order.
  `public.live.matchEvent({ matchId })` says which public event a match
  belongs to, for the old match address.
- **Demo.** A second demo event, `golden-hour-open`, is a whole day in play
  today: sixteen courts, a pool division, a bracket division, a junior
  division and a player hidden from search
  (`packages/api/src/services/live/demo-day.ts`). It is reached by its
  address and is not in the demo listings.
- **Still on the old design:** `/matches/[matchId]`, the scorer at
  `/app/score/live` (matches outside an event only), `/live/[matchId]` for a
  match outside an event, and the predictions of a club event
  (`/events/[slug]/predictions`).

### After LIVE-API-2 (SITE-LIVE-2)

Browser tests: `tests/e2e/site-live-2.spec.ts`. Pure rules and their tests:
`components/live/live-model.ts`, `event-extras-model.ts`,
`score-sheet-model.ts`.

| Address                              | What it shows                                                                                   |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `/events/[slug]/matches/[matchId]`   | One match point by point: sets, the points of the set in play, who serves, the run of play      |
| `/events/[slug]/results`             | Final placings per division once results are confirmed, with the published prize beside a place |
| `/app/events/[slug]/score/[matchId]` | The score sheet: keep score of an event match from a browser                                    |

- **Point by point.** The live panel, court cards, bracket and schedule
  rows show the set in play from the match card's `points` (digits roll, the
  serving side is said in words). The run of play is drawn from
  `public.live.matchScoring`; on the event page it is read with the page and
  asked for again only when the snapshot says the match's point log moved,
  so there is no second timer. The match page polls
  `/api/live/match/[matchId]` by its own version (5 s in play). No match
  page is indexable, for the reason no player page is.
- **Who keeps score** is one line from `scorekeeper`: "Scored by the
  officiating team", "Scored by staff", "Scored by Mara L." (a named staff
  member or official reads "Scored by Dana Okafor (staff)"). A person with
  no `displayName` is shown by capacity alone. A `result-pending` match says
  "Result waiting for confirmation".
- **Keep score from the web.** The public match page and "my day" offer
  "Keep score" only when `player.live.scoring.state` says this person may
  claim, and say why not in the server's words otherwise. The sheet uses
  `claim`, `heartbeat`, `recordPoint`, `endSet`, `endMatchPreview`,
  `endMatch` and `release` with `surface: "web"`; `/app/score/live?match=`
  redirects an event's match to it, so the web no longer sends an event
  match through `player.appendMatchEvents`. Every entry is written to the
  browser's storage before it is sent, sent oldest first and kept until the
  server holds it; the page always says how many are waiting, says
  "Offline" in words, and asks before the tab closes with entries unsent.
  The point that would end the match asks first and shows who advances.
  When the server ends the turn (taken over, removed, replaced after three
  silent minutes, locked to staff) the sheet says why and unsent entries
  can only be put aside. A reload resumes when the server still names this
  person and this browser held the turn; on another browser it asks before
  moving the turn.
- **Corrections.** A corrected match carries "Corrected 4:50 PM" on the
  schedule, the bracket, a day and its own page; one kept after a correction
  reads "Result corrected after play". A team's day says in one sentence
  what the correction changed for them, built from the team's own matches.
  The reason is never requested or shown. A replay is simply the new match
  the server returns.
- **Members only.** `public.live.entryAccess`: the chip, the memberships by
  name, who on the team needs one and a link to the club's page, on the
  event and on each division. A signed-in person sees the server's own
  refusal (`player.live.entryAccess`) and no Register link; a signed-out
  one is asked to sign in. No price comes from these answers.
- **Finished and confirmed.** `event.phase` changes the hero chip
  ("Finished", "Results confirmed"), removes the live panel and the floating
  action, and puts "Results" / "Final results" second in the section index.
  A player's day ends with their placing.
- **Prize money.** `public.live.prizes`: the total prize pool at a glance,
  the pool on each prize division and a table per division, with "Projected
  at N entries" while `basis` is `projected`. Beside a final placing the page
  shows the amount of the table row the place falls in; when teams sharing a
  place span rows that pay differently, the split is not a published number
  and none is shown. The sharing description leads with the pool. The
  event's JSON-LD is unchanged: schema.org has no prize property for an
  event.

## The apps (M-LIVE)

**Player** (`apps/player/src/features/event-day/`)

- **Event day** (`duna://events/<slug>/my-day`, the card at the top of Play
  and on a live event in Find): the court, the time and the opponent on a
  Night court surface, "you're up in 2 matches" (counted from the matches
  still to play on that court; said as nothing when it is not known), the
  event's courts with the player's lit and the ones in play dotted, the day in
  order, what happens next, the pool, "my path" and the bracket one round at a
  time. A King / Queen of the Beach player also sees their rotation, points,
  rank and next heat with its court. A guardian opens it for their junior;
  someone not entered sees the event without "my" answer.
- A court move turns the number over once, moves the lit court, floats one
  notice and gives one haptic. The day is saved on the phone each time it
  loads and shows without signal as "Offline. Showing 10:32 AM". The event is
  polled by its version (5 s, paused in the background, backing off on
  errors); "my day" is read again when the version moves.
- **Find a player** and a player's or team's page (today, what happens next,
  results, follow the team), and "Hide me from event search".
- "Keep score" and "Add a result" open the existing scoring flows.

**Pro** (`apps/pro/src/features/live/`)

- **Courts** (it replaced the tournament desk): how the day stands (live,
  delayed, minutes behind: the lateness of the most overdue match that has
  not started), courts filtered to Needs me, Live, Up next and Open; assign
  the ready match, call teams (the row then says how many opened it), move,
  delay, forfeit; the "Next free court" card with Approve and Not now; King /
  Queen of the Beach heats; a walk-in team; Find a player with Call to court
  and check-in state ("Check in" opens the pass scanner).
- **Assign the next free court automatically** is a setting on Courts for
  people who may assign courts. It is off by default; turning it on or off
  asks once and says what it does (`setAutoAssignCourts`).
- **Score sheet**: two large targets and Undo, on the existing courtside
  procedures and the same on-device queue. The point that would end the match
  asks first and shows what advances (`recordMatchResultPreview`, for people
  who may record results). A director can end a match by hand.
- **Without signal** entries wait on the phone ("Waiting to send") and are
  sent oldest first.
- **Two devices, one match.** Only one device scores a match. If another
  device is the match's scoring device, **the other device's score stands**
  and this phone's unsent entries can only be put aside. If it is the same
  device but the server's log moved on without this phone's entries, a person
  chooses: "Keep the sent score", or **"Keep this phone's score"**, which
  takes back what was sent since (one undo each) and then sends this phone's
  entries, and is offered only while the server's log still begins with what
  this phone had. A director can always record the result that stands.
- A scorer sees only their court and only the score sheet. No money is read
  or shown; the walk-in sheet takes the cash amount a person typed.

### The apps on LIVE-API-2 (M-LIVE-2)

**One score sheet.** The Player and Pro show the same sheet (`ScoreSheet`
and `useScorekeeper`, `@duna/ui/native`), on `player.live.scoring.*` with
`surface: "player"` or `"pro"`. The queue of unsent points, the words for a
refusal and for a turn that ended, and an in-memory server for preview
builds and tests are `@duna/tideline-core/scorekeeper`. A point is shown at
once, stored on the phone (`duna.scorekeeper.v1:<match>`) and sent in order;
a batch keeps its key until answered; a turn the club ended leaves unsent
points that can only be put aside (kept under
`duna.scorekeeper.aside.v1:<match>`, never sent). Pro's old path
(`operator.startMatchScoring` / `appendMatchEvents` and its queue) is
deleted for event matches; the courtside scorer for matches outside an
event is unchanged.

**Player** (`apps/player/src/features/event-day/`)

- "Keep score" on a match when `scoring.state` allows it (route
  `eventScore`, `duna://events/<slug>/matches/<id>/score`), otherwise the
  refusal in words. A member's or a player's final score says "Waiting for
  the other team or the desk to confirm"; the team it waits on confirms it
  on the match (`player.confirmMatch`).
- Every match shows the set in play turning over, the last points
  (`public.live.matchScoring`), who keeps score as returned, the activity
  line and "Corrected <time>" (also on the day's rows). A `result-corrected`
  notice opens the match with the notice's words; `final-placing` opens the
  final results.
- Entry shows "Members only" with the memberships and the club's page. The
  server answers "may this person enter" for the person and their own
  juniors only, so a teammate is covered by the rule in words and by their
  own refusal when they claim their place.
- Event day ends with the person's placing; "Final results" (route
  `eventResults`, `duna://events/<slug>/results`) shows placings per
  division, the prize table, the total prize pool and, after confirmation,
  the prize beside a placing.

**Pro** (`apps/pro/src/features/live/`, `live/event/`)

- Courts: who keeps score on each court and in what capacity, the last
  points, and Take over scoring, Remove scorekeeper, Lock to staff and
  Override score for people who record results (`can.recordResults`).
- "Event" on Courts: Correct a result (preview, Replay / Let it stand, who
  is told, apply; the preview runs again when the event moved), the
  corrections list, Finish event, Confirm results, Reopen results (owner),
  Prize awards (who is owed what, mark paid with how; the club pays winners
  itself) and Add a non-member. Which rows show is `eventActions`
  (`event-roles.ts`), from the desk's `can`, whether the server returned
  `awards`, and the signed-in role; a coach and a scorer get none.

## Built: scorekeepers and point-by-point scoring (LIVE-API-2, item 1)

Code: `packages/api/src/services/live/scorekeeper.ts` (who keeps score),
`scoring.ts` (the entries), router `routers/live-event.ts`, contract
`contracts/live-event.ts`, tables `live_scorekeepers` and `live_match_state`,
column `live_event_state.score_access` (migration 0129).

**One scorekeeper.** A match of an event's current draw has at most one
scorekeeper at a time: a signed-in person, never an anonymous one. The row
records who, when (`claimedAt`, `lastSeenAt`), the surface (`player`, `pro`,
`hq`, `web`) and the capacity:

| Capacity           | Who                                                                    |
| ------------------ | ---------------------------------------------------------------------- |
| `staff`            | Club staff with `matches:score` (in HQ or Pro, or signed in to Player) |
| `officiating_team` | A player of the team assigned to officiate the match                   |
| `entrant`          | A player in the match                                                  |
| `member`           | Any other signed-in Duna person                                        |

The officiating assignment did not exist: `operator.live.assignOfficiatingTeam`
adds it (a team of the same event that is not playing the match).

**Who may keep score** is the event's setting (`setScoreAccess`):

| `scoreAccess`            | Staff | Officiating team | Entrant | Member |
| ------------------------ | ----- | ---------------- | ------- | ------ |
| `staff_only`             | yes   | no               | no      | no     |
| `entrants_and_officials` | yes   | yes              | yes     | no     |
| `anyone_signed_in`       | yes   | yes              | yes     | yes    |

The default is `anyone_signed_in` (the owner's words). In a junior division
(an age cap or a junior flag in its settings, or a junior entered in it) a
`member` scorekeeper must be an adult account; a junior playing or officiating
may keep score. A match the club locked (`lockScoringToStaff`) takes staff
only, whatever the event says.

**One point log, one device.** Every entry goes to the existing point log
(`rally_events`) through the match service's `appendMatchEvents`, and the
scorekeeper's device is the match's scoring device
(`matches.authoritative_device_id`). There is no second scoring path:

- `operator.startMatchScoring`, `operator.appendMatchEvents` and
  `player.appendMatchEvents` now pass through the same gate for an event's
  match: starting is a claim, and the first sender to a match nobody is
  scoring becomes its scorekeeper if the event's rule allows it. Their
  refusals keep their old error type (`DEVICE_MISMATCH` for "someone else is
  scoring").
- **Callers that must move** to `player.live.scoring.*`: the Pro score sheet
  (`apps/pro/src/features/live`, today on `operator.startMatchScoring` /
  `appendMatchEvents`), the Player "Keep score" flow and the web scorer at
  `/app/score/live` (today on `player.appendMatchEvents`). Until they move
  they work, but cannot say which surface they are (recorded as `pro` and
  `player`), cannot show who holds a match, and cannot end a set on a time
  cap.

**Staleness.** A scorekeeper who has sent nothing (no entry, no heartbeat)
for **3 minutes** (`LIVE_POLICY.scorekeeperStaleMinutes`) can be replaced by
any eligible person. The apps send `heartbeat` every 30 seconds while the
score sheet is open.

**Whose final score stands.** A final score from `staff` or
`officiating_team` stands at once and the bracket moves. One from an
`entrant` or a `member` leaves the match "result pending": the other team
confirms it, or the desk decides (`LIVE_POLICY.officialCapacities`).

### Procedures: `player.live.scoring` (any signed-in person)

| Procedure         | Input                                                                | Answer                                                                                             |
| ----------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `state`           | `matchId`, `deviceId?`, `version?`                                   | The score sheet: card, format, point log, score, next numbers, `you`, `claim`. Pollable by version |
| `claim`           | `matchId`, `deviceId`, `surface`, `initialServer?`, `idempotencyKey` | Capacity, whether it started the match, whether it replaced someone                                |
| `release`         | `matchId`, `idempotencyKey`                                          | `released`; the match stays in play                                                                |
| `heartbeat`       | `matchId`, `deviceId`                                                | `scorekeeper`, and `ended { reason, at }` once the turn is over                                    |
| `recordPoint`     | `matchId`, `deviceId`, `surface`, `entries[]`, `idempotencyKey`      | The score after it. Entries are points, timeouts and undos from the device's queue, oldest first   |
| `undo`            | `matchId`, `deviceId`, `surface`, `eventId`, `occurredAt`, key       | Takes back the last point, timeout or retirement                                                   |
| `endSet`          | same                                                                 | Closes the set in play at its score for the team ahead (a time cap)                                |
| `endMatchPreview` | `matchId`, `how` (`point` + winner, `set`, or `retirement` + side)   | Whether that ends the match, the final score, `standsAtOnce`, and what advances                    |
| `endMatch`        | `matchId`, `deviceId`, `surface`, `eventId`, `how`, `confirmed`, key | A retirement, or closing the last set at its score. The winning point ends a match by itself       |

`endMatchPreview` uses the existing result preview; ending a match uses the
existing advancement (the hook after the last entry).

The point log's entries are the shared score events (`rally-won`, `timeout`,
`undo`, `set-score-recorded`, `match-forfeited`, …). Two things are new in
the engine (`packages/league-engine/src/scoring.ts`): a `set-score-recorded`
entry with `final: true` closes the set at that score for the team ahead
(`endSet`), and one without it may set a level running score (the club's
set-score override). A client that folds the log itself needs the engine of
this package to show a time-capped set as closed; `state.score` and every
write's `score` are the server's fold and are always right.

### Procedures: `operator.live` (the club)

Scope: `matches:score` **and** `sessions:write`, the pair that records
results (Owner, Director, Manager). A coach, the front desk, a scorekeeper
and an accountant are refused. `setScoreAccess` and `assignOfficiatingTeam`
need `sessions:write` (the front desk too).

| Procedure               | Input                                                         | What it does                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `takeOverScoring`       | `matchId`, `deviceId`, `surface`, `reason?`, `confirmed`, key | Staff become the scorekeeper, whoever was                                                                                                             |
| `removeScorekeeper`     | `matchId`, `reason`, `confirmed`, key                         | Ends the scorekeeper's turn; nobody scores until someone claims                                                                                       |
| `lockScoringToStaff`    | `matchId`, `locked`, `reason`, `confirmed`, key               | Staff only for this match; a scorekeeper who is not staff is removed                                                                                  |
| `overrideScore`         | `matchId`, `target`, `reason`, `confirmed`, key               | `current-set { a, b }`: an entry in the point log in the staff member's name. `result { result, previewHash }`: the director's result, ends the match |
| `setScoreAccess`        | `sessionId`, `access`, `confirmed`, key                       | Applies to claims from now on; a scorekeeper already keeping score stays until removed                                                                |
| `assignOfficiatingTeam` | `matchId`, `teamId?`, key                                     | Sets or clears the officiating team                                                                                                                   |

Every one is audited (`match.scoring_taken_over`, `match.scorekeeper_removed`,
`match.scoring_locked_to_staff`, `match.score_overridden`,
`event.score_access_changed`, `match.officiating_team_assigned`) and
idempotent: the same key returns the same answer, and repeating the change
with a new key writes nothing more.

After a takeover, a removal or a lock the earlier scorekeeper's **unsent
entries can only be put aside**: their device is refused with the words to
show. After a `current-set` override the scorekeeper keeps their turn and
their device reloads the log (its next entry carries the new `nextSequence`).

### Refusals

`state.claim.refusal` says it before a person tries; a refused write carries
the same words.

| Refusal                       | Error                 | Words                                                                                                 |
| ----------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------- |
| `taken`                       | `CONFLICT`            | "Mara Lewis is keeping score of this match." (hidden: "Someone else … (a player in the match).")      |
| `locked_to_staff`             | `FORBIDDEN`           | "The club has locked this match: only club staff keep its score."                                     |
| `staff_only`                  | `FORBIDDEN`           | "At this event only club staff keep score."                                                           |
| `entrants_and_officials_only` | `FORBIDDEN`           | "At this event the score is kept by the players in the match, the officiating team or club staff."    |
| `adult_required`              | `FORBIDDEN`           | "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult." |
| `match_not_playable`          | `CONFLICT`            | "This match cannot be scored now: it needs both teams and must not be decided yet."                   |
| `event_finished`              | `PRECONDITION_FAILED` | "This event is finished, so scoring is closed."                                                       |
| (a turn that ended)           | `CONFLICT`            | "The club took over scoring of this match. Entries not sent from this device can only be put aside."  |
| (another of your devices)     | `CONFLICT`            | "This match is being scored from your other device. That device's score stands; …"                    |
| (not signed in)               | `UNAUTHORIZED`        |                                                                                                       |

### A scorekeeper's turn

| From    | Event                                           | To       | `ended.reason`    |
| ------- | ----------------------------------------------- | -------- | ----------------- |
| nobody  | `claim` by an eligible person                   | keeping  |                   |
| keeping | `claim` again, same device                      | keeping  | (heartbeat only)  |
| keeping | `claim` by the same person on another device    | keeping  | (device moves)    |
| keeping | `release`                                       | nobody   | `released`        |
| keeping | silent 3 minutes, then another person's `claim` | replaced | `replaced_stale`  |
| keeping | `takeOverScoring`                               | replaced | `taken_over`      |
| keeping | `removeScorekeeper`                             | nobody   | `removed`         |
| keeping | `lockScoringToStaff` (scorekeeper not staff)    | nobody   | `locked_to_staff` |
| keeping | the final entry, or a result override           | nobody   | `match_ended`     |
| keeping | `finishEvent`                                   | nobody   | `event_finished`  |

### Readers

- Every match card (`liveMatchSchema`: the public snapshot, the desk, a
  player's day, search) now carries, all optional:
  - `points { setIndex, serving, setsWon, entries }` while the match is in
    play (`score.sets` already holds the points of every set, the last one
    being the set in play);
  - `scorekeeper { displayName?, capacity }`: a junior is "First L."; a
    person hidden from event search has **no** `displayName` (show the
    capacity alone). Staff answers add `surface`, `claimedAt`, `lastSeenAt`;
  - `activity { kind, capacity?, at }`: the match's public activity line
    (`scorekeeper-started`, `scorekeeper-changed`, `scoring-taken-over`,
    `scorekeeper-removed`, `score-overridden`, `result-corrected`), never a
    name;
  - `scoringLockedToStaff` (staff answers only).
- `public.live.matchScoring({ matchId, version? })`: one match point by
  point: the card, the score and the last 40 points won. Never who sent a
  point.
- **Polling.** The contract is unchanged: 5 s on event day with the version
  held. The event's version moves with every point (as before) and with
  every scorekeeper change. `matchScoring` and `scoring.state` have their own
  version: an unchanged poll is one query (`{ changed: false }`). No
  realtime channel.

### Notices

A scorekeeper starting, changing or being taken over is **not** sent to the
two teams: too noisy. The displaced scorekeeper alone gets one notice
(`scorekeeper-displaced`, operational: not held by quiet hours), and their
device learns it on its next heartbeat or entry (`ended`). Everyone else
reads the change in the match's activity line.

## Built: correcting a past match (LIVE-API-2, item 2)

Code: `packages/api/src/services/live/corrections.ts`; the engine's "let it
stand" in `packages/league-engine/src/competition.ts`; tables
`live_result_corrections`, `live_match_state` (the marks) and the `void`
result kind (migration 0129).

Staff may correct the result of any decided match, a forfeit too, **until the
event's results are confirmed**; after that the results are reopened first
(`reopenResults`). A reason is required: plain text, at most 280 characters
(control characters and line breaks become spaces).

`operator.live.correctMatchResultPreview({ matchId, result, choices })` says
exactly what changes:

- `standings`: every team whose pool place or standing (advances / out /
  open) changes, before and after;
- `downstream`: every later match that changes teams, with `played`
  (`not-started`, `in-play`, `played`);
- `needsChoice`: later matches in play or played with a team that no longer
  belongs there, and no choice yet;
- `ratingWillBeRecomputed`, `resultsConfirmed`, `canApply`, `previewHash`.

The rules, in this order:

| Case                                                                             | What happens                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| (a) Nothing after it is affected                                                 | The correction is applied.                                                                                                                                                                                                     |
| (b) Later matches have not started                                               | They are re-seated. Courts and times are kept.                                                                                                                                                                                 |
| (c) A later match is in play or decided with a team that no longer belongs there | Never set aside silently. It is listed in `needsChoice` and the director chooses **per match**: `replay` or `stand`. Preview again with the choices until `needsChoice` is empty (a replay can put a still later match there). |

- **`replay`** ("replay with the right teams"): the played match is kept but
  set aside (status `cancelled`, a `void` result, `format.voided` names its
  replay), and a **new match** takes its place in the draw: the right teams,
  not started, no court and no time, so it is in the queue. A match in play
  is stopped and its scorekeeper's turn ends. Whatever the set-aside result
  had decided after it is undone.
- **`stand`** ("let it stand"): the match keeps its teams and its result and
  the bracket goes on from it. The correction is then a **score correction
  only**: the team that went on keeps going on, the other team keeps the road
  it was on (in double elimination nobody is seated twice and nobody loses
  their seat), and the corrected match shows its corrected score. The
  standing match is flagged `corrected.afterPlay` ("result corrected after
  play").

`operator.live.correctMatchResult({ matchId, result, choices, previewHash,
reason, confirmed, idempotencyKey })` applies exactly what was reviewed.
**The version check:** `previewHash` covers the division as it stood (every
match's status, teams, result number and winner), the choices and what would
be written. If anything in the division moved since the preview, nothing is
written ("The division changed since you reviewed this correction. Review it
again."). Scope: `matches:score` and `sessions:write`.

| Refusal                                                                                           | Error                 |
| ------------------------------------------------------------------------------------------------- | --------------------- |
| The match has no result yet ("Record its result instead of correcting it.")                       | `BAD_REQUEST`         |
| A later match still needs a choice ("… Choose for each such match: replay it … or let it stand.") | `CONFLICT`            |
| A choice for a match the correction does not change                                               | `BAD_REQUEST`         |
| The division moved since the preview                                                              | `CONFLICT`            |
| Results are confirmed ("Reopen the results before correcting a match.")                           | `PRECONDITION_FAILED` |
| A match of an earlier draw                                                                        | `CONFLICT`            |
| A reason shorter than 3 or longer than 280 characters                                             | `BAD_REQUEST`         |

**Sand Rating.** Where the corrected match had moved Sand Rating (both teams
confirmed it), the old rated result is reversed and the new one applied: the
match's rating evidence is rewritten to the corrected sets and the projection
is replayed from the evidence (`reapplyCorrectedMatchRating`, the same replay
a disputed match uses). A match corrected to a forfeit, or set aside for a
replay, no longer counts. The projection is a function of the evidence, so
correcting twice ends exactly where correcting once to the final value does,
and repeating a correction changes no rating. A result entered at the desk
never moved a rating, so there is nothing to reverse.

**Predictions** (free-play credits). A settled market on the corrected match
is settled again to the new winner: each position moves from what it was paid
to what it is owed. A market on a match set aside for a replay is voided and
returns what each position cost. A balance never goes below zero: credits
already used are not chased, and the shortfall is written on the ledger row.
Repeating a correction moves nothing.

**Notices: one per person per correction, never a burst** (trigger
`result-corrected`, operational: a correction can change where a team has to
be).

| Who                                                               | Says                                                                                                                                                                        |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The two teams of the corrected match                              | "Your result against X was corrected to 21-18, 21-19 by the club. Reason: …" and, if their own day changed, what changed                                                    |
| Every team whose next match, opponent, seat or pool place changed | "A corrected result changed your day": "Now in Semi-final 1 against X (Court 3, 11:20 AM).", "Pool A: now 2nd (was 1st).", "… will be played again.", "… keeps its result." |
| The verified guardian of a junior on any of those teams           | The same, starting with the junior's first name                                                                                                                             |
| Signed-in followers of those teams                                | The same                                                                                                                                                                    |

The words are built when the notice is sent, from the event as it stands
(after any auto-assigned court). The notice row holds no text.

**Readers.** A corrected match's card carries `corrected { at, afterPlay }`
and its activity line says `result-corrected`: public pages show a small
"corrected" mark with the time, **never the reason**. Staff read the reasons
in `operator.live.corrections({ sessionId })` (the correction log: match,
before, after, reason, choices, teams affected, whether Sand Rating was
recomputed, predictions settled again, who, when); a scorer is refused.

The older `recordMatchResult` still enters a first result (and still refuses
a correction once a later match has started). Screens that correct a result
should call `correctMatchResultPreview` / `correctMatchResult`.

## Built: members-only entry (LIVE-API-2, item 3)

Code: `packages/api/src/services/live/entry-access.ts`; tables
`live_entry_access` and `live_entry_exceptions` (migration 0129).

An event, and each division of it, has an entry rule:

- `access`: `everyone` (the default) or `members_only`;
- `tierIds`: optional, the membership plans that qualify. Empty means any of
  the club's memberships;
- `teamRule`: `every_player` (the default: every player on a team must
  qualify) or `captain_only`.

**A division's rule overrides the event's.** A division without a rule of
its own follows the event (`inherited`).

A person qualifies with a membership of **this club** that is `active` or
`trialing`, whose period has not ended and that is not paused, in one of the
chosen plans if the rule names any; or when staff let them in from the desk.

**Where it is enforced** (on the server; a screen that hides the button is
not the control):

| Moment             | Where                                                                                               | What happens                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry              | `evaluateRegistrationForSession` (every checkout and registration passes through it)                | A non-member is refused (`INELIGIBLE`)                                                                                                                  |
| Team completion    | The same check when a player claims a place on a team (`claimTeamEntry`, a teammate's own checkout) | Refused, unless the rule is `captain_only`                                                                                                              |
| Team confirmation  | `reconcileDivisionSelection`                                                                        | A team is given a place only when every player on its roster qualifies (`captain_only`: its captain). Until then it waits, with the reason on the entry |
| Waitlist promotion | `reconcileDivisionSelection`                                                                        | A waiting team is passed over while a player does not qualify; it keeps its place in the line                                                           |

**After entry.** A team that is confirmed stays confirmed: a membership that
lapses later does not remove it, and the rule is not re-checked for it.

**The refusal** names the memberships that qualify and where to join, never
a price: "This division is for members of Golden Hour Beach Club: every
player needs a membership. A Founders membership qualifies. Join on the
club's page." Its details carry `membersOnly { memberships, joinPath }`
(`joinPath` is the club's public page, `/clubs/<slug>`).

### Procedures

| Procedure                           | Scope            | Input                                                                                                                          | Answer                                                                                                                   |
| ----------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `public.live.entryAccess`           | none             | `slug`                                                                                                                         | The club (name, `joinPath`), the event's rule and every division's: "Members only" and which memberships qualify by name |
| `player.live.entryAccess`           | signed in        | `sessionId`, `divisionId?`, `personId?` (a junior the caller is a verified guardian of)                                        | `allowed`, and when not: the words, the memberships, `joinPath`                                                          |
| `operator.live.entryAccess`         | `sessions:read`  | `sessionId`                                                                                                                    | The rules with their plan ids, the club's memberships to choose from (names), the desk exceptions                        |
| `operator.live.setEntryAccess`      | `sessions:write` | `sessionId`, `divisionId?`, `rule`: `{ access, tierIds, teamRule }` or `{ inherit: true }` (a division only), `confirmed`, key | The rules as they now stand                                                                                              |
| `operator.live.allowNonMemberEntry` | `sessions:write` | `sessionId`, `personId`, `allowed`, `reason`, `confirmed`, key                                                                 | Lets a named non-member enter this event (or takes that back; a team already in stays in)                                |

Refusals: a plan that is not one of this club's current memberships
(`BAD_REQUEST`, "Choose from this club's current memberships."); `inherit`
on the event (`BAD_REQUEST`); another club's event (`NOT_FOUND`). Each change
is audited once (`event.entry_access_changed`, `event.non_member_allowed`,
`event.non_member_allowance_removed`); repeating it writes nothing.

No answer here carries money: a membership is named, never priced.

## Built: finishing an event and confirming results (LIVE-API-2, item 4)

Code: `packages/api/src/services/live/finish.ts`; table `live_final_results`
and the columns `finished_at`, `results_confirmed_at`, `results_version` on
`live_event_state` (migration 0129).

### The state machine

| From                   | Action                            | Who                                | To                      | What changes                                                                                                      |
| ---------------------- | --------------------------------- | ---------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Published, no entries  | `unpublishEvent`                  | `sessions:write`                   | Draft                   | The session is a draft again and no longer public                                                                 |
| Live (or weather hold) | `finishEvent`                     | `matches:score` + `sessions:write` | Finished                | The session is `completed`; scoring claims stop, court calls stop, any scorekeeper's turn ends (`event_finished`) |
| Finished               | `confirmResults`                  | `matches:score` + `sessions:write` | Confirmed               | Results lock; final placings are stored under a new version; prize awards are recorded; each entrant hears once   |
| Confirmed              | `reopenResults`                   | Owner                              | Finished (results open) | Results unlock for correction; the stored placings stay as history                                                |
| Confirmed or Finished  | `reopenResults` with `resumePlay` | Owner                              | Live                    | As above, and scoring and court calls work again (to play a replay)                                               |

Every reader that names the event carries `event.phase`: `upcoming`, `live`,
`finished` or `confirmed` (the snapshot, the desk, a player's day).

In **Finished**, results can still be recorded and corrected at the desk (a
late score sheet). In **Confirmed**, `recordMatchResult`, `forfeitMatch`,
`correctMatchResult` and `setDivisionPrizes` are refused until the results
are reopened.

### Procedures (`operator.live`)

| Procedure               | Input                                                          | Answer                                                                                                             |
| ----------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `finishEventPreview`    | `sessionId`                                                    | `phase`, `inPlay`, `undecided`, `needsDecision`, `flagged` (match cards), `canFinish`, `canConfirm`, `previewHash` |
| `finishEvent`           | `sessionId`, `previewHash`, `leaveUndecided`, `confirmed`, key | `phase`, `finishedAt`, `leftUndecided`, `scorekeepersEnded`                                                        |
| `confirmResultsPreview` | `sessionId`                                                    | The placings per division that would be fixed, `unplaced`, what blocks, `previewHash`                              |
| `confirmResults`        | `sessionId`, `previewHash`, `confirmed`, key                   | `version`, `confirmedAt`, `teamsPlaced`, `prizeAwards`, `prizeAwardsToReview`, `notices`                           |
| `reopenResults`         | `sessionId`, `reason`, `resumePlay`, `confirmed`, key          | `phase`, `version`                                                                                                 |
| `unpublishEvent`        | `sessionId`, `reason`, `confirmed`, key                        | `status: "draft"`                                                                                                  |

What `finishEventPreview` lists:

| List            | What it is                                                             | Effect                                                                               |
| --------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `inPlay`        | A match being played                                                   | **Blocks finishing**: end or stop it first                                           |
| `undecided`     | A match never played (ready, called, or waiting for a team)            | A decision: `finishEvent` needs `leaveUndecided: true`; its teams get no final place |
| `needsDecision` | A reported score nobody confirmed, a dispute, a match stopped part-way | **Blocks confirming**                                                                |
| `flagged`       | A player flagged the result as wrong and nobody has ruled              | **Blocks confirming**                                                                |

Refusals:

| Refusal                                                                                 | Error                 |
| --------------------------------------------------------------------------------------- | --------------------- |
| "Semi-final 1 is still in play. End or stop it before finishing the event."             | `PRECONDITION_FAILED` |
| "12 matches have not been played. Finish them, or confirm that they are left unplayed." | `PRECONDITION_FAILED` |
| "Only an event that is live can be marked finished."                                    | `PRECONDITION_FAILED` |
| "The event changed since you reviewed it. Review it again." (the version check)         | `CONFLICT`            |
| "Mark the event finished before confirming its results."                                | `PRECONDITION_FAILED` |
| "2 matches need a decision first: …"                                                    | `PRECONDITION_FAILED` |
| "The results changed since you reviewed them. Review them again."                       | `CONFLICT`            |
| "Only the club's owner can reopen confirmed results."                                   | `FORBIDDEN`           |
| "This event's results are not confirmed, so there is nothing to reopen."                | `PRECONDITION_FAILED` |
| "This event has entries, so it cannot be unpublished. Cancel it instead, …"             | `PRECONDITION_FAILED` |
| "This event's draw is live, so it cannot be unpublished."                               | `PRECONDITION_FAILED` |
| "Only an event that is published and has not started can be unpublished."               | `PRECONDITION_FAILED` |

Each write is audited (`event.finished`, `event.results_confirmed`,
`event.results_reopened`, `session.unpublished`) and safe to repeat:
finishing a finished event, confirming a confirmed one, reopening an open one
and unpublishing a draft answer as before and write nothing.

### Final placings

`confirmResults` fixes the placings per division, from the same engine that
runs the day (`finalPlacings`):

- A bracket: the champion, the runner-up, then each round's losers **sharing
  a place** (both losing semi-finalists are 3rd) unless a placement match
  separated them.
- Pool play into a bracket: a team that went out in pool play comes after
  every team that advanced; teams with the same pool rank in different pools
  share a place.
- A round robin: the table's order.
- A team whose place is not settled (a match of theirs was never played) has
  **no** final place and is not stored (`unplaced` in the preview).

`public.live.finalResults({ slug, version? })` is the stored, versioned read
the web, the apps and prize money use: `phase`, `resultsVersion`,
`confirmedAt` and, per division, `placings [{ place, tied, team }]`, named by
the event's rules (a junior team is "First L. / First L."). Before
confirmation and while results are reopened, `divisions` is empty and `phase`
says why. Send back the `version` held: unchanged costs one query. Each
confirmation writes a new `resultsVersion`; earlier versions are kept.

**Notice.** One `final-placing` notice per entrant with a place, per
division: "Results are confirmed. You finished 3rd (shared) in Open." A
junior is reached only with a verified guardian, who gets the same notice
starting with the junior's first name. Held by quiet hours and a muted club,
like a result notice.

## Built: prize money (LIVE-API-2, item 5)

Advanced, and for **adult divisions only**. Code:
`packages/api/src/services/live/prizes.ts`, the arithmetic in
`packages/league-engine/src/prizes.ts`; tables `live_prize_configs` and
`live_prize_awards` (migration 0129).

**Duna moves no prize money.** Awards are records of what a team is owed,
which a person marks paid by hand. The prize service imports no payment,
payout, transfer or ledger code (a test holds it to that). Sending prize
money through Duna Pay is a later, separately approved package: the seam is
`PRIZE_PAYOUT_SEAM` in `prizes.ts`, and `operator.live.prizes` answers
`payout { available: false }` until then.

### The rule a club sets, per division

| `mode`            | What the club enters                                                                                                      | The pool                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `none`            | Nothing                                                                                                                   | None                             |
| `fixed`           | An amount per place: `{ from, to, amountMinor }`, for example 1st, 2nd, 3rd-4th (each team in the row gets the amount)    | The sum of every place           |
| `percent_of_fees` | `poolShareBps` (the share of the division's collected entry fees) and `{ from, to, shareBps }` per row, adding up to 100% | That share of the fees collected |

Places start at 1st and follow on without a gap or an overlap.

**Refused, on the server** (`FORBIDDEN`), for:

- a division with an age cap (`ageMaximum`) or a junior flag in its settings:
  "Prize money is for adult divisions only: this division has an age cap or
  is a junior division.";
- a division a junior is entered in: "… a junior is entered in this
  division.";
- any division of an event flagged as a juniors event
  (`registrationSettings.juniors`): "Prize money is not available at a
  juniors event."

And at confirmation no award is written for a division with a junior in it,
whatever table is stored. Predictions follow the same rule: no pick is
offered on a junior division or on a match or team a junior plays in.

### Money arithmetic

Integer cents throughout. One rounding rule: **largest remainder**
(`allocateLargestRemainder`). Each share is rounded down, then the cents left
over go one at a time to the shares with the largest remainders (the earlier
share first on a tie). The parts always add up to the whole, to the cent:
the rows of a percentage table add up to the pool, the teams in a row to the
row, and the players' shares to the award.

**The fee basis** of `percent_of_fees`: the division's collected entry fees,
meaning each paid order's subtotal: **the entry fee itself, excluding Duna's
service fee and tax**. Succeeded refunds reduce it; an order refunded in full
is no longer an entry. An order is counted once, whether it is the captain's
or a teammate's. The pool is that basis times `poolShareBps`, rounded down.

**Projected, then fixed.** Until registration closes the public number is a
projection: `basis: "projected"` with `entries: N` ("projected at N
entries"), worked out from the fees collected so far. Registration closes at
the event's `registrationClosesAt` setting, else at the event's start, and in
any case once the event is live. The first read after that stores the pool
(`fixedPoolMinor`, `fixedEntries`, `fixedAt`): `basis: "fixed"`, and it no
longer moves, whatever is refunded afterwards. Changing the rule works it out
afresh. Confirming results fixes any pool still open.

### Who sees what (docs/product/money-visibility.md)

| Number                                                      | Public | Staff without `payments:read` (coach, front desk, scorekeeper) | `payments:read` (owner, director, manager, accountant) |
| ----------------------------------------------------------- | ------ | -------------------------------------------------------------- | ------------------------------------------------------ |
| The division's prize table and pool, the event's total pool | yes    | yes                                                            | yes                                                    |
| "Projected at N entries" (a count)                          | yes    | yes                                                            | yes                                                    |
| The club's fee totals behind a percentage pool (`fees`)     | no     | absent                                                         | yes                                                    |
| What each team is owed, the split, who was paid (`awards`)  | no     | absent                                                         | yes                                                    |

The prize pool is a number the club chose to publish, so it is not the club's
money under the money-visibility rule. The fee totals and the awards are: for
anyone without `payments:read` those fields are absent, never zero.

### Procedures

| Procedure                         | Scope            | Input                                       | Answer                                                                                        |
| --------------------------------- | ---------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `public.live.prizes`              | none             | `slug`                                      | Each prize division's table and pool, and `total { poolMinor, currency, projected }`          |
| `operator.live.prizes`            | `sessions:read`  | `sessionId`                                 | Every division: table, pool, `allowed` (and why not); `fees` and `awards` for `payments:read` |
| `operator.live.setDivisionPrizes` | `payments:write` | `divisionId`, `prize`, `confirmed`, key     | The division's table and pool                                                                 |
| `operator.live.markPrizeAward`    | `payments:write` | `awardId`, `paid`, `how?`, `confirmed`, key | `status`, `moneyMoved: false`                                                                 |
| `operator.live.editPrizeSplit`    | `payments:write` | `awardId`, `split[]`, `confirmed`, key      | The split, which must add up to the award exactly, between the team's own players             |

`total` is present only when every prize division shares one currency.
Refusals: a table with a gap, an overlap, a missing amount or percentages
that do not add up to 100% (`BAD_REQUEST`, in words); a junior division or
event (`FORBIDDEN`); results confirmed (`PRECONDITION_FAILED`: "Reopen the
results before changing prize money."); an award that no longer stands, or a
split edit on a paid award (`CONFLICT`). Each change is audited
(`division.prize_money_changed`, `prize_award.marked_paid`,
`prize_award.marked_owed`, `prize_award.split_changed`) and repeating it
writes nothing.

### Awards

`confirmResults` writes one award per placing that wins money, from the
stored final placings:

- Teams that share a place take the places it spans together and split them
  equally: two teams tied 3rd take 3rd and 4th.
- A place nobody finished in is not paid; a team with no final place gets
  nothing.
- The award is split equally between the team's players (the odd cent to the
  first) unless the club edits the split.

| Status        | Meaning                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `owed`        | Recorded, not paid                                                                              |
| `marked_paid` | A person recorded that it was paid: who, when, and how in their own words ("Cash at the event") |
| `void`        | It no longer stands: the results were confirmed again                                           |

**A correction after confirmation** (through `reopenResults`): the next
confirmation works the awards out again under the new results version and
voids the earlier ones. An award carries over unchanged (with its paid mark
and any edited split) when the team, the place and the amount are the same.
One that was **already marked paid** and now differs, or is owed nothing, is
flagged `paidBeforeCorrection` for a person to settle; the confirmation says
how many (`prizeAwardsToReview`). Nothing is collected back by Duna.

## For the surfaces

What each surface must show from this package. Every list below is a server
answer: nothing is to be rebuilt or guessed on the client.

**HQ** (`operator.live.*`)

- Event settings: "Who may keep score" (`setScoreAccess`); entry access for
  the event and each division, with the memberships to narrow to and
  "every player / captain only" (`entryAccess`, `setEntryAccess`); the desk
  list of non-members let in (`allowNonMemberEntry`).
- The desk: on each court the scorekeeper (name, capacity, surface, last
  heard), the staff lock, and the actions Take over, Remove, Lock to staff,
  Override score (`takeOverScoring`, `removeScorekeeper`,
  `lockScoringToStaff`, `overrideScore`); the officiating team per match
  (`assignOfficiatingTeam`).
- Correct a result: the preview with pool tables, who advances, later
  matches, and a **replay / let it stand** choice per match in
  `needsChoice`; preview again until `canApply`; a required reason
  (`correctMatchResultPreview`, `correctMatchResult`). The correction log
  (`corrections`).
- Finish event: the four lists of `finishEventPreview`, the "leave unplayed"
  confirmation, then Confirm results with the placings preview
  (`confirmResultsPreview`, `confirmResults`); Reopen results for the owner
  with a reason and the "resume play" option (`reopenResults`); Unpublish for
  a published event with no entries (`unpublishEvent`).
- Prize money (advanced, hidden for a division where `allowed` is false, with
  the reason): the mode, the table, the pool and "projected at N entries" or
  "fixed"; for money roles the fee totals and the awards with Mark paid and
  Edit split (`prizes`, `setDivisionPrizes`, `markPrizeAward`,
  `editPrizeSplit`). Say that Duna does not pay prize money.

**Pro** (`player.live.scoring.*` for the score sheet, `operator.live.*` for
the club's actions)

- Move the score sheet from `operator.startMatchScoring` /
  `appendMatchEvents` to `scoring.claim`, `recordPoint`, `undo`, `endSet`,
  `endMatchPreview`, `endMatch`, with `surface: "pro"` and a `heartbeat`
  every 30 seconds.
- Show who holds a match and why this person cannot (`state.claim`); when a
  turn ended (`state.you.ended`, or a refused entry) say so in the server's
  words and offer only "put these entries aside".
- Courts: Take over, Remove, Lock to staff, Override, for the roles that
  record results; the event phase (`event.phase`): no Call to court and no
  score sheet once finished.

**Player** (`player.live.*`)

- "Keep score" on an event match: `scoring.state` first (may I, who holds
  it), then `claim` with `surface: "player"`, the same entries and heartbeat
  as Pro. A member's or a player's final score shows as "waiting for the
  other team"; staff's and the officiating team's stands at once
  (`endMatchPreview.standsAtOnce`).
- On every match card: the points, `scorekeeper` (name or capacity alone),
  the activity line, and the "corrected" mark with its time.
- Entry: `entryAccess` before checkout: "Members only", the memberships that
  qualify and a link to the club's page. The checkout refusal carries the
  same words.
- After the event: the final placings (`public.live.finalResults`) and, for
  a prize division, the prize table (`public.live.prizes`).

**Web** (`public.live.*`)

- A match page that follows one match point by point
  (`matchScoring`, polled with its version).
- "Members only" on the event and its divisions, with the memberships by
  name and where to join (`entryAccess`). No price is in that answer.
- The prize table per division and the event's total prize pool, with
  "projected at N entries" until it is fixed (`prizes`).
- The "corrected" mark (and "result corrected after play") on a match, never
  the reason; "Finished" and "Results confirmed" from `event.phase`; the
  final placings (`finalResults`).

## Open decisions defaulted

Each is one constant or one small function; the owner can change any of them.

| Decision                                                | Default                                                                                       |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| How long a scorekeeper may be silent                    | 3 minutes (`LIVE_POLICY.scorekeeperStaleMinutes`); the apps heartbeat every 30 seconds        |
| Whose final score stands at once                        | Staff and the officiating team; a player's or a member's waits for the other team or the desk |
| Who may take over, remove, lock and override            | `matches:score` and `sessions:write` together: Owner, Director, Manager                       |
| Tightening "Who may keep score" mid-match               | Applies to new claims; a scorekeeper already keeping score stays until removed                |
| A junior division                                       | An age cap (`ageMaximum`), a junior flag, or a junior entered in it                           |
| The reason length                                       | 280 characters, plain text                                                                    |
| "Let it stand"                                          | A score correction only: the bracket's flow behind the standing match is pinned               |
| A replay's court and time                               | None: it goes back in the queue                                                               |
| The correction's version check                          | The division (every match's status, teams and result), not the whole event                    |
| Sand Rating on a corrected forfeit or a set-aside match | The match no longer counts                                                                    |
| Prediction credits already spent                        | Not chased: a balance never goes below zero                                                   |
| A correction notice and quiet hours                     | Operational: sent in quiet hours                                                              |
| Which membership counts                                 | Active or trialing, in period, not paused                                                     |
| A team with a non-member (every-player rule)            | Waits unconfirmed (with the reason) rather than being refused                                 |
| Who reopens confirmed results                           | The Owner                                                                                     |
| Finishing with matches never played                     | Allowed when a person says so; their teams get no final place                                 |
| Who sets prize money and marks awards                   | `payments:write`: Owner, Director                                                             |
| When a percentage pool is fixed                         | At registration close (the setting, else the event's start), or when the event goes live      |
| The fee basis                                           | Paid order subtotals (entry fee before the service fee and tax) less succeeded refunds        |
| Teams sharing a prize place                             | Split the places they span equally                                                            |
| Who unpublishes                                         | `sessions:write`, as for publishing                                                           |

## Built: allowed services for pasted stream links (STREAM-ALLOW)

The owner's decision (30 November 2026): a pasted live-stream link is accepted
from "Youtube links, cloudflare stream URLs, Vimeo, volleyballworld.com,
avp.com and add more to superadmin in HQ to whitelist as needed." The design
notes are `docs/design/duna-live-streams.md` ("Pasted links: allowed
services"). This package built the list and the check; attaching a stream
to a match is "Built: streams on a match (STREAMS)" below.

- **The list** is the table `stream_allowed_hosts` (migration `0128`), seeded
  with YouTube, Cloudflare Stream, Vimeo, Volleyball World and AVP and their
  video hosts. A row is never deleted: removing it records who and when.
- **The check** is pure and in `@duna/core` (`stream-links.ts`):
  `parseStreamLink(url)` and `isAllowedStreamHost(url, allowList)`, which
  answers `{ allowed, service, mode, embedUrl? }` or a refusal with a `reason`
  and a plain `message` naming the accepted services. https only; the host
  must equal a listed host or sit exactly one label under a listed
  `*.wildcard`; user names, ports, IP addresses, trailing dots and
  international or `xn--` hosts are refused; nothing is fetched. An embed
  address is built only from an id parsed out of the link.
- **To use it** from a procedure: `loadStreamHostRules()` in
  `packages/api/src/services/stream-hosts`, then `isAllowedStreamHost(link,
rules)`. Check again when a stream is shown, not only when it is attached:
  HQ tells staff that streams from a host they turn off or remove stop
  showing.
- **Procedures.** `admin.streamHosts.list / add / remove / setActive` (Super
  Admin only on the server; each change is confirmed, carries a reason, is
  idempotent and is written to `audit_log` as `stream_host.added`,
  `.removed`, `.activated` or `.deactivated`). `public.live.streamServices`
  returns the accepted services' display names and nothing else.
- **HQ.** Duna Admin › Stream services (`/admin/stream-services`): the list,
  Add a host, turn off / on, remove, and "Test a link", which runs the same
  check in the browser.

## Built: streams on a match (STREAMS)

1 December 2026. People attach a live-stream or video link to a match and
everyone can watch it from the match. The rules, the defaults chosen and
what is not built are in `docs/design/duna-live-streams.md`; this is the
short version for the people running an event.

- **Who may add.** The club (staff who can change the event), the players
  in the match, a verified guardian of a player in it, and any Duna Premium
  member. A Premium member who is none of the others adds a **Fan video**:
  labelled so everywhere and listed after every other stream. Nobody signed
  out can add. Junior matches follow the same rule.
- **Links** are accepted only from the allowed services (STREAM-ALLOW,
  above) and checked again every time a stream is shown. Duna fetches
  nothing from the service and stores no picture.
- **Limits**: 8 streams on a match, 2 links per person per match (the club
  is not capped per person).
- **The club's controls.** Per event, in setup › Registration and on the
  desk: streams **on**, **club only** or **off**. On the desk: each court's
  streams with who added each, add the club's own by link, remove any, and
  a reports queue (Keep / Remove). Three different viewers reporting a
  stream hide it until the club decides.
- **Roles.** `operator.live.streams` needs `sessions:read`;
  `addClubStream`, `removeStream`, `setCommunityStreams` and
  `resolveStreamReports` need `sessions:write` (owner, director, manager,
  front desk). A coach, a scorer and an accountant see the desk's list and
  can change nothing. Another club's ids answer "not found".
- **Procedures.** `public.live.matchStreams`; `streams` on
  `public.live.matchScoring` (its version moves with them) and
  `streams: n` on a match card; `player.live.streams.options`, `checkLink`,
  `add`, `end`, `remove`, `report`, and for second cameras `mintJoinToken`,
  `revokeJoinToken`, `joinTokens`; `operator.live.streams`,
  `addClubStream`, `removeStream`, `setCommunityStreams`,
  `resolveStreamReports`. Every write is idempotent and audited.
- **Where it shows.** Web: "Watch" on the match page (the service's player
  loads only after play is pressed), on the live panel and on the courts.
  HQ: setup and the desk. Player: "Watch" on the event match screen.
- **Filming with the Duna app** is not built: the server's seam for it
  (`duna_capture`, second-camera codes) is, and is described in the design
  notes under "Contract for capture sources".

## Built: streams on a match, part 2 (STREAMS-2)

1 December 2026. Details, the contract and the defaults are in
`docs/design/duna-live-streams.md`.

- **Who adds as the club.** Any active staff member of the event's club (a
  coach, a scorer and an accountant included) adds a stream as the club,
  by the same lookup the video visibility gate uses
  (`packages/api/src/club-staff.ts`). Moderation is unchanged and needs
  `sessions:write`: removing someone else's stream, the setting, reports,
  the desk's own add and second-camera codes as the club. Staff who do not
  moderate keep the per-person cap.
- **Duna cameras that go quiet.** The recorder calls the service
  `touchStream` every 60 seconds. A live camera not heard from for 5
  minutes reads `lost` ("Camera lost signal") everywhere; nothing is
  written, and its next touch makes it live again. Quiet for 6 hours it is
  ended for good. New column `live_match_streams.capture_touched_at`
  (migration `0131_live_streams_2`).
- **Playing a Duna camera.** The web match page and the Player's match
  screen play a camera's recording in Duna's own players after a press;
  refused or not ready shows "Recording kept private" or "Recording on its
  way" with the byline.
- **Pro.** A Streams sheet on Courts: streams by match, the reports queue,
  the setting, add by link, remove, and second-camera codes as a QR code.
  Controls for owner, director, manager and front desk; everyone else
  reads.
- **Notices.** Two triggers, `stream-reported` and `stream-hidden`, to the
  people who run the event: one per stream, and one more when reports hide
  it. No reason, reporter or content in them. They follow the Concierge
  rules (held by quiet hours and a mute) and reach Player and Pro devices.
- **Demo.** `golden-hour-open` Court 4 has an invited second camera on a
  made-up video id.
- **Not built.** A notices list inside HQ or Pro; Duna's own safety queue;
  the score on glass over
  the picture.

## Built: finishing the designs (LIVE-FINISH, 5 December 2026)

What the approved board and the "Not built" lists still lacked, closed on
every surface. Server code: `packages/api/src/services/live/publish.ts`,
`hq.ts`; migration `0142_live_finish` (two columns on `live_event_state`
and the `schedule-published` notice).

- **Publish the schedule before going live.**
  `operator.live.publishSchedulePreview({ sessionId })` (`sessions:read`)
  says what would be shown per division, how many people are told and what
  blocks it, in words; `publishSchedule({ sessionId, previewHash, confirmed,
idempotencyKey })` (`sessions:write`) shows the final draws with courts and
  times to players and the public, and tells each entered player (and a
  junior's verified guardian) once: "The schedule is out. Open your day for
  your courts and match times." It saves only the schedule that was reviewed
  (a moved time or draw is refused: "Review it again"), is audited
  (`event.schedule_published`), and repeating it writes nothing and tells
  nobody again. It cannot be undone. The event stays `upcoming`
  (`event.schedulePublishedAt` is on every reader); players keep score only
  once the event is live (staff may start early). HQ: the stage header; Pro:
  Courts › Event; Player and web: "Your first match" and "The schedule is
  out … can still change".
- **Court numbers for spectators, per event.**
  `operator.live.setSpectatorCourts({ sessionId, visible, confirmed,
idempotencyKey })` (`sessions:write`, audited once per change). Off: a
  signed-out visitor gets no court, no court list and no venue id
  (`event.courtsShown: false`), and the Courts page says the organiser shows
  courts to the players. Players, guardians and staff always see courts. The
  default is `LIVE_POLICY.spectatorsSeeCourts` (on). HQ: setup ›
  Registration and the desk; Pro: Courts › Event.
- **A message to some teams only.** `messageEntrants` takes `teamIds` (1 to
  64, of this event, and of the division when one is named): the Send review
  reaches those teams' players alone, in a thread of its own; Concierge still
  applies consent, quiet hours, blocks and the guardian rule, and nothing is
  sent until a person confirms. "Message … about check-in" on the HQ desk
  and in Pro uses it for the teams not checked in.
- **Point by point from the HQ desk without a takeover** ("Keep score
  here"), and a **timeout** per team on every score sheet (HQ, web, Player,
  Pro): a `timeout` entry in the same queue as the points, counted per set,
  taken back by Undo.
- **Ticket sales window.** "On sale from" / "Sales end" per ticket in setup ›
  Spectators (`sales_starts_at`, `sales_ends_at`, which checkout already
  enforced); the public event says "On sale 9 Dec, 9:00 AM", "On sale
  until …" or "Sales ended" by the same rule (`ticketSalesState`) and offers
  "Get tickets" only while on sale.
- **Finish, Confirm results, Reopen and Unpublish** from the stage header,
  the event's More menu and the Events list in HQ; Unpublish in Pro.
- **Web.** The court map leads on the Courts page whether or not the venue
  published a layout (without one it is drawn in number order and says so).
  Every result row and every match on the "courts for players" list opens
  its match page. The event's Markdown companion lists entry access (by
  membership name, never a price), prize money (pool, table, projected or
  fixed) and, once confirmed, the final placings with the prize beside a
  place.
- **Results are not confirmed while a match is in play** (FINDINGS F17): a
  scoring claim that raced "finish" blocks confirmation, in words.
- **Demo.** `golden-hour-open` now has a forfeit (Women's Open, first
  quarter-final), a ten-minute delay (Court 7's next match) and a club camera
  that lost its signal (Court 7), so each state shows on every surface.
- **Proved in order.** `live-story.integration.test.ts` plays a division from
  a published schedule to confirmed results through the procedures;
  `tests/e2e/live-finish-story.spec.ts` (web) and `live-finish-hq.spec.ts`
  (HQ) walk the same day in demo mode.

## Not built

- Undoing a published schedule, and a demo event that sits at "scheduled,
  not live" (the published state is covered by tests and the apps' preview
  fixtures; the demo day is already live).
- Buying a required membership inside the event's checkout. A members-only
  division names the memberships and links to the club's page; joining is
  its own purchase, then the person comes back. One order holding both needs
  the held-purchase rules the money work owns.
- Paying from the arrival sheet for anything but a court booking: there is
  no procedure that resumes an unpaid event entry, catalog session or
  lapsed membership (only `resumeCourtBookingCheckout`), so the sheet names
  the amount and opens Plans.
- Following a team without an account in the Player app: the app has no
  signed-out path. The web pins on the device; the app stores the follow.
- A scoring refusal of its own for "the event is not live yet" (it reads as
  "cannot be scored now: the event must be live, …").
- Telling a client whether an event has entries, so Unpublish is offered
  while `upcoming` and the server refuses in its words.
- FINDINGS F7, F13 and F14 (an override while a phone holds unsent points;
  two interleavings in scoring and corrections): each needs a lock or a
  product choice. F4, F5, F6, F18 and F20 are on the money-fix branch.
- A realtime channel. Every read is built for polling; the old 2-second
  `liveMatch` poll and 30-second desk refresh are untouched.
- Refunding or charging the difference when a fee changes.
- **Sending prize money through Duna Pay.** Awards are records; the seam is
  `PRIZE_PAYOUT_SEAM`.
- Rating a desk-entered result (a correction of a rated result is built).
- The members-only check on waitlist promotion of an entry with **no
  division** (an individual registration): that promotion is the database's
  own function. Entry itself is checked; division (team) promotion is.
- Final placings for individual King / Queen of the Beach rotations.
- Telling a displaced scorekeeper through the Pro app (the notice goes to
  the Player app; the score sheet itself says it on any surface).
- Paths for individual King / Queen of the Beach rotations (a player's
  matches are listed; stage advancement stays the existing director action).
  Team heats have paths.
- The "Olympic crossover" pool format (the pool generator still plays a full
  round robin).
- Notices to the Pro app, and a notice when a match starts.
- Sending the "event went live" pushes left queued by events published before
  this package (they cannot be tied to an event).
- A check-in action (staff search shows check-in from registrations).
