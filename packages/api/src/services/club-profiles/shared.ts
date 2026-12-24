/**
 * Club player profiles: loading, who may do what, and the one place that
 * decides what a website may show. Modelled in
 * docs/state-machines/tla/ClubProfileConsent.tla.
 *
 * - The Duna profile (`people`) is the player's. A club profile is one page
 *   per club and person, and stays with the club when they leave.
 * - A staff-only field never leaves the staff's side: not in a player read,
 *   not in an ask, not on a website.
 * - The website shows a copy of what an adult player or a verified guardian
 *   said yes to. Later edits wait for another yes; the copy stays up.
 * - A team is on the website while two things hold: the family said yes to
 *   it, and the player is still on it.
 * - Leaving, stopping, retiring a field or making it private takes it off
 *   the website in the same transaction.
 */
import {
  cleanClubFieldValue,
  type ClubFieldKind,
  clubSharingState,
  heightWords,
} from "@duna/core";
import {
  clubPlayerProfiles,
  clubPlayerProfileValues,
  clubProfileFields,
  type ClubProfileSharedContent,
  getDatabase,
  organizations,
  organizationThemes,
  people,
  trainingProgramCoaches,
  trainingProgramParticipants,
  trainingPrograms,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeams,
  trainingTeamSets,
} from "@duna/db";
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNull,
  notInArray,
  or,
} from "drizzle-orm";
import type { ApiActor } from "../../context";
import type { ClubProfile } from "../../contracts/club-profiles";
import { clubPersonIds, coachedPersonIds } from "../people/shared";
import {
  badRequest,
  hasScope,
  initials,
  isTrainingManager,
  notFound,
  type TrainingContext,
  type Transaction,
} from "../training-programs/shared";
import { type Reader, safeUrl } from "../training-teams/shared";

export type FieldRow = typeof clubProfileFields.$inferSelect;
export type ProfileRow = typeof clubPlayerProfiles.$inferSelect;
export type Shared = ClubProfileSharedContent;

/** Coaches and managers of this player; anyone else gets NOT_FOUND. */
export async function requireClubPlayer(
  context: TrainingContext,
  personId: string,
): Promise<void> {
  const known = await clubPersonIds(context.organizationId, [personId]);
  const [placed] = known.has(personId)
    ? [true]
    : await inClubProgram(context.organizationId, personId);
  if (!placed) notFound("This person was not found in your club.");
  if (isTrainingManager(context.actor)) return;
  const [booked, trained] = await Promise.all([
    coachedPersonIds(context.organizationId, context.actor.personId, [
      personId,
    ]),
    inClubProgram(context.organizationId, personId, context.actor.personId),
  ]);
  if (!booked.has(personId) && trained.length === 0) {
    notFound("This person was not found in your club.");
  }
}

/** In one of the club's programs (that this coach coaches, when given). */
async function inClubProgram(
  organizationId: string,
  personId: string,
  coachId?: string,
) {
  const query = getDatabase()
    .select({ programId: trainingProgramParticipants.programId })
    .from(trainingProgramParticipants)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingProgramParticipants.programId),
    );
  const mine = and(
    eq(trainingPrograms.organizationId, organizationId),
    eq(trainingProgramParticipants.personId, personId),
  );
  if (!coachId) return query.where(mine).limit(1);
  return query
    .innerJoin(
      trainingProgramCoaches,
      eq(trainingProgramCoaches.programId, trainingPrograms.id),
    )
    .where(and(mine, eq(trainingProgramCoaches.personId, coachId)))
    .limit(1);
}

export function mayWriteProfiles(actor: ApiActor): boolean {
  return isTrainingManager(actor) || hasScope(actor, "training:write");
}

/** The club's fields in order; retired ones only when asked for. */
export async function loadFields(
  organizationIds: readonly string[],
  options: { readonly retired?: boolean; readonly database?: Reader } = {},
): Promise<FieldRow[]> {
  if (organizationIds.length === 0) return [];
  const rows = await (options.database ?? getDatabase())
    .select()
    .from(clubProfileFields)
    .where(inArray(clubProfileFields.organizationId, [...organizationIds]))
    .orderBy(asc(clubProfileFields.position), asc(clubProfileFields.createdAt));
  return options.retired ? rows : rows.filter((row) => !row.retiredAt);
}

export async function loadValues(
  profileIds: readonly string[],
  database: Reader = getDatabase(),
): Promise<Map<string, Map<string, string>>> {
  const values = new Map<string, Map<string, string>>();
  if (profileIds.length === 0) return values;
  const rows = await database
    .select({
      profileId: clubPlayerProfileValues.profileId,
      fieldId: clubPlayerProfileValues.fieldId,
      value: clubPlayerProfileValues.value,
    })
    .from(clubPlayerProfileValues)
    .where(inArray(clubPlayerProfileValues.profileId, [...profileIds]));
  for (const row of rows) {
    const mine = values.get(row.profileId) ?? new Map<string, string>();
    mine.set(row.fieldId, row.value);
    values.set(row.profileId, mine);
  }
  return values;
}

/** The person as this club sees them, live from their Duna profile. */
export async function loadClubPeople(personIds: readonly string[]) {
  const rows = personIds.length
    ? await getDatabase()
        .select({
          personId: people.id,
          displayName: people.displayName,
          givenName: people.givenName,
          familyName: people.familyName,
          avatarUrl: people.avatarUrl,
          isMinor: people.isMinor,
          profileVisibility: people.profileVisibility,
          status: people.status,
          heightMillimeters: people.heightMillimeters,
        })
        .from(people)
        .where(inArray(people.id, [...personIds]))
    : [];
  return new Map(rows.map((row) => [row.personId, row]));
}

export async function loadClubs(organizationIds: readonly string[]) {
  const rows = organizationIds.length
    ? await getDatabase()
        .select({
          id: organizations.id,
          name: organizations.name,
          slug: organizations.slug,
          logoUrl: organizationThemes.logoUrl,
        })
        .from(organizations)
        .leftJoin(
          organizationThemes,
          eq(organizationThemes.organizationId, organizations.id),
        )
        .where(inArray(organizations.id, [...organizationIds]))
    : [];
  return new Map(
    rows.map(({ logoUrl, ...row }) => {
      const logo = safeUrl(logoUrl);
      return [row.id, { ...row, ...(logo ? { logoUrl: logo } : {}) }];
    }),
  );
}

export type ClubTeam = NonNullable<Shared["teams"]>[number];

/**
 * The teams each person is on at this club now, by person: published, not
 * taken off, a place accepted when the club asked for an answer, and in a
 * program that has not ended or been archived.
 */
export async function loadTeams(
  organizationId: string,
  personIds: readonly string[],
  now: Date,
  database: Reader = getDatabase(),
): Promise<Map<string, ClubTeam[]>> {
  const teams = new Map<string, ClubTeam[]>();
  if (personIds.length === 0) return teams;
  const rows = await database
    .select({
      personId: trainingTeamPlayers.personId,
      teamId: trainingTeams.id,
      name: trainingTeams.name,
    })
    .from(trainingTeamPlayers)
    .innerJoin(trainingTeams, eq(trainingTeams.id, trainingTeamPlayers.teamId))
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamPlayers.setId),
    )
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .innerJoin(
      trainingTeamResults,
      and(
        eq(trainingTeamResults.setId, trainingTeamPlayers.setId),
        eq(trainingTeamResults.personId, trainingTeamPlayers.personId),
        eq(trainingTeamResults.teamId, trainingTeamPlayers.teamId),
      ),
    )
    .where(
      and(
        eq(trainingTeams.organizationId, organizationId),
        inArray(trainingTeamPlayers.personId, [...personIds]),
        eq(trainingTeamSets.status, "published"),
        isNull(trainingTeamResults.withdrawnAt),
        or(
          isNull(trainingTeamResults.answer),
          eq(trainingTeamResults.answer, "accepted"),
        ),
        notInArray(trainingPrograms.status, ["completed", "archived"]),
        gte(trainingPrograms.endDate, now.toISOString().slice(0, 10)),
      ),
    )
    .orderBy(asc(trainingTeams.name), asc(trainingTeams.id));
  for (const { personId, ...team } of rows) {
    teams.set(personId, [...(teams.get(personId) ?? []), team]);
  }
  return teams;
}

/**
 * What a website could show of this page right now. The only builder of an
 * ask: a staff-only, family or retired field never gets in.
 */
export function publicContent(
  row: Pick<
    ProfileRow,
    "jerseyNumber" | "position" | "headline" | "photoUrl" | "filmUrl"
  >,
  fields: readonly FieldRow[],
  values: ReadonlyMap<string, string> | undefined,
  teams: readonly ClubTeam[],
): Shared {
  return {
    ...(row.jerseyNumber !== null ? { jerseyNumber: row.jerseyNumber } : {}),
    ...(row.position ? { position: row.position } : {}),
    ...(row.headline ? { headline: row.headline } : {}),
    ...(row.photoUrl ? { photoUrl: row.photoUrl } : {}),
    ...(row.filmUrl ? { filmUrl: row.filmUrl } : {}),
    ...(teams.length ? { teams } : {}),
    values: fields.flatMap((field) => {
      const value = values?.get(field.id);
      return field.audience === "public" && !field.retiredAt && value
        ? [
            {
              fieldId: field.id,
              label: field.label,
              value: field.unit ? `${value} ${field.unit}` : value,
            },
          ]
        : [];
    }),
  };
}

/** Same content, whatever order the database handed the keys back in. */
export function sameContent(a: Shared, b: Shared): boolean {
  const flat = (content: Shared) =>
    JSON.stringify([
      content.jerseyNumber ?? null,
      content.position ?? null,
      content.headline ?? null,
      content.photoUrl ?? null,
      content.filmUrl ?? null,
      (content.teams ?? []).map((team) => [team.teamId, team.name]),
      content.values.map((item) => [item.fieldId, item.label, item.value]),
    ]);
  return flat(a) === flat(b);
}

/** A team alone is not a page worth asking about. */
export function isEmptyContent(content: Shared): boolean {
  return (
    content.values.length === 0 &&
    content.jerseyNumber === undefined &&
    !content.position &&
    !content.headline &&
    !content.photoUrl &&
    !content.filmUrl
  );
}

export type ClubPerson = NonNullable<
  ReturnType<Awaited<ReturnType<typeof loadClubPeople>>["get"]>
>;

/** One page as staff or the family reads it. */
export function profileView(input: {
  readonly club: { id: string; name: string; slug: string; logoUrl?: string };
  readonly person: ClubPerson;
  readonly row: ProfileRow | undefined;
  readonly fields: readonly FieldRow[];
  readonly values: ReadonlyMap<string, string> | undefined;
  readonly teams: readonly ClubTeam[] | undefined;
  readonly reader: "staff" | "family";
  readonly canAnswer: boolean;
  readonly canEdit: boolean;
}): ClubProfile {
  const { row, person, reader } = input;
  const height = heightWords(person.heightMillimeters);
  const avatarUrl = safeUrl(person.avatarUrl);
  const now: Shared = row
    ? publicContent(row, input.fields, input.values, input.teams ?? [])
    : { values: [] };
  const last = row?.asked ?? row?.shared;
  return {
    organization: input.club,
    person: {
      personId: person.personId,
      displayName: person.displayName,
      initials: initials(person.displayName),
      isMinor: person.isMinor,
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(height ? { height } : {}),
    },
    ...(row?.jerseyNumber != null ? { jerseyNumber: row.jerseyNumber } : {}),
    ...(row?.position ? { position: row.position } : {}),
    ...(row?.headline ? { headline: row.headline } : {}),
    ...(row?.photoUrl ? { photoUrl: row.photoUrl } : {}),
    ...(row?.filmUrl ? { filmUrl: row.filmUrl } : {}),
    answers: input.fields
      .filter((field) => reader === "staff" || field.audience !== "staff")
      .map((field) => {
        const value = input.values?.get(field.id);
        return {
          id: field.id,
          label: field.label,
          ...(field.help ? { help: field.help } : {}),
          kind: field.kind as ClubProfile["answers"][number]["kind"],
          options: field.options,
          ...(field.unit ? { unit: field.unit } : {}),
          filledBy:
            field.filledBy as ClubProfile["answers"][number]["filledBy"],
          audience:
            field.audience as ClubProfile["answers"][number]["audience"],
          ...(value ? { value } : {}),
        };
      }),
    sharing: {
      state: sharingOf(row),
      ...(row?.asked && row.askedAt
        ? { asked: row.asked, askedAt: row.askedAt.toISOString() }
        : {}),
      ...(row?.shared && row.sharedAt
        ? { shared: row.shared, sharedAt: row.sharedAt.toISOString() }
        : {}),
      newer: last ? !sameContent(now, last) : !isEmptyContent(now),
      canAnswer: input.canAnswer,
    },
    ...(row?.leftAt ? { leftAt: row.leftAt.toISOString() } : {}),
    canEdit: input.canEdit && !row?.leftAt,
  };
}

export function sharingOf(row: ProfileRow | undefined) {
  return clubSharingState({
    asked: Boolean(row?.asked),
    shared: Boolean(row?.shared),
    declined: Boolean(row?.declinedAt),
  });
}

/** Writes answers to fields this side fills in; refuses any other field. */
export async function writeAnswers(
  transaction: Transaction,
  input: {
    readonly profileId: string;
    /** From `lockFields`, taken before the profile. */
    readonly fields: readonly FieldRow[];
    readonly filledBy: "player" | "staff";
    readonly answers: readonly { fieldId: string; value: string }[];
    readonly actorPersonId: string;
    readonly now: Date;
  },
): Promise<void> {
  if (input.answers.length === 0) return;
  const byId = new Map(input.fields.map((field) => [field.id, field]));
  const kept: { fieldId: string; value: string }[] = [];
  const cleared: string[] = [];
  for (const answer of input.answers) {
    const field = byId.get(answer.fieldId);
    if (!field || field.retiredAt || field.filledBy !== input.filledBy) {
      badRequest("The club changed its fields. Reload the page and try again.");
    }
    const result = cleanClubFieldValue(
      { ...field, kind: field.kind as ClubFieldKind },
      answer.value,
    );
    if ("problem" in result) badRequest(result.problem);
    if (result.value) kept.push({ fieldId: field.id, value: result.value });
    else cleared.push(field.id);
  }
  if (cleared.length) {
    await transaction
      .delete(clubPlayerProfileValues)
      .where(
        and(
          eq(clubPlayerProfileValues.profileId, input.profileId),
          inArray(clubPlayerProfileValues.fieldId, cleared),
        ),
      );
  }
  for (const { fieldId, value } of kept) {
    const set = {
      value,
      updatedByPersonId: input.actorPersonId,
      updatedAt: input.now,
    };
    await transaction
      .insert(clubPlayerProfileValues)
      .values({
        ...set,
        fieldId,
        profileId: input.profileId,
        createdAt: input.now,
      })
      .onConflictDoUpdate({
        target: [
          clubPlayerProfileValues.profileId,
          clubPlayerProfileValues.fieldId,
        ],
        set,
      });
  }
}

/**
 * The club's fields, held so none changes who sees it half way through.
 * Always before `lockProfile`: a field change takes the same two locks in
 * the same order, so the two can't wait on each other.
 */
export async function lockFields(
  transaction: Transaction,
  organizationId: string,
): Promise<FieldRow[]> {
  return transaction
    .select()
    .from(clubProfileFields)
    .where(eq(clubProfileFields.organizationId, organizationId))
    .orderBy(asc(clubProfileFields.position), asc(clubProfileFields.createdAt))
    .for("share");
}

/** The page's row, locked; created when `create` and there is none. */
export async function lockProfile(
  transaction: Transaction,
  organizationId: string,
  personId: string,
  create?: { readonly now: Date },
): Promise<ProfileRow | undefined> {
  if (create) {
    await transaction
      .insert(clubPlayerProfiles)
      .values({
        organizationId,
        personId,
        createdAt: create.now,
        updatedAt: create.now,
      })
      .onConflictDoNothing();
  }
  const [row] = await transaction
    .select()
    .from(clubPlayerProfiles)
    .where(
      and(
        eq(clubPlayerProfiles.organizationId, organizationId),
        eq(clubPlayerProfiles.personId, personId),
      ),
    )
    .for("update");
  return row;
}
