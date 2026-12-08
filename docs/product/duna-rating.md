# Duna Rating

One number from 1 to 8 for beach doubles, with how sure it is.

| Piece                       | Where                                                     |
| --------------------------- | --------------------------------------------------------- |
| Starting levels (one table) | `packages/core/src/volleyball/duna-rating.ts`             |
| Engine (pure)               | `packages/rating/src/index.ts`, `levels.ts`               |
| Main-draw experience        | `packages/rating/src/pro-experience.ts`                   |
| Backtest                    | `packages/rating/src/backtest.ts`                         |
| Replay, writer, preview     | `packages/api/src/services/duna-rating/projection.ts`     |
| Super Admin result edits    | `services/duna-rating/result-edits.ts`, `admin.matches.*` |
| Level-ups and notices       | `services/duna-rating/level-ups.ts`, `notices.ts`         |
| Onboarding prior (job)      | `services/duna-rating/profile-prior.ts`                   |
| Public page                 | `apps/web/app/(next)/(site)/duna-rating`                  |

## The scale

About 1–2 is new to the game, 2–3 pickup, 3–4 local tournaments, 4–6
collegiate, 6 and above professional (`DUNA_RATING_PRO_THRESHOLD`). The best
players in the world sit near 7–8.

## Where a rating starts

`dunaRatingLevelPriors`, each with a wide starting uncertainty (phi):

| Level                     | Start | phi |
| ------------------------- | ----- | --- |
| Elite professional        | 7.0   | 200 |
| Professional tour         | 6.5   | 210 |
| Semi-pro or national tour | 6.0   | 220 |
| Collegiate                | 5.0   | 240 |
| Local tournaments         | 3.5   | 280 |
| Pickup                    | 2.5   | 320 |
| New to the game           | 1.5   | 350 |

A level is a starting point only. There are no floors: results alone decide
where anyone ends up. (Verified floors existed briefly in December 2026 and
were removed; the `ratings.verified_floor` column is no longer read or
written and is dropped by a later migration.)

Nothing known at all: 2.0, phi 350.

**Onboarding answers** (`dunaRatingStartingPrior`): professional by the
strongest tour's tier (7 / 6.5 / 6; an indoor-only professional starts near
college level on sand); collegiate 4.8–5.2 by years; local tournaments
3.4–4.2; pickup 2.2–2.8 (no years yet: 1.5). Missing years widen the
uncertainty. The onboarding summary shows `dunaRatingStartingRange`: the centre
is exactly what is applied, the range one standard deviation either side.
A self-reported answer sets the start only.

The `rating.profile-prior` job applies it: no confirmed results, the prior
becomes the rating; fewer than 12, the projection is replayed from the new
start; 12 or more, nothing changes.

## Imported results anchor the pool

Each imported result carries the level of its event
(`competitionLevelForEvent`), first match wins:

1. The event category (FIVB Elite, Challenger, Future, OlyQu, WCQ; AVP
   League; AVP double-elimination main draws).
2. A title that names the tour: Elite16, BPT Elite, World Championships,
   Olympics and AVP main-tour (Heritage, Gold, Pro Series, League) events are
   elite; Challenge, AVP Contender and FIVB events are pro; Futures, AVP Next
   and national tours are semi-pro; NCAA and college are collegiate. Other
   AVP-branded events (America, Big Money, Stay & Play, Juniors) are not.
3. A professional feed (bvbinfo and AVP: elite; FIVB: pro).
4. Any other source (the legacy archive, volleyball-life) is professional
   only when the event is positively identified as a tour stop: a
   professional feed lists an event of the same name, or the legacy archive
   names it by a bare host city ("Gstaad", "The Hague"), its convention for
   tour stops. Otherwise it is a local tournament ("Blue Sky Adult April
   '25", "Fudpucker 4 Player Coed", a street address). The archive marks
   every row professional, so that flag alone counts for nothing.
5. A rated match with no import record pointing at it uses the record it was
   created from (`format.importedMatchId`), else its own verification
   (imported-professional is pro).

A qualifying round drops elite to pro and pro to semi-pro.

A player enters the pool at the level of the first verified event they
played; a world-ranked player (latest top 200 per gender) enters at elite.
Because the professional pool mostly plays itself, this is what puts it at
6–8; the spread inside it comes from results.

## Professional main draws

Reaching the main draw of a professional event is evidence of level
(`applyMainDrawAppearance`): each distinct main-draw event a player appears
in adds **0.05**, once per event, **0.3** at most. It is a one-time step, not a
floor: results move the rating from there in either direction. Qualifiers
(most are open) add nothing; their matches still count as results.

A result is in a main draw (`createMainDrawTracker`) when its event is elite
or pro and:

- the source labels the round and it is not a qualifier round (bvbinfo's W1,
  C2, pools, semis, finals; AVP and FIVB "Main Draw"); Q1, CQ, LL and
  "Qualification" are the qualifier; or
- the source does not label rounds (the legacy archive) and the team is
  playing its third day at the event: a qualifier is over within two days.
  Only earlier days count, because the order of matches within a day is not
  recorded.

When the same match was imported twice and one copy was set aside as a
duplicate, the kept copy takes its draw from the set-aside one if only that
copy names the round (bvbinfo labels rounds; the legacy archive, whose exact
dates win, does not). A qualifier label wins over a main-draw one.

One event is one key across sources: the host city or event name without
tour and gender words, and the year (`proEventKeyFor`: "BPT Elite16 Gstaad -
Men's" and bvbinfo's "Gstaad" in 2025 are the same). The step is applied in
the replay before the match is rated and recorded on that match's rating
event as `mainDrawStep`.

## How a match moves a rating

- The result and the expectation are in the same units. The result is half
  the win and half the share of points won; the expectation is half the win
  probability (from weak-link team strength: the weaker partner counts 0.62)
  and half the point share teams that far apart usually take, 0.5 + 0.09 per
  display point of gap (`expectedResult`). So a team that takes more points
  than expected gains on that half even in a loss, a favourite that wins with
  fewer points than expected gains less, and a blowout loss to a weaker team
  costs more. A lopsided score multiplies the movement by 1 + 1.5 × the point
  margin (60% of the points: × 1.3).
- Movement per player: `baseK` 56 × the player's responsibility × their own
  uncertainty weight, `(phi / 100)²` clamped to 0.5–3. Early matches move a
  rating up to three times as much; a settled one half as much.
- Uncertainty shrinks by Glicko's information update after each result, to a
  minimum of 45. Confidence: Provisional above 220, Developing above 130,
  Reliable above 65, Locked below.
- Equal partners share a result equally; nothing about a rating depends on
  the order players or partners are listed in (team members are read sorted
  by person id, and a test swaps partner order).
- Repeat opponents within 30 days count for 1/√n.
- The weekly gain cap (0.35) applies only once phi has settled to 130 or less.

Players see the confidence label with the number of confirmed results.

## Time away

A year or two without results barely changes ability; three to five years
does. `ageRating` (`packages/rating/src/ageing.ts`) is a pure function of the
state at the last confirmed result and the time since:

- 0–12 months: nothing changes.
- 12–36 months: the number stays; phi grows the way Glicko's does
  (phi² + 150² per year past the first), so confidence steps down and the
  first matches back move the rating more.
- From 36 months: the rating also eases down 0.1 a year, at most 0.6.
- Ageing alone never takes phi above 215, so it never makes a rating
  Provisional (which would hide the number).

Each `ratings` row stores the state as of the last result and
`last_result_at`. Ageing is applied before a returning player's next result
(in the replay and in the incremental update) and whenever a rating is read
(the person summary, Super Admin previews), so there is no nightly job and it
never compounds.

The numbers were tuned on the walk-forward backtest over the production
replica, on matches where a player returned after 12+ months (227 matches)
and 36+ months (61). With ageing: all matches Brier 0.2217 (0.2222 without),
returners after 36+ months 0.1714 (0.1746). Faster decay (0.15 or 0.25 a year)
predicted returners worse.

**Inactive.** No confirmed result in 24 months
(`DUNA_RATING_INACTIVE_MONTHS`): profiles and ranking rows show "Inactive"
with "Last played {Mon YYYY}". Everyone with a Duna Rating stays in the Duna
rankings, ranked by their aged rating (`ageRating` applied when the rankings
are read), so the order reflects time away. Profiles and ratings stay.

## Each match counts once

The same match imported from more than one source (bvbinfo, the legacy
archive, volleyball-life), or created twice by one import, is rated once
(`services/duna-rating/duplicates.ts`). Two rated matches are the same result
when they have the same four players and the same set scores, in either
orientation and in any order, on the same occasion: within three days, or in
the same calendar year when either date is a bare year (bvbinfo dates some
matches 1 January, stored at noon UTC, so the time of day is ignored).
The one kept is the match its import record points at, then an exact date
over a bare year, then the source (tour feeds, bvbinfo, volleyball-life, the
legacy archive), then the earliest. The others leave the rating
(`rating_eligible` false) and their import records are marked `duplicate`;
nothing is deleted. Every `rating.rebuild` job sets duplicates aside before
it replays, and approving an import checks for an already-rated result first.
Approval creates its team and match ids from the import record, so a second
approval of the same record (a bulk backfill racing a player's claim) creates
nothing.

## Replays and corrections

The projection is a pure replay of every rated match in time order
(`replayDunaRating`), so it is the same however often it runs. It runs after
a dispute decision, a Duna Live correction, a Super Admin edit, and once after
the deploy that introduced this model (migration `0149` queues a
`rating.rebuild` workflow job; the workflows cron runs it). A recalibration
records the levels people already hold without sending level-up pushes.

Super Admin edits (`admin.matches.editResult` / `voidResult`, the MCP tools
`edit_match_result` / `void_match_result`): any match, even a confirmed one;
`match_result_corrections` keeps the before and after; the match is marked
corrected; the projection is replayed; every participant and a junior's
verified guardians get an in-app message and a push with the old score, the
new one and how their Duna Rating moved. A Duna Live match goes through the
event's own corrections. `previewEdit` shows the effect before saving.

## The ring

The Duna Rating is drawn as two rings (`RatingRing`, web and native; the
model is `packages/tideline-core/src/rating-ring.ts`). Owner direction
2026-12-08.

- **The outer arc is progress to the next level.** It fills through the
  current whole level: a 4.62 is 62% of the way from level 4 to level 5. The
  tick at the top marks the next level. The chip says what is left, "0.38 to
  level 5"; from 6.0 the Pro badge sits on its own line above the label
  ("Duna Rating · Pro") and the chip still counts to the next level ("0.80 to
  level 7"). At 8.0 the top of the scale is reached: a full arc and "Top
  level". Below about 180 px the chip sits under the ring.
- **The inner band is accuracy.** Three segments for how sure the number is:
  one is early (Provisional), two is settling (Developing), three is settled
  (Reliable or Locked). It never carries meaning alone: the caption under a
  large ring, the tooltip on the web and the text alternative say it in
  words, "Accuracy: settling, 12 confirmed results".
- **Provisional** is a dotted ring and a dash, with the matches still needed.
- **Motion** (Rise, Rally, Cross only; nothing bounces). On first view the
  arc Rises from the start of the level and the accuracy segments fill in
  sequence. After a match (`rise="change"`) it Rises from the old value.
  Reduced motion shows the end state at once.
- Ratings are Geist 600 with tabular figures.

## Level-ups

Crossing 3, 4, 5, 6 or 7 upward is recorded once per level in
`rating_level_ups` and pushed when the rating moves; never on a drop. Crossing
6 reads "You're a Pro". Quiet hours hold the push back; demo clubs and
reserved addresses get nothing; juniors' moments are not shareable.

The celebration plays in the ring, where the player sees their rating: the
result after a confirmed match, Home, and Results / Profile (the Duna Rating
screen on the Player app). The previous value was below N and the current is
at or above it; the arc completes the old level, the ring Rallies with a
Golden hour powder burst (inside its card), the number counts up, the chip
reads "Level N reached" ("You're a Pro" at 6), then the ring Crosses into the
new level with the arc from 0. A success haptic marks the Rally on the
Player app.

Once per level per person: the ring reads the person's `rating-milestone:whole:N`
moments (`player.moments.pending` with the `rating` subject; the moments
are derived from the rating's history and the `moment_views` ledger says
what was seen). It plays the highest unseen level and, when it starts, marks
every unseen whole-level key seen on the server (`markSeen`) and on the
device, so it never replays on another page view or another device. A result
screen plays only the level that result crossed. It waits while a
full-screen moment (the win) is up, and the full-screen layer never shows a
level-up itself. Juniors get the celebration with no sharing; adults are
offered Share when it finishes. A provisional rating shows no number, so its
level-up is not played until the number shows (the moment lasts 14 days).

## Tuning closeness and main draws (December 2026)

Walk-forward over the anonymised production replica (2,920 deduplicated
results; the replica reproduces every stored production rating exactly).
Brier / log loss; lower is better.

| Model                                                                 | Brier      | Log loss   |
| --------------------------------------------------------------------- | ---------- | ---------- |
| Before (0.8 win / 0.2 points against a win probability, × up to 1.35) | 0.2234     | 0.6379     |
| Same-unit closeness only                                              | 0.2234     | 0.6379     |
| Main draws only (0.05 per event, 0.3 cap)                             | 0.2189     | 0.6284     |
| **Adopted: same-unit closeness + main draws**                         | **0.2176** | **0.6256** |

- **The point-share slope.** Regressing the point share on the pre-match
  gap gives 0.064 per display point over all results and 0.086 between
  players with 30+ results each (noisy ratings flatten the fit). 0.09 is
  used (0.064: 0.2177; 0.15: 0.2174).
- **Win weight and multiplier.** Half the win and half the points beat 0.65
  (0.2179) and 0.8 (0.2187); the margin multiplier still helps once the
  units agree (without it 0.2194). Closeness on its own neither helps nor
  hurts; it helps once qualifier players are no longer rated like main-draw
  players.
- **Sets.** Adding sets won to closeness did not help once expectation and
  result share units (sets follow points); a three-set loss already counts
  through its points.
- **Main-draw options** (on the adopted closeness): a step per distinct
  main-draw event predicted best (0.2176 at 0.05 / 0.3 cap; 0.2164 at a 0.5
  cap, which pins 15 players at the 8.0 ceiling, so the owner's 0.3 was
  kept); an entry prior shift for players entering through a main draw
  0.2225; qualifying through as a won match against the qualifier field
  0.2232. Only labelled rounds (no third-day rule): 0.2228.
- **bvbinfo.** bvbinfo publishes no rating. Per player it shows best finish
  and winnings, and per season and tour (AVP, FIVB, NVL, CEV and others) the
  events played, finishes, prize money, tour points and the season's points
  rank. Using the best earlier season rank as an entry prior improved Brier
  by 0.0013 at best, overlapping main draws; production holds those figures
  for 2 of 645 bvbinfo profiles (only directly imported players' pages are
  fetched), so it is not used yet.

## The backtest guard

`runRatingBacktest` replays matches walk-forward, predicting each before
learning from it, and compares Duna with Elo baselines. A model change must
not predict worse than the model it replaces; `levels.test.ts` checks the
anchored model against weak-link Elo on a synthetic tiered league.
