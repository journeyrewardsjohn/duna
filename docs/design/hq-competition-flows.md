# HQ competition and programme flows

John, 22 December 2026: "dive into each of the actual sections of the products, ensure you think through how to make them intuitive. From creating pools for tournaments, to assigning courts (using an AI model …), to bracket management, ref assignment rules, etc. Then how leagues work? Clinics and the schedule for the day for certain clinics? One day or multi-day?"

The prototype (HQ artifact, **Events** in the sidebar) shows each flow with example data. This note covers the rules behind them, what exists in the code today, and what needs building.

## Principles for every flow

1. **One spine per event: build, then run.** A tournament is a short list of steps (format, teams and seeds, pools, courts and times, ref rules, bracket). Each step shows whether it is done and what it decided ("Done by 6:45 PM"). The event desk takes over on the day.
2. **Show the consequence before the commitment.** Picking a format shows the shape of the day, how many matches, the likely finish and whether it beats the venue's hard end. Picking how pools use courts shows the finish time, how many staff refs it needs, and who plays with no break.
3. **Duna proposes and the person applies.** Seeds, pools, court plans, refs and league reschedules are proposals. Each one says why ("Pool A keeps Court 1 all afternoon"). Applying asks once, says who sees what and that nobody is messaged.
4. **Rules, not cell-by-cell edits.** Refs are set as rules (the team sitting out refs; nobody refs twice in a row; share evenly; losers ref the next playoff match; the final gets a staff ref). Duna assigns from the rules and flags where a rule couldn't be kept.
5. **Rows, not pictures.** Everything is a table, a lane or a list that a person can scan, sort and act on.

## Tournaments

| Step             | What the person does                                                               | What Duna does                                                                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Format           | Picks pools then single elimination, pools then double elimination, or round robin | Shows the flow, match count, likely finish and minimum matches per team. Warns when the format runs past the venue's end time.                                                       |
| Teams and seeds  | Imports or confirms teams, then seeds them (moves any team up or down)             | Seeds by the team's average Duna Rating. Unrated players fall back to their teammates' average. Seeds lock when the first pool match starts.                                         |
| Pools            | Drags a team, or uses its menu, to move it                                         | Snakes the seeds (A: 1, 4, 5, 8; B: 2, 3, 6, 7) and keeps pools at four by swapping with the nearest seed. Shows a balance meter and flags two teams from the same club in one pool. |
| Courts and times | Chooses how pools use courts, asks for a plan, taps a match to see why, applies    | Places every match on a court and a time from the format, the courts, the show court and the hard end. Reports the finish, the shortest rest and the number of matches.              |
| Ref rules        | Turns rules on or off                                                              | Assigns a ref to every match, shows how many matches each team refs and how many staff refs are needed, and marks broken rules.                                                      |
| Bracket          | Reads the bracket and, when needed, swaps a team with a reason                     | Feeds pool places into the bracket (A1 v B4, B2 v A3, B1 v A4, A2 v B3) so top seeds meet last. Shows placeholders until pools finish. No podium until the final is played.          |

**What the code has today:**

- Divisions, pool play, playoffs and brackets: `packages/league-engine` (`generatePoolPlayoff`, `resolveCompetition`, tiebreakers).
- The event studio and desk: `apps/hq/components/events/`.
- Court suggestions in two places:
  - the event desk's "Auto-assign free courts" (`proposeCourtAssignments`, next free court);
  - the place layout's "Suggest courts for scheduled matches" (`planVenueLayoutCourtAssignments`). This one is rule-based: division priority per court, how long a match runs, and when a court frees up. No AI model is involved.

**Why court assignment felt broken (fixed on branch `fix-court-plan`):**

- Once the layout was published, the event's court settings were locked. A plan could be worked out but never applied.
- "Work out a plan" failed until the settings had been saved separately.
- An applied plan didn't update the event desk until it was reloaded.

**To build next:**

- Move court planning into the event (the Courts and times step) and retire the copy in Setup, Places, Layout.
- One planner that covers the pool/court strategy choice, rest and the hard end.
- Ref rules in the engine. Today there is only an "officiating team" capacity for scorekeepers; there are no assignment rules.
- A "why" for every placement.

## Leagues

- **Season page.** Night, courts and weeks at the top. A week strip shows played weeks, the current week and playoffs. The selected week lists every match by time and court, with scores once played. Byes are shown as a row.
- **Standings.** One table per division, with playoff places marked. The tiebreakers are written out.
- **Rain out.** One action on a night moves that week and every later week by a week. It previews the new playoff date, then drafts a message to every team for the person to send.
- **Rules that come up every season:** subs within 0.5 Duna Rating, the forfeit time, and rain outs.
- **In the code today:**
  - `packages/league-engine/src/season.ts`: season states, a round-robin schedule with byes, fixtures.
  - The HQ pages: `events/leagues`.
  - The registration deadline from the 17 December work.
- **To build next:**
  - Rain-out shifting as one previewed change.
  - A sub rule tied to Duna Rating.
  - Playoff seeding straight from standings.

## Clinics and camps

- **One day.** An agenda (check-in, warm-up, skills rotation, games, Q and A) and a rotation grid. Players are split into groups from what they said at booking (age, level) and their Duna Rating, and groups rotate through every coach and station on a fixed timer. Families can stay together.
- **Several days.** The same plan per day. Players book the whole camp or single days, and each day shows who is coming (whole camp versus day pass) and has its own check-in.
- **In the code today:**
  - The event studio only creates tournaments.
  - Clinics live under training programmes (`packages/api/src/services/training-programs`) and the catalogue's `clinic` subtype.
  - Clinic attendee names aren't stored for ticketed clinics (a gap found on the Crabb Classic).
- **To build next:**
  - A clinic kind in the event studio, with days, groups, stations and the rotation.
  - Attendee names on every spot.
  - Day passes priced against the whole camp.

## Open questions for John

1. Should a pool share one court by default (refs from the pool, two short breaks with no rest) or use two courts with staff refs?
2. Ref assignment: are paid refs a thing at your events, and should Duna track what they're owed?
3. Clinics: should they become an event kind in the studio, or stay a training programme with a day plan?
