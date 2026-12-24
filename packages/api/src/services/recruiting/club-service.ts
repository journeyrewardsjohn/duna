/**
 * The club's side: which of its players are being recruited, where they
 * want to go and who is looking, as far as the family shares it and the
 * rules let anyone be named.
 */
import {
  type PlayerCollegeStage,
  type RecruitingPosition,
  type RecruitingProgram,
  schoolYearOf,
} from "@duna/core";
import {
  clubTeamMembers,
  clubTeams,
  getDatabase,
  getTransactionalDatabase,
  organizationProfiles,
  organizations,
  people,
  recruitingClubContacts,
  recruitingProfileColleges,
  recruitingProfiles,
} from "@duna/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  RecruitingClubBoard,
  RecruitingClubPlayer,
  RecruitingContact,
} from "../../contracts/recruiting";
import {
  audit,
  hasScope,
  isTrainingManager,
} from "../training-programs/shared";
import { staffPersonRef } from "../training-teams/shared";
import { loadColleges, programLabel } from "./colleges";
import {
  commitmentOf,
  currentTeams,
  interestIn,
  loadAthletics,
  onTeamToday,
  type RecruitingContext,
} from "./shared";

/** Players on the club's teams today, and those who send colleges here. */
async function boardPeople(context: RecruitingContext): Promise<string[]> {
  const database = getDatabase();
  const manager = isTrainingManager(context.actor);
  if (!manager && !hasScope(context.actor, "training:write")) return [];
  const coached = manager
    ? undefined
    : sql`${clubTeams.id} in (
        select c.team_id from ${clubTeamMembers} c
          where c.person_id = ${context.actor.personId}
            and c.role in ('head-coach', 'assistant-coach')
            and c.started_on <= ${context.now.toISOString().slice(0, 10)}
            and (c.ended_on is null or c.ended_on > ${context.now.toISOString().slice(0, 10)}))`;
  const [rostered, chosen] = await Promise.all([
    database
      .selectDistinct({ personId: clubTeamMembers.personId })
      .from(clubTeamMembers)
      .innerJoin(clubTeams, eq(clubTeams.id, clubTeamMembers.teamId))
      .where(
        and(
          eq(clubTeams.organizationId, context.organizationId),
          eq(clubTeams.status, "active"),
          onTeamToday(context.now),
          coached,
        ),
      ),
    manager
      ? database
          .select({ personId: recruitingProfiles.personId })
          .from(recruitingProfiles)
          .where(
            and(
              eq(recruitingProfiles.clubOrganizationId, context.organizationId),
              eq(recruitingProfiles.sharesWithClub, true),
              sql`${recruitingProfiles.allowedAt} is not null`,
            ),
          )
      : [],
  ]);
  return [
    ...new Set([...rostered, ...chosen].map((row) => row.personId)),
  ].slice(0, 1000);
}

export async function clubContact(
  organizationId: string,
): Promise<(RecruitingContact & { readonly chosen: boolean }) | undefined> {
  const [row] = await getDatabase()
    .select({
      club: organizations.name,
      contact: recruitingClubContacts,
      email: organizationProfiles.email,
      phone: organizationProfiles.phoneE164,
    })
    .from(organizations)
    .leftJoin(
      recruitingClubContacts,
      eq(recruitingClubContacts.organizationId, organizations.id),
    )
    .leftJoin(
      organizationProfiles,
      eq(organizationProfiles.organizationId, organizations.id),
    )
    .where(eq(organizations.id, organizationId));
  if (row?.contact) {
    return {
      route: "club",
      chosen: true,
      name: row.contact.name,
      ...(row.contact.title ? { title: row.contact.title } : {}),
      email: row.contact.email,
      ...(row.contact.phone ? { phone: row.contact.phone } : {}),
      clubName: row.club,
    };
  }
  // The address the club already gives the public.
  return row?.email
    ? {
        route: "club",
        chosen: false,
        name: row.club,
        email: row.email,
        ...(row.phone ? { phone: row.phone } : {}),
        clubName: row.club,
      }
    : undefined;
}

export async function clubBoard(
  context: RecruitingContext,
): Promise<RecruitingClubBoard> {
  const ids = await boardPeople(context);
  const database = getDatabase();
  const canEdit = isTrainingManager(context.actor);
  const contact = await clubContact(context.organizationId);
  const contactForm = contact?.chosen
    ? {
        name: contact.name,
        title: contact.title ?? "",
        email: contact.email,
        phone: contact.phone ?? "",
      }
    : undefined;
  if (ids.length === 0) {
    return {
      players: [],
      ...(contactForm ? { contact: contactForm } : {}),
      canEdit,
      summary: { live: 0, withInterest: 0, colleges: 0, committed: 0 },
    };
  }
  const [rows, profiles, athletics, teams] = await Promise.all([
    database.select().from(people).where(inArray(people.id, ids)),
    database
      .select()
      .from(recruitingProfiles)
      .where(inArray(recruitingProfiles.personId, ids)),
    loadAthletics(ids),
    currentTeams(ids, context.now),
  ]);
  const profileOf = new Map(profiles.map((row) => [row.personId, row]));
  // A draft nobody agreed to, or a list the family keeps, stays theirs.
  const open = ids.filter((id) => {
    const profile = profileOf.get(id);
    return Boolean(profile?.sharesWithClub && profile.allowedAt);
  });
  const [interest, wanted] = await Promise.all([
    interestIn(open, context.now),
    open.length
      ? database
          .select()
          .from(recruitingProfileColleges)
          .where(inArray(recruitingProfileColleges.personId, open))
          .orderBy(asc(recruitingProfileColleges.rank))
      : [],
  ]);
  const colleges = await loadColleges(wanted.map((row) => row.universityId));
  const players = rows.map((person): RecruitingClubPlayer => {
    const profile = profileOf.get(person.id);
    const shares = open.includes(person.id);
    const facts = athletics.get(person.id);
    const team = teams.find(
      (item) =>
        item.personId === person.id &&
        item.organizationId === context.organizationId,
    );
    const list = wanted.filter((row) => row.personId === person.id);
    const commitment = commitmentOf(facts);
    return {
      person: staffPersonRef({ ...person, personId: person.id }, person.id),
      ...(facts?.hsGraduationYear
        ? {
            gradYear: facts.hsGraduationYear,
            schoolYear: schoolYearOf(facts.hsGraduationYear, context.now),
          }
        : {}),
      programs: shares ? (profile!.programs as RecruitingProgram[]) : [],
      positions: shares ? (profile!.positions as RecruitingPosition[]) : [],
      ...(team ? { teamName: team.teamName } : {}),
      status: shares
        ? (profile!.status as RecruitingClubPlayer["status"])
        : profile && !profile.sharesWithClub
          ? "none"
          : profile
            ? "draft"
            : "none",
      ...(commitment ? { commitment } : {}),
      topColleges: list.slice(0, 3).flatMap((row) => {
        const college = colleges.get(row.universityId);
        if (!college) return [];
        const label = programLabel(
          college,
          profile?.programs[0] as RecruitingProgram | undefined,
        );
        return [
          {
            id: college.id,
            name: college.name,
            stage: row.stage as PlayerCollegeStage,
            ...(label ? { label } : {}),
          },
        ];
      }),
      collegeCount: list.length,
      ...(shares ? { interest: interest.get(person.id)! } : {}),
      sharesWithClub: profile ? profile.sharesWithClub : true,
    };
  });
  const weight = (player: RecruitingClubPlayer) =>
    (player.status === "live" ? 1000 : player.status === "paused" ? 500 : 0) +
    (player.interest?.total ?? 0) * 10;
  players.sort(
    (a, b) =>
      weight(b) - weight(a) ||
      (a.gradYear ?? 9999) - (b.gradYear ?? 9999) ||
      a.person.displayName.localeCompare(b.person.displayName),
  );
  return {
    players,
    ...(contactForm ? { contact: contactForm } : {}),
    canEdit,
    summary: {
      live: players.filter((item) => item.status === "live").length,
      withInterest: players.filter((item) => item.interest?.total).length,
      colleges: new Set(wanted.map((row) => row.universityId)).size,
      committed: players.filter((item) => item.commitment).length,
    },
  };
}

export async function saveClubContact(
  context: RecruitingContext,
  input: {
    readonly name: string;
    readonly title: string;
    readonly email: string;
    readonly phone: string;
  },
): Promise<RecruitingClubBoard> {
  const values = {
    name: input.name,
    title: input.title || null,
    email: input.email.toLowerCase(),
    phone: input.phone || null,
    updatedByPersonId: context.actor.personId,
    updatedAt: context.now,
  };
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .insert(recruitingClubContacts)
      .values({ organizationId: context.organizationId, ...values })
      .onConflictDoUpdate({
        target: recruitingClubContacts.organizationId,
        set: values,
      });
    await audit(transaction, context, {
      action: "recruiting.club-contact.saved",
      entityType: "organization",
      entityId: context.organizationId,
      after: values.email,
      reason: "Chose who colleges get in touch with.",
    });
  });
  return clubBoard(context);
}
