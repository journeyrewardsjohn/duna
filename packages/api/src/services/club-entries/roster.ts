/**
 * Handing in who plays (docs/product/club-entries.md). The club's team, as
 * it stands today, is copied to the event: a player who changes teams next
 * month still played this tournament. It can be handed in again until play
 * starts; the draw and the score cards follow.
 */
import {
  clubEntries,
  clubEntryPlayers,
  clubEntryTeams,
  clubTeamMembers,
  getTransactionalDatabase,
  orders,
  people,
  registrations,
  sessions,
  teamEntries,
  teamMembers,
} from "@duna/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  audit,
  type ClubContext,
  ClubError,
  clubToday,
  refuseBrokenRule,
  type Transaction,
} from "../club-teams/access";
import { lockTeam, onTeamOn } from "../club-teams/teams";
import { entryTeamName } from "./entered-by-club";
import { isPaidOrder, placeStatus } from "./place";

export async function submitRoster(
  context: ClubContext,
  input: { readonly entryTeamId: string; readonly clubTeamId: string },
): Promise<{ readonly entryId: string }> {
  try {
    return await getTransactionalDatabase().transaction((transaction) =>
      submitRosterIn(transaction, context, input),
    );
  } catch (error) {
    return refuseBrokenRule(error);
  }
}

export async function submitRosterIn(
  transaction: Transaction,
  context: ClubContext,
  input: { readonly entryTeamId: string; readonly clubTeamId: string },
): Promise<{ readonly entryId: string }> {
  const { now, organizationId } = context;
  const day = await clubToday(organizationId, now, transaction);
  await lockTeam(transaction, organizationId, input.clubTeamId);
  // One roster at a time per event, so a player on two teams is seen by the
  // second one (ClubEntry.tla, finding F43).
  await transaction.execute(sql`
    SELECT pg_advisory_xact_lock(hashtextextended('club-entry-roster:' || entry.session_id::text, 0))
      FROM club_entry_teams AS place
      JOIN club_entries AS entry ON entry.id = place.club_entry_id
     WHERE place.id = ${input.entryTeamId}::uuid`);
  const [row] = await transaction
    .select({
      place: clubEntryTeams,
      entry: clubEntries,
      registration: registrations,
      teamEntry: teamEntries,
      startsAt: sessions.startsAt,
      orderStatus: orders.status,
    })
    .from(clubEntryTeams)
    .innerJoin(clubEntries, eq(clubEntries.id, clubEntryTeams.clubEntryId))
    .innerJoin(
      registrations,
      eq(registrations.id, clubEntryTeams.registrationId),
    )
    .innerJoin(teamEntries, eq(teamEntries.registrationId, registrations.id))
    .innerJoin(sessions, eq(sessions.id, clubEntries.sessionId))
    .innerJoin(orders, eq(orders.id, clubEntries.orderId))
    .where(
      and(
        eq(clubEntryTeams.id, input.entryTeamId),
        eq(clubEntries.organizationId, organizationId),
      ),
    )
    .limit(1)
    .for("update", { of: [clubEntryTeams, teamEntries] });
  if (!row) throw new ClubError("NOT_FOUND", "This entry was not found.");
  const status = placeStatus({
    status: row.registration.status,
    holdExpiresAt: row.registration.holdExpiresAt,
    withdrawnAt: row.place.withdrawnAt,
    paid: isPaidOrder(row.orderStatus),
    now,
  });
  if (status === "held") {
    throw new ClubError("PRECONDITION_FAILED", "Pay for the entry first.");
  }
  if (status === "released" || status === "withdrawn") {
    throw new ClubError("CONFLICT", "This team is no longer entered.");
  }
  if (row.startsAt <= now) {
    throw new ClubError(
      "PRECONDITION_FAILED",
      "Play has started. Ask the tournament's host to change a roster.",
    );
  }
  const players = await transaction
    .select({
      personId: clubTeamMembers.personId,
      displayName: people.displayName,
      jerseyNumber: clubTeamMembers.jerseyNumber,
      position: clubTeamMembers.position,
      isCaptain: clubTeamMembers.isCaptain,
    })
    .from(clubTeamMembers)
    .innerJoin(people, eq(people.id, clubTeamMembers.personId))
    .where(
      and(
        eq(clubTeamMembers.teamId, input.clubTeamId),
        eq(clubTeamMembers.role, "player"),
        onTeamOn(day),
      ),
    )
    .orderBy(
      desc(clubTeamMembers.isCaptain),
      asc(clubTeamMembers.jerseyNumber),
      asc(people.displayName),
    );
  if (players.length === 0) {
    throw new ClubError(
      "PRECONDITION_FAILED",
      "Add players to this team before you send its roster.",
    );
  }
  const playerIds = players.map((player) => player.personId);
  const elsewhere = await transaction.execute<{ display_name: string }>(sql`
    SELECT person.display_name
      FROM team_entries AS entry
      JOIN registrations AS registration ON registration.id = entry.registration_id
      JOIN people AS person
        ON person.id IN (${sql.join(
          playerIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
     WHERE registration.division_id = ${row.place.divisionId}::uuid
       AND registration.id <> ${row.registration.id}::uuid
       AND registration.status IN ('confirmed', 'waitlisted', 'checked-in')
       AND entry.status IN ('assembling', 'ready', 'confirmed')
       AND NOT (registration.entered_by_club AND NOT EXISTS (
         SELECT 1 FROM club_entry_teams AS place
          WHERE place.registration_id = registration.id AND place.roster_submitted_at IS NOT NULL))
       AND (entry.paying_person_id = person.id
         OR entry.roster @> jsonb_build_array(jsonb_build_object('personId', person.id::text)))
     LIMIT 1`);
  const twice = elsewhere.rows[0];
  if (twice) {
    throw new ClubError(
      "CONFLICT",
      `${twice.display_name} already plays for another team in this division.`,
    );
  }

  await transaction
    .delete(clubEntryPlayers)
    .where(eq(clubEntryPlayers.entryTeamId, row.place.id));
  await transaction.insert(clubEntryPlayers).values(
    players.map((player) => ({
      entryTeamId: row.place.id,
      personId: player.personId,
      jerseyNumber: player.jerseyNumber,
      position: player.position,
      isCaptain: player.isCaptain,
      createdAt: now,
    })),
  );
  const [captain, ...rest] = players;
  await transaction
    .update(teamEntries)
    .set({
      payingPersonId: captain!.personId,
      partnerPersonId: rest[0]?.personId ?? null,
      roster: rest.map((player) => ({
        personId: player.personId,
        displayName: player.displayName,
        status: "claimed" as const,
      })),
      positions: Object.fromEntries(
        players.flatMap((player) =>
          player.position ? [[player.personId, player.position]] : [],
        ),
      ),
      teamName: entryTeamName(row.entry.clubName, row.place.name),
      updatedAt: now,
    })
    .where(eq(teamEntries.id, row.teamEntry.id));
  if (row.teamEntry.teamId) {
    await transaction
      .delete(teamMembers)
      .where(eq(teamMembers.teamId, row.teamEntry.teamId));
    await transaction.insert(teamMembers).values(
      players.map((player) => ({
        teamId: row.teamEntry.teamId!,
        personId: player.personId,
        role: player === captain ? "captain" : "player",
      })),
    );
  }
  await transaction
    .update(clubEntryTeams)
    .set({
      clubTeamId: input.clubTeamId,
      rosterSubmittedAt: now,
      updatedAt: now,
    })
    .where(eq(clubEntryTeams.id, row.place.id));
  await audit(transaction, context, {
    action: "club-entry.roster-submitted",
    entityType: "club-entry-team",
    entityId: row.place.id,
    after: { clubTeamId: input.clubTeamId, players: players.length },
    reason: "Sent a team's roster to the tournament.",
  });
  return { entryId: row.entry.id };
}
