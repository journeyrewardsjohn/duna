# The team board: moving players, naming teams and pasting a list

Where: HQ, an event's division page (`/events/<event>/divisions/<division>`), section "Players by team". It shows for divisions with teams of two or more. Owners, managers and directors can change teams (`sessions:write`); everyone else who can open the page reads.

Why (owner, 23 December 2026): "we should also work in Duna to allow for easy drag and dropping or moving of players between teams", and a spreadsheet of teams should become teams and players in Duna.

## Moving a player

- Drag a player onto another team to move them, or onto a player to have the two change places. The Move button on each row does the same with a keyboard or a thumb. It saves at once and offers Undo. Nobody is messaged.
- Doubles teams have exactly two players, so only a swap is possible. Bigger formats carry up to six.
- A team can be left short (it says "1 short") but never empty.
- **Money never moves.** A player's own payment goes with them. A team paid as one by its captain keeps that payment; whoever leaves it is still covered, and a move between a paid and an unpaid team is refused with the reason.
- **Captains.** If the captain leaves, the longest-standing teammate who has accepted becomes captain. Undo gives both teams their captains back.
- **Places stay.** A team that a move leaves short keeps its place and its seed.
- Refused, with the reason: a team that has started a match, a finished or cancelled event, a team whose captain hasn't finished paying, a player who is paying right now or hasn't accepted their invitation, and a team that changed since the screen was read.
- The draw follows: a team's name in the bracket is updated, its place in it isn't.

## Naming a team

"Name team" (or "Rename") on a team gives it its own name, up to 80 characters, with Undo. Leave it empty and the team goes by its first two players. The draw, the schedule and Duna Live show the new name. It works while matches are being played, because nobody moves, but not once the event is over. Two teams in a division can't share a name, however it is spelled. If someone else changed the name meanwhile, the change is refused.

## Adding teams from a list

"Paste a team list" reads a table copied from a spreadsheet (teams across the top, a team per row, or a player per line) or a CSV file. Reader: `packages/core/src/team-list.ts`.

1. Row or column labels ("Setter", "Open") become the player's position. "Team 1 (Twin Palms)" is called Twin Palms. Notes in brackets after a player, like "(XL)" or "($75)", are left out and the screen says which.
2. Each name is looked up. **A name never proves who someone is:** one exact match in the club is preselected and can be changed; a public Duna profile outside the club has to be chosen; someone already on a team in the event can't be picked.
3. A name on two teams is asked about: one team, the other, or two different people.
4. The organizer says if the teams paid outside Duna or enter free. Duna records no money either way.
5. After a last yes, all teams are added in the list's order, or none are. The first player on each team is the captain. Teams go straight into the field with those places held.

New players become people in the club without an account and with a private profile. Duna doesn't know their age, so juniors are added in People first, with their guardian, and then match by name.

The list is refused if the division hasn't enough room ("Make the field bigger" is on the same page), if a team name is taken, or while the event is live.

## Code

`packages/api/src/services/team-board/` (`plan.ts` has the rules without a database, `move.ts`, `rename.ts`, `import.ts`), router `operator.teamBoard`, HQ `apps/hq/components/events/team-board*.tsx` and `team-list*.tsx`. A team's own name and positions are `team_entries.team_name` and `team_entries.positions`. Model: `docs/state-machines/tla/TeamMoves.tla`.

## Complimentary entry

A division whose fee is 0 can be marked **Complimentary entry** in the event
studio (Divisions, under Entry fee). The club gives the places, so:

- HQ shows the fee as "Complimentary", not "Free", and a team let in without
  a Duna payment shows "Complimentary" (or "Paid outside Duna" when the team
  list said it was paid to the club).
- The public event page shows the price as "Complimentary". When every
  division is complimentary and full, the event reads "Registration full",
  with no waitlist and no register button.
- Complimentary divisions publish no schema.org offer: there is nothing for
  sale.
- Setting a fee above 0 turns complimentary entry off.
