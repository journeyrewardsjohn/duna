# League seasons

How a club runs a league in Duna: a season of weekly play with registration,
a schedule, results, standings and playoffs. Plain words for owners and
support. Dated 6 December 2026. The lifecycle is in
[`docs/state-machines/competition/league-seasons.md`](../state-machines/competition/league-seasons.md).

## What a season is

A season is one league a club runs for a number of weeks: a Tuesday-night
coed league for eight weeks, junior doubles on Saturdays, a ladder. The club
sets:

- **Divisions** (Open, Coed, Women's…), each with an optional team limit.
- **How teams form.** Players enter as a team (a captain names the team and
  teammates join with its code), or players sign up on their own and the club
  forms balanced teams.
- **Weeks, nights and courts.** The first week, how many weeks, the league
  night and its hours, the courts, minutes per match and matches per team
  each week.
- **Price**, per team (the captain pays) or per player. Free seasons skip
  checkout.
- **Rosters and subs.** Players on court, the roster limit, whether subs are
  allowed and whether staff approve each sub.
- **Matches.** One set or best of three, and the score sets are played to.
- **Playoffs.** The top teams of each division into a single-elimination
  bracket (with a third-place match if wanted), or none: the table decides.

## The states a season moves through

Draft → registration open → registration closed (new sign-ups wait on the
waitlist) → schedule published → in season (week N of M) → playoffs →
completed with champions. A season can be cancelled at any point before it
completes, which refunds paid entries.

Each step is a button in HQ (Events › Leagues › the season › Overview).
Duna only offers what is possible now, and a blocked step says what to do
first ("Every division needs at least two teams", "Enter or confirm 2 results
from this week first").

## Joining and paying

- On duna.coach a player enters a team, joins a team with its code, signs up
  on their own, or joins the sub list.
- A paid entry is a normal order through the club's checkout: card payment,
  receipts, tax, the ledger and refunds work exactly as for any purchase. The
  place is held for 30 minutes while the player pays; an entry still unpaid
  when the schedule is published is withdrawn.
- When a division is full, or registration has closed, new teams go on the
  waitlist. Staff move a team in from HQ; a waitlisted team pays when it is
  moved in.
- Staff can add a team from HQ (paid at the desk, or free). Its players join
  with the team code.
- **Demo clubs** never take real money: the checkout records a simulated
  payment and the entry is confirmed at once.

## The schedule

Publishing builds a round robin for every division across the weeks: every
team plays every other team once per cycle (sides swap on a second cycle),
and with an odd number of teams one team has a bye each week. Matches fill
the night court by court, slot by slot; a court never holds two matches at
once and a team never plays two at once. If a week does not fit, publishing
says so ("Add a court, a night or shorter matches"). Staff can preview the
schedule before publishing.

- **Rainouts.** Staff mark a week rained out with a note; that week and every
  week after it move back seven days and the players are told.
- **Moving one match.** Staff can move a match to another week, time or court;
  Duna refuses a slot where the court or either team is already busy.
- **Reminders.** Staff send a week's reminder when they choose; it goes once.

## Results and standings

- A player reports the score; a player on the other team confirms it or
  disputes it with a reason. An unanswered report is accepted after 30
  minutes. Staff can enter or correct any result, and settle a dispute.
- Standings add up every final result across the weeks: ranked by matches
  won, then head-to-head among the tied teams, set ratio, point ratio, fewest
  forfeits and finally a recorded coin flip. A bye earns nothing.
- Staff move the season to the next week when this week's results are in.

## Playoffs and champions

When the last week's results are in, starting the playoffs seeds the top
teams of each division from the standings (the seeds are then fixed) and
schedules the bracket the week after the regular season. Winners move on as
results come in. Completing the season writes each division's champion and
runner-up; without playoffs the table's top team is champion.

## Cancelling

Cancelling needs a reason (players see it). Open matches are cancelled,
every player is told, and every paid entry is refunded in full to the
original payment through the club's refund path. Cancelling a season with
paid entries needs someone who manages money (an owner).

## Notices

The schedule being published, a rainout, a week's reminder, a final result,
a place in the playoffs and a cancellation go out as in-app notices and
pushes, with copies to a junior's verified guardians. A demo club sends
nothing.

## Public pages

A club's seasons appear on its duna.coach page; each season has its own page
with the schedule, standings and playoffs, using team names only (never
players). Demo clubs' pages are not indexed and are never in discovery.

## Who can do what in HQ

- Read seasons: anyone who can see events (`sessions:read`).
- Create, edit and run a season, its teams, schedule and results: staff who
  run events (`sessions:write`).
- Cancel a season with paid entries: also `payments:write`.

## Single-session leagues (before seasons)

Until December 2026 a league was one event of kind "league" with a weekly
schedule. Migration `0147_league_seasons` turned each into a season (one
week, the event's divisions, price and nights, same address name) and closed
the old event where nobody was entered. At the time Duna's production
database held one such league, open for registration with no entries. The
event studio no longer creates leagues; `/events?type=league` opens the
league list.

## For the apps

The API is shaped for the Player and Pro apps (`player.leagues.mySeasons`,
`player.leagues.season`, `join`, `pay`, `reportResult`, `confirmResult`,
`disputeResult`, `requestSub`), but the apps have no league screens yet.
