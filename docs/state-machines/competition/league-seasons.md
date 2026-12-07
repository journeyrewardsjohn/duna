# League season lifecycle

**Kind today:** explicit (one stored status, every change a named server transition). **Area:** competition. **Product doc:** [`docs/product/leagues.md`](../../product/leagues.md)

## Where it lives

| Fact               | Column                                                                                                           | Written by                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Status             | `league_seasons.status` (varchar + CHECK)                                                                        | `services/leagues/lifecycle.ts` `transitionSeason` only                                   |
| Week N of M        | `league_seasons.current_week` (0 before the season starts), `league_seasons.weeks`                               | `transitionSeason` (`start-season` sets 1, `advance-week` adds 1)                         |
| Optimistic version | `league_seasons.version`                                                                                         | every season write; a transition names the version it read                                |
| Transition log     | `league_season_events` (append-only, unique per season and request id)                                           | `transitionSeason`, in the same transaction as the status change, with an `audit_log` row |
| Schedule           | `league_weeks` (phase `regular` / `playoffs`), `league_fixtures` (a bye is a fixture with one team and no court) | `publish-schedule`, `start-playoffs`; `rainOutWeek`, `rescheduleFixture`                  |
| Result             | `league_fixtures.status` (`scheduled`, `reported`, `disputed`, `final`, `bye`, `cancelled`)                      | `services/leagues/results.ts`                                                             |
| Playoff seeds      | `league_teams.seed`, frozen when the playoffs start                                                              | `start-playoffs`                                                                          |
| Champions          | `league_divisions.champion_team_id`, `runner_up_team_id`                                                         | `complete`                                                                                |

The rules are pure functions in `packages/league-engine/src/season.ts`: `planSeasonTransition` (guards), `generateLeagueSchedule`, `decideLeagueResult`, `computeSeasonStandings`, `seedLeaguePlayoffs`, `resolvePlayoffBracket`. The service reads facts on the primary, asks the engine, then writes.

## States

| State               | Meaning                                                 |
| ------------------- | ------------------------------------------------------- |
| draft               | Being set up; not public                                |
| registration-open   | Public; teams and players join (paid through checkout)  |
| registration-closed | No new places; new sign-ups go on the waitlist          |
| scheduled           | Schedule published to players; play has not started     |
| in-season           | Week N of M; results entered weekly                     |
| playoffs            | Regular season fixed; bracket seeded from the standings |
| completed           | Champions written                                       |
| cancelled           | Open matches cancelled; paid entries refunded           |

## Transitions

| From                                | Action              | Guard (the refusal names it)                                                 | To                  | Side effects                                                                                      |
| ----------------------------------- | ------------------- | ---------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------- |
| draft                               | open-registration   | a division, weeks, a night and a court                                       | registration-open   | creates the season's hidden catalog offer when it has a price                                     |
| registration-open                   | close-registration  | none                                                                         | registration-closed |                                                                                                   |
| registration-closed                 | reopen-registration | none                                                                         | registration-open   |                                                                                                   |
| registration-closed                 | publish-schedule    | every division has two registered teams; no individual sign-up left unplaced | scheduled           | unpaid entries withdrawn; weeks and fixtures written; players notified                            |
| scheduled                           | start-season        | none                                                                         | in-season (week 1)  |                                                                                                   |
| in-season                           | advance-week        | not the last week; no open result in this or an earlier week                 | in-season (week+1)  | stale player reports auto-accepted first                                                          |
| in-season                           | start-playoffs      | playoffs configured; last week; no open regular result                       | playoffs            | seeds frozen; playoff week and bracket fixtures written; playoff players notified                 |
| in-season (no playoffs) or playoffs | complete            | every result in; each division has a champion (playoffs)                     | completed           | champions and runners-up written (from the bracket, or the table without playoffs)                |
| any but completed / cancelled       | cancel              | a reason (5+ characters); `payments:write` when there are paid entries       | cancelled           | open fixtures cancelled; paid orders refunded through `refundOrganizationOrder`; players notified |

A transition that loses a race (two staff pressing at once) fails with CONFLICT: the update requires the status and version it read.

## Fixture results

Same rules as match results ([`result-confirmation-and-corrections.md`](result-confirmation-and-corrections.md)):

| From                                    | Event                           | Who                                                    | To       |
| --------------------------------------- | ------------------------------- | ------------------------------------------------------ | -------- |
| scheduled                               | report (sets)                   | a player on either team (or an approved sub that week) | reported |
| reported                                | confirm                         | a player on the other team                             | final    |
| reported                                | dispute (reason 5+ chars)       | a player on the other team                             | disputed |
| reported, 30 minutes untouched          | auto-accept                     | the server (on the next read or transition)            | final    |
| scheduled / reported / disputed / final | enter or correct (always final) | staff with `sessions:write`                            | final    |

Regular-season results are open only while the season is in season; once the playoffs start they are fixed (seeding depends on them). A playoff result fills the next bracket match; it can be corrected until a later playoff match is played.

## Replay to a stage

`replaySeasonTo(context, { seasonId, target, throughWeek?, playCurrentWeek? })` takes a draft or open season with its teams to any state by calling `transitionSeason` for each step of `seasonPathTo`, entering staff results for open matches on the way. It never writes a status directly. The demo seeder (`seedDemoLeagueSeasons`) uses it, and a demo stage control can rebuild a season at a chosen stage the same way.
