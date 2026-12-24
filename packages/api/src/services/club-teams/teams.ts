/**
 * A club's standing teams and who is on them, when
 * (docs/product/club-teams.md).
 *
 * A roster is never overwritten: joining starts a spell, leaving ends it,
 * and moving does both on the same day. What changes in place is only how a
 * spell is described (number, position, captain).
 */
import {
  clubEntries,
  clubEntryTeams,
  clubTeamMembers,
  clubTeams,
  divisions,
  getDatabase,
  getTransactionalDatabase,
  orders,
  people,
  playerAthletics,
  registrations,
  sessions,
  trainingPrograms,
  venues,
} from "@duna/db";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type {
  ClubTeamsDetail,
  ClubTeamsList,
  ClubTeamsMember,
  ClubTeamsTeam,
  clubTeamsAddMemberInputSchema,
  clubTeamsArchiveInputSchema,
  clubTeamsEndMemberInputSchema,
  clubTeamsSaveInputSchema,
  clubTeamsUpdateMemberInputSchema,
} from "../../contracts/club-teams";
import {
  audit,
  type ClubContext,
  ClubError,
  clubToday,
  type Reader,
  refuseBrokenRule,
  type Transaction,
} from "./access";
import {
  assertClubPeople,
  createClubPeople,
  isJunior,
  linkToClub,
  saveClubAthletics,
} from "./people";
import { isPaidOrder, placeStatus } from "../club-entries/place";

type TeamRow = typeof clubTeams.$inferSelect;
type MemberRow = typeof clubTeamMembers.$inferSelect;

/** On the team on this day: `[started_on, ended_on)`. */
export const onTeamOn = (day: string) =>
  and(
    sql`${clubTeamMembers.startedOn} <= ${day}::date`,
    or(
      isNull(clubTeamMembers.endedOn),
      sql`${clubTeamMembers.endedOn} > ${day}::date`,
    ),
  );

const onDuna = sql<boolean>`(${people.workosUserId} IS NOT NULL OR ${people.profileClaimStatus} = 'claimed')`;

export async function summariseTeams(
  organizationId: string,
  day: string,
  rows: readonly TeamRow[],
  database: Reader = getDatabase(),
): Promise<ClubTeamsTeam[]> {
  if (rows.length === 0) return [];
  const teamIds = rows.map((row) => row.id);
  const programIds = rows.flatMap((row) => row.programId ?? []);
  const members = await database
    .select({
      teamId: clubTeamMembers.teamId,
      role: clubTeamMembers.role,
      displayName: people.displayName,
      onDuna,
    })
    .from(clubTeamMembers)
    .innerJoin(people, eq(people.id, clubTeamMembers.personId))
    .where(and(inArray(clubTeamMembers.teamId, teamIds), onTeamOn(day)))
    .orderBy(desc(clubTeamMembers.role), asc(people.displayName));
  const programs = programIds.length
    ? await database
        .select({ id: trainingPrograms.id, name: trainingPrograms.title })
        .from(trainingPrograms)
        .where(
          and(
            eq(trainingPrograms.organizationId, organizationId),
            inArray(trainingPrograms.id, programIds),
          ),
        )
    : [];
  return rows.map((row) => {
    const own = members.filter((member) => member.teamId === row.id);
    const players = own.filter((member) => member.role === "player");
    const program = programs.find((entry) => entry.id === row.programId);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind as ClubTeamsTeam["kind"],
      discipline: row.discipline as ClubTeamsTeam["discipline"],
      gender: (row.gender as ClubTeamsTeam["gender"]) ?? undefined,
      ageLimit: row.ageLimit ?? undefined,
      level: row.level ?? undefined,
      externalCode: row.externalCode ?? undefined,
      status: row.status as ClubTeamsTeam["status"],
      program,
      players: players.length,
      onDuna: players.filter((member) => member.onDuna).length,
      coaches: own
        .filter((member) => member.role.endsWith("coach"))
        .map((member) => member.displayName),
    };
  });
}

/** Oldest age first within a gender, then by name: 18 Gold, 17 Gold, … */
function byAge(left: ClubTeamsTeam, right: ClubTeamsTeam): number {
  return (
    (left.gender ?? "~").localeCompare(right.gender ?? "~") ||
    (right.ageLimit ?? 0) - (left.ageLimit ?? 0) ||
    left.name.localeCompare(right.name, "en", { numeric: true })
  );
}

export async function listClubTeams(
  organizationId: string,
  now: Date,
): Promise<ClubTeamsList> {
  const database = getDatabase();
  const [day, rows, programs] = await Promise.all([
    clubToday(organizationId, now),
    database
      .select()
      .from(clubTeams)
      .where(eq(clubTeams.organizationId, organizationId)),
    database
      .select({ id: trainingPrograms.id, name: trainingPrograms.title })
      .from(trainingPrograms)
      .where(
        and(
          eq(trainingPrograms.organizationId, organizationId),
          inArray(trainingPrograms.status, ["draft", "active"]),
        ),
      )
      .orderBy(asc(trainingPrograms.title)),
  ]);
  const teams = await summariseTeams(organizationId, day, rows);
  return { teams: teams.sort(byAge), programs };
}

function toMember(row: {
  readonly member: MemberRow;
  readonly person: {
    readonly displayName: string;
    readonly avatarUrl: string | null;
    readonly isMinor: boolean;
    readonly onDuna: boolean;
  };
  readonly facts: typeof playerAthletics.$inferSelect | null;
}): ClubTeamsMember {
  const { member, person, facts } = row;
  return {
    id: member.id,
    personId: member.personId,
    displayName: person.displayName,
    avatarUrl: person.avatarUrl ?? undefined,
    role: member.role as ClubTeamsMember["role"],
    jerseyNumber: member.jerseyNumber ?? undefined,
    position: member.position ?? undefined,
    isCaptain: member.isCaptain,
    isMinor: person.isMinor,
    startedOn: member.startedOn,
    endedOn: member.endedOn ?? undefined,
    endReason: (member.endReason as ClubTeamsMember["endReason"]) ?? undefined,
    graduationYear: facts?.hsGraduationYear ?? undefined,
    highSchool: facts?.highSchoolName ?? undefined,
    commitment:
      (facts?.commitmentStatus as ClubTeamsMember["commitment"]) ?? undefined,
    college: facts?.committedCollegeName ?? undefined,
    onDuna: person.onDuna,
  };
}

const memberColumns = {
  member: clubTeamMembers,
  person: {
    displayName: people.displayName,
    avatarUrl: people.avatarUrl,
    isMinor: people.isMinor,
    onDuna,
  },
  facts: playerAthletics,
};

async function ownTeam(
  organizationId: string,
  teamId: string,
  database: Reader = getDatabase(),
): Promise<TeamRow> {
  const [team] = await database
    .select()
    .from(clubTeams)
    .where(
      and(
        eq(clubTeams.id, teamId),
        eq(clubTeams.organizationId, organizationId),
      ),
    )
    .limit(1);
  if (!team) throw new ClubError("NOT_FOUND", "This team was not found.");
  return team;
}

export async function getClubTeam(
  organizationId: string,
  teamId: string,
  now: Date,
): Promise<ClubTeamsDetail> {
  const database = getDatabase();
  const team = await ownTeam(organizationId, teamId);
  const day = await clubToday(organizationId, now);
  const [[summary], rows, entries] = await Promise.all([
    summariseTeams(organizationId, day, [team]),
    database
      .select(memberColumns)
      .from(clubTeamMembers)
      .innerJoin(people, eq(people.id, clubTeamMembers.personId))
      .leftJoin(
        playerAthletics,
        eq(playerAthletics.personId, clubTeamMembers.personId),
      )
      .where(eq(clubTeamMembers.teamId, teamId)),
    database
      .select({
        entryTeam: clubEntryTeams,
        registrationStatus: registrations.status,
        holdExpiresAt: registrations.holdExpiresAt,
        orderStatus: orders.status,
        divisionName: divisions.name,
        session: sessions,
        venueName: venues.name,
      })
      .from(clubEntryTeams)
      .innerJoin(clubEntries, eq(clubEntries.id, clubEntryTeams.clubEntryId))
      .innerJoin(
        registrations,
        eq(registrations.id, clubEntryTeams.registrationId),
      )
      .leftJoin(orders, eq(orders.id, clubEntries.orderId))
      .innerJoin(divisions, eq(divisions.id, clubEntryTeams.divisionId))
      .innerJoin(sessions, eq(sessions.id, clubEntries.sessionId))
      .leftJoin(venues, eq(venues.id, sessions.venueId))
      .where(eq(clubEntryTeams.clubTeamId, teamId))
      .orderBy(desc(sessions.startsAt)),
  ]);
  const isOn = (member: MemberRow) =>
    member.startedOn <= day && (!member.endedOn || member.endedOn > day);
  // Players by number, then the staff.
  const order = ["player", "head-coach", "assistant-coach", "manager"];
  return {
    team: summary!,
    roster: rows
      .filter((row) => isOn(row.member))
      .map(toMember)
      .sort(
        (left, right) =>
          order.indexOf(left.role) - order.indexOf(right.role) ||
          (left.jerseyNumber ?? 100) - (right.jerseyNumber ?? 100) ||
          left.displayName.localeCompare(right.displayName),
      ),
    former: rows
      .filter(
        (row) =>
          row.member.endedOn !== null &&
          row.member.endedOn <= day &&
          row.member.endReason !== "added-by-mistake",
      )
      .map(toMember)
      .sort((left, right) => right.endedOn!.localeCompare(left.endedOn!)),
    events: entries.flatMap((entry) => {
      const status = placeStatus({
        status: entry.registrationStatus,
        holdExpiresAt: entry.holdExpiresAt,
        paid: entry.orderStatus !== null && isPaidOrder(entry.orderStatus),
        withdrawnAt: entry.entryTeam.withdrawnAt,
        now,
      });
      return status === "released"
        ? []
        : [
            {
              entryId: entry.entryTeam.clubEntryId,
              title: entry.session.title,
              slug: entry.session.slug,
              startsAt: entry.session.startsAt.toISOString(),
              endsAt: entry.session.endsAt.toISOString(),
              timezone: entry.session.timezone,
              venue: entry.venueName ?? undefined,
              divisionName: entry.divisionName,
              status,
              rosterSubmitted: entry.entryTeam.rosterSubmittedAt !== null,
            },
          ];
    }),
  };
}

/** Locks the team so two roster changes cannot cross. */
export async function lockTeam(
  transaction: Transaction,
  organizationId: string,
  teamId: string,
): Promise<TeamRow> {
  const [team] = await transaction
    .select()
    .from(clubTeams)
    .where(
      and(
        eq(clubTeams.id, teamId),
        eq(clubTeams.organizationId, organizationId),
      ),
    )
    .limit(1)
    .for("update");
  if (!team) throw new ClubError("NOT_FOUND", "This team was not found.");
  return team;
}

async function change<T>(
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  try {
    return await getTransactionalDatabase().transaction(work);
  } catch (error) {
    return refuseBrokenRule(error);
  }
}

export async function saveClubTeam(
  context: ClubContext,
  input: Omit<z.output<typeof clubTeamsSaveInputSchema>, "idempotencyKey">,
): Promise<ClubTeamsDetail> {
  const teamId = input.teamId ?? crypto.randomUUID();
  await change(async (transaction) => {
    if (input.programId) {
      const [program] = await transaction
        .select({ id: trainingPrograms.id })
        .from(trainingPrograms)
        .where(
          and(
            eq(trainingPrograms.id, input.programId),
            eq(trainingPrograms.organizationId, context.organizationId),
          ),
        )
        .limit(1);
      if (!program) {
        throw new ClubError("NOT_FOUND", "This program was not found.");
      }
    }
    const values = {
      name: input.name,
      kind: input.kind,
      discipline: input.discipline,
      gender: input.gender ?? null,
      ageLimit: input.ageLimit ?? null,
      level: input.level ?? null,
      externalCode: input.externalCode ?? null,
      programId: input.programId ?? null,
      updatedAt: context.now,
    };
    if (input.teamId) {
      await lockTeam(transaction, context.organizationId, teamId);
      await transaction
        .update(clubTeams)
        .set(values)
        .where(eq(clubTeams.id, teamId));
    } else {
      await transaction.insert(clubTeams).values({
        id: teamId,
        organizationId: context.organizationId,
        createdByPersonId: context.actor.personId,
        createdAt: context.now,
        ...values,
      });
    }
    await audit(transaction, context, {
      action: input.teamId ? "club-team.updated" : "club-team.created",
      entityType: "club-team",
      entityId: teamId,
      after: { ...values, updatedAt: undefined },
      reason: input.teamId ? "Changed a team." : "Added a team.",
    });
  });
  return getClubTeam(context.organizationId, teamId, context.now);
}

export async function archiveClubTeam(
  context: ClubContext,
  input: Omit<z.output<typeof clubTeamsArchiveInputSchema>, "idempotencyKey">,
): Promise<ClubTeamsDetail> {
  await change(async (transaction) => {
    await lockTeam(transaction, context.organizationId, input.teamId);
    await transaction
      .update(clubTeams)
      .set({
        status: input.archived ? "archived" : "active",
        archivedAt: input.archived ? context.now : null,
        updatedAt: context.now,
      })
      .where(eq(clubTeams.id, input.teamId));
    await audit(transaction, context, {
      action: input.archived ? "club-team.archived" : "club-team.restored",
      entityType: "club-team",
      entityId: input.teamId,
      reason: input.archived ? "Archived a team." : "Brought a team back.",
    });
  });
  return getClubTeam(context.organizationId, input.teamId, context.now);
}

/** Only players wear a number or the captain's band. */
function playing(input: {
  readonly role: string;
  readonly jerseyNumber?: number;
  readonly isCaptain?: boolean;
}) {
  const plays = input.role === "player";
  return {
    jerseyNumber: plays ? (input.jerseyNumber ?? null) : null,
    isCaptain: plays && (input.isCaptain ?? false),
  };
}

export async function addClubTeamMember(
  context: ClubContext,
  input: Omit<z.output<typeof clubTeamsAddMemberInputSchema>, "idempotencyKey">,
): Promise<ClubTeamsDetail> {
  const startedOn =
    input.startedOn ?? (await clubToday(context.organizationId, context.now));
  await change(async (transaction) => {
    const team = await lockTeam(
      transaction,
      context.organizationId,
      input.teamId,
    );
    if (team.status !== "active") {
      throw new ClubError("CONFLICT", "This team is archived.");
    }
    let personId: string;
    if (input.person.kind === "existing") {
      personId = input.person.personId;
      await assertClubPeople(transaction, context.organizationId, [personId]);
      await linkToClub(transaction, context, [personId]);
    } else {
      [personId] = (await createClubPeople(transaction, context, [
        {
          name: input.person.name,
          isMinor: isJunior({
            teamKind: team.kind,
            role: input.role,
            now: context.now,
          }),
        },
      ])) as [string];
    }
    await transaction.insert(clubTeamMembers).values({
      organizationId: context.organizationId,
      teamId: team.id,
      personId,
      role: input.role,
      ...playing(input),
      position: input.position ?? null,
      startedOn,
      source: "staff",
      addedByPersonId: context.actor.personId,
      createdAt: context.now,
      updatedAt: context.now,
    });
    await saveClubAthletics(transaction, context, personId, input);
    await audit(transaction, context, {
      action: "club-team.member-added",
      entityType: "club-team",
      entityId: team.id,
      after: { personId, role: input.role, startedOn },
      reason: "Added someone to a team.",
    });
  });
  return getClubTeam(context.organizationId, input.teamId, context.now);
}

async function lockMember(
  transaction: Transaction,
  organizationId: string,
  memberId: string,
): Promise<MemberRow> {
  const [member] = await transaction
    .select()
    .from(clubTeamMembers)
    .where(
      and(
        eq(clubTeamMembers.id, memberId),
        eq(clubTeamMembers.organizationId, organizationId),
      ),
    )
    .limit(1)
    .for("update");
  if (!member) {
    throw new ClubError("NOT_FOUND", "This person was not found on the team.");
  }
  return member;
}

export async function updateClubTeamMember(
  context: ClubContext,
  input: Omit<
    z.output<typeof clubTeamsUpdateMemberInputSchema>,
    "idempotencyKey"
  >,
): Promise<ClubTeamsDetail> {
  const teamId = await change(async (transaction) => {
    const member = await lockMember(
      transaction,
      context.organizationId,
      input.memberId,
    );
    await transaction
      .update(clubTeamMembers)
      .set({
        role: input.role,
        ...playing(input),
        position: input.position ?? null,
        updatedAt: context.now,
      })
      .where(eq(clubTeamMembers.id, member.id));
    await saveClubAthletics(transaction, context, member.personId, input);
    await audit(transaction, context, {
      action: "club-team.member-updated",
      entityType: "club-team",
      entityId: member.teamId,
      after: { memberId: member.id, role: input.role },
      reason: "Changed someone's place on a team.",
    });
    return member.teamId;
  });
  return getClubTeam(context.organizationId, teamId, context.now);
}

export async function endClubTeamMember(
  context: ClubContext,
  input: Omit<z.output<typeof clubTeamsEndMemberInputSchema>, "idempotencyKey">,
): Promise<ClubTeamsDetail> {
  const endedOn =
    input.endedOn ?? (await clubToday(context.organizationId, context.now));
  const teamId = await change(async (transaction) => {
    const member = await lockMember(
      transaction,
      context.organizationId,
      input.memberId,
    );
    if (member.endedOn) {
      throw new ClubError("CONFLICT", "They already left this team.");
    }
    if (endedOn < member.startedOn) {
      throw new ClubError(
        "BAD_REQUEST",
        "The last day can't be before the day they joined.",
      );
    }
    await transaction
      .update(clubTeamMembers)
      .set({
        endedOn,
        endReason: input.moveToTeamId ? "moved-team" : input.reason,
        updatedAt: context.now,
      })
      .where(eq(clubTeamMembers.id, member.id));
    if (input.moveToTeamId) {
      if (input.moveToTeamId === member.teamId) {
        throw new ClubError("BAD_REQUEST", "Choose another team to move to.");
      }
      const target = await lockTeam(
        transaction,
        context.organizationId,
        input.moveToTeamId,
      );
      if (target.status !== "active") {
        throw new ClubError("CONFLICT", "That team is archived.");
      }
      const worn =
        member.jerseyNumber === null
          ? []
          : await transaction
              .select({ id: clubTeamMembers.id })
              .from(clubTeamMembers)
              .where(
                and(
                  eq(clubTeamMembers.teamId, target.id),
                  eq(clubTeamMembers.jerseyNumber, member.jerseyNumber),
                  or(
                    isNull(clubTeamMembers.endedOn),
                    sql`${clubTeamMembers.endedOn} > ${endedOn}::date`,
                  ),
                ),
              )
              .limit(1);
      await transaction.insert(clubTeamMembers).values({
        organizationId: context.organizationId,
        teamId: target.id,
        personId: member.personId,
        role: member.role,
        // They keep their number when nobody on the new team wears it.
        jerseyNumber: worn.length ? null : member.jerseyNumber,
        position: member.position,
        isCaptain: false,
        startedOn: endedOn,
        source: "staff",
        addedByPersonId: context.actor.personId,
        createdAt: context.now,
        updatedAt: context.now,
      });
    }
    await audit(transaction, context, {
      action: input.moveToTeamId
        ? "club-team.member-moved"
        : "club-team.member-ended",
      entityType: "club-team",
      entityId: member.teamId,
      after: {
        memberId: member.id,
        endedOn,
        movedTo: input.moveToTeamId,
      },
      reason: input.moveToTeamId
        ? "Moved someone to another team."
        : "Someone left a team.",
    });
    return member.teamId;
  });
  return getClubTeam(context.organizationId, teamId, context.now);
}
