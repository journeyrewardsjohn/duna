/**
 * Recruiting: who may see whom, and the facts every screen shares.
 * Modelled in docs/state-machines/tla/Recruiting.tla.
 *
 * - A college sees a player only while three things hold: a person at Duna
 *   or at the same school confirmed the account, the player's page is live,
 *   and an adult player or a verified guardian allowed it.
 * - A junior can write their page; only a verified guardian puts it up,
 *   chooses what is shared or how they are contacted.
 * - A college is named to a player, and to their club, only once the rules
 *   of its division let it message the player's class. Until then both get
 *   a number. Unknown rules count as not yet.
 * - A college's notes and lists never leave its account.
 */
import {
  type CollegeInterest,
  type RecruitingPosition,
  type RecruitingProgram,
  schoolYearOf,
} from "@duna/core";
import {
  clubTeamMembers,
  clubTeams,
  collegeAccounts,
  getDatabase,
  organizations,
  people,
  playerAthletics,
  recruitingFavorites,
  recruitingProfileColleges,
  recruitingProfiles,
} from "@duna/db";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import type {
  RecruitingInterestSummary,
  RecruitingPlayerCard,
} from "../../contracts/recruiting";
import { sessionNotInDemoClub } from "../../demo-workspaces";
import { adultBand, rowsOf } from "../people/shared";
import { forbidden, notFound } from "../training-programs/shared";
import {
  actingFor,
  juniorName,
  staffPersonRef,
} from "../training-teams/shared";
import { loadColleges } from "./colleges";
import { loadRulebooks, mayName } from "./rulebooks";

export type AccountRow = typeof collegeAccounts.$inferSelect;
export type CollegeRow = Omit<AccountRow, "programs"> & {
  readonly programs: RecruitingProgram[];
};
export type ProfileRow = typeof recruitingProfiles.$inferSelect;
export type AthleticsRow = typeof playerAthletics.$inferSelect;

export interface RecruitingContext {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}

const today = (now: Date) => now.toISOString().slice(0, 10);

/* Colleges ----------------------------------------------------------------- */

export async function findAccount(
  organizationId: string,
): Promise<AccountRow | undefined> {
  const [row] = await getDatabase()
    .select()
    .from(collegeAccounts)
    .where(eq(collegeAccounts.organizationId, organizationId));
  return row;
}

/** Everything that shows a player to a college starts here. */
export async function requireVerifiedCollege(
  context: RecruitingContext,
): Promise<CollegeRow> {
  const account = await findAccount(context.organizationId);
  if (!account) notFound("This is not a college account.");
  if (account.status !== "verified") {
    forbidden(
      "Duna is still confirming that this account speaks for the college. Players show up once that is done.",
    );
  }
  return { ...account, programs: account.programs as RecruitingProgram[] };
}

/* Players ------------------------------------------------------------------ */

/** Live, allowed, active, and never a sample person. */
export function visibleToColleges() {
  return and(
    eq(recruitingProfiles.status, "live"),
    eq(people.status, "active"),
    isNull(people.demoOrganizationId),
  )!;
}

export interface ActingPlayer {
  readonly personId: string;
  readonly person: typeof people.$inferSelect;
  readonly asGuardian: boolean;
  /** An adult's own yes, or a verified guardian's for a junior. */
  readonly canAllow: boolean;
  readonly tooYoung: boolean;
}

export async function actingPlayer(
  actor: ApiActor,
  personId: string | undefined,
  now: Date,
): Promise<ActingPlayer> {
  const acting = await actingFor(actor, personId);
  const [person] = await getDatabase()
    .select()
    .from(people)
    .where(eq(people.id, acting.personId));
  if (!person) notFound("This person was not found.");
  const band = adultBand(person.birthDate, person.isMinor, now);
  const junior = person.isMinor || band === "teen" || band === "under-13";
  return {
    ...acting,
    person,
    // Without an age nobody can say whether a guardian must agree.
    canAllow: junior
      ? acting.asGuardian
      : band === "adult" || person.ageBand === "adult",
    tooYoung: band === "under-13" || person.ageBand === "under-13",
  };
}

export async function loadAthletics(
  personIds: readonly string[],
): Promise<Map<string, AthleticsRow>> {
  if (personIds.length === 0) return new Map();
  const rows = await getDatabase()
    .select()
    .from(playerAthletics)
    .where(inArray(playerAthletics.personId, [...personIds]));
  return new Map(rows.map((row) => [row.personId, row]));
}

export function commitmentOf(
  row: AthleticsRow | undefined,
): RecruitingPlayerCard["commitment"] {
  if (
    !row?.committedCollegeName ||
    (row.commitmentStatus !== "committed" && row.commitmentStatus !== "signed")
  ) {
    return undefined;
  }
  return {
    status: row.commitmentStatus,
    collegeName: row.committedCollegeName,
    ...(row.committedCollegeId ? { collegeId: row.committedCollegeId } : {}),
  };
}

export interface CurrentTeam {
  readonly personId: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly organizationId: string;
  readonly clubName: string;
}

/** The teams people play on today, newest first. */
export async function currentTeams(
  personIds: readonly string[],
  now: Date,
): Promise<CurrentTeam[]> {
  if (personIds.length === 0) return [];
  return getDatabase()
    .select({
      personId: clubTeamMembers.personId,
      teamId: clubTeams.id,
      teamName: clubTeams.name,
      organizationId: organizations.id,
      clubName: organizations.name,
    })
    .from(clubTeamMembers)
    .innerJoin(clubTeams, eq(clubTeams.id, clubTeamMembers.teamId))
    .innerJoin(organizations, eq(organizations.id, clubTeams.organizationId))
    .where(
      and(
        inArray(clubTeamMembers.personId, [...personIds]),
        onTeamToday(now),
        eq(clubTeams.status, "active"),
      ),
    )
    .orderBy(desc(clubTeamMembers.startedOn));
}

export function onTeamToday(now: Date) {
  return and(
    eq(clubTeamMembers.role, "player"),
    sql`${clubTeamMembers.startedOn} <= ${today(now)}`,
    or(
      isNull(clubTeamMembers.endedOn),
      gt(clubTeamMembers.endedOn, today(now)),
    ),
  )!;
}

/* Tournaments -------------------------------------------------------------- */

export interface TournamentEntry {
  readonly personId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly timezone: string;
  readonly place?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly division?: string;
  readonly discipline?: string;
  readonly team?: string;
}

/**
 * Tournaments ahead for live profiles whose family shares their schedule:
 * their own entry, a place on an entered team, or a club's roster. One row
 * per player and tournament.
 */
export async function tournamentEntries(input: {
  readonly now: Date;
  readonly personIds?: readonly string[];
  readonly sessionId?: string;
}): Promise<TournamentEntry[]> {
  if (input.personIds?.length === 0) return [];
  const only = input.personIds
    ? sql`and p.person_id in (${sql.join(
        input.personIds.map((value) => sql`${value}::uuid`),
        sql`, `,
      )})`
    : sql``;
  const one = input.sessionId
    ? sql`and s.id = ${input.sessionId}::uuid`
    : sql``;
  const result = await getDatabase().execute(sql`
    with entered as (
      select r.person_id, r.session_id, r.division_id, null::text as team
        from registrations r
        where r.status in ('confirmed', 'checked-in')
      union all
      select tm.person_id, d.session_id, d.id, t.name
        from team_members tm
        join teams t on t.id = tm.team_id and t.status = 'active'
        join divisions d on d.id = t.division_id
      union all
      select cp.person_id, d.session_id, d.id, ct.name
        from club_entry_players cp
        join club_entry_teams ct on ct.id = cp.entry_team_id
          and ct.withdrawn_at is null
        join registrations r on r.id = ct.registration_id
          and r.status in ('confirmed', 'checked-in')
        join divisions d on d.id = ct.division_id
    )
    select distinct on (e.person_id, s.id)
        e.person_id, s.id as session_id, s.title, s.starts_at, s.ends_at,
        s.timezone, e.team, d.name as division, d.discipline,
        v.latitude, v.longitude, v.name as venue, v.locality,
        v.administrative_area
      from entered e
      join recruiting_profiles p on p.person_id = e.person_id
        and p.status = 'live' and p.shares_schedule
      join sessions s on s.id = e.session_id
      join programs g on g.id = s.program_id and g.kind = 'tournament'
      left join divisions d on d.id = e.division_id
      left join venues v on v.id = s.venue_id
      where s.ends_at > ${input.now.toISOString()}::timestamptz
        and s.status in ('published', 'registration-open', 'live', 'weather-hold')
        and ${sessionNotInDemoClub(sql`s.id`)}
        ${only} ${one}
      order by e.person_id, s.id, e.team nulls last`);
  return rowsOf<Record<string, string | number | null>>(result).map((row) => {
    const place = [row.venue, row.locality, row.administrative_area]
      .filter(Boolean)
      .slice(0, 3)
      .join(", ");
    return {
      personId: String(row.person_id),
      sessionId: String(row.session_id),
      title: String(row.title),
      startsAt: new Date(String(row.starts_at)),
      endsAt: new Date(String(row.ends_at)),
      timezone: String(row.timezone),
      ...(place ? { place } : {}),
      ...(row.latitude !== null && row.longitude !== null
        ? { latitude: Number(row.latitude), longitude: Number(row.longitude) }
        : {}),
      ...(row.division ? { division: String(row.division) } : {}),
      ...(row.discipline ? { discipline: String(row.discipline) } : {}),
      ...(row.team ? { team: String(row.team) } : {}),
    };
  });
}

/* Cards -------------------------------------------------------------------- */

const optional = <K extends string, V>(name: K, value: V | null | undefined) =>
  (value === null || value === undefined || value === ""
    ? {}
    : { [name]: value }) as { [P in K]?: V };

/** Live players as a college sees them, in the order given. */
export async function playerCards(
  account: CollegeRow,
  personIds: readonly string[],
  now: Date,
): Promise<RecruitingPlayerCard[]> {
  if (personIds.length === 0) return [];
  const ids = [...personIds];
  const database = getDatabase();
  const [rows, athletics, teams, entries, marks, listed, wanting] =
    await Promise.all([
      database
        .select({ profile: recruitingProfiles, person: people })
        .from(recruitingProfiles)
        .innerJoin(people, eq(people.id, recruitingProfiles.personId))
        .where(
          and(inArray(recruitingProfiles.personId, ids), visibleToColleges()),
        ),
      loadAthletics(ids),
      currentTeams(ids, now),
      tournamentEntries({ now, personIds: ids }),
      database
        .select()
        .from(recruitingFavorites)
        .where(
          and(
            eq(recruitingFavorites.organizationId, account.organizationId),
            inArray(recruitingFavorites.personId, ids),
          ),
        ),
      database.execute(sql`
        select lp.person_id, lp.list_id from recruiting_list_players lp
          join recruiting_lists l on l.id = lp.list_id
          where l.organization_id = ${account.organizationId}`),
      database
        .select({ personId: recruitingProfileColleges.personId })
        .from(recruitingProfileColleges)
        .where(
          and(
            eq(recruitingProfileColleges.universityId, account.universityId),
            eq(recruitingProfileColleges.visibleToCollege, true),
            inArray(recruitingProfileColleges.personId, ids),
          ),
        ),
    ]);
  const byId = new Map(rows.map((row) => [row.person.id, row]));
  const lists = rowsOf<{ person_id: string; list_id: string }>(listed);
  const wants = new Set(wanting.map((row) => row.personId));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { profile, person } = row;
    const facts = athletics.get(id);
    const own = teams.filter((team) => team.personId === id);
    const team =
      own.find((item) => item.organizationId === profile.clubOrganizationId) ??
      own[0];
    const mark = marks.find((item) => item.personId === id);
    return {
      person: staffPersonRef({ ...person, personId: id }, id),
      ...optional("gradYear", facts?.hsGraduationYear),
      ...(facts?.hsGraduationYear
        ? { schoolYear: schoolYearOf(facts.hsGraduationYear, now) }
        : {}),
      programs: profile.programs as RecruitingProgram[],
      positions: profile.positions as RecruitingPosition[],
      ...optional("country", profile.homeCountry),
      ...optional("state", profile.homeState),
      ...optional("heightMm", person.heightMillimeters),
      ...optional("standingReachMm", profile.standingReachMm),
      ...optional("attackTouchMm", profile.attackTouchMm),
      ...optional("blockTouchMm", profile.blockTouchMm),
      ...(profile.gpa ? { gpa: Number(profile.gpa) } : {}),
      ...optional("clubName", team?.clubName),
      ...optional("teamName", team?.teamName),
      ...optional("commitment", commitmentOf(facts)),
      hasFilm: profile.films.length > 0,
      tournamentsAhead: entries.filter((entry) => entry.personId === id).length,
      interestedInYou: wants.has(id),
      ...(mark
        ? {
            favorite: {
              interest: mark.interest as CollegeInterest,
              shared: mark.shared,
              since: mark.createdAt.toISOString(),
            },
          }
        : {}),
      listIds: lists
        .filter((item) => item.person_id === id)
        .map((item) => item.list_id),
    };
  });
}

/* Interest ----------------------------------------------------------------- */

const strength: Readonly<Record<CollegeInterest, number>> = {
  watching: 1,
  interested: 2,
  priority: 3,
  offer: 4,
};

/**
 * Who marked these players, as far as each may know. Two accounts of one
 * school count once, with the stronger mark.
 */
export async function interestIn(
  personIds: readonly string[],
  now: Date,
): Promise<Map<string, RecruitingInterestSummary>> {
  const summaries = new Map<string, RecruitingInterestSummary>();
  if (personIds.length === 0) return summaries;
  const [rows, profiles, athletics, books] = await Promise.all([
    getDatabase()
      .select({ mark: recruitingFavorites, account: collegeAccounts })
      .from(recruitingFavorites)
      .innerJoin(
        collegeAccounts,
        eq(collegeAccounts.organizationId, recruitingFavorites.organizationId),
      )
      .where(
        and(
          inArray(recruitingFavorites.personId, [...personIds]),
          eq(recruitingFavorites.shared, true),
          eq(collegeAccounts.sharesInterest, true),
          eq(collegeAccounts.status, "verified"),
        ),
      ),
    getDatabase()
      .select({
        personId: recruitingProfiles.personId,
        programs: recruitingProfiles.programs,
      })
      .from(recruitingProfiles)
      .where(inArray(recruitingProfiles.personId, [...personIds])),
    loadAthletics(personIds),
    loadRulebooks(),
  ]);
  const colleges = await loadColleges(
    rows.map((row) => row.account.universityId),
  );
  for (const personId of personIds) {
    const programs = (profiles.find((row) => row.personId === personId)
      ?.programs ?? []) as RecruitingProgram[];
    const gradYear = athletics.get(personId)?.hsGraduationYear ?? undefined;
    const schools = new Map<
      string,
      { interest: CollegeInterest; since: Date; programs: RecruitingProgram[] }
    >();
    for (const { mark, account } of rows) {
      if (mark.personId !== personId) continue;
      const shared = (account.programs as RecruitingProgram[]).filter((item) =>
        programs.includes(item),
      );
      const interest = mark.interest as CollegeInterest;
      const seen = schools.get(account.universityId);
      schools.set(account.universityId, {
        interest:
          seen && strength[seen.interest] > strength[interest]
            ? seen.interest
            : interest,
        since:
          seen && seen.since < mark.createdAt ? seen.since : mark.createdAt,
        programs: [...new Set([...(seen?.programs ?? []), ...shared])],
      });
    }
    const named: RecruitingInterestSummary["named"][number][] = [];
    const dates: string[] = [];
    for (const [universityId, school] of schools) {
      const college = colleges.get(universityId);
      const answer = mayName(books, college, school.programs, gradYear, now);
      if (college && answer.named) {
        named.push({
          college,
          programs: school.programs,
          interest: school.interest,
          since: school.since.toISOString(),
        });
      } else if (answer.opensOn) dates.push(answer.opensOn);
    }
    named.sort(
      (a, b) =>
        strength[b.interest] - strength[a.interest] ||
        a.college.name.localeCompare(b.college.name),
    );
    const next = dates.sort()[0];
    summaries.set(personId, {
      total: schools.size,
      named,
      unnamed: schools.size - named.length,
      ...(next ? { nextNamedOn: next } : {}),
    });
  }
  return summaries;
}

/** Juniors on the open listing are a first name and a last initial. */
export function publicName(person: typeof people.$inferSelect): string {
  const facts = { ...person, personId: person.id };
  return person.isMinor ? juniorName(facts) : person.displayName;
}
