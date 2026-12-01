# Duna Live: streams on a match

Design notes for attaching one or more video streams to a live match. Design
only: nothing here is built. The mock-ups are on the Duna Live design board
(section "Watch: one or more streams on a match"). Owner's request, 30 November
2026: "the player or a fan can connect one or more video streams for that match
using the Duna app too OR provide a live streaming link."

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

- **Relation** is decided on the server, as for a link: `club` (staff with
  `sessions:write` in the event's club), `participant`,
  `guardian_of_participant` (a verified guardian of a player in the match),
  else `fan` (needs Duna Premium).
- **Caps** (`STREAM_POLICY`): 8 streams on a match in all; per person per
  match 2 links and, separately, 4 Duna cameras (several angles); the club
  is not capped per person.
- **Listing.** A `duna_capture` stream is returned wherever streams are
  (`public.live.matchScoring.streams`, `public.live.matchStreams`,
  `operator.live.streams`) with `source: "duna_capture"`,
  `play: { mode: "duna_capture", videoId, liveInputId? }`, `deviceLabel`
  and no `service`. Playback is the capture work's: the web, HQ and Player
  screens of this package list such a stream by its byline and do not play
  it yet.
- **Ending.** `player.live.streams.end({ streamId, idempotencyKey })` and
  `remove` work for a capture stream as for a link (the person who added
  it, or the club).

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
service?, label?, deviceLabel?, status: "live" | "ended", addedAt,
endedAt?, play }`, where `play` is `{ mode: "embed", embedUrl, url }`,
`{ mode: "open-outside", url }` or `{ mode: "duna_capture", videoId,
liveInputId? }`. A match card (`liveMatchSchema`) carries `streams: n` when
the match is showing at least one stream.

## Open decisions for the owner

- Whether a "Film with Duna" recording is offered to both teams afterwards for
  analysis by default.
- Whether pro events (not run on Duna) accept community streams at all.

## Not in scope here

Capture, encoding and the live provider; highlights and clipping; commentary;
monetising streams.
