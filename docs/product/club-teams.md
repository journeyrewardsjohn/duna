# A club's teams

Where: HQ, Training › Teams (`/training/teams`), a team's page, and Import rosters (`/training/teams/import`). Everyone who can see people reads (`members:read`); changing needs `members:write`.

Why (owner, 24 December 2026): teams must not need a program, a player's place on a team is temporal, and the same model has to hold college and professional teams.

## A team

- A team belongs to a club. **A program is optional.** A team published by a program's tryouts is carried into the same list and stays linked to it.
- Kind: juniors, high school, college, professional or adult. Age limit, players (girls, boys, mixed), format, level and the club's own team code are optional.
- Archiving hides a team and keeps its history. It can be undone.

## A place on a team

- A place has a start and an end (`club_team_members`, no two spells of one person in one role on one team overlap). Leaving a team ends the spell; it never deletes it, except when the person was added by mistake.
- It carries what belongs to that team: role, number, position, captain.
- High school, class year and college commitment belong to the person (`player_athletics`). A club can fill them in; **what the player or their family says wins** and a club can't overwrite it.

## Reading rosters

Files (spreadsheets, PDF, photos), pasted names, or the club's own website. The reader proposes teams and people; a person checks them and says "Keep".

- Files are read and dropped. Only the draft is kept, until it is used or 14 quiet days have passed.
- Nobody is removed from a team by an import, and nobody is written to by one.
- A name never proves who someone is. A match comes from this club's own people or a verified address, and shows the small Duna mark.
- **A website that asks bots to stay away:** the notice is shown, and the director, who runs the club, can allow the read. The permission is recorded with who gave it and when. A page that refuses with a sign-in or a block is not worked around.
- The first read also sets the club's identity when it has none: logo, colours, photo, tagline, about, and a first card background, which a person publishes when the video is ready.

## Inviting

- Saving an address sends nothing. A person chooses who to write to, sees the email and confirms.
- **A junior is only reached through a parent or guardian.**
- Until someone accepts, the club has its own record of the player, not an account. Accepting puts that record on the account: a player takes it over; a parent picks a child they already have or adds one with the required consent.
- At most 5 emails per address, 10 minutes apart; a link works for 60 days; a corrected address turns the old link off.
- `/api/cron/club-invitations` (web, `CRON_SECRET`) sends what is left of a long list.

## Code

`packages/api/src/services/club-teams`, `club-rosters`, `club-invitations`; routers `operator.clubTeams` and `player.clubEntries`; screens `apps/hq/components/club-teams`, `packages/ui/src/tideline/roster`, `apps/web/components/join`. Model: `docs/state-machines/tla/ClubInvitation.tla`.
