/**
 * Tryouts and teams (TEAMS-A), the player's side and Pro's My teams.
 *
 * A player procedure answers for the caller or a junior they are the
 * verified guardian of; someone else's ids answer NOT_FOUND. Nothing here
 * selects a coach score, a tryout note or a change note: the reads name
 * their columns, and the output schemas have no field for them.
 */
import {
  catalogItems,
  getDatabase,
  getTransactionalDatabase,
  organizationMemberships,
  organizationParticipants,
  organizations,
  trainingEvents,
  trainingPrograms,
  trainingTeamCoaches,
  trainingTeamNotices,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeamSets,
  trainingTeams,
  people,
  trainingTryoutAttendees,
  trainingTryoutPrograms,
  trainingTryoutRegistrations,
  trainingTryouts,
  venues,
} from "@duna/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { z } from "zod";
import { loadClubContact } from "../../club-service-contact";
import type {
  trainingTeamsMyResultsSchema,
  trainingTeamsMyTeamsSchema,
  trainingTeamsNoticesSchema,
  trainingTeamsOpenTryoutSchema,
  trainingTeamsOpenTryoutsSchema,
  trainingTeamsPracticeSchema,
  trainingTeamsRevealPreviewSchema,
  trainingTeamsRevealSchema,
  trainingTeamsTeamPageSchema,
} from "../../contracts/training-teams";
import type { ApiActor } from "../../context";
import { cancelUnpaidCheckout } from "../../native-checkout";
import { noticeTexts } from "./notices";
import { loadInvitation } from "./invitation-read";
import {
  actingFor,
  conflict,
  followedPeople,
  loadPersonFacts,
  notFound,
  programForManager,
  staffPersonRef,
  teammateRef,
  type TrainingContext,
} from "./shared";
import {
  birthDateFit,
  closeRegistration,
  heldPlaces,
  linkedPrograms,
  needsRegistration,
} from "./tryout-terms";

type TeamPage = z.infer<typeof trainingTeamsTeamPageSchema>;
type Practice = z.infer<typeof trainingTeamsPracticeSchema>;
type OpenTryout = z.infer<typeof trainingTeamsOpenTryoutSchema>;

const OPEN_TRYOUT_LIMIT = 30;
const RESULT_LIMIT = 30;
const NOTICE_LIMIT = 50;
const PRACTICE_LIMIT = 5;
const CLOSED_PROGRAM_STATUSES = ["archived"] as const;

// -------------------------------------------------------------- team page

async function nextPractices(
  programId: string,
  now: Date,
  limit = PRACTICE_LIMIT,
): Promise<Practice[]> {
  const rows = await getDatabase()
    .select({
      id: trainingEvents.id,
      title: trainingEvents.title,
      startsAt: trainingEvents.startsAt,
      endsAt: trainingEvents.endsAt,
      timezone: trainingEvents.timezone,
      venueName: venues.name,
    })
    .from(trainingEvents)
    .leftJoin(venues, eq(venues.id, trainingEvents.venueId))
    .where(
      and(
        eq(trainingEvents.programId, programId),
        gt(trainingEvents.startsAt, now),
        ne(trainingEvents.status, "cancelled"),
      ),
    )
    .orderBy(asc(trainingEvents.startsAt))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    timezone: row.timezone,
    ...(row.venueName ? { venueName: row.venueName } : {}),
  }));
}

/**
 * The team page of a published, active team; with `draft`, of any team in
 * its set (the staff preview of the reveal, before publishing).
 */
export async function buildTeamPage(
  teamId: string,
  now: Date,
  /** Coaches see full names; players see juniors as "Ada L.". */
  view: "player" | "coach" = "player",
  options: { readonly draft?: boolean } = {},
): Promise<TeamPage | undefined> {
  const [row] = await getDatabase()
    .select({
      teamId: trainingTeams.id,
      name: trainingTeams.name,
      colourKey: trainingTeams.colourKey,
      programId: trainingPrograms.id,
      programTitle: trainingPrograms.title,
      organizationName: organizations.name,
    })
    .from(trainingTeams)
    .innerJoin(trainingTeamSets, eq(trainingTeamSets.id, trainingTeams.setId))
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingTeams.organizationId),
    )
    .where(
      options.draft
        ? eq(trainingTeams.id, teamId)
        : and(
            eq(trainingTeams.id, teamId),
            eq(trainingTeams.status, "active"),
            eq(trainingTeamSets.status, "published"),
          ),
    );
  if (!row) return undefined;
  const [coaches, players, practices] = await Promise.all([
    getDatabase()
      .select({
        personId: trainingTeamCoaches.personId,
        role: trainingTeamCoaches.role,
      })
      .from(trainingTeamCoaches)
      .where(eq(trainingTeamCoaches.teamId, teamId))
      .orderBy(asc(trainingTeamCoaches.createdAt)),
    getDatabase()
      .select({ personId: trainingTeamPlayers.personId })
      .from(trainingTeamPlayers)
      .where(eq(trainingTeamPlayers.teamId, teamId))
      .orderBy(asc(trainingTeamPlayers.createdAt)),
    nextPractices(row.programId, now),
  ]);
  const facts = await loadPersonFacts([
    ...coaches.map((coach) => coach.personId),
    ...players.map((player) => player.personId),
  ]);
  const head = coaches.find((coach) => coach.role === "head");
  return {
    teamId: row.teamId,
    programId: row.programId,
    programTitle: row.programTitle,
    organizationName: row.organizationName,
    name: row.name,
    colourKey: row.colourKey as TeamPage["colourKey"],
    ...(head
      ? { headCoach: staffPersonRef(facts.get(head.personId), head.personId) }
      : {}),
    assistants: coaches
      .filter((coach) => coach.role === "assistant")
      .map((coach) =>
        staffPersonRef(facts.get(coach.personId), coach.personId),
      ),
    players: players
      .map((player) =>
        view === "coach"
          ? staffPersonRef(facts.get(player.personId), player.personId)
          : teammateRef(facts.get(player.personId), player.personId),
      )
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    nextPractices: practices,
  };
}

export async function teamPage(
  actor: ApiActor,
  input: { readonly teamId: string; readonly personId?: string },
  now: Date,
): Promise<TeamPage> {
  const people = input.personId
    ? [(await actingFor(actor, input.personId)).personId]
    : await followedPeople(actor);
  const [member] = await getDatabase()
    .select({ personId: trainingTeamPlayers.personId })
    .from(trainingTeamPlayers)
    .where(
      and(
        eq(trainingTeamPlayers.teamId, input.teamId),
        inArray(trainingTeamPlayers.personId, people),
      ),
    )
    .limit(1);
  const page = member ? await buildTeamPage(input.teamId, now) : undefined;
  if (!page) notFound("This team was not found.");
  const resultId = await resultOnTeam(input.teamId, member!.personId);
  return { ...page, ...(resultId ? { resultId } : {}) };
}

/**
 * The visible "made" result of this person in the team's set (a move after
 * publishing keeps the same result), for "Replay the reveal".
 */
async function resultOnTeam(
  teamId: string,
  personId: string,
): Promise<string | undefined> {
  const [row] = await getDatabase()
    .select({ id: trainingTeamResults.id })
    .from(trainingTeamResults)
    .innerJoin(
      trainingTeams,
      eq(trainingTeams.setId, trainingTeamResults.setId),
    )
    .where(
      and(
        eq(trainingTeams.id, teamId),
        eq(trainingTeamResults.personId, personId),
        eq(trainingTeamResults.outcome, "made"),
        eq(trainingTeamResults.visible, true),
        isNull(trainingTeamResults.withdrawnAt),
      ),
    )
    .limit(1);
  return row?.id;
}

/**
 * Staff only: what one placed player would see from the current draft
 * (team, coaches, teammates as that player sees them, first practice).
 * Nothing is recorded and nobody is told.
 */
export async function previewReveal(
  context: TrainingContext,
  input: { readonly programId: string; readonly personId: string },
): Promise<z.infer<typeof trainingTeamsRevealPreviewSchema>> {
  const program = await programForManager(context, input.programId);
  const [placement] = await getDatabase()
    .select({ teamId: trainingTeamPlayers.teamId })
    .from(trainingTeamPlayers)
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamPlayers.setId),
    )
    .where(
      and(
        eq(trainingTeamSets.programId, program.id),
        eq(trainingTeamPlayers.personId, input.personId),
      ),
    )
    .limit(1);
  const team = placement
    ? await buildTeamPage(placement.teamId, context.now, "player", {
        draft: true,
      })
    : undefined;
  if (!team) notFound("This player is not on a team in this program.");
  const facts = await loadPersonFacts([input.personId]);
  const [firstPractice] = team.nextPractices;
  return {
    person: {
      personId: input.personId,
      displayName: facts.get(input.personId)?.displayName ?? "Player",
    },
    team,
    ...(firstPractice ? { firstPractice } : {}),
  };
}

// ----------------------------------------------------------------- results

export async function myResults(
  actor: ApiActor,
): Promise<z.infer<typeof trainingTeamsMyResultsSchema>> {
  const people = await followedPeople(actor);
  const rows = await getDatabase()
    .select({
      resultId: trainingTeamResults.id,
      personId: trainingTeamResults.personId,
      outcome: trainingTeamResults.outcome,
      teamId: trainingTeamResults.teamId,
      openedAt: trainingTeamResults.openedAt,
      answer: trainingTeamResults.answer,
      answerBy: trainingTeamSets.answerBy,
      notifiedAt: trainingTeamResults.notifiedAt,
      publishedAt: trainingTeamSets.publishedAt,
      programId: trainingPrograms.id,
      programTitle: trainingPrograms.title,
      timezone: trainingPrograms.timezone,
      organizationName: organizations.name,
    })
    .from(trainingTeamResults)
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamResults.setId),
    )
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingTeamResults.organizationId),
    )
    .where(
      and(
        inArray(trainingTeamResults.personId, people),
        eq(trainingTeamResults.visible, true),
        isNull(trainingTeamResults.withdrawnAt),
        eq(trainingTeamSets.status, "published"),
      ),
    )
    .orderBy(desc(trainingTeamResults.notifiedAt))
    .limit(RESULT_LIMIT);
  const facts = await loadPersonFacts(rows.map((row) => row.personId));
  return {
    items: rows.map((row) => {
      const opened = row.outcome === "made" && row.openedAt !== null;
      return {
        resultId: row.resultId,
        programId: row.programId,
        programTitle: row.programTitle,
        organizationName: row.organizationName,
        person: {
          personId: row.personId,
          displayName: facts.get(row.personId)?.displayName ?? "Player",
        },
        actingAsGuardian: row.personId !== actor.personId,
        state:
          row.outcome === "not-placed"
            ? "not-placed"
            : opened
              ? "opened"
              : "sealed",
        publishedAt: (
          row.publishedAt ??
          row.notifiedAt ??
          new Date(0)
        ).toISOString(),
        ...(row.timezone ? { timezone: row.timezone } : {}),
        ...(opened && row.teamId ? { teamId: row.teamId } : {}),
        // Sealed cards don't say a team is waiting for an answer.
        ...(opened && row.answer
          ? { answer: row.answer as "pending" | "accepted" | "declined" }
          : {}),
        ...(opened && row.answer === "pending" && row.answerBy
          ? { answerBy: row.answerBy.toISOString() }
          : {}),
      };
    }),
  };
}

/** Opens (or replays) a result; the first open records `opened_at`. */
export async function openResult(
  actor: ApiActor,
  resultId: string,
  now: Date,
): Promise<z.infer<typeof trainingTeamsRevealSchema>> {
  const people = await followedPeople(actor);
  const [row] = await getDatabase()
    .select({
      id: trainingTeamResults.id,
      personId: trainingTeamResults.personId,
      outcome: trainingTeamResults.outcome,
      teamId: trainingTeamResults.teamId,
      openedAt: trainingTeamResults.openedAt,
      programTitle: trainingPrograms.title,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
      notPlacedNote: trainingTeamSets.notPlacedNote,
      nextProgramId: trainingTeamSets.notPlacedNextProgramId,
    })
    .from(trainingTeamResults)
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamResults.setId),
    )
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingTeamResults.organizationId),
    )
    .where(
      and(
        eq(trainingTeamResults.id, resultId),
        inArray(trainingTeamResults.personId, people),
        eq(trainingTeamResults.visible, true),
        isNull(trainingTeamResults.withdrawnAt),
        eq(trainingTeamSets.status, "published"),
      ),
    );
  if (!row) notFound("This result was not found.");
  const facts = await loadPersonFacts([row.personId]);
  const person = {
    personId: row.personId,
    displayName: facts.get(row.personId)?.displayName ?? "Player",
  };
  if (row.outcome === "not-placed") {
    const [[next], club] = await Promise.all([
      row.nextProgramId
        ? getDatabase()
            .select({
              id: trainingPrograms.id,
              title: trainingPrograms.title,
              offeringSlug: catalogItems.slug,
            })
            .from(trainingPrograms)
            // The program's public offering, when it is on sale to the public.
            .leftJoin(
              catalogItems,
              and(
                eq(catalogItems.id, trainingPrograms.catalogItemId),
                eq(catalogItems.status, "active"),
                inArray(catalogItems.visibility, ["public", "members"]),
              ),
            )
            .where(eq(trainingPrograms.id, row.nextProgramId))
        : Promise.resolve([]),
      contactableClub(row.organizationSlug),
    ]);
    return {
      outcome: "not-placed",
      resultId: row.id,
      person,
      programTitle: row.programTitle,
      organizationName: row.organizationName,
      note: row.notPlacedNote ?? "",
      ...(next
        ? {
            nextProgram: {
              programId: next.id,
              title: next.title,
              ...(next.offeringSlug && row.organizationSlug
                ? {
                    href: `/clubs/${encodeURIComponent(row.organizationSlug)}/products/${encodeURIComponent(next.offeringSlug)}`,
                  }
                : {}),
            },
          }
        : {}),
      ...(club ? { club } : {}),
    };
  }
  const team = row.teamId ? await buildTeamPage(row.teamId, now) : undefined;
  if (!team) notFound("This result was not found.");
  if (!row.openedAt) {
    await getDatabase()
      .update(trainingTeamResults)
      .set({ openedAt: now, updatedAt: now })
      .where(
        and(
          eq(trainingTeamResults.id, row.id),
          isNull(trainingTeamResults.openedAt),
        ),
      );
  }
  const [firstPractice] = team.nextPractices;
  const invitation = await loadInvitation(row.id, now);
  return {
    outcome: "made",
    resultId: row.id,
    person,
    // The roster is for the people on it.
    team: invitation?.answer === "declined" ? { ...team, players: [] } : team,
    ...(firstPractice ? { firstPractice } : {}),
    ...(invitation ? { invitation } : {}),
  };
}

/**
 * The club as `messaging.contactClub` takes it (its public slug), only when
 * the club can be messaged: the same check the messaging code makes.
 */
async function contactableClub(
  slug: string | null,
): Promise<{ slug: string; name: string } | undefined> {
  if (!slug) return undefined;
  try {
    const club = await loadClubContact(slug);
    return club.slug ? { slug: club.slug, name: club.name } : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- tryouts

async function clubsOf(personIds: readonly string[]): Promise<string[]> {
  const [participants, members] = await Promise.all([
    getDatabase()
      .select({ organizationId: organizationParticipants.organizationId })
      .from(organizationParticipants)
      .where(
        and(
          inArray(organizationParticipants.personId, [...personIds]),
          eq(organizationParticipants.status, "active"),
        ),
      ),
    getDatabase()
      .select({ organizationId: organizationMemberships.organizationId })
      .from(organizationMemberships)
      .where(
        and(
          inArray(organizationMemberships.personId, [...personIds]),
          eq(organizationMemberships.active, true),
        ),
      ),
  ]);
  return [
    ...new Set([
      ...participants.map((row) => row.organizationId),
      ...members.map((row) => row.organizationId),
    ]),
  ];
}

/**
 * Tryouts the caller (and juniors they act for) can sign up for: open and
 * not over, in their clubs, or of one program when `programId` is given
 * (the program page). Tryouts they are already on stay listed.
 */
export async function openTryouts(
  actor: ApiActor,
  input: { readonly programId?: string },
  now: Date,
): Promise<z.infer<typeof trainingTeamsOpenTryoutsSchema>> {
  const people = await followedPeople(actor);
  const signedUpTryouts = await getDatabase()
    .select({ tryoutId: trainingTryoutAttendees.tryoutId })
    .from(trainingTryoutAttendees)
    .where(inArray(trainingTryoutAttendees.personId, people));
  // A family still paying keeps seeing the tryout after sign-up closes.
  const paying = await getDatabase()
    .select({ tryoutId: trainingTryoutRegistrations.tryoutId })
    .from(trainingTryoutRegistrations)
    .where(
      and(
        inArray(trainingTryoutRegistrations.personId, people),
        eq(trainingTryoutRegistrations.status, "pending-payment"),
        gt(trainingTryoutRegistrations.heldUntil, now),
      ),
    );
  const mine = [...signedUpTryouts, ...paying].map((row) => row.tryoutId);
  const clubs = input.programId ? [] : await clubsOf(people);
  if (!input.programId && clubs.length === 0 && mine.length === 0) {
    return { items: [] };
  }
  const scope = input.programId
    ? or(
        eq(trainingTryouts.programId, input.programId),
        // A shared tryout is listed on every program a family can choose.
        inArray(
          trainingTryouts.id,
          getDatabase()
            .select({ id: trainingTryoutPrograms.tryoutId })
            .from(trainingTryoutPrograms)
            .where(eq(trainingTryoutPrograms.programId, input.programId)),
        ),
      )
    : or(
        clubs.length
          ? inArray(trainingTryouts.organizationId, clubs)
          : undefined,
        mine.length ? inArray(trainingTryouts.id, mine) : undefined,
      );
  const rows = await getDatabase()
    .select({
      tryout: trainingTryouts,
      programTitle: trainingPrograms.title,
      timezone: trainingPrograms.timezone,
      organizationName: organizations.name,
      venueName: venues.name,
    })
    .from(trainingTryouts)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTryouts.programId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingTryouts.organizationId),
    )
    .leftJoin(venues, eq(venues.id, trainingTryouts.venueId))
    .where(
      and(
        scope,
        eq(trainingTryouts.status, "scheduled"),
        gt(trainingTryouts.endsAt, now),
        isNull(trainingPrograms.cancelledAt),
        notInArray(trainingPrograms.status, [...CLOSED_PROGRAM_STATUSES]),
        mine.length
          ? or(
              eq(trainingTryouts.signupOpen, true),
              inArray(trainingTryouts.id, mine),
            )
          : eq(trainingTryouts.signupOpen, true),
      ),
    )
    .orderBy(asc(trainingTryouts.startsAt))
    .limit(OPEN_TRYOUT_LIMIT);
  return { items: await withPeople(rows, people, actor.personId, now) };
}

async function withPeople(
  rows: readonly {
    tryout: typeof trainingTryouts.$inferSelect;
    programTitle: string;
    timezone: string;
    organizationName: string;
    venueName: string | null;
  }[],
  personIds: readonly string[],
  selfId: string,
  now: Date,
): Promise<OpenTryout[]> {
  if (rows.length === 0) return [];
  const tryoutIds = rows.map((row) => row.tryout.id);
  const [signups, facts, births, registrations, lists, held, linked] =
    await Promise.all([
      getDatabase()
        .select({
          tryoutId: trainingTryoutAttendees.tryoutId,
          personId: trainingTryoutAttendees.personId,
        })
        .from(trainingTryoutAttendees)
        .where(
          and(
            inArray(trainingTryoutAttendees.tryoutId, tryoutIds),
            inArray(trainingTryoutAttendees.personId, [...personIds]),
          ),
        ),
      loadPersonFacts(personIds),
      getDatabase()
        .select({ personId: people.id, birthDate: people.birthDate })
        .from(people)
        .where(inArray(people.id, [...personIds])),
      getDatabase()
        .select()
        .from(trainingTryoutRegistrations)
        .where(
          and(
            inArray(trainingTryoutRegistrations.tryoutId, tryoutIds),
            inArray(trainingTryoutRegistrations.personId, [...personIds]),
            ne(trainingTryoutRegistrations.status, "cancelled"),
          ),
        ),
      getDatabase()
        .select({
          tryoutId: trainingTryoutAttendees.tryoutId,
          count: sql<number>`count(*)::int`,
        })
        .from(trainingTryoutAttendees)
        .where(inArray(trainingTryoutAttendees.tryoutId, tryoutIds))
        .groupBy(trainingTryoutAttendees.tryoutId),
      heldPlaces(tryoutIds, now),
      linkedPrograms(tryoutIds),
    ]);
  const birthDateOf = new Map(
    births.map((row) => [row.personId, row.birthDate]),
  );
  const listed = new Map(lists.map((row) => [row.tryoutId, row.count]));
  const registrationOf = (tryoutId: string, personId: string) => {
    const row = registrations.find(
      (item) => item.tryoutId === tryoutId && item.personId === personId,
    );
    // A lapsed hold is over: the family can start again.
    if (
      !row ||
      (row.status !== "confirmed" && !(row.heldUntil && row.heldUntil > now))
    ) {
      return {};
    }
    return {
      registration: {
        status: row.status as "pending-payment" | "confirmed",
        ...(row.heldUntil ? { heldUntil: row.heldUntil.toISOString() } : {}),
        ...(row.interestProgramId
          ? { interestProgramId: row.interestProgramId }
          : {}),
      },
    };
  };
  const signed = new Set(
    signups.map((row) => `${row.tryoutId}:${row.personId}`),
  );
  return rows.map(({ tryout, ...row }) => ({
    id: tryout.id,
    programId: tryout.programId,
    programTitle: row.programTitle,
    organizationName: row.organizationName,
    title: tryout.title,
    startsAt: tryout.startsAt.toISOString(),
    endsAt: tryout.endsAt.toISOString(),
    timezone: row.timezone,
    ...(row.venueName ? { venueName: row.venueName } : {}),
    ...(tryout.placeNote ? { placeNote: tryout.placeNote } : {}),
    ...(tryout.note ? { note: tryout.note } : {}),
    signupOpen: tryout.signupOpen,
    organizationId: tryout.organizationId,
    feeMinor: tryout.feeMinor,
    currency: tryout.currency,
    ...(tryout.capacity !== null
      ? {
          placesLeft: Math.max(
            0,
            tryout.capacity -
              (listed.get(tryout.id) ?? 0) -
              (held.get(tryout.id) ?? 0),
          ),
        }
      : {}),
    ...(tryout.bornFrom ? { bornFrom: tryout.bornFrom } : {}),
    ...(tryout.bornTo ? { bornTo: tryout.bornTo } : {}),
    ...(tryout.waiverDocumentId
      ? { waiverDocumentId: tryout.waiverDocumentId }
      : {}),
    programs: [
      { programId: tryout.programId, title: row.programTitle },
      ...(linked.get(tryout.id) ?? []),
    ],
    needsRegistration: needsRegistration(
      tryout,
      linked.get(tryout.id)?.length ?? 0,
    ),
    people: personIds.map((personId) => ({
      personId,
      displayName: facts.get(personId)?.displayName ?? "Player",
      self: personId === selfId,
      signedUp: signed.has(`${tryout.id}:${personId}`),
      fits: birthDateFit(tryout, birthDateOf.get(personId)),
      ...registrationOf(tryout.id, personId),
    })),
  }));
}

async function tryoutForPlayer(actor: ApiActor, tryoutId: string, now: Date) {
  const people = await followedPeople(actor);
  const [row] = await getDatabase()
    .select({
      tryout: trainingTryouts,
      programTitle: trainingPrograms.title,
      timezone: trainingPrograms.timezone,
      organizationName: organizations.name,
      venueName: venues.name,
      programCancelledAt: trainingPrograms.cancelledAt,
    })
    .from(trainingTryouts)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTryouts.programId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingTryouts.organizationId),
    )
    .leftJoin(venues, eq(venues.id, trainingTryouts.venueId))
    .where(eq(trainingTryouts.id, tryoutId));
  if (!row) notFound("This tryout was not found.");
  const { programCancelledAt, ...rest } = row;
  return {
    row: rest,
    people,
    ended: row.tryout.endsAt <= now,
    programCancelledAt,
  };
}

/** One tryout as the caller sees it, after they changed something on it. */
export async function openTryoutFor(
  actor: ApiActor,
  tryoutId: string,
  now: Date,
): Promise<OpenTryout> {
  const { row, people } = await tryoutForPlayer(actor, tryoutId, now);
  const [tryout] = await withPeople([row], people, actor.personId, now);
  return tryout!;
}

/** Sign up yourself, or a junior you are the verified guardian of. */
export async function signUp(
  actor: ApiActor,
  input: { readonly tryoutId: string; readonly personId?: string },
  now: Date,
): Promise<OpenTryout> {
  const target = await actingFor(actor, input.personId);
  const { row, people, ended, programCancelledAt } = await tryoutForPlayer(
    actor,
    input.tryoutId,
    now,
  );
  if (
    row.tryout.status !== "scheduled" ||
    !row.tryout.signupOpen ||
    ended ||
    programCancelledAt
  ) {
    conflict("Sign-up for this tryout is closed.");
  }
  const linked = await linkedPrograms([row.tryout.id]);
  if (needsRegistration(row.tryout, linked.get(row.tryout.id)?.length ?? 0)) {
    conflict("Register for this tryout from its own page.");
  }
  await getTransactionalDatabase()
    .insert(trainingTryoutAttendees)
    .values({
      tryoutId: row.tryout.id,
      organizationId: row.tryout.organizationId,
      personId: target.personId,
      source: target.asGuardian ? "guardian" : "self",
      addedByPersonId: actor.personId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  const [tryout] = await withPeople([row], people, actor.personId, now);
  return tryout!;
}

/** Withdraw before staff mark attendance. */
export async function withdraw(
  actor: ApiActor,
  input: { readonly tryoutId: string; readonly personId?: string },
  now: Date,
): Promise<OpenTryout> {
  const target = await actingFor(actor, input.personId);
  const { row, people } = await tryoutForPlayer(actor, input.tryoutId, now);
  const [existing] = await getDatabase()
    .select({ attendance: trainingTryoutAttendees.attendance })
    .from(trainingTryoutAttendees)
    .where(
      and(
        eq(trainingTryoutAttendees.tryoutId, row.tryout.id),
        eq(trainingTryoutAttendees.personId, target.personId),
      ),
    );
  if (existing && existing.attendance !== "unmarked") {
    conflict("Attendance is already recorded; ask the club to change it.");
  }
  const [unpaid] = await getDatabase()
    .select({ orderId: trainingTryoutRegistrations.orderId })
    .from(trainingTryoutRegistrations)
    .where(
      and(
        eq(trainingTryoutRegistrations.tryoutId, row.tryout.id),
        eq(trainingTryoutRegistrations.personId, target.personId),
        eq(trainingTryoutRegistrations.registeredByPersonId, actor.personId),
        eq(trainingTryoutRegistrations.status, "pending-payment"),
      ),
    );
  // Ends the payment page first, so the family can't pay for a place they
  // gave back. A payment that already went through is the club's to refund.
  if (unpaid?.orderId) {
    await cancelUnpaidCheckout({ actor, orderId: unpaid.orderId, now });
  }
  await getTransactionalDatabase().transaction(async (tx) => {
    await tx
      .select({ id: trainingTryouts.id })
      .from(trainingTryouts)
      .where(eq(trainingTryouts.id, row.tryout.id))
      .for("update");
    await tx
      .delete(trainingTryoutAttendees)
      .where(
        and(
          eq(trainingTryoutAttendees.tryoutId, row.tryout.id),
          eq(trainingTryoutAttendees.personId, target.personId),
          eq(trainingTryoutAttendees.attendance, "unmarked"),
        ),
      );
    await closeRegistration(tx, {
      tryoutId: row.tryout.id,
      personId: target.personId,
      now,
    });
  });
  const [tryout] = await withPeople([row], people, actor.personId, now);
  return tryout!;
}

// ----------------------------------------------------------------- notices

export async function myNotices(
  actor: ApiActor,
): Promise<z.infer<typeof trainingTeamsNoticesSchema>> {
  const rows = await getDatabase()
    .select()
    .from(trainingTeamNotices)
    .where(eq(trainingTeamNotices.recipientPersonId, actor.personId))
    .orderBy(desc(trainingTeamNotices.createdAt))
    .limit(NOTICE_LIMIT);
  // A notice about a result that was withdrawn no longer points anywhere.
  const withdrawn = new Set(
    (rows.some((row) => row.resultId)
      ? await getDatabase()
          .select({ id: trainingTeamResults.id })
          .from(trainingTeamResults)
          .where(
            and(
              inArray(
                trainingTeamResults.id,
                rows.flatMap((row) => (row.resultId ? [row.resultId] : [])),
              ),
              or(
                eq(trainingTeamResults.visible, false),
                isNotNull(trainingTeamResults.withdrawnAt),
              ),
            ),
          )
      : []
    ).map((row) => row.id),
  );
  const visible = rows.filter(
    (row) => !row.resultId || !withdrawn.has(row.resultId),
  );
  const texts = await noticeTexts(visible);
  return {
    items: visible.map((row) => ({
      id: row.id,
      kind: row.kind as "results" | "moved" | "coach-changed",
      ...texts.get(row.id)!,
      aboutPersonId: row.aboutPersonId,
      ...(row.resultId ? { resultId: row.resultId } : {}),
      ...(row.kind !== "results" && row.teamId ? { teamId: row.teamId } : {}),
      createdAt: row.createdAt.toISOString(),
      ...(row.readAt ? { readAt: row.readAt.toISOString() } : {}),
    })),
  };
}

export async function readNotice(
  actor: ApiActor,
  noticeId: string,
  now: Date,
): Promise<{ readonly read: boolean }> {
  const rows = await getDatabase()
    .update(trainingTeamNotices)
    .set({ readAt: now, updatedAt: now })
    .where(
      and(
        eq(trainingTeamNotices.id, noticeId),
        eq(trainingTeamNotices.recipientPersonId, actor.personId),
        isNull(trainingTeamNotices.readAt),
      ),
    )
    .returning({ id: trainingTeamNotices.id });
  if (rows.length === 0) {
    const [exists] = await getDatabase()
      .select({ id: trainingTeamNotices.id })
      .from(trainingTeamNotices)
      .where(
        and(
          eq(trainingTeamNotices.id, noticeId),
          eq(trainingTeamNotices.recipientPersonId, actor.personId),
        ),
      );
    if (!exists) notFound("This notice was not found.");
  }
  return { read: true };
}

// --------------------------------------------------------------- Pro (coach)

/** Published teams the caller coaches in this organisation. */
export async function myTeams(
  context: TrainingContext,
): Promise<z.infer<typeof trainingTeamsMyTeamsSchema>> {
  const rows = await getDatabase()
    .select({
      teamId: trainingTeamCoaches.teamId,
      role: trainingTeamCoaches.role,
    })
    .from(trainingTeamCoaches)
    .innerJoin(trainingTeams, eq(trainingTeams.id, trainingTeamCoaches.teamId))
    .innerJoin(trainingTeamSets, eq(trainingTeamSets.id, trainingTeams.setId))
    .where(
      and(
        eq(trainingTeamCoaches.personId, context.actor.personId),
        eq(trainingTeams.organizationId, context.organizationId),
        eq(trainingTeamSets.status, "published"),
      ),
    )
    .limit(30);
  const pages = await Promise.all(
    rows.map(async (row) => {
      const page = await buildTeamPage(row.teamId, context.now, "coach");
      return page
        ? { ...page, role: row.role as "head" | "assistant" }
        : undefined;
    }),
  );
  return { items: pages.filter((page) => page !== undefined) };
}
