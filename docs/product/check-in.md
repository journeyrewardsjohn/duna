# Smart check-in (CHECKIN)

One scan of a member's pass checks them in to the right thing. The owner's
ask, 1 December 2026: "a barcode scanner or NFC of our membership passes to
check people in for their matches or practices, etc. intelligently. Including
coaches potentially checking in. … look up that member's events or membership
and then pop something in Duna HQ web".

What is built: the pass code, two procedures every surface shares (`resolve`
and `confirm`), the scan station in HQ, a scan anywhere in HQ, the Pro
scanner on the same calls, and the server half of self check-in. NFC is not
built; what it would take is at the end.

| Piece                  | Where                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| The code               | `packages/core/src/pass-code.ts`, `packages/api/src/services/check-in/pass.ts`                |
| Scanner-speed capture  | `packages/core/src/scan-capture.ts`                                                           |
| Rules (pure)           | `packages/api/src/services/check-in/model.ts`                                                 |
| What a scan can match  | `packages/api/src/services/check-in/candidates.ts`                                            |
| Resolve, confirm, self | `packages/api/src/services/check-in/index.ts`, `routers/check-in.ts`, `contracts/check-in.ts` |
| Tables                 | `packages/db/src/schema/check-in.ts` (migration `0134_check_in`)                              |
| Scan station           | `apps/hq/app/(next)/(hq)/schedule/check-in`, `apps/hq/components/check-in`                    |
| Pro scanner            | `apps/pro/src/features/checkin`                                                               |
| Demo people            | `packages/core/src/demo/check-in.ts`                                                          |

## The code

Every pass a person holds (the card in the Player app's wallet, the web
wallet, the Apple Wallet file) carries one QR code. It names the **pass** and
nothing else: no name, no email, no member number, no membership. Everything a
scan means is decided by the server at the moment of the scan.

```
DP1 <key:26> <window:6> <signature:13>        48 characters, no separators
DP17ZK3M9QW2X4N8RTV5B6C0DEFGH000000A1B2C3D4E5F6G
```

- `DP1`: the format marker.
- `key`: the pass. 130 random bits. `member_passes.pass_key`.
- `window`: when the code was drawn, in 30-second steps since 1970; `000000`
  for a code that never changes.
- `signature`: HMAC-SHA-256 of `DP1|key|window` under that pass's own secret
  (`member_passes.signing_secret`, never sent anywhere), first 65 bits.

Every character is Crockford base 32 in capitals (`0-9`, `A-Z` without `I`,
`L`, `O`, `U`). That is deliberate: QR alphanumeric mode, a keyboard-wedge
scanner and a person reading it aloud all carry it unchanged, and Caps Lock
does not matter. No server key or environment variable is involved: each pass
signs with its own secret from the database.

**Rotating-safe.** The app's card is drawn fresh each time it loads, with the
current window. A wallet file cannot redraw itself, so it carries the static
window. The server reads the window as a fact, not a gate: `resolve` answers
`codeFreshness` (`fresh` within 90 seconds, `stale`, `static`, or `legacy`),
and **an old screenshot still resolves to the person**. The desk sees "Old
code (a screenshot?)" on the card. A later package may refuse stale codes per
club without changing the format.

**Revocable.** `operator.checkIn.replacePass` retires the pass (who, when and
why are kept), rotates the earlier credential and issues a new pass. Every
code of the old pass answers `pass-revoked` from then on; a forged or unknown
code answers `not-found`, the same as a bad signature.

**The earlier credential keeps working.** `duna:member:v1:<token>` (the static
`people.membership_qr_token`) and a typed six-character member number still
resolve, as `legacy`. `player.memberCard` and the Apple Wallet route now
return the new code in the same `credentialPayload` field, so the Player app,
the web wallet and the wallet file moved onto it with no screen change.
`operator.scanDunaMember` (the old one-step scan) still exists for older Pro
builds.

## The two calls

Both are `operator.checkIn.*`, need `sessions:read`, and are narrowed by the
service (see Roles). Both answer from fixtures in demo mode.

### `resolve`

```
input   { code | personId, placeId?, at }
output  { outcome, person?, membership?, codeFreshness?, matches[], canOverride,
          canBook, settings, resolvedAt }
```

`code` is whatever the scanner or camera sent, prefixes and suffixes included.
`at` is when the scan happened on the device (refused when more than 24 hours
old or 5 minutes ahead: `BAD_REQUEST`). `resolve` is a mutation only so that a
code never travels in a URL; it writes nothing.

| `outcome`              | Meaning                                                        | Person returned |
| ---------------------- | -------------------------------------------------------------- | --------------- |
| `matched`              | `person`, `membership` and ranked `matches` (possibly empty)   | yes             |
| `not-found`            | Not a Duna pass, an unknown pass or a bad signature            | no              |
| `pass-revoked`         | The pass was replaced                                          | no              |
| `not-at-this-club`     | A real pass whose holder has no relationship with this club    | no              |
| `not-on-your-sessions` | A coach scanned someone who is on none of the coach's sessions | no              |

A Duna pass is Duna-wide, so a club learns who someone is only when that
person has something to do with the club (a booking, a membership, a place on
the club's list, or a staff role).

`person`: `id`, `displayName`, `photoUrl?`, `isJunior`. **A junior is first
name and last initial, with no photo, for every role**: the card is on a desk
screen other members can see, and today's list stays on it.

`membership.state`: `active`, `lapsed`, `none` or `staff`, with the plan name.

Each match: `target { kind, id }`, `label`, `title`, `startsAt`, `endsAt`,
place and court where known, `role` (`player` or `coach`), `booked`, `state`
(`ready`, `blocked`, `checked-in`), `blockers[]` and `payment?`.

### What a scan can match

| `target.kind`     | What it is                                                  | Written by                      |
| ----------------- | ----------------------------------------------------------- | ------------------------------- |
| `catalog-session` | A session, lesson or class from Offerings they booked       | `recordParticipationAttendance` |
| `session`         | An event entry, open play or programme session they joined  | `recordSessionAttendance`       |
| `court-booking`   | A court booking they are on                                 | `recordActivityAttendance`      |
| `match`           | A match on the club's courts                                | `recordActivityAttendance`      |
| `member-entry`    | Open play running now that they did not book (members only) | the arrival ledger (see below)  |
| `staff-arrival`   | A coach arriving for the sessions they run today            | `staff_arrivals`                |

Attendance is written **only** by the writers that already owned each kind.
`confirm` chooses the writer, then adds one row to `check_ins` (the arrival
ledger: who, what, when, which surface, who recorded it, any override) and one
to the audit log. The ledger is what the desk's "today" list reads and what
makes a second confirm a no-op; it is the only record of a `member-entry`,
because a visit without a booking has no attendance row to write. The one
change to an existing writer: `recordParticipationAttendance` takes an
optional `opensAt`, so an arrival can be recorded inside the club's window
before the start (everyone else still marks attendance from the start).

"Open play their membership covers" means: an open-play session is on, the
person did not register for it, and they hold an **active membership at this
club**. Membership tiers carry their benefits as free text today, so Duna
cannot tell which plans include open play; any active plan counts. Someone
with a lapsed plan sees it blocked; someone with no plan is not offered it.

### The window

Default: **from 60 minutes before the start until the end**, both ends
included. A club changes it with `operator.checkIn.setSettings`
(`opensMinutesBefore` and `closesMinutesAfterEnd`, 0 to 240 each). Things that
start within 6 hours are listed as `too-early`; things that ended within 2
hours as `too-late`; anything further away is not listed. A coach's arrival
has no window: it counts for the club's local day.

### Blockers

| Code                | When                                                                                   | What the card offers                                          |
| ------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `payment-owed`      | The order is unpaid, the court share is unpaid, or the entry is to be paid at the desk | "Take payment" opens the booking in Schedule (roles that may) |
| `desk-hold`         | The same, said to a role that may not know about payments                              | "Send them to the desk"                                       |
| `waiver-unsigned`   | A required waiver has no valid signature                                               | A QR of the existing signing page, for the member's own phone |
| `membership-lapsed` | The offering needs a membership, or open play on a lapsed plan                         | Their memberships in People                                   |
| `too-early`         | Before the window                                                                      | When it opens                                                 |
| `too-late`          | After the window                                                                       | Nothing                                                       |

"Not booked on anything" is not a blocker: it is `matched` with no matches,
and `canBook` says whether the role may open Schedule's existing "New
booking" (the walk-in flow). Check-in never creates a charge.

### Ranking

The best match is `matches[0]`:

1. Ready, then blocked, then already checked in.
2. Among blocked: only the clock in the way before a real blocker.
3. Something they booked (or coach) before open play they could walk in to.
4. At this desk's place before anywhere else, when `placeId` was sent.
5. Nearest start to the scan; something already under way counts as now.
6. A coach's arrival before a booking.
7. The id, so the order never flickers.

### `confirm`

```
input   { personId, target, override?: { reason }, placeId?, at, surface, method,
          idempotencyKey }
output  { status: "checked-in" | "already-checked-in" | "refused", target,
          checkedInAt?, refusal?: { code, message, blockers[] } }
```

`confirm` resolves again on the server and never trusts what the screen saw.

| Refusal code           | When                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `BLOCKED`              | Something blocks and no override reason came with it                                  |
| `OVERRIDE_NOT_ALLOWED` | A reason came, but the role may not override (a coach)                                |
| `TARGET_NOT_AVAILABLE` | The person is not on that thing, it is not near in time, or the coach does not run it |

An override needs a reason of 3 to 300 characters, is allowed to staff who
manage sessions, and is stored on the ledger row and in the audit log
(`check-in.confirmed_with_override`). It moves no money. Thrown errors:
`FORBIDDEN` (role), `BAD_REQUEST` (scan time), `NOT_FOUND` (no such person),
`CONFLICT` (the same idempotency key with a different request).

**Idempotent**: the same key replays the first answer; a new key for someone
already checked in answers `already-checked-in` and writes nothing. A refusal
is also replayed, so a screen uses a new key for each press and the same key
only to retry a call that did not arrive.

### The other procedures

| Procedure                      | For                                                       | Who                         |
| ------------------------------ | --------------------------------------------------------- | --------------------------- |
| `operator.checkIn.today`       | The club's check-ins for its local day, newest first      | desk: all; coach: their own |
| `operator.checkIn.search`      | Find someone at this club by name or member number        | desk                        |
| `operator.checkIn.settings`    | The window, auto-confirm, self check-in                   | desk and coach              |
| `operator.checkIn.setSettings` | Change them (audited)                                     | desk                        |
| `operator.checkIn.replacePass` | Retire a lost or stolen pass (audited, `confirmed: true`) | desk                        |

## Roles

| Role                    | Resolve and confirm                                            | Money on the card         | Override | Take payment |
| ----------------------- | -------------------------------------------------------------- | ------------------------- | -------- | ------------ |
| Owner, Director         | Anyone                                                         | The amount owed           | yes      | yes          |
| Manager                 | Anyone                                                         | The amount owed           | yes      | no           |
| Front desk              | Anyone                                                         | "Payment owed", no amount | yes      | yes          |
| Coach                   | People on sessions the coach runs, and the coach's own arrival | "Payment owed", no amount | no       | no           |
| Scorekeeper, Accountant | Refused (`FORBIDDEN`)                                          | nothing                   | no       | no           |

"Desk" above is `sessions:write`; a coach is `sessions:read` with
`members:read`. Money follows [money-visibility.md](money-visibility.md):
`matches[].payment` is registered in `MONEY_PATHS.checkInResolve`, the amount
needs `payments:read` or `payments:write`, and a role with no payment scope at
all is told `desk-hold` instead of that money is owed. "Take payment" needs
`payments:collect` and `sessions:write`, as the desk payment itself does.
Health never appears. A junior's check-in sends nothing to anyone: no
procedure here sends a message. Logs carry counts and outcomes only
(`checkIn.scan.resolved`, `checkIn.arrival.confirmed`): no code, name or id.

## Coaches

A coach's pass resolves to one `staff-arrival` match ("Coaching 3 sessions
today") when they run a session at the club that local day. Confirming it
writes one `staff_arrivals` row per coach per club per day, with the sessions
they run as known at that moment, who recorded it and where. It appears in
the club's today list with a Coach chip. A coach can mark themselves arrived
from the Pro scanner; the desk can do it from the station.

## The scan station (HQ)

`/schedule/check-in`: from Schedule's header (at every width), or "Check-in" in the command
palette. Made for a tablet or a laptop at the desk, and it works at phone
width.

- **Scanner.** A USB or Bluetooth scanner is a keyboard: it types the code
  and presses Enter. The page listens on the whole window, so nothing needs a
  click; "Ready to scan" says so. See Scanner input below.
- **Camera.** "Use this device's camera" gives the reason first (only to read
  pass codes; nothing is recorded; no picture leaves the device), then the
  browser asks. It uses the browser's own `BarcodeDetector` where there is
  one and Duna's own small reader elsewhere
  (`apps/hq/components/check-in/qr-decode.ts`: no service, nothing loaded).
  Denied, no camera and failed-to-start each say what to do.
- **A name.** The search box finds people at this club; a code typed or
  pasted into it is looked up on Enter.

The result card arrives within a second: the person, the best match with one
large "Check in" ("Mark arrived" for a coach), anything in the way with what
to do, and "It could also be" for the rest. Colour and sound say one of three
things, always with words and an icon: checked in (green, two rising notes),
needs attention (amber, the same note twice), not found (red, one falling
note). "Sounds" mutes them on that device.

**Auto-confirm** ("Check in by itself") is a club setting, **off by
default**. When on, a scan with exactly one ready match checks in after a
visible 3-second countdown with a Stop button.

**Offline or unreachable**: the card says it cannot check in right now and
keeps the scan (in memory, on that page). "Try again" sends it, and it is
sent by itself when the device is back online. Nobody is checked in until
Duna answers.

### A scan anywhere in HQ

With HQ open on any screen, a scanner that types a pass code opens a sheet
with the same card. It is mounted in the shell for roles that may check in,
and is off on the station itself.

### Scanner input

`createScanCapture` answers a scan only when the characters contain a Duna
pass code **and** every character arrived within 50 ms of the one before.
Scanners send a character every 1 to 30 ms; nobody types 40 random characters
without a longer pause. So ordinary typing and shortcuts are never captured,
and nothing is captured while a field has focus. Symbology prefixes (`]Q1`),
suffixes, Tab, Shift and Caps Lock are tolerated; a scanner that sends no
Enter still works because the code has a fixed length. A scanner's Enter is
swallowed so it cannot press whichever button has focus.

## Pro

Duna Pro's Check in screen (`apps/pro/src/features/checkin`) reads a pass with
the same `resolve` and `confirm`. Exactly one ready match checks in without
another tap; several ask "Where is … checking in?"; a blocked one shows the
person, the match and what is in the way in words ("Not checked in yet"). A
coach checks in the players on their own sessions and themselves; overrides
stay on the desk. Registration codes and spectator tickets are unchanged.

## Self check-in: `player.checkIn.self`

A member checks themselves in from their own phone: the Player app's arrival
sheet calls it ([arrival.md](arrival.md)), by arrival (with the phone's
position) or, where a club allows it, by a tap alone.

```
input   { organizationId, target?, placeId?, at, arrival?, forPersonId?,
          idempotencyKey }
output  { status: "checked-in" | "already-checked-in" | "choose" | "refused",
          target?, title?, checkedInAt?, by?, matches[], todo[] }
```

It runs the same matching and the same writers as the desk, as the member,
with nothing overridable and no coach arrival. Without `target` the server
chooses when exactly one thing is ready and answers `choose` (with the ready
matches) when there are several. A refusal lists what to do first in `todo`,
most important first:

| `todo[].code`       | Carries                             | The member does                                               |
| ------------------- | ----------------------------------- | ------------------------------------------------------------- |
| `SELF_CHECK_IN_OFF` |                                     | Checks in at the desk                                         |
| `NOT_BOOKED`        |                                     | Books, or asks the desk                                       |
| `PAYMENT_OWED`      | `target`, `amountMinor`, `currency` | Pays (their own amount is theirs to see)                      |
| `WAIVER_NEEDED`     | `target`, `url` to sign             | Signs                                                         |
| `MEMBERSHIP_LAPSED` | `target`                            | Renews                                                        |
| `TOO_EARLY`         | `target`, `opensAt`                 | Waits                                                         |
| `TOO_LATE`          | `target`                            | Nothing                                                       |
| `ASK_THE_DESK`      |                                     | A junior's own account: a coach or the desk checks juniors in |

| `NOT_AT_THE_PLACE` | | Checks in on arriving, or at the desk |
| `LOCATION_NOT_FRESH` | | Tries again outdoors, or at the desk |

Two club settings decide the way in: `arrivalCheckIn` (**on** by default:
`arrival` carries the phone's position, which the server checks against the
place and then drops) and `selfCheckIn` (a tap alone, **off** by default:
`placeId` and `at` are hints the server cannot verify). A junior checks in
by arrival only, and only when arrival check-in is on for them; a verified
guardian may do it from their own phone with `forPersonId`. The checks and
their limits are in [arrival.md](arrival.md).

## NFC (not built)

The QR code works on every phone today. Tap-to-check-in would need:

- **Apple Wallet.** An NFC pass needs an NFC-entitled pass type certificate,
  which Apple grants on application (Apple reviews the use case and the
  reader). The pass then carries an `nfc` key with a message and the public
  key the reader encrypts to, and the desk needs readers that speak Apple
  VAS (Value Added Services), with the matching private key provisioned to
  them. A phone, a tablet or a keyboard-wedge scanner cannot read an Apple
  Wallet NFC pass.
- **Google Wallet.** Smart Tap needs a Google Wallet issuer account with
  Smart Tap enabled, a collector id registered with Google, keys uploaded for
  that collector, and Smart Tap capable readers. It is a separate
  integration from Apple's, with its own review.
- **Duna.** A reader integration that turns a tap into the same `resolve`
  call (the payload would be the same pass key), a place to manage readers
  per club, and both wallets set up for production (neither is configured
  today; the Apple Wallet file itself still answers "not configured" until
  the owner adds the pass certificate).

The owner's decision: whether the hardware and the two approvals are worth it
for the clubs that ask. Nothing in the contract has to change to add it.

## Defaults chosen

| Decision                       | Default                                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Window                         | 60 minutes before the start to the end                                                                                                         |
| Listed as too early / too late | Starts within 6 hours / ended within 2 hours                                                                                                   |
| Auto-confirm                   | Off; 3-second countdown when a club turns it on                                                                                                |
| Self check-in                  | By arrival on (within 150 m, position checked by the server); by a tap alone off                                                               |
| Code refresh                   | 30-second windows; "fresh" for 90 seconds; stale codes still resolve                                                                           |
| Scan time accepted             | Up to 24 hours old (a kept scan), 5 minutes ahead                                                                                              |
| Scanner speed                  | Every character within 50 ms of the last                                                                                                       |
| Junior on a check-in surface   | First name and last initial, no photo, for every role                                                                                          |
| A role with no payment scope   | Told to send the person to the desk, not that money is owed                                                                                    |
| Open play on a membership      | Any active plan at the club (plans do not say which include open play)                                                                         |
| Override                       | Staff who manage sessions, with a reason; never a coach                                                                                        |
| Search by name                 | The desk only; a coach scans                                                                                                                   |
| The desk's place               | A club with several places picks "This desk is at" on the station (remembered on the device) and it is sent as `placeId`; one place sends none |
| Demo mode                      | Eight fictional people with fixed codes; a confirm is not kept between page loads                                                              |
