/**
 * What a confirmed college does with players: search, mark, list, read a
 * page, plan trips and ask for the contact.
 */
import {
  type CollegeInterest,
  periodOn,
  type RecruitingAction,
  type RecruitingProgram,
  recruitingStatus,
} from "@duna/core";
import {
  clubTeamMembers,
  clubTeams,
  getDatabase,
  getTransactionalDatabase,
  organizations,
  people,
  playerAthletics,
  recruitingFavorites,
  recruitingListPlayers,
  recruitingLists,
  recruitingProfileColleges,
  recruitingProfiles,
} from "@duna/db";
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type {
  RecruitingCollege,
  RecruitingContact,
  RecruitingFilmPlayback,
  RecruitingLists,
  RecruitingPlayerDetail,
  RecruitingSearch,
  RecruitingSearchResults,
  RecruitingTournaments,
} from "../../contracts/recruiting";
import {
  audit,
  conflict,
  hasScope,
  forbidden,
  notFound,
} from "../training-programs/shared";
import { contactsForCollege } from "./contacts";
import { filmsOf, playableFilm } from "./films";
import { loadCollege, programLabel } from "./colleges";
import { loadRulebooks, type Rulebooks, rulebookFor } from "./rulebooks";
import {
  type CollegeRow,
  loadAthletics,
  playerCards,
  type RecruitingContext,
  requireVerifiedCollege,
  tournamentEntries,
  type TournamentEntry,
  visibleToColleges,
} from "./shared";

const PAGE = 24;

/** Coaches and managers; the front desk and accountants have no part in it. */
async function college(context: RecruitingContext) {
  if (!hasScope(context.actor, "training:write")) {
    forbidden("Recruiting is for the college's coaches and managers.");
  }
  return requireVerifiedCollege(context);
}

async function listsOf(organizationId: string) {
  return getDatabase()
    .select({
      id: recruitingLists.id,
      name: recruitingLists.name,
      // Only players a college can still see are counted.
      players: sql<number>`(
        select count(*)::int from ${recruitingListPlayers} lp
          join ${recruitingProfiles} p on p.person_id = lp.person_id
            and p.status = 'live'
          where lp.list_id = ${recruitingLists.id})`,
    })
    .from(recruitingLists)
    .where(eq(recruitingLists.organizationId, organizationId))
    .orderBy(asc(recruitingLists.name));
}

async function requireList(organizationId: string, listId: string) {
  const [row] = await getDatabase()
    .select({ id: recruitingLists.id })
    .from(recruitingLists)
    .where(
      and(
        eq(recruitingLists.id, listId),
        eq(recruitingLists.organizationId, organizationId),
      ),
    );
  if (!row) notFound("This list was not found.");
}

const onList = (listId: string): SQL =>
  sql`${recruitingProfiles.personId} in (select person_id from ${recruitingListPlayers} where list_id = ${listId})`;
const isMarked = (organizationId: string): SQL =>
  sql`${recruitingProfiles.personId} in (select person_id from ${recruitingFavorites} where organization_id = ${organizationId})`;

export async function search(
  context: RecruitingContext,
  input: RecruitingSearch,
): Promise<RecruitingSearchResults> {
  const account = await college(context);
  if (input.listId) await requireList(account.organizationId, input.listId);
  const entered = input.sessionId
    ? (
        await tournamentEntries({
          now: context.now,
          sessionId: input.sessionId,
        })
      ).map((entry) => entry.personId)
    : undefined;
  const lists = await listsOf(account.organizationId);
  if (entered?.length === 0) {
    return { players: [], total: 0, pageSize: PAGE, lists };
  }
  const like = `%${input.q.replaceAll(/[%_\\]/g, "\\$&")}%`;
  const where = and(
    visibleToColleges(),
    arrayOverlaps(
      recruitingProfiles.programs,
      input.program ? [input.program] : account.programs,
    ),
    input.q
      ? or(
          ilike(people.displayName, like),
          ilike(playerAthletics.highSchoolName, like),
          sql`exists (select 1 from ${clubTeamMembers} m
            join ${clubTeams} t on t.id = m.team_id
            join ${organizations} o on o.id = t.organization_id
            where m.person_id = ${people.id} and m.role = 'player'
              and (m.ended_on is null or m.ended_on > ${context.now.toISOString().slice(0, 10)})
              and (o.name ilike ${like} or t.name ilike ${like}))`,
        )
      : undefined,
    input.gradYears.length
      ? inArray(playerAthletics.hsGraduationYear, input.gradYears)
      : undefined,
    input.positions.length
      ? arrayOverlaps(recruitingProfiles.positions, input.positions)
      : undefined,
    input.countries.length
      ? inArray(recruitingProfiles.homeCountry, input.countries)
      : undefined,
    input.states.length
      ? inArray(recruitingProfiles.homeState, input.states)
      : undefined,
    input.minHeightMm
      ? gte(people.heightMillimeters, input.minHeightMm)
      : undefined,
    input.minGpa
      ? gte(recruitingProfiles.gpa, String(input.minGpa))
      : undefined,
    input.uncommittedOnly
      ? or(
          isNull(playerAthletics.commitmentStatus),
          eq(playerAthletics.commitmentStatus, "uncommitted"),
        )
      : undefined,
    input.withFilm
      ? sql`jsonb_array_length(${recruitingProfiles.films}) > 0`
      : undefined,
    input.interestedInUs
      ? sql`${recruitingProfiles.personId} in (select person_id from ${recruitingProfileColleges}
          where university_id = ${account.universityId} and visible_to_college)`
      : undefined,
    input.marked ? isMarked(account.organizationId) : undefined,
    input.listId ? onList(input.listId) : undefined,
    entered ? inArray(recruitingProfiles.personId, entered) : undefined,
  );
  const order = {
    recent: [desc(recruitingProfiles.updatedAt)],
    class: [sql`${playerAthletics.hsGraduationYear} asc nulls last`],
    height: [sql`${people.heightMillimeters} desc nulls last`],
    name: [asc(people.displayName)],
  }[input.sort];
  const base = getDatabase()
    .select({
      id: recruitingProfiles.personId,
      total: sql<number>`count(*) over()::int`,
    })
    .from(recruitingProfiles)
    .innerJoin(people, eq(people.id, recruitingProfiles.personId))
    .leftJoin(
      playerAthletics,
      eq(playerAthletics.personId, recruitingProfiles.personId),
    )
    .where(where)
    .orderBy(...order, asc(recruitingProfiles.personId));
  const rows = await base.limit(PAGE).offset(input.page * PAGE);
  return {
    players: await playerCards(
      account,
      rows.map((row) => row.id),
      context.now,
    ),
    total: rows[0]?.total ?? 0,
    pageSize: PAGE,
    lists,
  };
}

const isBeach = (program: RecruitingProgram) => program === "womens-beach";
const fits = (entry: TournamentEntry, program: RecruitingProgram) =>
  !entry.discipline || (entry.discipline === "indoor") !== isBeach(program);

function statusOf(
  books: Rulebooks,
  school: RecruitingCollege,
  program: RecruitingProgram | undefined,
  action: RecruitingAction,
  gradYear: number | undefined,
  on: Date,
) {
  return recruitingStatus({
    rulebook: program ? rulebookFor(books, school, program, on) : undefined,
    gradYear,
    on,
  }).find((item) => item.action === action)!;
}

const WEIGHT: Readonly<Record<CollegeInterest, number>> = {
  offer: 4,
  priority: 3,
  interested: 2,
  watching: 1,
};

/** Where the most players this college cares about will be, best first. */
export async function tournaments(
  context: RecruitingContext,
  input: { readonly listId?: string; readonly program?: RecruitingProgram },
): Promise<RecruitingTournaments> {
  const account = await college(context);
  if (input.listId) await requireList(account.organizationId, input.listId);
  const programs = input.program ? [input.program] : account.programs;
  const database = getDatabase();
  const [marks, listed, entries, live, books, school] = await Promise.all([
    database
      .select({
        personId: recruitingFavorites.personId,
        interest: recruitingFavorites.interest,
      })
      .from(recruitingFavorites)
      .where(eq(recruitingFavorites.organizationId, account.organizationId)),
    input.listId
      ? database
          .select({ personId: recruitingListPlayers.personId })
          .from(recruitingListPlayers)
          .where(eq(recruitingListPlayers.listId, input.listId))
      : undefined,
    tournamentEntries({ now: context.now }),
    database
      .select({ person: people, programs: recruitingProfiles.programs })
      .from(recruitingProfiles)
      .innerJoin(people, eq(people.id, recruitingProfiles.personId))
      .where(
        and(
          visibleToColleges(),
          arrayOverlaps(recruitingProfiles.programs, programs),
        ),
      ),
    loadRulebooks(),
    loadCollege(account.universityId),
  ]);
  const interest = new Map(
    marks.map((row) => [row.personId, row.interest as CollegeInterest]),
  );
  const wanted = new Set(
    listed ? listed.map((row) => row.personId) : interest.keys(),
  );
  const liveById = new Map(live.map((row) => [row.person.id, row]));
  const marked = [...wanted].filter((id) => liveById.has(id));
  const athletics = await loadAthletics(marked);
  const grouped = new Map<string, TournamentEntry[]>();
  for (const entry of entries) {
    if (!liveById.has(entry.personId)) continue;
    if (!programs.some((program) => fits(entry, program))) continue;
    grouped.set(entry.sessionId, [
      ...(grouped.get(entry.sessionId) ?? []),
      entry,
    ]);
  }
  const result = [...grouped.values()].map((group) => {
    const first = group[0]!;
    const program = programs.find((value) => fits(first, value))!;
    const day = first.startsAt > context.now ? first.startsAt : context.now;
    const watch = statusOf(books, school, program, "evaluate", undefined, day);
    const players = group
      .filter((entry) => wanted.has(entry.personId))
      .map((entry) => {
        const { person } = liveById.get(entry.personId)!;
        const gradYear = athletics.get(entry.personId)?.hsGraduationYear;
        return {
          person: {
            personId: person.id,
            displayName: person.displayName,
          },
          interest: interest.get(entry.personId) ?? ("watching" as const),
          ...(gradYear ? { gradYear } : {}),
          ...(entry.team ? { team: entry.team } : {}),
          ...(entry.division ? { division: entry.division } : {}),
        };
      })
      .sort(
        (a, b) =>
          WEIGHT[b.interest] - WEIGHT[a.interest] ||
          a.person.displayName.localeCompare(b.person.displayName),
      );
    const book = rulebookFor(books, school, program, day);
    const period = book && periodOn(book, day)?.kind;
    return {
      sessionId: first.sessionId,
      title: first.title,
      startsAt: first.startsAt.toISOString(),
      endsAt: first.endsAt.toISOString(),
      timezone: first.timezone,
      ...(first.place ? { place: first.place } : {}),
      ...(first.latitude !== undefined && first.longitude !== undefined
        ? { latitude: first.latitude, longitude: first.longitude }
        : {}),
      marked: players,
      others: group.length - players.length,
      score: players.reduce((sum, item) => sum + WEIGHT[item.interest], 0),
      ...(period ? { period } : {}),
      watch: watch.state,
    };
  });
  result.sort(
    (a, b) =>
      // A trip a coach can't make never outranks one they can.
      Number(a.watch === "closed") - Number(b.watch === "closed") ||
      b.score - a.score ||
      b.others - a.others ||
      a.startsAt.localeCompare(b.startsAt),
  );
  const going = new Set(
    result.flatMap((item) => item.marked.map((row) => row.person.personId)),
  );
  return {
    tournaments: result.slice(0, 60),
    markedPlayers: marked.length,
    withoutTournament: marked.filter((id) => !going.has(id)).length,
  };
}

/** The player's page, for a college that may see it; NOT_FOUND otherwise. */
export async function player(
  context: RecruitingContext,
  personId: string,
): Promise<RecruitingPlayerDetail> {
  const account = await college(context);
  const [card] = await playerCards(account, [personId], context.now);
  if (!card) notFound("This player's page is not up right now.");
  const database = getDatabase();
  const [[profile], athletics, [mark], teams, entries, lists, books, school] =
    await Promise.all([
      database
        .select()
        .from(recruitingProfiles)
        .where(eq(recruitingProfiles.personId, personId)),
      loadAthletics([personId]),
      database
        .select({ note: recruitingFavorites.note })
        .from(recruitingFavorites)
        .where(
          and(
            eq(recruitingFavorites.organizationId, account.organizationId),
            eq(recruitingFavorites.personId, personId),
          ),
        ),
      database
        .select({
          name: clubTeams.name,
          club: organizations.name,
          jerseyNumber: clubTeamMembers.jerseyNumber,
          from: clubTeamMembers.startedOn,
          to: clubTeamMembers.endedOn,
        })
        .from(clubTeamMembers)
        .innerJoin(clubTeams, eq(clubTeams.id, clubTeamMembers.teamId))
        .innerJoin(
          organizations,
          eq(organizations.id, clubTeams.organizationId),
        )
        .where(
          and(
            eq(clubTeamMembers.personId, personId),
            eq(clubTeamMembers.role, "player"),
            or(
              isNull(clubTeamMembers.endReason),
              ne(clubTeamMembers.endReason, "added-by-mistake"),
            ),
          ),
        )
        .orderBy(desc(clubTeamMembers.startedOn))
        .limit(20),
      tournamentEntries({ now: context.now, personIds: [personId] }),
      listsOf(account.organizationId),
      loadRulebooks(),
      loadCollege(account.universityId),
    ]);
  const facts = athletics.get(personId);
  const gradYear = card.gradYear;
  const shared = account.programs.filter((item) =>
    card.programs.includes(item),
  );
  const [reach, films] = await Promise.all([
    contactsForCollege({
      account,
      profile: profile!,
      displayName: card.person.displayName,
      books,
      school,
      gradYear,
      now: context.now,
    }),
    filmsOf(personId, profile!.films),
  ]);
  return {
    ...card,
    ...(facts?.highSchoolName ? { highSchool: facts.highSchoolName } : {}),
    ...(profile!.academicInterests
      ? { academicInterests: profile!.academicInterests }
      : {}),
    ...(profile!.about ? { about: profile!.about } : {}),
    films,
    ...(mark?.note ? { note: mark.note } : {}),
    teams: teams.map((team) => ({
      name: team.name,
      club: team.club,
      ...(team.jerseyNumber === null
        ? {}
        : { jerseyNumber: team.jerseyNumber }),
      from: team.from,
      ...(team.to ? { to: team.to } : {}),
    })),
    tournaments: entries
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((entry) => ({
        sessionId: entry.sessionId,
        title: entry.title,
        startsAt: entry.startsAt.toISOString(),
        ...(entry.place ? { place: entry.place } : {}),
        ...(entry.division ? { division: entry.division } : {}),
        watch: statusOf(
          books,
          school,
          shared.find((program) => fits(entry, program)),
          "evaluate",
          gradYear,
          entry.startsAt > context.now ? entry.startsAt : context.now,
        ).state,
      })),
    rules: shared.map((program) => {
      const label = programLabel(school, program);
      return {
        program,
        ...(label ? { label } : {}),
        actions: recruitingStatus({
          rulebook: rulebookFor(books, school, program, context.now),
          gradYear,
          on: context.now,
        }),
      };
    }),
    contact: {
      people: reach.people.map(({ whose, name, email, phone }) => ({
        whose,
        name,
        email: Boolean(email),
        phone: Boolean(phone),
      })),
      ...(reach.later ? { later: reach.later } : {}),
    },
    lists,
  };
}

/** Shows the contact and writes down who asked for it. */
export async function contact(
  context: RecruitingContext,
  personId: string,
): Promise<RecruitingContact> {
  const account = await college(context);
  const [[row], athletics, books, school] = await Promise.all([
    getDatabase()
      .select({
        profile: recruitingProfiles,
        displayName: people.displayName,
      })
      .from(recruitingProfiles)
      .innerJoin(people, eq(people.id, recruitingProfiles.personId))
      .where(
        and(eq(recruitingProfiles.personId, personId), visibleToColleges()),
      ),
    loadAthletics([personId]),
    loadRulebooks(),
    loadCollege(account.universityId),
  ]);
  if (!row) notFound("This player's page is not up right now.");
  const { people: contacts, later } = await contactsForCollege({
    account,
    profile: row.profile,
    displayName: row.displayName,
    books,
    school,
    gradYear: athletics.get(personId)?.hsGraduationYear ?? undefined,
    now: context.now,
  });
  if (!contacts.length) {
    notFound(
      later
        ? "The rules don't let your program write to this class yet, and their club hasn't added a contact."
        : "Neither the family nor their club has added a contact for colleges yet.",
    );
  }
  await getTransactionalDatabase().transaction((transaction) =>
    audit(transaction, context, {
      action: "recruiting.contact.viewed",
      entityType: "person",
      entityId: personId,
      reason: `Looked up how to reach this player: ${contacts.map((item) => item.whose).join(", ")}.`,
    }),
  );
  return { people: contacts };
}

/** Plays one of the page's Duna videos, checked again every time. */
export async function playFilm(
  context: RecruitingContext,
  input: { readonly personId: string; readonly videoId: string },
): Promise<RecruitingFilmPlayback> {
  await college(context);
  const [row] = await getDatabase()
    .select({ films: recruitingProfiles.films })
    .from(recruitingProfiles)
    .innerJoin(people, eq(people.id, recruitingProfiles.personId))
    .where(
      and(eq(recruitingProfiles.personId, input.personId), visibleToColleges()),
    );
  const film = row?.films.find(
    (item) => "videoId" in item && item.videoId === input.videoId,
  );
  if (!film) notFound("This film isn't on the player's page any more.");
  const playback = await playableFilm(input.personId, input.videoId);
  await getTransactionalDatabase().transaction((transaction) =>
    audit(transaction, context, {
      action: "recruiting.film.played",
      entityType: "video",
      entityId: input.videoId,
      reason: "Played a film from a player's recruiting page.",
    }),
  );
  return { ...playback, title: film.title };
}

/* Marks and lists ---------------------------------------------------------- */

async function requireVisible(personId: string) {
  const [row] = await getDatabase()
    .select({ id: people.id })
    .from(recruitingProfiles)
    .innerJoin(people, eq(people.id, recruitingProfiles.personId))
    .where(and(eq(people.id, personId), visibleToColleges()));
  if (!row) notFound("This player's page is not up right now.");
}

export async function favorite(
  context: RecruitingContext,
  input: {
    readonly personId: string;
    readonly interest: CollegeInterest | null;
    readonly shared: boolean;
    readonly note?: string;
  },
): Promise<{ ok: true }> {
  const account = await college(context);
  const key = and(
    eq(recruitingFavorites.organizationId, account.organizationId),
    eq(recruitingFavorites.personId, input.personId),
  );
  // Taking a mark off always works, also once a page is down.
  if (input.interest === null) {
    await getDatabase().delete(recruitingFavorites).where(key);
    return { ok: true };
  }
  await requireVisible(input.personId);
  const values = {
    interest: input.interest,
    shared: input.shared,
    ...(input.note === undefined ? {} : { note: input.note || null }),
    updatedAt: context.now,
  };
  await getDatabase()
    .insert(recruitingFavorites)
    .values({
      organizationId: account.organizationId,
      personId: input.personId,
      ...values,
      createdByPersonId: context.actor.personId,
      createdAt: context.now,
    })
    .onConflictDoUpdate({
      target: [
        recruitingFavorites.organizationId,
        recruitingFavorites.personId,
      ],
      set: values,
    });
  return { ok: true };
}

export async function saveList(
  context: RecruitingContext,
  input: { readonly id?: string; readonly name: string },
): Promise<RecruitingLists> {
  const { organizationId } = await college(context);
  const [same] = await getDatabase()
    .select({ id: recruitingLists.id })
    .from(recruitingLists)
    .where(
      and(
        eq(recruitingLists.organizationId, organizationId),
        sql`lower(${recruitingLists.name}) = lower(${input.name})`,
        input.id ? ne(recruitingLists.id, input.id) : undefined,
      ),
    );
  if (same) conflict("You already have a list with this name.");
  if (input.id) {
    await requireList(organizationId, input.id);
    await getDatabase()
      .update(recruitingLists)
      .set({ name: input.name })
      .where(eq(recruitingLists.id, input.id));
  } else {
    await getDatabase()
      .insert(recruitingLists)
      .values({ organizationId, name: input.name, createdAt: context.now });
  }
  return { lists: await listsOf(organizationId) };
}

export async function deleteList(
  context: RecruitingContext,
  listId: string,
): Promise<RecruitingLists> {
  const { organizationId } = await college(context);
  await requireList(organizationId, listId);
  await getDatabase()
    .delete(recruitingLists)
    .where(eq(recruitingLists.id, listId));
  return { lists: await listsOf(organizationId) };
}

export async function setListPlayer(
  context: RecruitingContext,
  input: {
    readonly listId: string;
    readonly personId: string;
    readonly on: boolean;
  },
): Promise<RecruitingLists> {
  const { organizationId } = await college(context);
  await requireList(organizationId, input.listId);
  if (input.on) {
    await requireVisible(input.personId);
    await getDatabase()
      .insert(recruitingListPlayers)
      .values({ listId: input.listId, personId: input.personId })
      .onConflictDoNothing();
  } else {
    await getDatabase()
      .delete(recruitingListPlayers)
      .where(
        and(
          eq(recruitingListPlayers.listId, input.listId),
          eq(recruitingListPlayers.personId, input.personId),
        ),
      );
  }
  return { lists: await listsOf(organizationId) };
}
