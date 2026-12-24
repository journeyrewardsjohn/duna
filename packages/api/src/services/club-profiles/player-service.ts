/** Club profiles from the player's side, and what a website may read. */
import {
  clubPlayerProfiles as profiles,
  getDatabase,
  getTransactionalDatabase,
  organizationParticipants,
  organizations,
  people,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { ApiActor } from "../../context";
import type {
  ClubProfile,
  clubProfileAnswerSharingInputSchema,
  clubProfileFillInputSchema,
  clubProfileGetInputSchema,
  ClubProfileMine,
  ClubProfilePublicList,
} from "../../contracts/club-profiles";
import {
  publicPersonCondition,
  publicTenantCondition,
} from "../../demo-workspaces";
import { conflict, forbidden, notFound } from "../training-programs/shared";
import {
  actingFor,
  followedPeople,
  juniorName,
  safeUrl,
} from "../training-teams/shared";
import {
  type ClubTeam,
  loadClubPeople,
  loadClubs,
  loadFields,
  loadTeams,
  loadValues,
  lockFields,
  lockProfile,
  profileView,
  sharingOf,
  writeAnswers,
} from "./shared";

const PUBLIC_LIMIT = 500;

/** Every club page about the caller and the juniors they answer for. */
export async function myProfiles(actor: ApiActor): Promise<ClubProfileMine> {
  const rows = await getDatabase()
    .select()
    .from(profiles)
    .where(inArray(profiles.personId, await followedPeople(actor)))
    .orderBy(asc(profiles.createdAt))
    .limit(60);
  const clubIds = [...new Set(rows.map((row) => row.organizationId))];
  const [clubs, persons, fields, values] = await Promise.all([
    loadClubs(clubIds),
    loadClubPeople([...new Set(rows.map((row) => row.personId))]),
    loadFields(clubIds),
    loadValues(rows.map((row) => row.id)),
  ]);
  return rows
    .flatMap((row) => {
      const club = clubs.get(row.organizationId);
      const person = persons.get(row.personId);
      if (!club || !person) return [];
      const photo = safeUrl(row.photoUrl) ?? safeUrl(person.avatarUrl);
      return [
        {
          organizationId: club.id,
          organizationName: club.name,
          ...(club.logoUrl ? { logoUrl: club.logoUrl } : {}),
          personId: row.personId,
          displayName: person.displayName,
          isSelf: row.personId === actor.personId,
          ...(row.jerseyNumber !== null
            ? { jerseyNumber: row.jerseyNumber }
            : {}),
          ...(row.position ? { position: row.position } : {}),
          ...(photo ? { photoUrl: photo } : {}),
          sharing: sharingOf(row),
          toFill: row.leftAt
            ? 0
            : fields.filter(
                (field) =>
                  field.organizationId === club.id &&
                  field.filledBy === "player" &&
                  !values.get(row.id)?.has(field.id),
              ).length,
          ...(row.leftAt ? { leftAt: row.leftAt.toISOString() } : {}),
        },
      ];
    })
    .sort((a, b) => Number(Boolean(a.leftAt)) - Number(Boolean(b.leftAt)));
}

export async function myProfile(
  actor: ApiActor,
  input: z.output<typeof clubProfileGetInputSchema>,
  now: Date,
): Promise<ClubProfile> {
  const target = await actingFor(actor, input.personId);
  const [row] = await getDatabase()
    .select()
    .from(profiles)
    .where(
      and(
        eq(profiles.organizationId, input.organizationId),
        eq(profiles.personId, target.personId),
      ),
    );
  if (!row) notFound("This club profile was not found.");
  const [clubs, persons, fields, values, teams] = await Promise.all([
    loadClubs([row.organizationId]),
    loadClubPeople([row.personId]),
    loadFields([row.organizationId]),
    loadValues([row.id]),
    loadTeams(row.organizationId, [row.personId], now),
  ]);
  const club = clubs.get(row.organizationId);
  const person = persons.get(row.personId);
  if (!club || !person) notFound("This club profile was not found.");
  return profileView({
    club,
    person,
    row,
    fields,
    values: values.get(row.id),
    teams: teams.get(row.personId),
    reader: "family",
    canAnswer: target.asGuardian || !person.isMinor,
    canEdit: true,
  });
}

export async function fillMine(
  actor: ApiActor,
  input: z.output<typeof clubProfileFillInputSchema>,
  now: Date,
): Promise<ClubProfile> {
  const target = await actingFor(actor, input.personId);
  await getTransactionalDatabase().transaction(async (tx) => {
    const fields = await lockFields(tx, input.organizationId);
    const row = await lockProfile(tx, input.organizationId, target.personId);
    if (!row) notFound("This club profile was not found.");
    if (row.leftAt)
      conflict("This page is from a past club and stays as it is.");
    await writeAnswers(tx, {
      profileId: row.id,
      fields,
      filledBy: "player",
      answers: input.answers,
      actorPersonId: actor.personId,
      now,
    });
  });
  return myProfile(actor, input, now);
}

/**
 * Yes or no to the ask on the screen. An adult answers for themself, a
 * verified guardian for a junior; a junior can't say yes on their own. A no
 * leaves what they allowed before as it is; stopping is `stopSharing`.
 */
export async function answerSharing(
  actor: ApiActor,
  input: z.output<typeof clubProfileAnswerSharingInputSchema>,
  now: Date,
): Promise<ClubProfile> {
  const target = await actingFor(actor, input.personId);
  await getTransactionalDatabase().transaction(async (tx) => {
    const row = await lockProfile(tx, input.organizationId, target.personId);
    if (!row) notFound("This club profile was not found.");
    const [person] = await tx
      .select({ isMinor: people.isMinor })
      .from(people)
      .where(eq(people.id, target.personId));
    if (person?.isMinor && !target.asGuardian) {
      forbidden("A parent or guardian answers this one.");
    }
    if (!row.asked || row.askedAt?.getTime() !== Date.parse(input.askedAt)) {
      conflict("The club changed what it asks to show. Read it again first.");
    }
    await tx
      .update(profiles)
      .set({
        asked: null,
        askedAt: null,
        ...(input.answer === "yes"
          ? { shared: row.asked, sharedAt: now, declinedAt: null }
          : { declinedAt: now }),
        answeredByPersonId: actor.personId,
        updatedAt: now,
      })
      .where(eq(profiles.id, row.id));
  });
  log.info("club-profiles.share.answered", {
    answer: input.answer,
    asGuardian: target.asGuardian,
  });
  return myProfile(actor, input, now);
}

/**
 * Off the website now. Anyone who can open the page may stop it, a junior
 * included: taking yourself down never needs permission.
 */
export async function stopSharing(
  actor: ApiActor,
  input: z.output<typeof clubProfileGetInputSchema>,
  now: Date,
): Promise<ClubProfile> {
  const target = await actingFor(actor, input.personId);
  await getTransactionalDatabase().transaction(async (tx) => {
    const row = await lockProfile(tx, input.organizationId, target.personId);
    if (!row) notFound("This club profile was not found.");
    await tx
      .update(profiles)
      .set({
        asked: null,
        askedAt: null,
        shared: null,
        sharedAt: null,
        declinedAt: now,
        answeredByPersonId: actor.personId,
        updatedAt: now,
      })
      .where(eq(profiles.id, row.id));
  });
  log.info("club-profiles.share.stopped", { asGuardian: target.asGuardian });
  return myProfile(actor, input, now);
}

/** Players a club's website may show: only the copies families said yes to. */
export async function publicProfiles(
  organizationSlug: string,
  now: Date,
): Promise<ClubProfilePublicList> {
  const rows = await getDatabase()
    .select({
      id: profiles.id,
      organizationId: profiles.organizationId,
      shared: profiles.shared,
      personId: people.id,
      displayName: people.displayName,
      givenName: people.givenName,
      familyName: people.familyName,
      avatarUrl: people.avatarUrl,
      isMinor: people.isMinor,
      profileVisibility: people.profileVisibility,
    })
    .from(profiles)
    .innerJoin(organizations, eq(organizations.id, profiles.organizationId))
    .innerJoin(people, eq(people.id, profiles.personId))
    .where(
      and(
        eq(organizations.slug, organizationSlug),
        publicTenantCondition(),
        publicPersonCondition(),
        eq(people.status, "active"),
        isNotNull(profiles.shared),
        isNull(profiles.leftAt),
        // The club's own people list says they are no longer here.
        sql`not exists (select 1 from ${organizationParticipants}
          where ${organizationParticipants.organizationId} = ${profiles.organizationId}
            and ${organizationParticipants.personId} = ${profiles.personId}
            and ${organizationParticipants.relationship} = 'player'
            and ${organizationParticipants.status} = 'inactive')`,
      ),
    )
    .orderBy(
      sql`(${profiles.shared} ->> 'jerseyNumber')::int nulls last`,
      asc(profiles.id),
    )
    .limit(PUBLIC_LIMIT);
  // Read again here, so a field made private or a team they are no longer on
  // is gone even from an old copy.
  const clubId = rows[0]?.organizationId;
  const [fields, onTeams] = clubId
    ? await Promise.all([
        loadFields([clubId]),
        loadTeams(
          clubId,
          rows.map((row) => row.personId),
          now,
        ),
      ])
    : [[], new Map<string, ClubTeam[]>()];
  const open = new Set(
    fields
      .filter((field) => field.audience === "public")
      .map((field) => field.id),
  );
  return {
    players: rows.map((row) => {
      const { values, teams = [], ...shared } = row.shared!;
      const current = new Set(
        onTeams.get(row.personId)?.map((team) => team.teamId),
      );
      return {
        id: row.id,
        displayName: row.isMinor ? juniorName(row) : row.displayName,
        ...shared,
        teams: teams
          .filter((team) => current.has(team.teamId))
          .map((team) => team.name),
        facts: values
          .filter((item) => open.has(item.fieldId))
          .map(({ label, value }) => ({ label, value })),
      };
    }),
  };
}
