/**
 * The people on a club's rosters (docs/product/club-teams.md).
 *
 * A club may name a player who has no Duna account. That makes a private,
 * unclaimed record only the club uses. No email address is ever written on
 * it: signing in with an address picks up the record that carries it, and a
 * junior's record must never open for whoever owns the parent's address.
 * Addresses live on the invitation (`club_player_invitations`) instead.
 *
 * When an invitation is accepted by someone who already has a record,
 * `replacePerson` moves everything the club put on its own record over.
 */
import {
  clubEntryPlayers,
  clubPlayerInvitations,
  clubTeamMembers,
  organizationParticipants,
  people,
  playerAthletics,
  teamEntries,
  teamMembers,
} from "@duna/db";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { ClubContext, Transaction } from "./access";
import { ClubError } from "./access";

const ADULT_TEAM_KINDS = new Set(["adult", "college", "professional"]);

function ageOn(birthDate: string, now: Date): number {
  const born = new Date(`${birthDate}T00:00:00Z`);
  const years = now.getUTCFullYear() - born.getUTCFullYear();
  const hadBirthday =
    now.getUTCMonth() > born.getUTCMonth() ||
    (now.getUTCMonth() === born.getUTCMonth() &&
      now.getUTCDate() >= born.getUTCDate());
  return hadBirthday ? years : years - 1;
}

/**
 * Is this player a junior? A birth date decides. Without one, a player on a
 * junior or school team is treated as a junior, and everyone else as an
 * adult: the careful answer costs a parent one tap, the other one could put
 * a child's name in front of the wrong person.
 */
export function isJunior(input: {
  readonly birthDate?: string;
  readonly teamKind: string;
  readonly role: string;
  readonly now: Date;
}): boolean {
  if (input.birthDate) return ageOn(input.birthDate, input.now) < 18;
  return input.role === "player" && !ADULT_TEAM_KINDS.has(input.teamKind);
}

export interface NewClubPerson {
  readonly name: string;
  readonly birthDate?: string;
  readonly isMinor: boolean;
}

/** Adds the club's own records of people Duna has not met. */
export async function createClubPeople(
  transaction: Transaction,
  context: ClubContext,
  added: readonly NewClubPerson[],
): Promise<readonly string[]> {
  if (added.length === 0) return [];
  const rows = added.map((person) => {
    const id = crypto.randomUUID();
    const under13 =
      person.birthDate !== undefined &&
      ageOn(person.birthDate, context.now) < 13;
    return {
      id,
      displayName: person.name,
      handle: `club-${id.replaceAll("-", "").slice(0, 16)}`,
      profileClaimStatus: "unclaimed",
      profileVisibility: "private",
      birthDate: person.birthDate ?? null,
      isMinor: person.isMinor,
      ageBand: person.isMinor ? (under13 ? "under-13" : "teen") : "unknown",
      createdAt: context.now,
      updatedAt: context.now,
    };
  });
  await transaction.insert(people).values(rows);
  await linkToClub(
    transaction,
    context,
    rows.map((row) => row.id),
  );
  return rows.map((row) => row.id);
}

export async function linkToClub(
  transaction: Transaction,
  context: Pick<ClubContext, "organizationId" | "actor" | "now">,
  personIds: readonly string[],
  relationship: "player" | "guardian" = "player",
): Promise<void> {
  if (personIds.length === 0) return;
  await transaction
    .insert(organizationParticipants)
    .values(
      personIds.map((personId) => ({
        organizationId: context.organizationId,
        personId,
        relationship,
        status: "active",
        addedByPersonId: context.actor.personId,
        joinedAt: context.now,
      })),
    )
    .onConflictDoNothing();
}

/** Refuses ids of people this club does not know. */
export async function assertClubPeople(
  transaction: Transaction,
  organizationId: string,
  personIds: readonly string[],
): Promise<void> {
  const wanted = [...new Set(personIds)];
  if (wanted.length === 0) return;
  const known = await transaction
    .selectDistinct({ personId: organizationParticipants.personId })
    .from(organizationParticipants)
    .innerJoin(people, eq(people.id, organizationParticipants.personId))
    .where(
      and(
        eq(organizationParticipants.organizationId, organizationId),
        inArray(organizationParticipants.personId, wanted),
        ne(people.profileClaimStatus, "merged"),
      ),
    );
  const staff =
    known.length === wanted.length
      ? { rows: [] as { person_id: string }[] }
      : await transaction.execute<{ person_id: string }>(sql`
          SELECT DISTINCT person_id FROM organization_memberships
           WHERE organization_id = ${organizationId}::uuid AND active`);
  const ids = new Set([
    ...known.map((row) => row.personId),
    ...staff.rows.map((row) => row.person_id),
  ]);
  if (wanted.some((id) => !ids.has(id))) {
    throw new ClubError("NOT_FOUND", "This person was not found in your club.");
  }
}

export interface AthleticFacts {
  readonly graduationYear?: number;
  readonly highSchool?: string;
  readonly commitment?: "uncommitted" | "committed" | "signed";
  readonly college?: string;
}

/**
 * Graduation year, high school and commitment, as the club knows them. What
 * the player or their family said stays: a club can only fill in what nobody
 * from the family has.
 */
export async function saveClubAthletics(
  transaction: Transaction,
  context: ClubContext,
  personId: string,
  facts: AthleticFacts,
): Promise<void> {
  if (
    facts.graduationYear === undefined &&
    !facts.highSchool &&
    !facts.commitment
  ) {
    return;
  }
  const committed =
    facts.commitment !== undefined && facts.commitment !== "uncommitted";
  // A commitment without its college is only "not known yet".
  const commitment = committed && !facts.college ? undefined : facts.commitment;
  const [existing] = await transaction
    .select()
    .from(playerAthletics)
    .where(eq(playerAthletics.personId, personId))
    .limit(1)
    .for("update");
  if (existing && existing.source !== "club") {
    await transaction
      .update(playerAthletics)
      .set({
        hsGraduationYear: existing.hsGraduationYear ?? facts.graduationYear,
        highSchoolName: existing.highSchoolName ?? facts.highSchool,
        updatedAt: context.now,
      })
      .where(eq(playerAthletics.personId, personId));
    return;
  }
  const next = {
    hsGraduationYear:
      facts.graduationYear ?? existing?.hsGraduationYear ?? null,
    highSchoolName: facts.highSchool ?? existing?.highSchoolName ?? null,
    commitmentStatus: commitment ?? existing?.commitmentStatus ?? null,
    committedCollegeName:
      commitment === undefined
        ? (existing?.committedCollegeName ?? null)
        : commitment === "uncommitted"
          ? null
          : facts.college!,
    committedCollegeId:
      commitment === undefined ||
      facts.college === existing?.committedCollegeName
        ? (existing?.committedCollegeId ?? null)
        : null,
    source: "club" as const,
    sourceOrganizationId: context.organizationId,
    updatedByPersonId: context.actor.personId,
    updatedAt: context.now,
  };
  await transaction
    .insert(playerAthletics)
    .values({ personId, ...next, createdAt: context.now })
    .onConflictDoUpdate({ target: playerAthletics.personId, set: next });
}

/**
 * Moves what a club put on its own record of a player to the player's real
 * record, and closes the old one. Where the real record already holds the
 * same place (the same team at the same time, the same event roster), that
 * one is kept and the copy goes.
 */
export async function replacePerson(
  transaction: Transaction,
  input: { readonly from: string; readonly to: string; readonly now: Date },
): Promise<void> {
  const { from, to, now } = input;
  if (from === to) return;
  const [old] = await transaction
    .select()
    .from(people)
    .where(eq(people.id, from))
    .limit(1)
    .for("update");
  if (!old || old.workosUserId || old.profileClaimStatus !== "unclaimed") {
    throw new ClubError(
      "CONFLICT",
      "This player's record already belongs to a Duna account.",
    );
  }

  await transaction.execute(sql`
    DELETE FROM club_team_members AS mine
     USING club_team_members AS theirs
     WHERE mine.person_id = ${from}::uuid AND theirs.person_id = ${to}::uuid
       AND theirs.team_id = mine.team_id AND theirs.role = mine.role
       AND daterange(theirs.started_on, theirs.ended_on) && daterange(mine.started_on, mine.ended_on)`);
  await transaction
    .update(clubTeamMembers)
    .set({ personId: to, updatedAt: now })
    .where(eq(clubTeamMembers.personId, from));

  await transaction.execute(sql`
    DELETE FROM club_entry_players AS mine
     USING club_entry_players AS theirs
     WHERE mine.person_id = ${from}::uuid AND theirs.person_id = ${to}::uuid
       AND theirs.entry_team_id = mine.entry_team_id`);
  await transaction
    .update(clubEntryPlayers)
    .set({ personId: to })
    .where(eq(clubEntryPlayers.personId, from));

  await transaction.execute(sql`
    DELETE FROM team_members AS mine
     USING team_members AS theirs
     WHERE mine.person_id = ${from}::uuid AND theirs.person_id = ${to}::uuid
       AND theirs.team_id = mine.team_id`);
  await transaction
    .update(teamMembers)
    .set({ personId: to })
    .where(eq(teamMembers.personId, from));

  const entries = await transaction
    .select()
    .from(teamEntries)
    .where(
      or(
        eq(teamEntries.payingPersonId, from),
        eq(teamEntries.partnerPersonId, from),
        sql`${teamEntries.roster} @> ${JSON.stringify([{ personId: from }])}::jsonb`,
      ),
    )
    .for("update");
  for (const entry of entries) {
    const { [from]: position, ...positions } = entry.positions;
    await transaction
      .update(teamEntries)
      .set({
        payingPersonId:
          entry.payingPersonId === from ? to : entry.payingPersonId,
        partnerPersonId:
          entry.partnerPersonId === from ? to : entry.partnerPersonId,
        roster: entry.roster.map((member) =>
          member.personId === from ? { ...member, personId: to } : member,
        ),
        positions: position ? { ...positions, [to]: position } : positions,
        updatedAt: now,
      })
      .where(eq(teamEntries.id, entry.id));
  }

  const [facts] = await transaction
    .select()
    .from(playerAthletics)
    .where(eq(playerAthletics.personId, from))
    .limit(1);
  if (facts) {
    const [own] = await transaction
      .select({ personId: playerAthletics.personId })
      .from(playerAthletics)
      .where(eq(playerAthletics.personId, to))
      .limit(1);
    if (own) {
      await transaction
        .delete(playerAthletics)
        .where(eq(playerAthletics.personId, from));
    } else {
      await transaction
        .update(playerAthletics)
        .set({ personId: to, updatedAt: now })
        .where(eq(playerAthletics.personId, from));
    }
  }

  await transaction.execute(sql`
    INSERT INTO organization_participants (organization_id, person_id, relationship, status, added_by_person_id, joined_at)
    SELECT organization_id, ${to}::uuid, relationship, status, added_by_person_id, joined_at
      FROM organization_participants WHERE person_id = ${from}::uuid
    ON CONFLICT (organization_id, person_id, relationship) DO NOTHING`);
  await transaction
    .delete(organizationParticipants)
    .where(eq(organizationParticipants.personId, from));

  // Two addresses may have been invited for one player: both now lead here.
  await transaction.execute(sql`
    UPDATE club_player_invitations AS mine SET status = 'cancelled', updated_at = ${now}::timestamptz
     WHERE mine.person_id = ${from}::uuid AND mine.status NOT IN ('claimed', 'cancelled')
       AND EXISTS (
         SELECT 1 FROM club_player_invitations AS theirs
          WHERE theirs.person_id = ${to}::uuid AND theirs.status <> 'cancelled'
            AND theirs.organization_id = mine.organization_id
            AND lower(theirs.email) = lower(mine.email))`);
  await transaction
    .update(clubPlayerInvitations)
    .set({ personId: to, updatedAt: now })
    .where(eq(clubPlayerInvitations.personId, from));

  await transaction
    .update(people)
    .set({
      profileClaimStatus: "merged",
      profileVisibility: "private",
      updatedAt: now,
    })
    .where(and(eq(people.id, from), isNull(people.workosUserId)));
}
