/**
 * Reading `registrations` rows that a club entered
 * (docs/product/club-entries.md).
 *
 * `registrations.person_id` is a player on every row but these: here it is
 * the director who sent the entry. Anything that reads it as "a player at
 * this event" uses `ownRegistration`, or it would count the director as
 * playing once per team.
 */
import { registrations } from "@duna/db";
import { eq, sql } from "drizzle-orm";

/** The person on the registration is the one taking part. */
export const ownRegistration = () => eq(registrations.enteredByClub, false);

/**
 * True until the club hands in who plays: `team_entries.paying_person_id` is
 * still the director, so the team has no known player yet. Needs
 * `registrations` in the query, under its own name.
 */
export const rosterPending = () => sql<boolean>`(
  registrations.entered_by_club AND NOT EXISTS (
    SELECT 1 FROM club_entry_teams AS entry_team
     WHERE entry_team.registration_id = registrations.id
       AND entry_team.roster_submitted_at IS NOT NULL
  )
)`;

/** "Bay Volleyball 16 Gold": how other clubs, brackets and scores name it. */
export function entryTeamName(clubName: string, teamName: string): string {
  const club = clubName.trim();
  const team = teamName.trim();
  return (
    team.toLowerCase().startsWith(club.toLowerCase()) ? team : `${club} ${team}`
  ).slice(0, 80);
}
