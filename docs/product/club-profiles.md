# Club player profiles (migration `0161_club_player_profiles`)

A player has one Duna profile and takes it with them. Each club can keep its
own page about that player underneath it: number, position, an introduction, a
photo, a film, and any fields the club adds (block touch, walk-out song,
graduation year). When a player changes clubs, the old club's page stays with
the old club and the new club starts its own.

## What is live and what is the club's

Name and height come from the Duna profile each time the page is read. The
club can't change them. Everything else belongs to the club's page. The
website never uses the Duna photo, only the photo the club put on its page.

## Fields

Owners and managers set the club's fields at `/people/fields` (up to 30).

- A field has a kind (short text, long text, number, pick one, link), who
  fills it in (the player or the staff) and who sees it (staff only, staff and
  family, or the website).
- The kind never changes once the field exists. A staff-only field that has
  answers can't be opened to more people: what was written stays private.
- Retiring a field keeps its answers. Making a field private or retiring it
  also takes it off the website and out of anything waiting for a yes, and it
  does not come back without a new yes.

## Who does what

| Step                            | Who                                              |
| ------------------------------- | ------------------------------------------------ |
| Set the club's fields           | Owners and managers                              |
| Fill in the page                | Owners, managers, and coaches of that player     |
| Fill in the player's own fields | The player, or a junior's verified guardian      |
| Ask to show it on the website   | Owners and managers, behind a confirmation       |
| Say yes or no                   | An adult player, or a junior's verified guardian |
| Take it down                    | Anyone it is about, a junior included            |
| Say a player left, or is back   | Owners and managers, behind a confirmation       |

## The website

Nothing is public until the family says yes. The club asks with a copy of
the page as it is then (`asked`). A yes makes that copy public (`shared`);
later edits wait for a new ask. An answer names the ask that was on the
screen, so a yes to an older one is refused. A junior is shown as a first name
and a last initial. Leaving the club clears the public copy.

The ask also names the player's team, when the club has published it. The
website names a team only while both hold: the family said yes to it, and the
player is still on it (place accepted, not taken off, season not over). A
player who changes teams stays on the website without a team until the family
says yes to the new one.

`public.clubProfiles.list({ organizationSlug })` returns only shared copies,
each with its `teams` by name. A club site matches those names to its team
pages. A signed-in family's club site may also read
`player.clubProfiles.mine`, narrowed to that club; reading a page in full and
saying yes or no stay on Duna.

Duna does not notify the family when the club asks. The club's screen says so.

## Where it is

- API: `operator.clubProfiles`, `player.clubProfiles`, `public.clubProfiles`
  (`packages/api/src/contracts/club-profiles.ts`).
- HQ: `/people/fields` and the Club profile tab on a person.
- Player web: Club profiles on `/app/profile`, and
  `/app/profile/clubs/[organizationId]` (`?for=` a junior).
- Words shared by both: `packages/core/src/club-profiles.ts`. Model:
  `ClubProfileConsent.tla`. The player app has no screen for this yet.
