# Duna Live: streams on a match

Attaching one or more video streams to a live match. The pasted-link side
is built on the server, the web, HQ and the Player (STREAMS, 1 December
2026): see "Built", "Defaults chosen" and "Not built" below. Filming with
the Duna app is another package; its seam is "Contract for capture sources".
The mock-ups are on the Duna Live design board (section "Watch: one or more
streams on a match"). Owner's request, 30 November 2026: "the player or a
fan can connect one or more video streams for that match using the Duna app
too OR provide a live streaming link."

## The idea

Every live match already has a page with the score. A stream attaches to that
match, so the score, the court and the bracket position stay under any angle.
The score is the anchor; video joins it.

## What a viewer sees

- The match page shows one player area with the live chip and the score on
  glass over the picture (score from the scorer, not burned into the video).
- With more than one stream, an **angles strip** under the player: each angle
  names where it is filmed from and who is filming ("Baseline: court camera,
  the club", "Sideline: E. Rivera, guardian"), and marks which is live.
- A pasted link that the service allows to be embedded plays in the page. One
  that does not shows as "Watch on <service>", opening outside. Nothing
  auto-plays with sound.
- "Report a stream" is on every match page. The line under the player says who
  may add streams for this event.
- States: no stream yet ("No one is filming this match yet", with Add a stream
  when the viewer may); starting; live; ended (the recording, when one exists
  and may be shown); removed by the club; failed.

## Adding a stream

One entry point, "Add a stream", as a sheet with two choices:

1. **Film with Duna.** Starts a camera from the Player or Pro app on the phone
   at the court. It is tied to the match and the court before recording starts.
   Capture constraints from the video work, which the design accepts:
   - the phone always records locally; broadcasting is an add-on that must
     never interrupt the recording;
   - one live input per `videos` row, so several angles on a match are several
     video rows linked by `match_id`.
2. **Paste a link.** A stream already running elsewhere. Checked against an
   allow-list of services; the person says where it is filmed from.

The sheet states who the person is adding as ("a player in this match"), that
the club can remove any stream, and the event's filming consent.

## Who may add, and who decides

Decided by the owner, 30 November 2026: by default a stream may be added by

- the players in the match (and a guardian of a player in it);
- the club running the event (its admins and staff);
- any Duna Premium member.

A stream added by someone who is not a participant, not the parent or guardian
of a participant and not an admin of the club is a **Fan video**. It carries
that label wherever it appears and has lower priority: participant and club
streams come first in the angles strip and are chosen as the default angle; fan
videos follow, newest live first.

The club can narrow this per event (club only; participants and club) and can
require its approval before a fan video shows. Every stream records who added
it and when. The club can remove one at once, and removal is logged. Reports go
to the club and to Duna's safety queue.

## Junior matches

Decided by the owner, 30 November 2026: fan videos are allowed on junior
matches, but only from a Duna Premium member, "so we have record of who it is".
So the same three groups may add a stream (participants and their guardians,
the club, Premium members); nobody anonymous or on a free account can. A fan
video on a junior match always shows who added it to the club, is removable by
the club at once, and follows the event's media consent. Whether a junior
match's streams are visible on the open web or only to signed-in people is
still the club's setting per event (default: signed-in people only, not
indexable).

No picks appear on junior matches (owner, same day).

## Pasted links: allowed services

Decided by the owner, 30 November 2026. A pasted link is accepted when its host
is on the allow-list:

- YouTube
- Cloudflare Stream URLs
- Vimeo
- volleyballworld.com
- avp.com

Duna staff (Super Admin in HQ) can add or remove hosts on this list as needed;
each change is logged with who made it. A link to any other host is refused
with a plain message that names the accepted services. Links are matched by
exact host (and its known video subdomains), never by substring.

## Built (STREAMS, 1 December 2026)

Code: rules `packages/api/src/services/live/stream-rules.ts` (pure),
service `streams.ts`, demo `demo-streams.ts`, router
`packages/api/src/routers/live-streams.ts`, contract
`packages/api/src/contracts/live-streams.ts`, tables in
`packages/db/src/schema/live.ts` (migration `0130_live_streams`).

**A stream** belongs to one match and records who added it (always a
signed-in account), the relation the server decided (`club`, `participant`,
`guardian_of_participant`, `fan`), its source (`link`, or `duna_capture`
behind the seam), the link as parsed, an optional label of up to 40
characters, its status (`live`, `ended`, `removed`) and its times. It is
never deleted. No embed address, title or thumbnail is stored and nothing is
fetched: the embed address is rebuilt from the link by today's allow-list
every time the stream is shown, so a service a Super Admin turns off stops
showing at the next read.

**Who may add** (the owner's rule):

| Person                                                                                                        | Recorded as               | Shown as                                 | Needs                                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Any active staff member of the event's club (owner, director, manager, front desk, coach, scorer, accountant) | `club`                    | "From the club" (HQ also shows the name) | nothing more                                                                                           |
| A player in the match                                                                                         | `participant`             | "From Mara L. (playing)"                 | nothing more                                                                                           |
| A verified guardian of a player in it                                                                         | `guardian_of_participant` | "From Dana O. (family)"                  | nothing more                                                                                           |
| Anyone else signed in (another club's staff included)                                                         | `fan`                     | "Fan video from Dana O."                 | Duna Premium (the existing entitlement, `getDunaPlusEntitlement`: a paid plan or complimentary access) |
| Signed out                                                                                                    |                           |                                          | cannot add, remove or report; can watch                                                                |

"The club" for ADDING is one lookup shared with the video visibility gate
(`packages/api/src/club-staff.ts`: an active `organization_memberships` row
of the event's club), so the two cannot drift. MODERATING is narrower and
unchanged: removing someone else's stream, the event's setting, deciding
reports, the desk's "add the club's stream" and minting a second-camera
code as the club need the event's write scope (`sessions:write`: owner,
director, manager, front desk). A coach who adds a stream adds "From the
club", may remove their own, and is capped per person like everyone who
does not run the event.

A person hidden from event search is not named ("From a player in this
match", "Fan video"). The line never says which player a guardian belongs
to. **Junior matches** follow the same rule and the same naming; the stream
record has no column about the players.

**Order**: streams still live before ended ones; then the club, then players
and guardians, then Fan videos; newest first within a group. A Fan video is
labelled "Fan video" on every surface.

**Built after that (STREAMS-2, 1 December 2026).**

- **Cameras that go quiet**: `touchStream`, the "lost signal" state and the
  six-hour stop, in "Staying live" below.
- **Playing a Duna camera in place.** On the web the match page mounts
  Duna's own player (`WatchPlayer`) for a `duna_capture` stream after the
  visitor presses play, fed by `/api/video/playback` (nothing is asked
  before the press). In the Player the same press opens
  `VideoPlayerModal`. When the server refuses or has nothing to play yet,
  the byline shows with "Recording on its way" or "Recording kept private"
  instead of a player; a camera that lost its signal says so and offers
  nothing to play. The switcher treats links and cameras alike.
- **Pro.** Courts has a Streams row for everyone with a desk: each match's
  streams with who added each and Live / Camera lost signal / Ended /
  Hidden, the reports queue (Keep / Remove), the event's setting, "Add the
  club's stream by link", Remove, and "Make a camera code" (a QR code and
  Share, with when it stops working; list and withdraw). Only people who
  run the event (owner, director, manager, front desk) get the controls; a
  coach, a scorer and an accountant read.
- **A notice to the club on a report** (`stream-reported`,
  `stream-hidden` in the existing `live_notifications` path): the people
  who run the event get one notice per stream however many people report
  it, and a second when three reports hide it. It names the match and the
  court: no reason, no reporter, nothing about the stream. It goes to their
  Player and Pro devices. The reporter is told "Thanks, the club will
  look" and nothing else.
- **Demo.** Court 4 of `golden-hour-open` also has a second camera a
  player in the match invited, on a made-up video id: it lists as "Second
  camera, invited by Tess F." and, pressed, says "Recording on its way".

**Removing, ending, reporting.** The person who added a stream removes it or
marks it ended; club staff with the event's write scope remove any stream.
Any signed-in viewer reports a stream once, with one of four fixed reasons
(no free text); the report goes to the desk's queue, and the third different
reporter hides the stream until the club keeps it (it shows again) or removes
it. Every write is role-checked, idempotent and in the audit log
(`stream.added`, `.ended`, `.removed`, `.reported`, `.hidden_by_reports`,
`.reports_kept`, `event.community_streams_changed`).

**The event's setting** (`live_event_state.community_streams`): `on`, the
default; `club_only` (only the club adds; other people's streams stop
showing but are kept); `off` (nothing is added or shown).

**Reads.** `public.live.matchScoring` carries `streams: { setting, items }`
and its version moves when a stream is added, ended, hidden or removed, when
the setting changes and when the allow-list changes, so the existing match
poll shows it without a reload. `public.live.matchStreams` is the same list
alone. A match card carries `streams: n` when the match is showing at least
one, which puts "Watch" on the live panel, the courts and the event page.

**Web.** `/events/[slug]/matches/[matchId]` has a "Watch" section: the first
stream ready to play behind a poster of Duna's own; the service's player is
framed only after the visitor presses play (no request to the service before
that); a switcher when there are several; "Ended" on a recording; a notice
when the stream being watched goes away; a service that cannot be framed
opens in a new tab and says so. "Add a stream" (for the people the server
allows) checks the link as it is pasted and says why not, with the accepted
services by name. Remove, mark as ended, report. The match page (and only
it) is sent `Content-Security-Policy: frame-src 'self' …` listing the
players of the accepted services, derived from the shipped allow-list
(`streamFrameSources`, `apps/web/components/live/stream-frame-policy.ts`).

**HQ.** Events › setup › Registration has "Streams on matches" (on / club
only / off); the event-day desk has the same setting in Desk settings,
reported streams in "Needs you" with Watch, Keep and Remove, and on each
court's match its streams with who added each, Watch, "Add a stream by link"
and Remove. Watch plays an accepted link in HQ, and a camera in the Duna app
under the same rule as the public match page (`public.videoPlayback`): one
its owner kept private says so to the club too.

**Player.** The event match screen has "Watch": the streams, play in the
system's in-app browser (opened only on the press), add by link, remove,
mark as ended and report, in sheets closed by the shared close control.

**Demo.** `golden-hour-open` has the club's stream on Court 4, a Fan video
on Court 6 and a reported Fan video (hidden) on Court 7;
`golden-hour-classic` is club only with the final's recording. The video ids
are made up. The demo answers a change and saves nothing.

## Defaults chosen

Each is one constant in `STREAM_POLICY` or one small function.

| Decision                                                                    | Default                                                                                                                                    |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Streams on one match                                                        | 8                                                                                                                                          |
| Links one person may have on one match                                      | 2 (the club is not capped per person)                                                                                                      |
| Duna cameras one person may run on one match                                | 4                                                                                                                                          |
| Reports that hide a stream                                                  | 3 different viewers                                                                                                                        |
| A label                                                                     | 40 characters, plain text, one line                                                                                                        |
| Who is "the club" when adding                                               | Any active staff member of the event's club, a coach, a scorer and an accountant included (STREAMS-2)                                      |
| Who moderates (removes any stream, the setting, reports, codes as the club) | `sessions:write` in the event's club: owner, director, manager, front desk                                                                 |
| Per-person cap for staff who do not moderate                                | Kept: 2 links and 4 cameras a match, like players. Only moderators are uncapped                                                            |
| A Duna camera not heard from                                                | 5 minutes: it reads "Camera lost signal" (not live, not written) and is live again at its next touch                                       |
| A Duna camera quiet for good                                                | 6 hours: ended, and a touch no longer revives it                                                                                           |
| A Duna camera pressed play while it is still filming                        | "Recording on its way" (the recording is on the phone until it is uploaded)                                                                |
| A Duna camera's recording that is refused after it ended                    | "Recording kept private": the server does not say whether it is private, removed or unknown                                                |
| A notice to the desk about a report                                         | One per stream to each person who runs the event, a second when reports hide it; held by quiet hours and a mute like any non-urgent notice |
| A staff member who reports a stream                                         | Is not sent the notice about their own report                                                                                              |
| A club admin who also plays                                                 | Adds as the club                                                                                                                           |
| Premium                                                                     | The existing entitlement, paid or complimentary                                                                                            |
| A junior player adding their own stream                                     | Allowed, named as juniors are                                                                                                              |
| The setting's three values                                                  | on / club only / off; "off" also stops the club's streams                                                                                  |
| Club only, and streams already added by others                              | Hidden, kept; they show again when the setting returns to on                                                                               |
| A report's reason                                                           | One of four fixed choices; no text is collected                                                                                            |
| Reporting your own stream                                                   | Refused: remove it instead                                                                                                                 |
| After "Keep"                                                                | The reports are closed; three new ones hide it again                                                                                       |
| The same video twice on a match                                             | Refused, however the link is written                                                                                                       |
| An ended stream                                                             | Stays as a recording, after the live ones                                                                                                  |
| A removed stream, for viewers                                               | It is gone; a viewer who was watching is told it is no longer on the match                                                                 |
| The frame rule's source                                                     | The shipped allow-list. A host a Super Admin adds later with an embed address opens in a new tab until it is in the shipped list           |
| The frame rule's scope                                                      | The public match page only                                                                                                                 |
| Playing in the Player app                                                   | The system's in-app browser, opened on press (no web-view package was added)                                                               |
| The demo and the allow-list a Super Admin edits in demo memory              | The demo streams read the shipped list                                                                                                     |
| A second-camera code                                                        | 15 minutes, one match, several cameras, 3 open per person per match                                                                        |
| An invited second camera on a junior match                                  | Must be an adult account; need not be Premium (a guardian or the club vouches)                                                             |

## Not built

- **Filming with Duna** from the match screens ("Record or stream with
  Duna" beside "Add a stream by link": `CAPTURE_ENTRY_BUILT` in the
  Player's `streams-model.ts`). Filming starts in Film; PAIRING-2 below
  puts that phone on the match.
- A live picture from a camera that only records: its recording plays
  after it is uploaded and made public. A camera that broadcasts plays
  live through the same player.
- The score on glass over the picture, and a thumbnail per angle: nothing is
  fetched from a video service, so there is no picture before play.
- "Where it is filmed from" as its own field (the label carries it).
- The club's approval before a Fan video shows; "participants and club" as a
  fourth setting.
- Duna's own safety queue for reports (the club's desk and its notice are
  built).
- A list of notices inside HQ or Pro: the notice is a push to the person's
  devices, as every Duna Live notice is; a person with no device registered
  sees the report in the desk's queue only.
- A per-event choice of whether a junior match's streams are visible to
  signed-out visitors (they follow the match page, which is never indexed).
- Detecting that a pasted link's stream ended (a person marks it). Duna
  cameras are covered by "Staying live" below.
- In Pro: iPad / Duo layouts of the Streams sheet beyond what the shared
  sheet gives. (A coach or a scorer adds a stream by link from the sheet;
  moderation stays with the roles that run the event.)

## Contract for capture sources

For the session building in-app capture and second-camera pairing. Settled
1 December 2026 (branch `codex/streams-20261201`). Shapes are in
`packages/api/src/contracts/live-streams.ts`; the service is
`packages/api/src/services/live/streams.ts`; rules and constants are in
`packages/api/src/services/live/stream-rules.ts` (`STREAM_POLICY`).

**The seam.** A stream has `source: "link" | "duna_capture"`. The public
procedure `player.live.streams.add` accepts the `duna_capture` shape but
answers `{ added: false, refusal: "capture_not_available" }`. The capture
work adds its own procedure and, once the recording has started, calls the
service directly:

```ts
import { attachStream, CAPTURE_PATH } from "../services/live/streams";

await attachStream({
  actor: ctx.actor,
  requestId,
  ipAddress,
  now, // WriteMeta
  matchId,
  source: {
    kind: "duna_capture",
    videoId, // the caller's own `videos` row (uuid)
    liveInputId, // optional: that video's live input
    deviceLabel, // optional, 40 characters: "Second camera"
    joinToken, // optional: a second-camera code (below)
  },
  label, // optional, 40 characters
  trustedCapture: CAPTURE_PATH, // the gate: only server code can pass it
});
```

It answers `{ added: true, stream, streams }` or
`{ added: false, refusal, message, services }`. Run it inside
`executeIdempotent` as the other procedures do. What it checks, in order:
the join token if one is sent (`join_token_invalid`); the event and its
setting (`event_not_open`, `streams_off`, `club_only`); Premium for a fan
with no token (`premium_required`); the caps (`match_limit`,
`person_limit`); on a junior match an invited camera must be an adult
account (`adult_required`); the video must belong to the caller
(`capture_not_yours`); the same video twice on a match (`duplicate`).

- **Relation** is decided on the server, as for a link: `club` (any active
  staff member of the event's club), `participant`,
  `guardian_of_participant` (a verified guardian of a player in the match),
  else `fan` (needs Duna Premium).
- **Caps** (`STREAM_POLICY`): 8 streams on a match in all; per person per
  match 2 links and, separately, 4 Duna cameras (several angles); the club
  is not capped per person.
- **Listing.** A `duna_capture` stream is returned wherever streams are
  (`public.live.matchScoring.streams`, `public.live.matchStreams`,
  `operator.live.streams`) with `source: "duna_capture"`,
  `play: { mode: "duna_capture", videoId, liveInputId? }`, `deviceLabel`
  and no `service`. The web and the Player play it in place with Duna's
  own players (STREAMS-2); HQ and Pro list it by its byline.
- **Ending.** `player.live.streams.end({ streamId, idempotencyKey })` and
  `remove` work for a capture stream as for a link (the person who added
  it, or the club).

**Staying live: `touchStream` (STREAMS-2).** A live Duna camera
(`duna_capture`, whether it records to the phone or broadcasts through a
`liveInputId`) is kept live by its recorder:

```ts
import { touchStream, CAPTURE_PATH } from "../services/live/streams";

const answer = await touchStream({
  actor: ctx.actor, // the person who attached the camera
  videoId, // the `videos` row it was attached with
  now: ctx.now,
  trustedCapture: CAPTURE_PATH, // server code only, as for attachStream
});
// { touched: true, status: "live" }
// { touched: false, status: "ended" | "removed" | "none" }
```

- Call it every 60 seconds while the camera is filming or broadcasting,
  from the moment it is attached. It is one `UPDATE` of
  `capture_touched_at`: no audit row, no change counter.
- **Lost signal** (5 minutes, `STREAM_POLICY.captureStaleMinutes`): a
  `duna_capture` stream stored as `live` whose last touch (or, never
  touched, the moment it was attached) is 5 minutes old is answered with
  `status: "lost"` everywhere streams are listed. It is a read-time state
  only and is never written: the surfaces say "Camera lost signal", list it
  after the live streams and offer no player for it. The next
  `touchStream` from the same person and video makes it `live` again
  (`{ touched: true, status: "live" }`), because no signal at a beach is
  common. A match's streams version moves when a camera loses its signal
  and when it comes back, so the match poll shows both.
- **Ended for good** (6 hours, `STREAM_POLICY.captureDeadHours`): a camera
  quiet that long is `ended`, with `endedAt` at the moment it went quiet.
  The next read or write that notices records it (audit `stream.ended`, by
  the system); no scheduled job is involved. A touch no longer revives it.
- `touched: false` means a touch cannot keep this angle live: `ended` (its
  owner, the club or the upload marked it ended, or it was quiet for six
  hours), `removed` (the club or its owner took it off) or `none` (this
  person has no camera on a match for that video). The recorder can say so
  and keeps recording. `lost` is never an answer to a touch: a lost camera
  that touches is live.
- A broadcast the provider ended does not end its angle by itself: it reads
  lost five minutes after the recorder stops touching it, like any camera.
- Links are never changed by time.

**Built on this seam (PAIRING-2, 1 December 2026).** Filming an event's
match with the Player app's recorder puts that phone on the match as a
camera:

- `player.joinMatchAsCamera({ matchId, title, joinToken?, deviceLabel?,
idempotencyKey })` reserves the `videos` row the phone will record into
  (`source: "upload"`, `status: "draft"`, private) and calls `attachStream`
  with it. It answers `{ joined: true, videoId, streamId, byline }` or
  `{ joined: false, refusal, message }`; a refusal deletes the reserved row
  and never stops the recording (the video is then an ordinary upload to the
  person's own Film). A second phone calls it as soon as its code is
  scanned, because the code lasts 15 minutes and a match lasts longer; the
  phone that started filming calls it, with no code, once its recording has
  started.
- `player.beginVideoUpload` takes that `videoId` and fills the reserved row
  instead of making a new one, then marks the angle ended. A reservation
  that is missing, someone else's or for another match is ignored and a new
  video is made.
- `player.leaveMatchCamera({ videoId })` removes the angle and the reserved
  row when the phone leaves without a recording.
- Who may show the recording publicly (`packages/api/src/video-link-gate.ts`)
  follows the stream: an invited camera has its inviter's standing, and a
  camera that was removed from the match is not shown publicly against it.
- A live broadcast joins the same way: `player.createLiveVideo` takes
  `matchCamera: { joinToken? }` and, once the live input exists, attaches
  the broadcast's own `videos` row with its `liveInputId`. The answer
  carries `matchCamera` (`joined`, or the refusal and its words); a refusal
  never stops the broadcast. `player.finishLiveVideo` marks the angle ended.
- Not built: ending an angle whose phone vanished mid-recording (it stays
  "live" until the person or the club ends it); playing a camera's
  recording on the match screens. To play one, mount the existing players
  with the stream's `play.videoId`: `WatchPlayer`
  (`apps/web/components/public/watch-player.tsx`, fed by
  `public.videoPlayback`) and `VideoPlayerModal`
  (`apps/player/video-studio.tsx`, given the `VideoSummary` from
  `player.matchVideos` or `public.videos`). A recording its owner kept
  private is absent from those lists and refuses playback, so show the
  byline with "recording kept private".

**Second-camera join tokens.** A person who may add a stream to a match as
the club, a player in it or a player's guardian (never a fan) mints a code
for that one match. Another signed-in person presents it as `joinToken`
when their `duna_capture` stream is attached. The row then records
`invitedByPersonId` and `invitedRelation` (the minter's), is ordered in the
minter's group and labelled "Second camera, invited by the club" or
"Second camera, invited by Mara L." (`deviceLabel` replaces "Second
camera"); it is never a Fan video and the invited person does not need
Premium. Without a token the normal relation rules apply. The token grants
nothing else: no access to the match, the event or the minter's account.

| Procedure                                        | Input                                          | Output                                                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `player.live.streams.mintJoinToken` (mutation)   | `{ matchId, confirmed: true, idempotencyKey }` | `{ minted: true, token?, joinToken }` or `{ minted: false, refusal: "streams_off" \| "club_only" \| "event_not_open" \| "not_allowed" \| "token_limit", message }` |
| `player.live.streams.revokeJoinToken` (mutation) | `{ tokenId, idempotencyKey }`                  | `{ revoked: boolean }`                                                                                                                                             |
| `player.live.streams.joinTokens` (query)         | `{ matchId }`                                  | `{ items: joinToken[], limits: { minutes, perPerson } }`                                                                                                           |

`joinToken` is `{ id, matchId, relation, mintedByName, mine, createdAt,
expiresAt, open, revokedAt?, uses }`. `token` is the secret to show as a QR
code: 43 URL-safe characters, returned by the first answer only (only its
SHA-256 is stored; a replay of the same request answers without it). It
lasts 15 minutes (`STREAM_POLICY.joinTokenMinutes`), works for that match
only, can be used by more than one camera until it expires or is withdrawn
(each use is counted; the caps above still apply), and a person may hold 3
open codes per match. The minter or the club can withdraw it; a camera that
already joined stays until it is ended or removed. Minting and withdrawing
are in the audit log (`stream.join_token_minted`, `.join_token_revoked`);
attaching is `stream.added`.

**The other procedures** (built for links; capture streams appear in the
same answers):

| Procedure                                                                                                       | Input                                                          | Output                                                                                                        |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `public.live.matchStreams` (query)                                                                              | `{ matchId, version? }`                                        | `{ changed: false, version }` or `{ changed: true, version, streams: { setting, items: stream[] } }`          |
| `public.live.matchScoring` (query, existing)                                                                    | unchanged                                                      | now also `streams: { setting, items }`; its version moves with streams                                        |
| `player.live.streams.options` (query)                                                                           | `{ matchId }`                                                  | `{ setting, relation, allowed, refusal?, message?, services, limits, mine: id[], reported: id[], moderator }` |
| `player.live.streams.checkLink` (query)                                                                         | `{ matchId, url }`                                             | `{ accepted: true, service, mode }` or `{ accepted: false, refusal, linkReason?, message, services }`         |
| `player.live.streams.add` (mutation)                                                                            | `{ matchId, source, label?, confirmed: true, idempotencyKey }` | `{ added: true, stream, streams }` or `{ added: false, refusal, linkReason?, message, services }`             |
| `player.live.streams.end` / `remove` (mutations)                                                                | `{ streamId, idempotencyKey }`                                 | `{ status }` / `{ removed }`                                                                                  |
| `player.live.streams.report` (mutation)                                                                         | `{ streamId, reason, idempotencyKey }`                         | `{ reported, hidden }`                                                                                        |
| `operator.live.streams` (query, `sessions:read`)                                                                | `{ sessionId }`                                                | `{ setting, services, limits, matches: [{ matchId, streams }], reports }`                                     |
| `operator.live.addClubStream`, `removeStream`, `setCommunityStreams`, `resolveStreamReports` (`sessions:write`) | see the contract file                                          | see the contract file                                                                                         |

A `stream` is `{ id, matchId, source, relation, fan, invited, byline,
service?, label?, deviceLabel?, status: "live" | "lost" | "ended", addedAt,
endedAt?, play }`, where `play` is `{ mode: "embed", embedUrl, url }`,
`{ mode: "open-outside", url }` or `{ mode: "duna_capture", videoId,
liveInputId? }`. A match card (`liveMatchSchema`) carries `streams: n` when
the match is showing at least one stream.

## Open decisions for the owner

- Whether a "Film with Duna" recording is offered to both teams afterwards for
  analysis by default.
- Whether pro events (not run on Duna) accept community streams at all.
- An invited second camera on a junior match: defaulted to "an adult
  account, Premium not needed, because a participant's guardian or the club
  vouches for them". Say if it should also need Premium or the club's
  approval.
- Whether "off" should leave the club's own streams showing (today it stops
  all streams).
- Whether staff who do not run the event (a coach, a scorer) should also be
  uncapped per person, as the desk is (today they keep the cap of 2 links
  and 4 cameras a match).
- Whether a report notice should ignore quiet hours for the desk (today it
  is held like any non-urgent notice).

## Not in scope here

Capture, encoding and the live provider; highlights and clipping; commentary;
monetising streams.
