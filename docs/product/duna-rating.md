# Duna Rating

One number from 1 to 8 for beach doubles, with how sure it is.

| Piece                       | Where                                                     |
| --------------------------- | --------------------------------------------------------- |
| Starting levels (one table) | `packages/core/src/volleyball/duna-rating.ts`             |
| Engine (pure)               | `packages/rating/src/index.ts`, `levels.ts`               |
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

## How a match moves a rating

- Expected result from weak-link team strength (the weaker partner counts
  0.62), compared with the actual result, which blends the win (0.8) with the
  point share (0.2); a margin multiplier up to 1.35.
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

## Level-ups

Crossing 3, 4, 5, 6 or 7 upward is recorded once per level in
`rating_level_ups` and pushed when the rating moves; never on a drop. Crossing
6 reads "You're a Pro". The celebration is the `rating-milestone` moment
(`docs/product/moments.md`). Quiet hours hold the push back; demo clubs and
reserved addresses get nothing; juniors' moments are not shareable.

## The backtest guard

`runRatingBacktest` replays matches walk-forward, predicting each before
learning from it, and compares Duna with Elo baselines. A model change must
not predict worse than the model it replaces; `levels.test.ts` checks the
anchored model against weak-link Elo on a synthetic tiered league.
