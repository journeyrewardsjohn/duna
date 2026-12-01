# Duna Live (LIVE-API)

How Duna runs a tournament day: which court a player is on, what happens next,
and what the director does about it. Plain words for the owner, support and the
people building the screens. Dated 30 November 2026. This package is the
backend only; the HQ, public, Player and Pro screens call what is listed here.

Code: `packages/league-engine/src/competition.ts` (the engine, pure),
`packages/api/src/services/live/`, router `packages/api/src/routers/live.ts`
(`operator.live.*`, `player.live.*`, `public.live.*`), contract
`packages/api/src/contracts/live.ts`, fixtures `@duna/core/demo/live`, tables
`packages/db/src/schema/live.ts` (migration 0127).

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
(`ratingAlreadyApplied`); it is not reversed.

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

| Stage               | Reached when                                  | The action that gets there                                                    | Undo                                                                                            |
| ------------------- | --------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Draft               | The event exists                              | The setup flow                                                                | Anything can change                                                                             |
| Published           | It is not a draft                             | Publish (`publishSession`): restates what becomes public                      | Cannot be undone; cancelling the event (with refunds) takes it down                             |
| Registration closed | Its closing time has passed                   | Close registration (`closeEventRegistration`)                                 | Reopen with a new closing time (`updateEventSession`) until any division's seeds are final      |
| Seeded and drawn    | Every division's seeds and draw are final     | Per division, on its page (`finalizeDivisionSeeding`, `finalizeDivisionDraw`) | Redo until the event is live                                                                    |
| Scheduled           | Every match has a court and a time            | Schedule and courts (`updateDivisionMatchSchedule`)                           | Move anything until the event is live; nobody has been told                                     |
| Live                | Every division is live                        | Go live (`publishTournamentLive`): says who is told                           | Cannot be undone; courts and times change on the desk and the teams affected are told each time |
| Finished            | The event is completed or its time has passed | None: it follows the event's own status                                       | Results are corrected from Brackets and results, with a reason                                  |

A stage is reached only after the one before it, so one division behind
holds the whole event back and is the one the action names. The schedule is
published to players by Go live (one server step); there is no separate
"publish the schedule" procedure.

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
tab. The steppers enter the final score: point-by-point scoring from HQ is
not built (scores in play arrive from the scorer's phone or watch).

In demo mode the demo club's live event opens the one demo day. A
sixteen-court fixture is in the component gallery at `/tideline/event-desk`
(development only).

## Demo mode

Without a database every procedure answers from one demo event (a four-team
bracket part-way through, two courts) through the same model. A change
returns what it would have done and saves nothing; the demo club never sends.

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
  `/app/score/live`, `/live/[matchId]` for a match outside an event, and the
  predictions of a club event (`/events/[slug]/predictions`).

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

## Built: allowed services for pasted stream links (STREAM-ALLOW)

The owner's decision (30 November 2026): a pasted live-stream link is accepted
from "Youtube links, cloudflare stream URLs, Vimeo, volleyballworld.com,
avp.com and add more to superadmin in HQ to whitelist as needed." The design
notes are `docs/design/duna-live-streams.md` ("Pasted links: allowed
services"). Only the list and the check are built; attaching a stream to a
match, the players and capture are not.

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

## Not built

- A procedure to mark an event finished, to unpublish one, or to publish the
  schedule to players before going live.
- A realtime channel. The snapshot is built for polling; the old 2-second
  `liveMatch` poll and 30-second desk refresh are untouched.
- Refunding or charging the difference when a fee changes.
- Reversing Sand Rating after a corrected result; rating a desk-entered
  result.
- Paths for individual King / Queen of the Beach rotations (a player's
  matches are listed; stage advancement stays the existing director action).
  Team heats have paths.
- The "Olympic crossover" pool format (the pool generator still plays a full
  round robin).
- Notices to the Pro app, and a notice when a match starts.
- Sending the "event went live" pushes left queued by events published before
  this package (they cannot be tied to an event).
- A check-in action (staff search shows check-in from registrations).
