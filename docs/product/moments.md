# Moments (MOMENTS)

A moment is what Duna shows a person **once** when something happened that is
worth marking: a win, a place, a rating milestone, joining a club. It decides
how big the powder celebration is, whether sharing leads, and what never gets a
celebration at all. This page is the rules; the server is the only place they
are decided.

| Piece                 | Where                                                          |
| --------------------- | -------------------------------------------------------------- |
| Rules (pure)          | `packages/api/src/services/moments/rules.ts`                   |
| The share card        | `packages/api/src/services/moments/card.ts`                    |
| The share link (web)  | `apps/web/app/(next)/s/[token]` (page, card, GIF, video)       |
| Database              | `packages/api/src/services/moments/store.ts`                   |
| Procedures and shapes | `routers/moments.ts`, `contracts/moments.ts`                   |
| Tables                | `packages/db/src/schema/moments.ts` (migration `0143_moments`) |
| Demo                  | `packages/core/src/demo/moments.ts` (one moment of every kind) |

## What a moment is

`{ key, kind, size, lift, reasons, share, tone?, title, detail,
accessibilityLabel, subject, occurredAt, organization?, medal?, prize?, next? }`

- `size`: `none`, `puff`, `burst` or `bloom`. `none` means no powder.
- `lift`: a larger burst, with `reasons` saying why.
- `share`: `lead` (sharing is the first action), `quiet` (offered) or `none`.
- `tone`: the club's colour, on club moments.
- `key`: stable and unique per person per event, for example
  `match-won:<matchId>`, `placed:<divisionId>`, `rating-milestone:whole:4`,
  `streak:8:2026-W49`.

Moments are not stored. They are worked out from what already happened, so
nothing has to be written at the moment of a win and a corrected result
corrects the moment.

## The rules

| Outcome                                                                           | Kind                      | Size                    | Share |
| --------------------------------------------------------------------------------- | ------------------------- | ----------------------- | ----- |
| Match won                                                                         | `match-won`               | burst, lifted (below)   | lead  |
| Match lost                                                                        | `match-lost`              | none                    | quiet |
| Out of pool play, or into the next round                                          | `advanced`                | burst                   | quiet |
| 1st place                                                                         | `division-won`            | bloom, gold             | lead  |
| 2nd or 3rd place                                                                  | `placed`                  | burst, silver or bronze | lead  |
| 4th place and below                                                               | `placed`                  | none (a place chip)     | quiet |
| League won                                                                        | `league-won`              | bloom                   | lead  |
| Season over                                                                       | `season-over`             | none                    | quiet |
| Rating: a level-up (whole level 3 to 7 crossed; 6 is "You're a Pro"), or a best   | `rating-milestone`        | bloom                   | lead  |
| First match                                                                       | `first-match`             | burst                   | quiet |
| 4 / 8 / 12 active weeks in a row                                                  | `streak`                  | puff / burst / burst    | quiet |
| Program finished                                                                  | `program-finished`        | burst                   | quiet |
| Joined a club                                                                     | `membership-joined`       | burst, club colour      | quiet |
| Made a team (the team reveal)                                                     | `team-made`               | burst                   | quiet |
| Checked in, booking confirmed, credits added, team complete, pick won, first film | everyday kinds            | puff                    | none  |
| Staff: session filled, first paid booking, event published, tournament finished   | staff kinds               | puff                    | none  |
| Staff: a player's rating milestone                                                | `player-rating-milestone` | none (a note)           | none  |

**Matches.** An unconfirmed result is no moment at all: not while it waits
for the other side, not while it is disputed, not when it was voided. A loss
is saved quietly, with the one useful next thing when there is one. A win
lifts for:

- an **upset**: the rating system's own expectation when the match has one
  (the same curve the match pages show), otherwise the two sides' average
  ratings. Either way the bar is opponents 0.25 or more above;
- a **comeback** after losing the first set;
- a win in the **deciding set**.

On 4v4 and 6v6 the team's name leads and there is no rating. A forfeit is not
a moment.

**Places.** Only from confirmed, final results; never a medal before then. A
shared place reads "3rd, shared". Earned marks sit beside a place: Finalist,
Semi-finalist, Quarter-finalist, Pool winner, Personal best finish. A prize is
shown only when the club already publishes one beside that place, and never on
a share card.

**Rating.** Crossing a whole level upward (3, 4, 5, 6 or 7) is a level-up,
celebrated once per level; crossing 6 reads "You're a Pro". The push for a
level-up is sent when the rating moves (`services/duna-rating/level-ups.ts`,
once per level in `rating_level_ups`); a recalibration records levels
already held without a push.
A level-up is presented by the `RatingRing` where the rating shows, not by
the full-screen layer: the ring asks for the person's rating moments
(`pending` with the `rating` subject), plays the highest unseen whole level
and marks every unseen whole-level key seen when it starts
(`docs/product/duna-rating.md`, "The ring").
A new personal best is celebrated at most once in seven days, and only from
the sixth rated match, when the rating has settled. Never on a drop. A
junior's rating moment cannot be shared.

**A first match** stands in for that match's own win or loss moment.

**Never a moment:** a payment, a refund, a cancellation or a failure.

## Once only

`moment_views` holds one row per person per `key`. `pending` returns what the
person has not seen: newest first, at most five, from the last 14 days.
`markSeen` is safe to repeat.

Staff moments are the same for the club's staff, in their own ledger. A coach
hears only about the sessions and events they run. No amount of money is ever
in a staff moment, and the first paid booking is told only to roles that may
know who has paid (`docs/product/money-visibility.md`).

## The medal shelf

`player.moments.shelf` lists medals, most recent first, with a count per
metal. Someone else's shelf is listed only when their profile is public. A
junior's never is, except to their verified guardian.

## Sharing

`player.moments.share.create({ key, showRating?, hideOpponents? })` makes a
link, `/s/<token>`. The token is 192 random bits. There is one active link
per person per moment: the same options return the same link; changed options
keep the link and replace what it shows. `revoke` turns it off; the public
page then says so.

The card is built and cleaned on the server and stored as a snapshot.
`public.moments.share({ token })` returns that snapshot and nothing else.

What a card can show: the kind, a headline in the third person ("Noa W. won"),
the club (name, colour, monogram, and its square logo for a dark ground when
it has saved one: `club.logoUrl`, always an `https` address), the event,
division, date, the two sides with set scores, a medal, a member number, and
where to see it on Duna.

**Partners.** A doubles match, place or advance belongs to the pair. The
owner's partners who are already named in public are on the card
(`partners`), the headline names them ("Mara Lewis / Jo Park won") and `team`
carries the same words for the large type. A partner who is not named in
public, or hid themselves from event search, is left out and the card reads
"Mara Lewis won". On fours and sixes the team's name leads instead.

What it never shows:

- money, prices, credits, prizes, health data;
- a photo;
- a rating, unless the owner turned `showRating` on, and then only their own.
  Never a junior's, never on a team format;
- anyone who is not already named in public. A player is named when they are
  an adult with a public profile, or when the match is in a published event
  (the event's own pages name them) and they have not hidden themselves from
  event search. An unnamed partner is left out; a side with an unnamed player
  becomes "Opponents". `hideOpponents` does the same on request;
- a junior's full name: first name and last initial, always.

Refused: a moment whose share is `none`, an unconfirmed result, a moment that
is not the caller's.

**Juniors.** Households has no "this junior may share" setting, so a junior's
moment can be shared, listed and turned off **only by their verified
guardian** (`personId` on the share procedures). If a household setting is
added later, `momentsShareRefusal` in `card.ts` is the one place to read it.

## What comes from real data

Worked out from existing tables today:

- players: confirmed matches (won, lost, first match, weekly streaks), final
  places with medals, field size, a published prize and the marks a straight
  knockout gives (Finalist, Semi-finalist, Quarter-finalist, Personal best
  finish), rating milestones, a club membership starting, a finished training
  program;
- `advanced` and the "Pool winner" mark, from Duna Live's own resolution of
  the published draw (the same standings and tie-breaks the event shows).
  `advanced` is told while the team is still in the event and results are
  not confirmed: out of a finished pool into a bracket that exists
  (`advanced:<division>:bracket`), or after a knockout win into a
  quarter-final, semi-final or final. Only the furthest step is told. "Pool
  winner" is first place in a finished pool; a single round-robin table is
  not a pool;
- `team-made`: a training team's published result, once the person has
  opened their reveal (the moment never gives the result away first), and
  not after the place is withdrawn;
- `team-complete`: a team entry of two or more that became ready (every
  place claimed and settled), at the time the entry recorded. Told to the
  captain and to everyone who claimed a place;
- `pick-won`: a settled prediction market the person held the winning side
  of. The market's title is all it says; never credits. Not for juniors;
- staff: a session that filled, the club's first paid booking, a published
  event, confirmed results, and `player-rating-milestone`: a whole number
  crossed (by the player's own once-per-number rule) by an adult on a
  published training team this person coaches. A junior's rating is never
  sent to anyone.

In demo mode only (nothing is invented for them):

- `league-won`, `season-over`: there is no league, season or standings table
  yet; "league" exists only as a kind of event offering;
- `checked-in`, `booking-confirmed`, `credits-added`, `first-film`: shown by
  the screen where they happen, not derived by `pending`;
- a club member number (clubs have no member number of their own yet).

## The share link on the web

A share link is `/s/<token>` on the public site (`apps/web/app/(next)/s/[token]`).

- The page shows the card and the same facts in words, and "See it on Duna".
  It is never indexed (`noindex`, and `X-Robots-Tag` on the images). A revoked
  or unknown link says so and shows nothing of the moment.
- The card is drawn from the saved snapshot, by token, never from words in the
  URL: `/s/<token>/card?f=link` (1200 x 630), `f=square` (1080 x 1080) and
  `f=story` (1080 x 1920). A win is drawn over a still of the powder cloud; a
  loss, a finished season and a place from 4th down have no cloud.
  The card leads with the club: its logo when the snapshot has one, fetched
  by the server from Duna Hosting's file storage only and drawn inline (a
  slow, missing or odd file falls back to the monogram on the club's colour
  and never breaks the card). It says the place in words ("1st place",
  "3rd place, shared"), sets the team in large type (both partners when the
  snapshot names them, the team's name on fours and sixes), draws the medal,
  and signs with the Duna mark and wordmark. The link card stays under
  600 KB.
- `/s/<token>/card.gif` is the moment animated: the cloud blooms and thins to
  nothing once, then rests on the card (600 x 315, under 1 MB). Quiet moments
  have none (404).
- `/s/<token>/video.mp4` is the same bloom as a short silent video for link
  previews: H.264 Main, `yuv420p`, 1200 x 630, 30 frames a second, 3.6
  seconds (2.4 of bloom, 1.2 at rest), no sound track, the index at the
  front of the file. About 70 to 90 KB. It is drawn from the same frames as
  the GIF (24 of them, blended up to 30 a second) and encoded by `ffmpeg`
  (`ffmpeg-static`, shipped only with this route). It is made once per
  snapshot and kept: in Duna Hosting's file storage when that is set up
  (under a name keyed with the storage's secret, so the link does not give
  the file's address away, and the address never leaves the server), in the
  server's memory otherwise (local work, the demo). The route serves the
  bytes itself with `Accept-Ranges` and answers byte-range requests (206;
  416 past the end). Quiet moments have none (404). A link that was turned
  off answers 410 at once, and its stored files are deleted the next time
  anything asks for that link; a changed snapshot replaces the file. The web
  share sheet asks for the video as soon as the link exists, so it is made
  before the link is pasted anywhere.
- Tags: Open Graph (title, description, url, site name, two images with size
  and alt text, the still card first) and X's `summary_large_image`. A moment
  with a cloud adds `og:video`, `og:video:secure_url`, `og:video:type`
  (`video/mp4`), `og:video:width` and `og:video:height`, and its `og:type` is
  `video.other` (Discord plays `og:video` only on a `video.*` page); a quiet
  moment stays `website` with no video. X's `twitter:player:stream` is not
  set: it needs a player card with an embeddable player page of its own.

### What animates where (5 December 2026)

"Documented" is what the client's own vendor publishes. Nothing here has been
tried in the real apps yet: the tags and the file are checked by
`tests/e2e/moment-share.spec.ts` and `ffprobe`, the players are not.

| Client              | Link preview                                                                                                                               | A GIF sent as a file     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| Messages (iMessage) | Documented to autoplay, muted and looping, a direct MP4 in `og:video` (Apple TN3156). Built to that note; not yet tried in Messages.       | Plays                    |
| WhatsApp            | Still image only (image under 600 KB, per Meta's link preview page).                                                                       | Plays when sent as media |
| Slack               | Still image from us. Slack publishes no rule for `og:video`.                                                                               | Plays                    |
| Discord             | Documented to show an inline player for a direct MP4 in `og:video` on a `video.*` page, the image as poster. Built to that; not yet tried. | Plays                    |
| X                   | Still image; X uses the first frame of a GIF.                                                                                              | n/a                      |
| Facebook, LinkedIn  | Still image. Neither documents playing a direct `og:video` file from another site.                                                         | n/a                      |

Apple's limits (TN3156) and where the page stands: page HTML under 1 MB (about
25 KB), icons, images and video under 10 MB together (the card is under
600 KB, the video under 100 KB), tags readable without JavaScript and with no
redirect. A client that ignores video reads the same title, description and
image as before.

Motion also still travels as a file: the share sheet's "Send the animation"
hands the GIF to the system share sheet.

## Where a moment shows

- Player (iOS): `MomentsHost` shows the newest unseen moment once over the
  app, on the result screen and on final results; everyday puffs at check-in,
  booking, credits and first film.
- Player (web): `MomentsLayer`, once. A burst or a bloom takes the whole
  screen: the ground crosses from Night court to Golden hour for a win,
  silver or bronze for those medals, the club's colour for a membership; the
  powder blooms across the viewport and the medal or the mark, the headline
  and the actions sit in the middle. A loss, a finished season and a place
  from 4th down are full screen and quiet (the ground cools to Tide, no
  dust). It is a dialog while open; a press outside the actions or Escape
  puts it away. A puff stays a small note in the corner that never blocks
  the page. It shows on Home, and on a match's own result page and score
  sheet for that match (`pending` with the `subject`); never on another page
  in the middle of a task.
- Medals and place chips sit beside final placings on the event's results
  page, on "My day" once results are confirmed, in HQ's confirmed placings
  (small, no powder) and on the profile's medal shelf.
- Pro: a calm note on Today for the staff kinds.
