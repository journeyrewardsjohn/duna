# Arrival: check in when you get there, and who is on the way (ARRIVAL)

The Player app notices you have arrived and offers to check you in; coaches
and tournament directors see who is on the way. The owner's ask, 1 December
2026: "use our app and geolocation to also prompt for auto-check-in … Popping
a sheet saying 'It looks like you've arrived, check-in now?' and if any
payment is owed, prompting for payment before they can check-in and maybe
signing of waivers", "help update the coaches if players are on their way
with ETAs", "Keep location opt-in of course … have a screen that introduces
WHY we ask for it", "Location does not need to be kept after it ends."

It builds on [check-in.md](check-in.md): the same matches, windows, blockers
and attendance writers. This page is what location adds.

| Piece                            | Where                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| Shared rules (pure)              | `packages/core/src/arrival.ts`                                                        |
| Tables                           | `packages/db/src/schema/arrival.ts`, `schema/check-in.ts` (migration `0135_arrival`)  |
| Check-in by arrival              | `packages/api/src/services/check-in/index.ts` (`selfCheckIn`)                         |
| Switches, ETA, boards, nearby    | `packages/api/src/services/arrival`, `routers/arrival.ts`, `contracts/arrival.ts`     |
| Retention run                    | `apps/web/app/api/cron/arrival-retention` (every 15 minutes)                          |
| Player: intro, settings, sheet   | `apps/player/src/features/arrival`                                                    |
| Pro: Who's coming, team arrivals | `apps/pro/src/features/session/WhoIsComingCard.tsx`, `features/live/TeamArrivals.tsx` |
| HQ: desk arrivals, club switches | `apps/hq/components/events/desk-arrivals.tsx`, `components/check-in/scan-station.tsx` |

## What is collected, what is kept, and for how long

| Thing                                      | Leaves the phone?                                                                                           | Kept by Duna                                                   | Until                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------- |
| The phone's position at a check-in         | Yes, once, with `player.checkIn.self`                                                                       | **Not kept.** Compared with the club's place and dropped       | The request ends                                                          |
| The arrival fact                           |                                                                                                             | `check_ins`: who, what, when, place id, `method = 'arrival'`   | As any check-in                                                           |
| "On the way, about N minutes" / "arrived"  | Yes: a bucket (5, 10, 15, 20, 30, 45, 60) or "arrived"                                                      | `arrival_etas`: one row per person per commitment, overwritten | The commitment ends (next read or the 15-minute run), or sharing goes off |
| The position used to work out that ETA     | **No.** The estimate is made on the phone                                                                   | Nothing                                                        |                                                                           |
| The town-sized area for nearby suggestions | Yes: a quarter-degree cell (about 25 km), never a position                                                  | `nearby_areas`: one row per person, overwritten                | The switch goes off, or 30 days without a report                          |
| The three switches                         | Yes                                                                                                         | `location_preferences`, each change in the audit log           | The account                                                               |
| What the Lock Screen summary last said     |                                                                                                             | `arrival_activity_updates`: two counts and a time per session  | The session ends                                                          |
| On the phone                               | Today's commitments, what was offered, the last ETA sent, one last position (to tell travelling from still) | AsyncStorage on the device only                                | The day's plan is empty, or location is turned off                        |

There is no location history anywhere. ETA and area reports are deliberately
**not** written to the audit log: a row per report would be that history.
Logs carry counts and outcomes only (`arrival.eta.reported`,
`checkIn.arrival.refused`, `arrival.nearby.reported`): no position, cell,
name or id of a person.

## Who sees what

| Viewer                                                | Sees                                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| The coach(es) running that session                    | Who's coming for **their** sessions: here, on the way (minutes), no signal, not sharing |
| Front desk, manager, director, owner                  | The same for any session; team arrivals for an event                                    |
| The person's verified guardian                        | The junior's commitments and latest ETA in the guardian's own app                       |
| Scorekeeper, accountant, other coaches, other players | Nothing (`FORBIDDEN` / `NOT_FOUND`)                                                     |
| Public pages, the website, search                     | Nothing. No public procedure reads these tables                                         |

Nobody sees a map or a position, at any time. No arrival output carries
money or health; a coach and a scorekeeper are tested for it. A junior is
first name and last initial on every board, as on check-in. What someone
owes is said only by `player.checkIn.self` to that person (or to their
guardian when the guardianship may approve spending).

## The switches and their defaults

Three independent switches per person (Player › Account › Location):

| Switch             | Does                                                                      | Default |
| ------------------ | ------------------------------------------------------------------------- | ------- |
| Arrival check-in   | Offer a check-in when the phone arrives at a club the person is booked at | Off     |
| Share my ETA       | Coach, desk and guardian see minutes away in the hour before              | Off     |
| Nearby suggestions | Games, open play and events near the town the phone is in                 | Off     |

All off until the person turns them on: location is opt-in. Duna's intro
screen presents the three together, ticked for the feature the person asked
for, so the usual path turns on what they choose in one go. Turning a switch
off takes effect at once and deletes what it shared (their ETAs; their
area).

**Juniors** have the same switches on their own account, and their verified
guardian sees and changes them from the guardian's own app (a section per
junior on the same screen).

| Age                           | Arrival check-in, Share my ETA                                   | Nearby suggestions          |
| ----------------------------- | ---------------------------------------------------------------- | --------------------------- |
| Under 13                      | Off until a guardian turns them on; the junior may turn them off | Never, for anyone           |
| 13 to 17                      | The junior or a guardian                                         | Only a guardian turns it on |
| No birth date, marked a minor | As 13 to 17                                                      | As 13 to 17                 |

A junior checks in **by arrival only** (never by a tap alone), and only
while arrival check-in is on for them. A guardian's phone can run the same
sheet for the junior (`forPersonId`): check in, pay and sign.

## Asking for location: two steps, each explained first

1. **Duna's screen** ("Arrive and you're in") before the system is ever
   asked: check in the moment you arrive; your coach knows you are on the
   way; games near you. It says what is shared and with whom, and that each
   part can be switched off in Account. The three switches are on it.
   "Not now" closes it and nothing is asked.
2. The system's **While Using the App** question.
3. Later, and only when a feature that works in the background is on:
   **Duna's second screen** ("Works with Duna closed": only today's places,
   low-power location, nothing stored), then the system's **Always**
   question. "Not now" there is remembered and it is not shown again.

Declined is respected. After a system "Don't Allow" the app never asks
again: the screens say so and offer the way to system Settings. There is
**one reminder at most**, ever, per device: a small dismissible card on a
day the person has something to check in to. With While Using only,
everything works while the app is open; with nothing, the booking's "Check
in" still works where the club allows a tap, and otherwise says to see the
desk.

Purpose strings (`apps/player/app.json`) say the same in plain words.

## Arrival

- `player.arrival.today` lists what the person (and each junior) has on
  near now, with the club's places (map points of the club's own venues) and
  radius.
- With Always, the app registers **iOS region monitoring** for those places:
  one region per place, soonest first, **at most 8**, never under 100 m.
  Each sync replaces the whole set, so yesterday's places are removed, and
  with nothing on today monitoring stops. The server lists nothing further
  than six hours ahead.
- On entering a region inside the check-in window the app posts a **local
  notification** and, in the app, the sheet: "It looks like you've arrived.
  Check in now?" with the session, time and court. With While Using only,
  the same happens when the app is opened at the club.
- One tap calls `player.checkIn.self` with a fresh high-accuracy position.

### What the server checks

A self check-in is accepted only when all of these hold:

1. The club allows that way in. **By arrival** (`arrivalCheckIn`, default
   **on**) or **by a tap alone** (`selfCheckIn`, default **off**). Both are
   switches on the HQ scan station; `arrivalRadiusMeters` (default 150,
   50 to 1000) is set through `operator.checkIn.setSettings`.
2. The person is booked on the thing and the club's time window holds.
3. Nothing blocks it: payment, waiver, a lapsed membership.
4. By arrival: the position is at most **120 seconds** old, accurate to
   **100 m** or better, and within the radius of the thing's place (or, when
   the thing names no place or the place has no map point, of any of the
   club's places).

What blocks is answered **before** the position is judged, so someone can
pay and sign on the way. The order is always **payment, then waiver, then
check in**; the sheet shows the steps as a ladder and each step can be left
and resumed (the sheet asks the server again every time).

- **Payment**: the amount is the server's. A court booking opens the native
  payment sheet for the server's quote (`resumeCourtBookingCheckout`, with
  the taxed total confirmed first). Other kinds have no pay-from-here
  procedure yet: the sheet names the amount and opens Plans (see Open
  decisions).
- **Waiver**: the club's existing signing page, in the in-app browser; a
  guardian signs for a junior there as today.

Refusals added to `todo[].code`: `NOT_AT_THE_PLACE`, `LOCATION_NOT_FRESH`.
Every check-in is idempotent and audited as before; the idempotency record
excludes the position.

### The limits, honestly

This is a convenience check, not proof of presence. A phone can be made to
report any position (a jailbroken phone, a developer setting, a modified
app), and Duna has no way to detect that from a position alone. The radius
also cannot tell the car park from the court. So: the club chooses whether
to allow it, every check-in by arrival is recorded as such on the ledger
and in the audit log (`method = 'arrival'`), it appears in the desk's
"Checked in today" list like any other, and staff can always check someone
in or correct attendance. Nothing of value is released by an
arrival check-in: it never creates or waives a charge.

## On the way (ETA)

- From **60 minutes before** a commitment starts until it ends, when Share
  my ETA is on. Before that nothing is sent.
- The phone estimates a travel time from the straight-line distance to the
  place (the last 650 m on foot, the rest at town driving speed plus four
  minutes to park) and sends the **bucket** at or above it: 5, 10, 15, 20,
  30, 45 or 60 minutes, or "arrived" inside the radius. Further than about
  75 minutes away it sends nothing.
- Battery: no continuous GPS. Region monitoring is the system's. Moves come
  from the lowest-power location updates the system offers (cell and Wi-Fi
  accuracy, a 500 m filter, paused by the system when still), running only
  while a commitment is within the horizon or nearby suggestions are on.
  Nothing is sent when the phone has moved under 250 m since the last
  report, or when the bucket has not changed.
- The server keeps the latest value only and refuses one for something the
  person is not booked on.

The earlier per-trip "Share trip ETA" card on a calendar session still works
and its signals appear on the same board.

## Coach and director views

- **Pro › a session › Who's coming**: sorted by arrival. A group of nine or
  more leads with one line ("14 of 20 here, 3 on the way, next in about 5
  min") and the people still to come; "Show everyone" opens the rest.
- **Lock Screen** (Live Activity) for the coach's session: the summary line.
  It is updated only when the number here or the next arrival changes and
  **at most once a minute** (`arrival_activity_updates`); a change held back
  goes out with the next one. Calendar sessions are pushed by the server
  with the app closed; catalog sessions update while Pro is open.
- **Player**: a Live Activity for your own next commitment within the hour
  (time, court if known, "You're here. Check in" on arrival), for people who
  already turned Live Activities on.
- **Event desk (HQ and Pro › Courts)**: per division "teams here / on the
  way / not yet", the missing teams first, and "Ready to start" when every
  team of a pool (or of a first-round match) is **checked in**. A team is
  here only when every member is checked in. "Message … about check-in"
  drafts a message naming the missing teams through the existing path
  (`operator.live.messageEntrants`): a Send review a person confirms.

## Nearby suggestions

On opening the app, and at most **twice a day** in the background with
Always (on a move, never on a timer), the phone sends its cell. The server
keeps the latest, answers with open games (next 36 hours), open play and
events (today and tomorrow) within 30 km of the cell's middle, and says
whether to show **one** notification: only when the area differs from the
last one, once per area per local day, never in the person's quiet hours and
never with nothing to show ("You're in San Diego: 2 games, 1 open play
session near you"). The town's name comes from Duna's own places near the
cell. Never for under 13; for an older junior only if a guardian turned it
on.

## App Store privacy ("nutrition label") entries

For **Duna (Player)** in App Store Connect, App Privacy:

| Data type        | Collected | Linked to the person | Used for tracking | Purposes                                                        |
| ---------------- | --------- | -------------------- | ----------------- | --------------------------------------------------------------- |
| Precise Location | Yes       | Yes                  | No                | App Functionality (check-in by arrival)                         |
| Coarse Location  | Yes       | Yes                  | No                | App Functionality; Product Personalization (nearby suggestions) |

Notes for the reviewer: Precise Location is sent once per check-in and not
stored; Coarse Location is a city-sized area, latest only. Background
location (`UIBackgroundModes: location`) is used for region monitoring of
the day's booked places and low-power updates; both screens that precede
the system prompts are in the app at Account › Location › "What Duna uses
location for". **Duna Pro**: no change (its location use is the coach's own
optional trip sharing, as before).

## Open decisions (defaults chosen)

| Decision                            | Default                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Under 13                            | Arrival check-in and ETA off until a guardian turns them on; nearby never                                                                              |
| 13 to 17                            | May turn arrival check-in and ETA on themselves; nearby only by a guardian                                                                             |
| Club default                        | By arrival on; by a tap off; radius 150 m                                                                                                              |
| ETA horizon                         | 60 minutes before the start, to the end                                                                                                                |
| ETA precision                       | Buckets 5 to 60; nothing beyond about 75 minutes; estimated on the phone (no routing service)                                                          |
| Evidence                            | 120 seconds, 100 m accuracy                                                                                                                            |
| Large group                         | Nine or more                                                                                                                                           |
| Nearby                              | Quarter-degree cell; 30 km; two background checks a day; one notice per area per day; kept 30 days idle                                                |
| Reminder                            | One, ever, per device                                                                                                                                  |
| Paying from the sheet               | Court bookings in the app; other kinds open Plans. A pay-what-is-owed procedure for every kind is the next step                                        |
| Messaging missing teams             | A draft to the whole division naming the missing teams (the message path has no "these teams only" audience yet)                                       |
| Low-power moves                     | Expo's location module has no significant-change service; lowest accuracy with a distance filter is the closest. A small native module would be better |
| The coach's own trip sharing in Pro | Kept as it was (calendar sessions), as a second action on Who's coming                                                                                 |
| Android                             | The same code paths; background location and geofencing on Android were not exercised                                                                  |

## Not verified without a phone in a real place

Unit and in-memory database tests cover the rules. These need a device:

- Region monitoring waking the app and posting the notification.
- The two system prompts appearing in order after Duna's screens.
- The low-power moves task reporting an ETA, and its battery cost.
- The Live Activities (start, update on arrival, the coach's summary push).
- The native payment sheet opened from the arrival sheet.
- The background nearby check and its notification.

### Field test (about 30 minutes, two phones)

1. HQ › Schedule › Check-in: confirm "Members check in by arrival" is on.
   Make sure the club's place has a map position.
2. Player phone: book something starting in about 40 minutes. Account ›
   Location › turn on Arrival check-in: Duna's screen appears first, then
   "While Using", then Duna's second screen, then "Always". Turn on Share my
   ETA.
3. Pro phone (the session's coach): open the session, "Put who's coming on
   the Lock Screen".
4. Travel towards the club from at least 2 km away with the Player app
   closed. Expect the coach's board to show "on the way, about N min" and
   the Lock Screen line to change no more than once a minute.
5. Arrive. Expect a notification, then the sheet naming the session and
   court. Tap Check in. Expect the success haptic, "Checked in" on the
   coach's board, and the entry in HQ's "Checked in today".
6. Repeat with something unpaid and a required waiver: the sheet shows
   Pay, then Sign, then checks in. Close it halfway and reopen from the
   booking's "Check in".
7. From home, tap "Check in" on a booking: expect "Not at the club yet".
8. After the session ends, check that the board no longer shows minutes.
9. Turn Share my ETA off and confirm the board says "Not sharing".
