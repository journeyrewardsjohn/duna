# Tryouts and teams (package TEAMS)

Owner's ask, 2026-12-02: "a club has a program, we need to build the ability
(in the product, so scope and fully build this) to have players attend a
tryout, see a list of those players, then create Teams with Team Names, Assign
Coaches to the team (head and assistant(s)) and then assign players to teams.
Knowing players may be added to teams or moved between teams. Then when
players are finalized (allow for the assigning process to save as a draft and
then allow for publish and finalize), once finalized players get a
notification and a bit of a 'Reveal' process in the app. What team they made,
who their coach is, etc."

Design reference: the "Making the team" section of the Duna Outcomes board,
https://claude.ai/artifact/EGobS5xTge6gabsDYdUrSZ (HQ team builder mock, the
Player reveal: sealed, revealed, not placed).

TEAMS-A (this document's first package) ships the data model, the API, the
notifications, the scheduled publish and the demo data. The screens come in
the UI packages, which build against the [Contract](#contract) below.

## Where it lives

On a training program (`training_programs`). HQ: two new pages under
`/training/programs/[programId]/`: `tryouts` and `teams`. `teams` /
`team_members` in `schema.ts` are tournament division teams and are NOT
reused (different lifecycle). HQ's top-level "Team" is staff; these are
"program teams" in code (`training_teams`), "Teams" on screen inside a
program.

## The flow

1. **Tryout.** A dated session of the program (start, end, place, note,
   sign-up open / closed). A program may hold several. Players sign up from
   the Player app or the web (or a guardian for a junior); staff add anyone
   in the club by hand. Staff mark each person attended / did not attend,
   give a coach score (1 to 5, half steps) and a private note. Scores and
   notes are staff-only for ever: never sent to a player or guardian
   endpoint. A player can withdraw until attendance is marked. Cancelling a
   tryout keeps it, its list and the reason, and closes sign-up.
2. **Draft teams.** One team set per program. Staff create teams (name,
   colour from a fixed palette of eight that excludes Solar, optional player
   limit of 1–60, at most 24 teams), set coaches (at most one head coach, any
   number of assistants; they must be staff of the organisation: a staff
   profile or a coach / manager / owner membership), and place players
   (anyone on one of the program's tryout lists, or any active participant or
   member of the club). Setting a new head coach makes the previous head an
   assistant. A player is on at most one team in a program. A team that is
   full refuses another player. Deleting a team (draft only) returns its
   players to the unplaced list. Every change saves at once. Only staff who
   can manage the program see a draft. Every write carries the version it
   saw; a stale write is refused with the fresh draft.
3. **Publish.** Checks first: at least one team; every team has a head coach
   and at least one player; if anyone who attended is not placed, staff must
   either write the not-placed note (and may attach a next step: another
   program of the club) or choose not to notify them. Publish now, or
   schedule a time (at least a minute and at most 90 days ahead; the UI picks
   it in the program's timezone and sends the instant). A scheduled set is
   frozen: unschedule to edit. Publishing makes the teams final: team rows
   become active, placed players become active program participants, team
   coaches become program coaches (as assistants) if they are not already.
   If a scheduled set no longer passes its checks when its time comes, it
   goes back to draft, nobody is notified, and the audit log says why.
4. **Notify and reveal.** One push and one in-app notice per person, the same
   neutral words for everyone so a lock screen gives nothing away: "Tryout
   results are in" with the program name as the body. No team name in the
   notification. Juniors: each verified guardian gets their own notice and
   can open the same result acting for the junior. A placed player sees a
   sealed card, opens it, and gets the reveal: team, head coach and
   assistants, teammates, first practice (the program's next training event
   that is not cancelled), then the team page. A player who was not placed
   sees a plain screen with the club's note and next step: no team, no share,
   nothing public. The reveal can be replayed (opening again returns it; the
   first open is recorded). People who did not attend get no result; people
   the club chose not to notify get no visible result and no notice.
5. **After publishing.** Staff can add a player to a team (that player gets a
   result, the neutral notice and a reveal), move a player between teams (a
   quiet notice, "You've moved to Swell", no second reveal and the opened
   state kept), remove a player (a private note is required; their result is
   withdrawn and nobody is notified), change coaches (each team member and
   their guardians get a quiet notice; a published team keeps a head coach,
   so the head is replaced, not removed), rename or recolour a team. Teams
   cannot be created or deleted after publishing. Every change is in
   `training_team_changes` and the audit log with who and when.

## Who sees what

- **Staff who can manage the program** (owner, manager, the program's lead
  coach): everything, including scores and notes.
- **Coaches in Pro**: `myTeams`, their published teams' rosters (full names),
  coaches and next practices. Drafts only if they can manage the program.
- **A player and their verified guardians**: their own result, their team's
  page (team name, colour, coaches, teammates, next practices).
- **Teammates** see each other. A junior (under 18) appears as first name and
  last initial ("Ada L."), with a photo only if their profile is not private.
- **Public**: nothing. No public team or roster pages in this package.

A verified guardian is the messaging rule: `guardianships.verified = true`,
`review_status = 'verified'`, and the guardian an active adult.

## Data (migration `0140_training_teams`, additive)

| Table                       | Holds                                                                                                                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `training_tryouts`          | program, title, start, end, venue, place note, note, sign-up open, status `scheduled` / `cancelled` (+ when and why)                                                                                                       |
| `training_tryout_attendees` | tryout, person, source `self` / `guardian` / `staff`, added by, attendance `unmarked` / `attended` / `absent`, score in half points (2–10, staff-only), note (staff-only), scored by                                       |
| `training_team_sets`        | one per program (unique): status `draft` / `scheduled` / `published`, version, publish_at, scheduled_by, published_at, published_by, not_placed_mode `note` / `do-not-notify`, not_placed_note, not_placed_next_program_id |
| `training_teams`            | set, name (unique per set, case-insensitive), colour key, player limit, order, status `draft` / `active`                                                                                                                   |
| `training_team_coaches`     | team, person, role `head` / `assistant`; a partial unique index allows one head per team                                                                                                                                   |
| `training_team_players`     | team, set, person; unique (set, person) is one team per player per set; a composite foreign key keeps the player's set equal to the team's set                                                                             |
| `training_team_results`     | set, person, outcome `made` / `not-placed`, team (present exactly when made), visible, notified_at, opened_at (the reveal state), withdrawn_at                                                                             |
| `training_team_changes`     | after-publish adds, moves, removals (note required), coach set / removed, renames, recolours; actor and time; how many notices it queued                                                                                   |
| `training_team_notices`     | the in-app notice and push state per recipient: about whom, kind `results` / `moved` / `coach-changed`, result, change, team, dedupe key (unique per recipient), push status, read_at                                      |

`training_team_notices` is an addition to the scope's list: the in-app notice
needs a row per recipient (a guardian's notice is not the player's), and the
unique dedupe key is what makes the scheduled publish notify once.

All states are CHECK constraints (no Postgres enums), so a new state never
needs `ALTER TYPE`.

## Notifications

- Results: `teamNoticeCopy` gives "Tryout results are in" / program name for
  everyone. Push goes through `sendExpoPushMessages` (the Player app's Expo
  path), channel `default`, data `{ type: "duna.training-teams", kind,
noticeId, resultId, deepLink: "duna://teams/results/<resultId>" }`.
- Moves and coach changes are quiet: an in-app notice (push status `in-app`),
  never a push. "You've moved to Swell"; to a guardian "Ada L. moved to
  Swell"; "Coach update for Tide".
- Without push credentials (`providerStatus("push") === "not-configured"`)
  the in-app notices stand and the pushes are recorded `not-configured`; no
  provider call is made. A recipient with no Player device, or who blocked
  the club, is recorded `skipped`.
- Delivery claims queued rows (`queued` → `sending`) in one statement, so two
  passes never send twice. A pass that fails puts its claimed rows back in
  the queue; the cron picks up anything still queued.

## Scheduled publish

`runScheduledTeamPublishes({ now })` (exported from `@duna/api`) runs from
`apps/web/app/api/cron/training-teams/route.ts`, every five minutes
(`*/5 * * * *` in `apps/web/vercel.json`, `CRON_SECRET` bearer). For each
due set it takes the row lock, re-reads the state, re-runs the checks with
the stored not-placed choice, and publishes (published_by = whoever
scheduled it) or returns the set to draft. Then it delivers queued notices.
Running it twice publishes once and notifies once (tested).

## Audit

Every operator mutation writes `audit_log` (`training-teams.*`: tryout
create / update / cancel, attendee add / remove / attendance / score, team
create / rename / recolour / limit / delete, coach set / remove, player place
/ move / unplace, publish, publish.schedule, publish.unschedule) with before
and after hashes, never the text of a score or note. The scheduled run writes
`training-teams.publish.scheduled` or `…scheduled-refused` as `system`.

## Contract

Router `packages/api/src/routers/training-teams.ts`, schemas
`packages/api/src/contracts/training-teams.ts` (all exported from
`@duna/api`), service `packages/api/src/services/training-teams/`.

Errors every procedure can return: `UNAUTHORIZED` (not signed in),
`FORBIDDEN` (operator: missing scope, or not owner / manager / the program's
lead coach), `NOT_FOUND` (another club's id, or a player asking about
someone who is not them or a junior they are the verified guardian of),
`BAD_REQUEST` (input). Others are listed per procedure.

### Operator: `operator.trainingTeams.*`

Scope `training:write` and the program-manage permission, except `myTeams`.

| Procedure           | Kind                    | Input                                                                                                        | Output                                                                                                                                                                                                         | Other errors                                                                                                     |
| ------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `tryouts`           | query                   | `{ programId }`                                                                                              | `{ programId, programTitle, timezone, items: Tryout[] }`                                                                                                                                                       |                                                                                                                  |
| `createTryout`      | mutation                | `{ programId, title?, startsAt, endsAt, venueId?, placeNote?, note?, signupOpen = true }`                    | `Tryout`                                                                                                                                                                                                       | `CONFLICT` program archived or cancelled; `BAD_REQUEST` venue not the club's                                     |
| `updateTryout`      | mutation                | `{ tryoutId, title?, startsAt?, endsAt?, venueId? \| null, placeNote? \| null, note? \| null, signupOpen? }` | `Tryout`                                                                                                                                                                                                       | `CONFLICT` cancelled                                                                                             |
| `cancelTryout`      | mutation                | `{ tryoutId, reason }`                                                                                       | `Tryout` (repeat is a no-op)                                                                                                                                                                                   |                                                                                                                  |
| `attendees`         | query                   | `{ tryoutId }`                                                                                               | `{ tryoutId, items: Attendee[] }` (staff-only score and note)                                                                                                                                                  |                                                                                                                  |
| `addAttendee`       | mutation                | `{ tryoutId, personId }`                                                                                     | `Attendee`                                                                                                                                                                                                     | `BAD_REQUEST` not in the club; `CONFLICT` cancelled                                                              |
| `removeAttendee`    | mutation                | `{ tryoutId, personId }`                                                                                     | `{ removed }`                                                                                                                                                                                                  |                                                                                                                  |
| `markAttendance`    | mutation                | `{ tryoutId, personId, attendance: unmarked \| attended \| absent }`                                         | `Attendee`                                                                                                                                                                                                     | `NOT_FOUND` not on the list                                                                                      |
| `scoreAttendee`     | mutation                | `{ tryoutId, personId, score?: 1–5 half steps \| null, note?: string \| null }`                              | `Attendee`                                                                                                                                                                                                     | `NOT_FOUND` not on the list                                                                                      |
| `draft`             | query                   | `{ programId }`                                                                                              | `Draft`                                                                                                                                                                                                        |                                                                                                                  |
| `createTeam`        | mutation                | `{ programId, version, name, colourKey, playerLimit? }`                                                      | `DraftWrite`                                                                                                                                                                                                   | `CONFLICT` name taken, 24 teams, published, scheduled                                                            |
| `renameTeam`        | mutation                | `{ programId, version, teamId, name }`                                                                       | `DraftWrite`                                                                                                                                                                                                   | `CONFLICT` name taken, scheduled                                                                                 |
| `recolourTeam`      | mutation                | `{ programId, version, teamId, colourKey }`                                                                  | `DraftWrite`                                                                                                                                                                                                   | `CONFLICT` scheduled                                                                                             |
| `setTeamLimit`      | mutation                | `{ programId, version, teamId, playerLimit: 1–60 \| null }`                                                  | `DraftWrite`                                                                                                                                                                                                   | `CONFLICT` below the current count, scheduled                                                                    |
| `deleteTeam`        | mutation                | `{ programId, version, teamId }`                                                                             | `DraftWrite`                                                                                                                                                                                                   | `CONFLICT` published, scheduled                                                                                  |
| `setCoach`          | mutation                | `{ programId, version, teamId, personId, role: head \| assistant }`                                          | `DraftWrite` (published: change + quiet notices)                                                                                                                                                               | `BAD_REQUEST` not club staff; `CONFLICT` scheduled                                                               |
| `removeCoach`       | mutation                | `{ programId, version, teamId, personId }`                                                                   | `DraftWrite` (published: change + quiet notices)                                                                                                                                                               | `CONFLICT` published head coach, scheduled; `NOT_FOUND`                                                          |
| `placePlayer`       | mutation                | `{ programId, version, teamId, personId }`                                                                   | `DraftWrite` (published: "add", the player gets a reveal)                                                                                                                                                      | `CONFLICT` already on a team (use move), team full, scheduled; `BAD_REQUEST` not in the club                     |
| `movePlayer`        | mutation                | `{ programId, version, personId, toTeamId }`                                                                 | `DraftWrite` (published: change + quiet notice)                                                                                                                                                                | `CONFLICT` team full, scheduled; `NOT_FOUND` not on a team                                                       |
| `unplacePlayer`     | mutation                | `{ programId, version, personId, note? }` (note required once published)                                     | `DraftWrite` (published: "remove", result withdrawn)                                                                                                                                                           | `BAD_REQUEST` no note after publishing; `CONFLICT` scheduled                                                     |
| `publishCheck`      | query                   | `{ programId }`                                                                                              | `{ ready, problems: { code, teamId?, message }[], counts: { teams, placed, attendedNotPlaced }, attendedNotPlaced: Person[], guardians?: { placed, withNotPlaced } }` (verified guardians notified, each once) |                                                                                                                  |
| `previewReveal`     | query                   | `{ programId, personId }`                                                                                    | `{ person, team: TeamPage, firstPractice? }`: what that placed player would see from the current draft (staff only; nothing recorded)                                                                          | `NOT_FOUND` not on a team                                                                                        |
| `publishNow`        | mutation                | `{ programId, version, notPlaced?: { mode: "note", note, nextProgramId? } \| { mode: "do-not-notify" } }`    | `DraftWrite`                                                                                                                                                                                                   | `PRECONDITION_FAILED` checks fail (message lists them); `CONFLICT` already published; `BAD_REQUEST` next program |
| `schedulePublish`   | mutation                | `{ programId, version, publishAt, notPlaced? }`                                                              | `DraftWrite` (status `scheduled`)                                                                                                                                                                              | `PRECONDITION_FAILED` checks; `BAD_REQUEST` time; `CONFLICT` published                                           |
| `unschedulePublish` | mutation                | `{ programId, version }`                                                                                     | `DraftWrite`                                                                                                                                                                                                   | `CONFLICT` not scheduled, published                                                                              |
| `changes`           | query                   | `{ programId }`                                                                                              | `{ items: Change[] }` newest first (staff-only notes)                                                                                                                                                          |                                                                                                                  |
| `myTeams`           | query (`training:read`) | none                                                                                                         | `{ items: (TeamPage & { role })[] }` published teams the caller coaches                                                                                                                                        |                                                                                                                  |

Problem codes: `no-teams`, `team-without-head-coach`,
`team-without-players`, `team-over-limit`, `not-placed-choice-required`,
`already-published`. The not-placed problem disappears when a choice is
stored or sent with `publishNow` / `schedulePublish`.

`DraftWrite` is `{ outcome: "saved" | "stale", draft: Draft }`. A stale write
changes nothing and returns the draft as it is now: show it and let the
person redo their change. `Draft.version` is 0 before the first change; the
first write (sent with version 0) creates the set.

### Player: `player.trainingTeams.*`

Signed in (`protectedProcedure`). `personId` (optional) is a junior the
caller is the verified guardian of; it defaults to the caller.

| Procedure     | Kind     | Input                     | Output                                                                                                                                                                                                                                                                                                      | Other errors                           |
| ------------- | -------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `openTryouts` | query    | `{ programId? }`          | `{ items: OpenTryout[] }`: open, not over, in the clubs of the caller or their juniors (or of one program), plus any they are on; `people[]` says who is signed up                                                                                                                                          |                                        |
| `signUp`      | mutation | `{ tryoutId, personId? }` | `OpenTryout` (repeat is a no-op)                                                                                                                                                                                                                                                                            | `CONFLICT` sign-up closed              |
| `withdraw`    | mutation | `{ tryoutId, personId? }` | `OpenTryout`                                                                                                                                                                                                                                                                                                | `CONFLICT` attendance already recorded |
| `myResults`   | query    | none                      | `{ items: ResultCard[] }` for the caller and their juniors; `state` `sealed` (no team) / `opened` (with `teamId`) / `not-placed`; `timezone` is the program's                                                                                                                                               |                                        |
| `openResult`  | mutation | `{ resultId }`            | `Reveal`: `{ outcome: "made", team: TeamPage, firstPractice? }` or `{ outcome: "not-placed", note, nextProgram?: { programId, title, href? }, club?: { slug, name } }` (`href` only when the program's public offering page exists; `club` only when the club can be messaged, for `messaging.contactClub`) |                                        |
| `teamPage`    | query    | `{ teamId, personId? }`   | `TeamPage` with `resultId` when that person's result put them on it ("Replay the reveal")                                                                                                                                                                                                                   | `NOT_FOUND` not on the team            |
| `notices`     | query    | none                      | `{ items: Notice[] }` newest 50                                                                                                                                                                                                                                                                             |                                        |
| `readNotice`  | mutation | `{ noticeId }`            | `{ read }`                                                                                                                                                                                                                                                                                                  |                                        |

No player output has a field for a score, an average score, a tryout note or
a change note, and tRPC parses every output with its schema; a test walks the
player schemas and every player output to prove it.

## For the UI packages

- **HQ** (`/training/programs/[programId]/tryouts` and `/teams`): call
  `operator.trainingTeams.*` with the active organisation. Keep the latest
  `draft.version` and send it with every write; on `outcome: "stale"` replace
  the local draft with the returned one and tell the person it changed. Show
  `publishCheck.problems` in the Publish dialog; send the not-placed choice
  with `publishNow` / `schedulePublish`. Pick the schedule time in
  `draft.timezone` and send the instant. After publishing, the same builder
  calls `placePlayer` (add), `movePlayer`, `unplacePlayer` with `note`
  (remove) and `setCoach` / `removeCoach`, one at a time with a confirmation;
  `changes` lists them. Colours are the eight keys in
  `trainingTeamColourKeys` (`night`, `tide`, `reef`, `kelp`, `dune`,
  `hardwood`, `dusk`, `slate`); map them to Tideline tokens in the UI.
- **Player** (native and web): `openTryouts` on the program / club page,
  `signUp` / `withdraw` (with `personId` for a junior), `notices` for the
  in-app list, `myResults` for the sealed cards, `openResult` for the reveal
  (and the replay), `teamPage` for "Meet your team". The push deep link is
  `duna://teams/results/<resultId>`.
- **Pro**: `operator.trainingTeams.myTeams`.
- **Demo mode** (`usesDemoData()`): fixtures in
  `@duna/core/demo/training-teams`, on the training-programs demo's active
  program "Fall competition build" (`trainingTeamsDemoIds.program` =
  `trainingProgramsDemoIds.activeProgram`), so HQ's program pages and the
  teams agree. Tryout `…002` (27 signed up, 24 attended), an upcoming
  "second look" tryout `…003` for the sign-up screen, set `…004`, Tide `…010`
  (head coach Maya Rivera, assistant Theo Park, 10 players including the
  demo player Mara Lewis) and Swell `…011` (head coach Alex Chen, 9 players),
  8 unplaced (5 attended, 3 absent). The operator sees the draft (version 7).
  Writes save nothing and, like the other demo domains, answer `saved` one
  version on from the one sent, so a second change never reads stale; only a
  version below 7 is `stale`. `publishNow` answers the published state. The
  demo player sees the published result `…030`, sealed until `openResult`,
  and an older "Summer elite" result `…031` where they were not placed (the
  club's note, the next step "Spring juniors", the club to message).

## Registration and invitations (migration `0159_tryout_invitations`)

Owner's ask, 2026-12-22: a family registers an athlete, signs the waiver as
parent or guardian, says which program they hope for, pays the fee and gets
the date; then accepts or declines the team, and over cost or travel is
offered a lower team when it has room.

**A tryout's terms**, all optional: a fee, a number of places, a birth date
range, one of the club's waivers, and further programs a family can choose as
their interest. With any of them `OpenTryout.needsRegistration` is true and
`signUp` gives way to `player.trainingTeams.register`.

- **Register** checks, in words the family can act on: sign-up open, the birth
  date, places, the waiver signed for this player, and that a verified
  guardian acts for a junior (a junior can't register themself). Without a
  fee it confirms at once. With one it holds the place for 35 minutes and
  returns the page that takes the payment.
- **A paid place is never lost**: money that lands after the hold still
  registers the player, over the limit if it must. A lapsed hold frees its
  place on its own, with no sweep. Model: `TryoutRegistration.tla`.
- **Refunds are the club's**: withdrawing, removing a player and cancelling a
  tryout don't move money. Staff refund the order in Money.
- **Asking to accept** is a choice on the team set, made before publishing,
  with an optional last day to answer. After publishing only the last day can
  change. A player who has not answered keeps their place on the team.
- **Declining** takes a reason. For `cost` and `travel`, `stepDown` answers
  with the team staff named as "Team to offer instead", only while that team
  has room; `declineInvitation` with `takeTeamId` checks the room again and
  moves the player in one step. Model: `TeamInvitation.tla`.
- **Screens**: HQ's tryout form and builder; the web page
  `/app/teams/tryouts/[tryoutId]`; the answer at the end of the reveal on the
  web and in the Player app. The Player app opens the web page to register.
- **Demo**: a second tryout `…005` with a fee, a waiver and two programs; the
  sealed result asks for an answer and offers Swell. Nothing is charged.

### Not built in this package

- Screens (HQ tryouts and builder, Player sign-up / notices / sealed card /
  reveal / not placed / moved notice / team page, Pro My teams): the UI
  packages.
- "Suggest teams" from scores, a team message thread,
  alternates / waitlist, uniform numbers, public rosters, sharing a "Made the
  team" card (comes with the share system).
- A people search for "add a player by hand": the UI uses the existing club
  people search and sends the `personId`.

## Decisions taken (owner's open decisions, defaults applied)

1. Not placed: the club's note or "do not notify", chosen at publish.
2. Tryout fee: optional, per tryout (none in v1; added 2026-12-22).
3. Team colours: a fixed palette of eight, no Solar.
4. A player is on at most one team in a program (database constraint).
5. Publishing does not open a team message thread.
6. Who may publish: owner, manager, and the program's lead coach. The same
   people run tryouts and the builder ("program-manage").

Further calls made while building, open to the owner:

- Quiet notices (moves, coach changes) are in-app only, never pushed.
- Removing a player after publishing notifies nobody; the club talks to the
  family. The removal note is staff-only.
- Teams cannot be created or deleted after publishing.
- Open tryouts are listed for programs that are not cancelled or archived
  (a draft program can hold tryouts before its season starts).
