# HQ competition and programme flows

John, 22 December 2026: "dive into each of the actual sections of the products, ensure you think through how to make them intuitive. From creating pools for tournaments, to assigning courts (using an AI model …), to bracket management, ref assignment rules, etc. Then how leagues work? Clinics and the schedule for the day for certain clinics? One day or multi-day?" And then: "ensure you have looked at our actual live code".

**Checked against production:** duna-hq production runs commit `6266046` (main, #511), and this note was checked against that commit. In the prototype (HQ artifact, **Events**), every step is marked **In HQ today** or **New**.

## Principles

1. **One spine per event: build, then run.** Each step shows whether it is done and what it decided.
2. **Show the consequence before the commitment.** Show the finish time, the staff refs needed, who plays without a break, and whether the event runs past closing.
3. **Duna proposes and the person applies.** Every proposal says why. Applying asks once and says who is told.
4. **Rules, not cell-by-cell edits.** This applies above all to refs.
5. **Rows, not pictures.**

## Tournaments: live today versus new

| Step             | In HQ today (6266046)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | New in the prototype                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format           | The event studio's format cards: pool play into a bracket, single, double, King or Queen of the Beach. The "Where and when" preview places every match on the chosen courts with `scheduleTournament` and gives the finish and how many courts would fit (`studio-format.ts`, `studio-schedule.ts`).                                                                                                                                                                                  | A warning when the format runs past the time the venue closes.                                                                                                                                                            |
| Seeds            | Seeding by first come, Duna Rating (score, best 8, 12 months) or by hand. Recalculate seeds, then Finalize seeds once entries close (`event-division.tsx`).                                                                                                                                                                                                                                                                                                                           | Move a team up or down in place.                                                                                                                                                                                          |
| Pools            | Make the draw (format and pool count), Swap a team between pools, Finalize draw. Pools are filled in snake order.                                                                                                                                                                                                                                                                                                                                                                     | Drag and drop, a balance meter, and a warning for two teams from the same club.                                                                                                                                           |
| Courts and times | **The gap.** `persistDivisionBracket` creates every match with no court and no time, and `publishTournamentLive` refuses to publish until every match is scheduled. A person moves each match by hand (Schedule, Move), or uses the rule-based planner hidden in Setup › Places › Layout, which only works for an event-linked layout version. The API's `generateSchedule` query is not wired to any screen. The desk's "Auto-assign free courts" only fills free courts on the day. | One "Plan courts with Duna" step in the event. It uses the same scheduler, offers a choice of how pools use courts, shows a reason for every match, and applies everything at once.                                       |
| Refs             | An officiating team can be assigned to a match by hand on the event desk, and its players keep score (`assignOfficiatingTeam`).                                                                                                                                                                                                                                                                                                                                                       | Ref rules (the team sitting out refs; nobody refs twice in a row; share evenly; losers ref the next playoff match; the final gets a staff ref), automatic assignment, the count each team owes, and broken rules flagged. |
| Bracket          | Pools feed the playoff by `generatePoolPlayoff` (A1 v B4, B2 v A3, B1 v A4, A2 v B3). The Brackets screen shows pool standings and rounds; Finalize lives there. Tiebreakers: matches won, then head to head, set ratio, point ratio, points scored, fewest forfeits, coin toss.                                                                                                                                                                                                      | Placeholders shown before pools finish, and the ref for each playoff match.                                                                                                                                               |

**Court assignment bugs** (fixed on branch `fix-court-plan`):

- The layout planner's settings locked once the layout was published, so Apply never appeared.
- Planning failed until the settings were saved separately.
- An applied plan didn't refresh the event desk.

The planner is rule-based; it doesn't call an AI model.

## Leagues: live today versus new

- **In HQ today:**
  - The season page (`components/leagues/season-view.tsx`): weeks with byes, results (including forfeits), standings, and playoffs (top N, third place optional).
  - Sub requests approved or declined from a sub list.
  - Reminders.
  - Rain out: the week and every later week move back seven days, and players are told on confirm (`rainOutWeek`).
  - Forming teams and a schedule preview.
- **New:**
  - The week strip with fixtures and standings side by side.
  - A sub rule tied to Duna Rating.
  - A time after which Duna proposes a forfeit.

## Clinics and camps: live today versus new

- **In HQ today:**
  - The event studio says clinics, camps and classes are made in Offerings.
  - An Offering is weekly, on set dates, or booked from coaches' availability, with sessions of up to 2 hours, a price and a group size. Each date is booked on its own.
  - Practice plans in Training run blocks in parallel groups on different courts (`plan-model.ts`), but they aren't tied to a clinic offering.
- **New:**
  - A clinic day plan (check-in, warm-up, rotation, games, Q and A).
  - Groups built from what players said at booking and their Duna Rating.
  - A coach and station rotation grid.
  - Check-in by group.
  - For several days: whole-camp or day-pass booking, and a per-day plan and roster.
  - Clinic attendee names are still not stored for ticketed clinics.

## Suggested order to build

1. **Plan courts and times in the event.** It removes the hand-scheduling that blocks every publish today, and it reuses `scheduleTournament`. It should replace the layout planner.
2. **Ref rules feeding `assignOfficiatingTeam`.** The storage exists; only the rules and the assignment are missing.
3. **Clinic day plan.** Attach a practice-plan-style agenda and groups to a clinic offering. Then add multi-day bundles.
4. **Pool polish:** drag and drop, balance, same-club warning.

## Open questions for John

1. Pools: should they share one court by default (teams ref each other, finishes about 6:45 PM for 8 teams), or use two courts with staff refs (about 4:30 PM)?
2. Are paid refs a thing at your events, and should Duna track what they are owed?
3. Clinics: should they stay Offerings with a day plan added, or become an event kind in the studio?
