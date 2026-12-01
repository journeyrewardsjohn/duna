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

Off by default. When a club turns it on:

- only the club or a verified guardian of a player in the match can add one;
- everyone on court is covered by the event's media consent;
- the stream is visible to signed-in people connected to the event, not the
  open web, and is not indexable.

## Open decisions for the owner

- Whether Premium members may add fan videos to junior matches. Until the
  owner says yes, the junior rule above stands: club and verified guardians
  only.
- Which services are on the allow-list for pasted links.
- Whether a "Film with Duna" recording is offered to both teams afterwards for
  analysis by default.
- Whether pro events (not run on Duna) accept community streams at all.

## Not in scope here

Capture, encoding and the live provider; highlights and clipping; commentary;
monetising streams.
