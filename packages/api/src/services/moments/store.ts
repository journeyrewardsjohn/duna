/**
 * Moments against the database: deriving a person's moments from what
 * already happened (nothing is stored until it is seen or shared), the
 * once-only ledger, the medal shelf and share links.
 *
 * Derived from real data here: confirmed matches (won / lost, first match,
 * weekly streaks), final placings (with the "Pool winner" mark from Duna
 * Live's own standings), getting out of pool play or into a named round,
 * rating history, a club membership starting, a finished training program,
 * a training team made (once its reveal was opened), a team entry becoming
 * complete and a settled pick that came in; for staff a filled session, the
 * club's first paid booking, a published event, confirmed results and a
 * whole number crossed by an adult the coach has on a published team.
 * Everything else exists in demo mode only until its source is wired (the
 * list is in docs/product/moments.md): nothing is invented here.
 */
import { notifyMomentsShareRevoked } from "./revoke-hook";
import { randomBytes } from "node:crypto";
import {
  auditLog,
  brackets,
  divisions,
  eventTypes,
  getDatabase,
  guardianships,
  liveEventState,
  liveFinalResults,
  liveMatchResults,
  livePersonSettings,
  livePrizeAwards,
  livePrizeConfigs,
  matches,
  membershipTiers,
  memberships,
  momentViews,
  orderItems,
  orders,
  organizationThemes,
  organizations,
  outcomeShares,
  people,
  predictionMarkets,
  predictionPositions,
  programs,
  rallyEvents,
  ratingEvents,
  registrations,
  sessions,
  teamEntries,
  teamMembers,
  teams,
  trainingProgramParticipants,
  trainingPrograms,
  trainingTeamCoaches,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeams,
  trainingTeamSets,
  venues,
} from "@duna/db";
import {
  foldScore,
  standardBeachFormat,
  type MatchFormat,
  type ScoreEvent,
} from "@duna/league-engine";
import { clubLogoSet, resolveClubLogo } from "@duna/tideline-core";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { ownRegistration } from "../club-entries/entered-by-club";
import { currentAgeBand } from "../../age-band";
import type { ApiActor } from "../../context";
import {
  momentsCardSchema,
  type MomentsCard,
  type MomentsMoment,
  type MomentsOrganization,
  type MomentsShareOptions,
  type MomentsShelf,
  type MomentsSurface,
} from "../../contracts/moments";
import { moneyVisibilityFor } from "../../money-visibility";
import { loadLiveEvent } from "../live/load";
import { matchLabel, resolveDivision, standingResult } from "../live/model";
import type { LiveEvent } from "../live/types";
import {
  momentsBuildCard,
  momentsShareOptions,
  momentsShareRefusal,
  type MomentsCardFacts,
  type MomentsCardPerson,
  type MomentsShareActor,
} from "./card";
import {
  MOMENTS_WINDOW_DAYS,
  momentsActiveWeeks,
  momentsDedupe,
  momentsForAdvance,
  momentsForEveryday,
  momentsForFirstMatch,
  momentsForMatch,
  momentsForMembershipJoined,
  momentsForPlacing,
  momentsForProgramFinished,
  momentsForRatingHistory,
  momentsForStaff,
  momentsForStreak,
  momentsForTeamMade,
  momentsMetalFor,
  momentsMonogram,
  momentsPlaceLabel,
  momentsSelectPending,
} from "./rules";

export class MomentsError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST" | "CONFLICT",
    message: string,
  ) {
    super(message);
    this.name = "MomentsError";
  }
}

const DAY = 86_400_000;
const CONFIRMED_MATCH = ["verified", "complete"] as const;
const PUBLIC_SESSION = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);
/** A person's recent matches are read at most this many at a time. */
const MATCH_LIMIT = 60;

/** A moment and what its share card may draw on. */
export interface MomentsDerived {
  readonly moment: MomentsMoment;
  readonly facts: MomentsCardFacts;
}

interface PersonRow {
  readonly id: string;
  readonly givenName: string | null;
  readonly familyName: string | null;
  readonly displayName: string;
  readonly handle: string;
  readonly isMinor: boolean;
  readonly birthDate: string | null;
  readonly ageBand: string;
  readonly profileVisibility: string;
  readonly status: string;
}

function isJunior(person: PersonRow, now: Date): boolean {
  const band = currentAgeBand(person, now);
  return band === "under-13" || band === "teen" || person.isMinor;
}

async function loadPeopleRows(ids: readonly string[]): Promise<PersonRow[]> {
  if (ids.length === 0) return [];
  return getDatabase()
    .select({
      id: people.id,
      givenName: people.givenName,
      familyName: people.familyName,
      displayName: people.displayName,
      handle: people.handle,
      isMinor: people.isMinor,
      birthDate: people.birthDate,
      ageBand: people.ageBand,
      profileVisibility: people.profileVisibility,
      status: people.status,
    })
    .from(people)
    .where(inArray(people.id, [...ids]));
}

function cardPerson(
  person: PersonRow,
  now: Date,
  publiclyNamed: boolean,
): MomentsCardPerson {
  return {
    ...(person.givenName ? { givenName: person.givenName } : {}),
    ...(person.familyName ? { familyName: person.familyName } : {}),
    displayName: person.displayName,
    isMinor: isJunior(person, now),
    publiclyNamed,
  };
}

async function loadOrganizations(
  ids: readonly string[],
): Promise<Map<string, MomentsOrganization>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await getDatabase()
    .select({
      id: organizations.id,
      name: organizations.name,
      palette: organizationThemes.palette,
    })
    .from(organizations)
    .leftJoin(
      organizationThemes,
      eq(organizationThemes.organizationId, organizations.id),
    )
    .where(inArray(organizations.id, unique));
  return new Map(
    rows.map((row) => {
      const colour = row.palette?.primary;
      return [
        row.id,
        {
          id: row.id,
          name: row.name,
          ...(colour && /^#[0-9a-fA-F]{6}$/.test(colour) ? { colour } : {}),
          monogram: momentsMonogram(row.name),
        },
      ];
    }),
  );
}

/**
 * The club's square logo for a dark ground, for a share card. Only an
 * absolute https address is ever put on a card.
 */
async function loadClubLogoUrl(
  organizationId: string | undefined,
): Promise<string | undefined> {
  if (!organizationId) return undefined;
  const [theme] = await getDatabase()
    .select({
      logos: organizationThemes.logoSet,
      logoUrl: organizationThemes.logoUrl,
      markUrl: organizationThemes.markUrl,
      logoLightUrl: organizationThemes.logoLightUrl,
      logoDarkUrl: organizationThemes.logoDarkUrl,
    })
    .from(organizationThemes)
    .where(eq(organizationThemes.organizationId, organizationId))
    .limit(1);
  const url = resolveClubLogo(clubLogoSet(theme), {
    shape: "square",
    ground: "dark",
  })?.entry.url;
  return url?.startsWith("https://") ? url : undefined;
}

/** People who asked to be hidden from event search. */
async function hiddenPeople(
  personIds: readonly string[],
): Promise<Set<string>> {
  if (personIds.length === 0) return new Set();
  const rows = await getDatabase()
    .select({ personId: livePersonSettings.personId })
    .from(livePersonSettings)
    .where(
      and(
        inArray(livePersonSettings.personId, [...personIds]),
        eq(livePersonSettings.hideFromEventSearch, true),
      ),
    );
  return new Set(rows.map((row) => row.personId));
}

/**
 * Already named in public: an active adult with a public profile, or anyone
 * a published event's own pages name, unless they hid themselves from event
 * search.
 */
function publiclyNamed(
  person: PersonRow,
  now: Date,
  context: {
    readonly hidden: ReadonlySet<string>;
    readonly publicEvent: boolean;
  },
): boolean {
  return (
    person.status === "active" &&
    !context.hidden.has(person.id) &&
    ((!isJunior(person, now) && person.profileVisibility === "public") ||
      context.publicEvent)
  );
}

/** The other people on these teams, by team: a share card's partners. */
async function partnersOf(input: {
  readonly ownerId: string;
  readonly teamIds: readonly string[];
}): Promise<{
  readonly byTeam: ReadonlyMap<string, readonly PersonRow[]>;
  readonly hidden: ReadonlySet<string>;
}> {
  const teamIds = [...new Set(input.teamIds)];
  if (teamIds.length === 0) return { byTeam: new Map(), hidden: new Set() };
  const memberRows = await getDatabase()
    .select({ teamId: teamMembers.teamId, personId: teamMembers.personId })
    .from(teamMembers)
    .where(inArray(teamMembers.teamId, teamIds))
    .orderBy(asc(teamMembers.joinedAt));
  const others = memberRows.filter((row) => row.personId !== input.ownerId);
  const personIds = [...new Set(others.map((row) => row.personId))];
  const [rows, hidden] = await Promise.all([
    loadPeopleRows(personIds),
    hiddenPeople(personIds),
  ]);
  const personById = new Map(rows.map((row) => [row.id, row]));
  const byTeam = new Map<string, PersonRow[]>();
  for (const row of others) {
    const person = personById.get(row.personId);
    if (person)
      byTeam.set(row.teamId, [...(byTeam.get(row.teamId) ?? []), person]);
  }
  return { byTeam, hidden };
}

async function teamIdsOf(personId: string): Promise<string[]> {
  const rows = await getDatabase()
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.personId, personId));
  return [...new Set(rows.map((row) => row.teamId))];
}

/** The club a session belongs to, as Duna Live resolves it. */
const organizationOfSession = sql<
  string | null
>`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`;

const iso = (date: Date) => date.toISOString();
const numberOf = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

// --- Matches -----------------------------------------------------------------------

function storedFormat(value: Record<string, unknown>): MatchFormat {
  const stored = value as Partial<MatchFormat>;
  return {
    ...standardBeachFormat,
    ...stored,
    scoringSystem: stored.scoringSystem === "sideout" ? "sideout" : "rally",
  };
}

function storedSets(format: Record<string, unknown>): [number, number][] {
  if (!Array.isArray(format.sets)) return [];
  return format.sets.flatMap((value) => {
    const set = value as { a?: unknown; b?: unknown } | null;
    return set &&
      Number.isSafeInteger(set.a) &&
      Number.isSafeInteger(set.b) &&
      Number(set.a) >= 0 &&
      Number(set.b) >= 0
      ? [[Number(set.a), Number(set.b)] as [number, number]]
      : [];
  });
}

async function deriveMatches(input: {
  readonly owner: PersonRow;
  readonly teamIds: readonly string[];
  readonly now: Date;
  readonly since: Date;
  readonly onlyMatchId?: string;
}): Promise<MomentsDerived[]> {
  if (input.teamIds.length === 0) return [];
  const database = getDatabase();
  const teamIds = [...input.teamIds];
  const mine = or(
    inArray(matches.teamAId, teamIds),
    inArray(matches.teamBId, teamIds),
  );
  const confirmed = and(
    mine,
    inArray(matches.status, [...CONFIRMED_MATCH]),
    isNotNull(matches.winnerTeamId),
    isNotNull(matches.completedAt),
  );
  const [matchRows, [earliest]] = await Promise.all([
    database
      .select()
      .from(matches)
      .where(
        and(
          confirmed,
          input.onlyMatchId
            ? eq(matches.id, input.onlyMatchId)
            : gte(matches.completedAt, input.since),
        ),
      )
      .orderBy(desc(matches.completedAt))
      .limit(MATCH_LIMIT),
    database
      .select({ id: matches.id })
      .from(matches)
      .where(confirmed)
      .orderBy(asc(matches.completedAt), asc(matches.createdAt))
      .limit(1),
  ]);
  if (matchRows.length === 0) return [];
  const matchIds = matchRows.map((match) => match.id);
  const allTeamIds = [
    ...new Set(
      matchRows.flatMap((match) =>
        [match.teamAId, match.teamBId].filter(
          (id): id is string => id !== null,
        ),
      ),
    ),
  ];
  const divisionIds = [
    ...new Set(matchRows.flatMap((m) => (m.divisionId ? [m.divisionId] : []))),
  ];
  const [memberRows, teamRows, ratingRows, resultRows, rallyRows, contextRows] =
    await Promise.all([
      database
        .select()
        .from(teamMembers)
        .where(inArray(teamMembers.teamId, allTeamIds)),
      database.select().from(teams).where(inArray(teams.id, allTeamIds)),
      database
        .select()
        .from(ratingEvents)
        .where(inArray(ratingEvents.matchId, matchIds)),
      database
        .select()
        .from(liveMatchResults)
        .where(inArray(liveMatchResults.matchId, matchIds))
        .orderBy(desc(liveMatchResults.revision)),
      database
        .select()
        .from(rallyEvents)
        .where(inArray(rallyEvents.matchId, matchIds))
        .orderBy(asc(rallyEvents.sequence)),
      divisionIds.length
        ? database
            .select({
              divisionId: divisions.id,
              division: divisions.name,
              divisionTeamSize: divisions.teamSize,
              event: sessions.title,
              slug: sessions.slug,
              sessionStatus: sessions.status,
              organizationId: organizationOfSession,
            })
            .from(divisions)
            .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
            .leftJoin(programs, eq(sessions.programId, programs.id))
            .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
            .leftJoin(venues, eq(sessions.venueId, venues.id))
            .where(inArray(divisions.id, divisionIds))
        : Promise.resolve([]),
    ]);
  const personIds = [...new Set(memberRows.map((row) => row.personId))];
  const [peopleRows, hidden, organizationById] = await Promise.all([
    loadPeopleRows(personIds),
    hiddenPeople(personIds),
    loadOrganizations(
      contextRows.flatMap((row) =>
        row.organizationId ? [row.organizationId] : [],
      ),
    ),
  ]);
  const personById = new Map(peopleRows.map((row) => [row.id, row]));
  const teamById = new Map(teamRows.map((row) => [row.id, row]));
  const contextByDivision = new Map(
    contextRows.map((row) => [row.divisionId, row]),
  );
  const latestResult = new Map<string, (typeof resultRows)[number]>();
  for (const row of resultRows) {
    if (!latestResult.has(row.matchId)) latestResult.set(row.matchId, row);
  }
  const ownTeams = new Set(teamIds);
  const ownerPerson = (publiclyNamed: boolean) =>
    cardPerson(input.owner, input.now, publiclyNamed);

  return matchRows.flatMap((match): MomentsDerived[] => {
    if (!match.teamAId || !match.teamBId || !match.completedAt) return [];
    const official = latestResult.get(match.id);
    // A voided result is not a result.
    if (official?.kind === "void") return [];
    const winnerTeamId = official?.winnerTeamId ?? match.winnerTeamId;
    if (!winnerTeamId) return [];
    const ownIsA = ownTeams.has(match.teamAId);
    const ownTeamId = ownIsA ? match.teamAId : match.teamBId;
    const otherTeamId = ownIsA ? match.teamBId : match.teamAId;
    if (!ownTeams.has(ownTeamId) || ownTeams.has(otherTeamId)) return [];
    const format = match.format ?? {};
    let sets: [number, number][] = official
      ? official.sets.map(([a, b]) => [a, b] as [number, number])
      : storedSets(format);
    if (sets.length === 0) {
      const events = rallyRows
        .filter((row) => row.matchId === match.id)
        .map((row) => row.payload as unknown as ScoreEvent);
      if (events.length > 0) {
        try {
          sets = foldScore(events, storedFormat(format))
            .sets.filter((set) => set.winner)
            .map((set) => [set.a, set.b] as [number, number]);
        } catch {
          sets = [];
        }
      }
    }
    const oriented = sets.map(
      ([a, b]) => (ownIsA ? [a, b] : [b, a]) as [number, number],
    );
    const context = match.divisionId
      ? contextByDivision.get(match.divisionId)
      : undefined;
    const publicEvent = Boolean(
      context && PUBLIC_SESSION.has(context.sessionStatus),
    );
    const membersOf = (teamId: string) =>
      memberRows
        .filter((row) => row.teamId === teamId)
        .flatMap((row) => {
          const person = personById.get(row.personId);
          return person ? [person] : [];
        });
    const ownPeople = membersOf(ownTeamId);
    const otherPeople = membersOf(otherTeamId);
    const teamSize =
      numberOf(format.teamSize) ??
      context?.divisionTeamSize ??
      Math.max(ownPeople.length, 1);
    const named = (person: PersonRow) =>
      publiclyNamed(person, input.now, { hidden, publicEvent });
    const ratingBefore = (person: PersonRow) =>
      numberOf(
        ratingRows.find(
          (row) => row.matchId === match.id && row.personId === person.id,
        )?.before.display,
      );
    const average = (side: readonly PersonRow[]) => {
      const values = side.map(ratingBefore);
      return side.length > 0 && values.every((value) => value !== undefined)
        ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) /
            side.length
        : undefined;
    };
    const ownEvent = ratingRows.find(
      (row) => row.matchId === match.id && row.personId === input.owner.id,
    );
    const teamFormat = teamSize > 2;
    const ownTeam = teamById.get(ownTeamId);
    const otherTeam = teamById.get(otherTeamId);
    const won = winnerTeamId === ownTeamId;
    const organization = context?.organizationId
      ? organizationById.get(context.organizationId)
      : undefined;
    const occurredAt = iso(match.completedAt);
    const shared = {
      matchId: match.id,
      confirmed: true,
      won,
      occurredAt,
      organization,
    };
    const made = momentsForMatch({
      ...shared,
      teamSize,
      own: {
        ...(teamFormat && ownTeam ? { teamName: ownTeam.name } : {}),
        names: ownPeople.map((person) => person.displayName),
        rating: average(ownPeople),
      },
      opponents: {
        ...(teamFormat && otherTeam ? { teamName: otherTeam.name } : {}),
        names: otherPeople.map((person) => person.displayName),
        rating: average(otherPeople),
      },
      sets: oriented,
      expectedWinProbability: numberOf(
        ownEvent?.explanation.expectedWinProbability,
      ),
      event: context?.event,
      division: context?.division,
      ...(!won && publicEvent && context
        ? { next: { label: "See the draw", href: `/events/${context.slug}` } }
        : {}),
    });
    if (earliest?.id === match.id) made.push(...momentsForFirstMatch(shared));
    const owner = ownerPerson(named(input.owner));
    const after = numberOf(ownEvent?.after.display);
    const before = numberOf(ownEvent?.before.display);
    const facts: MomentsCardFacts = {
      owner,
      confirmed: true,
      teamSize,
      ...(context ? { event: context.event, division: context.division } : {}),
      ...(ownTeam ? { team: ownTeam.name } : {}),
      sides: [
        {
          ...(teamFormat && ownTeam ? { teamName: ownTeam.name } : {}),
          won,
          people: ownPeople.map((person) =>
            person.id === input.owner.id
              ? owner
              : cardPerson(person, input.now, named(person)),
          ),
          sets: oriented.map(([a]) => a),
        },
        {
          ...(teamFormat && otherTeam ? { teamName: otherTeam.name } : {}),
          won: !won,
          people: otherPeople.map((person) =>
            cardPerson(person, input.now, named(person)),
          ),
          sets: oriented.map(([, b]) => b),
        },
      ],
      ...(after !== undefined
        ? {
            rating: {
              value: after,
              ...(before !== undefined ? { delta: after - before } : {}),
            },
          }
        : {}),
      seePath: publicEvent && context ? `/events/${context.slug}` : "/",
    };
    return made.map((moment) => ({ moment, facts }));
  });
}

async function deriveStreak(input: {
  readonly owner: PersonRow;
  readonly teamIds: readonly string[];
  readonly now: Date;
}): Promise<MomentsDerived[]> {
  if (input.teamIds.length === 0) return [];
  const teamIds = [...input.teamIds];
  const rows = await getDatabase()
    .select({ completedAt: matches.completedAt })
    .from(matches)
    .where(
      and(
        or(
          inArray(matches.teamAId, teamIds),
          inArray(matches.teamBId, teamIds),
        ),
        inArray(matches.status, [...CONFIRMED_MATCH]),
        gte(matches.completedAt, new Date(input.now.getTime() - 14 * 7 * DAY)),
      ),
    );
  const dates = rows.flatMap((row) =>
    row.completedAt && row.completedAt <= input.now ? [row.completedAt] : [],
  );
  if (dates.length === 0) return [];
  const latest = new Date(Math.max(...dates.map((date) => date.getTime())));
  return momentsForStreak({
    personId: input.owner.id,
    weeks: momentsActiveWeeks(dates, input.now),
    occurredAt: iso(latest),
  }).map((moment) => ({
    moment,
    facts: {
      owner: cardPerson(input.owner, input.now, false),
      confirmed: true,
      seePath: "/",
    },
  }));
}

// --- Final placings ------------------------------------------------------------------

interface PlacingRow {
  readonly divisionId: string;
  readonly teamId: string;
  readonly place: number;
  readonly tied: boolean;
  readonly version: number;
  readonly confirmedAt: Date;
  readonly division: string;
  readonly teamSize: number;
  readonly team: string;
  readonly event: string;
  readonly slug: string;
  readonly sessionId: string;
  readonly sessionStatus: string;
  readonly organizationId: string | null;
}

/** Every final place a person holds: confirmed results only, the version that stands. */
async function loadPlacings(teamIds: readonly string[]): Promise<PlacingRow[]> {
  if (teamIds.length === 0) return [];
  const rows = await getDatabase()
    .select({
      divisionId: liveFinalResults.divisionId,
      teamId: liveFinalResults.teamId,
      place: liveFinalResults.place,
      tied: liveFinalResults.tied,
      version: liveFinalResults.version,
      confirmedAt: liveEventState.resultsConfirmedAt,
      division: divisions.name,
      teamSize: divisions.teamSize,
      team: teams.name,
      event: sessions.title,
      slug: sessions.slug,
      sessionId: sessions.id,
      sessionStatus: sessions.status,
      organizationId: organizationOfSession,
    })
    .from(liveFinalResults)
    .innerJoin(
      liveEventState,
      and(
        eq(liveEventState.sessionId, liveFinalResults.sessionId),
        eq(liveEventState.resultsVersion, liveFinalResults.version),
        isNotNull(liveEventState.resultsConfirmedAt),
      ),
    )
    .innerJoin(divisions, eq(divisions.id, liveFinalResults.divisionId))
    .innerJoin(sessions, eq(sessions.id, liveFinalResults.sessionId))
    .innerJoin(teams, eq(teams.id, liveFinalResults.teamId))
    .leftJoin(programs, eq(programs.id, sessions.programId))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(inArray(liveFinalResults.teamId, [...teamIds]))
    .orderBy(desc(liveEventState.resultsConfirmedAt));
  return rows.flatMap((row) =>
    row.confirmedAt ? [{ ...row, confirmedAt: row.confirmedAt }] : [],
  );
}

function prizeLabel(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
  }).format(amountMinor / 100);
}

function reachedRound(
  format: string | undefined,
  place: number,
): "final" | "semi-final" | "quarter-final" | undefined {
  // Only a straight knockout says which round a place means.
  if (format !== "single-elimination") return undefined;
  if (place <= 2) return "final";
  if (place <= 4) return "semi-final";
  if (place <= 8) return "quarter-final";
  return undefined;
}

async function derivePlacings(input: {
  readonly owner: PersonRow;
  readonly teamIds: readonly string[];
  readonly now: Date;
  readonly since: Date;
  readonly onlyDivisionId?: string;
}): Promise<MomentsDerived[]> {
  const all = await loadPlacings(input.teamIds);
  const wanted = all.filter((row) =>
    input.onlyDivisionId
      ? row.divisionId === input.onlyDivisionId
      : row.confirmedAt >= input.since,
  );
  if (wanted.length === 0) return [];
  const database = getDatabase();
  const divisionIds = [...new Set(wanted.map((row) => row.divisionId))];
  const [fieldRows, bracketRows, awardRows, organizationById, events, mates] =
    await Promise.all([
      database
        .select({
          divisionId: liveFinalResults.divisionId,
          version: liveFinalResults.version,
          teams: sql<number>`count(*)::int`,
        })
        .from(liveFinalResults)
        .where(inArray(liveFinalResults.divisionId, divisionIds))
        .groupBy(liveFinalResults.divisionId, liveFinalResults.version),
      database
        .select({
          divisionId: brackets.divisionId,
          format: brackets.format,
          version: brackets.version,
        })
        .from(brackets)
        .where(inArray(brackets.divisionId, divisionIds))
        .orderBy(desc(brackets.version)),
      // The prize a club published for the division and recorded against
      // this place. The public results page shows the same figure.
      database
        .select({
          divisionId: livePrizeAwards.divisionId,
          teamId: livePrizeAwards.teamId,
          resultsVersion: livePrizeAwards.resultsVersion,
          amountMinor: livePrizeAwards.amountMinor,
          currency: livePrizeAwards.currency,
        })
        .from(livePrizeAwards)
        .innerJoin(
          livePrizeConfigs,
          eq(livePrizeConfigs.divisionId, livePrizeAwards.divisionId),
        )
        .where(
          and(
            inArray(livePrizeAwards.divisionId, divisionIds),
            inArray(livePrizeAwards.teamId, [...input.teamIds]),
            sql`${livePrizeConfigs.mode} <> 'none'`,
          ),
        ),
      loadOrganizations(
        wanted.flatMap((row) =>
          row.organizationId ? [row.organizationId] : [],
        ),
      ),
      loadLiveEvents(wanted.map((row) => row.sessionId)),
      partnersOf({
        ownerId: input.owner.id,
        teamIds: wanted.map((row) => row.teamId),
      }),
    ]);
  const formatOf = new Map<string, string>();
  for (const row of bracketRows) {
    if (!formatOf.has(row.divisionId)) formatOf.set(row.divisionId, row.format);
  }
  return wanted.flatMap((row): MomentsDerived[] => {
    const earlier = all.filter((other) => other.confirmedAt < row.confirmedAt);
    const award = awardRows.find(
      (candidate) =>
        candidate.divisionId === row.divisionId &&
        candidate.teamId === row.teamId &&
        candidate.resultsVersion === row.version,
    );
    const publicEvent = PUBLIC_SESSION.has(row.sessionStatus);
    const organization = row.organizationId
      ? organizationById.get(row.organizationId)
      : undefined;
    const fieldSize = fieldRows.find(
      (field) =>
        field.divisionId === row.divisionId && field.version === row.version,
    )?.teams;
    const moments = momentsForPlacing({
      divisionId: row.divisionId,
      place: row.place,
      shared: row.tied,
      final: true,
      occurredAt: iso(row.confirmedAt),
      event: row.event,
      division: row.division,
      team: row.team,
      ...(fieldSize ? { fieldSize } : {}),
      reached: reachedRound(formatOf.get(row.divisionId), row.place),
      poolWinner: wonPool(
        events.get(row.sessionId),
        row.divisionId,
        row.teamId,
      ),
      personalBest:
        earlier.length > 0 && earlier.every((other) => other.place > row.place),
      ...(award && award.amountMinor > 0
        ? { prizeLabel: prizeLabel(award.amountMinor, award.currency) }
        : {}),
      organization,
      ...(publicEvent
        ? {
            next: {
              label: "See final results",
              href: `/events/${row.slug}/results`,
            },
          }
        : {}),
    });
    const facts: MomentsCardFacts = {
      owner: cardPerson(input.owner, input.now, publicEvent),
      confirmed: true,
      teamSize: row.teamSize,
      event: row.event,
      division: row.division,
      team: row.team,
      partners: (mates.byTeam.get(row.teamId) ?? []).map((person) =>
        cardPerson(
          person,
          input.now,
          publiclyNamed(person, input.now, {
            hidden: mates.hidden,
            publicEvent,
          }),
        ),
      ),
      seePath: publicEvent ? `/events/${row.slug}/results` : "/",
    };
    return moments.map((moment) => ({ moment, facts }));
  });
}

// --- Duna Live: pools and rounds ------------------------------------------------------

/** At most this many events are resolved for one person at a time. */
const LIVE_EVENT_LIMIT = 3;

/** The published draw of each event, as Duna Live itself resolves it. */
async function loadLiveEvents(
  sessionIds: readonly string[],
): Promise<Map<string, LiveEvent>> {
  const unique = [...new Set(sessionIds)].slice(0, LIVE_EVENT_LIMIT);
  const events = await Promise.all(
    unique.map((sessionId) => loadLiveEvent({ sessionId }, "published")),
  );
  return new Map(
    events.flatMap((event) => (event ? [[event.session.id, event]] : [])),
  );
}

/**
 * First in a finished pool, by the same standings and tie-breaks the event
 * shows. A single round-robin table is not a pool: its winner won the
 * division.
 */
function wonPool(
  event: LiveEvent | undefined,
  divisionId: string,
  teamId: string,
): boolean {
  const division = event?.divisions.find((item) => item.id === divisionId);
  if (!division || Object.keys(division.pools).length === 0) return false;
  const pool = resolveDivision(division).resolved.pools.find((item) =>
    item.teamIds.includes(teamId),
  );
  return Boolean(
    pool &&
    pool.key !== "all" &&
    pool.complete &&
    pool.standings.find((row) => row.rank === 1)?.teamId === teamId,
  );
}

const NAMED_ROUNDS = [
  { label: /^Final\b/, stage: "final", to: "the final" },
  { label: /^Semi-final\b/, stage: "semi-final", to: "the semi-finals" },
  {
    label: /^Quarter-final\b/,
    stage: "quarter-final",
    to: "the quarter-finals",
  },
] as const;

/**
 * Out of pool play, or into a named round, while the team is still in the
 * event: the furthest step only. Read from Duna Live's own resolution of the
 * published draw, so a corrected result corrects it. Once results are
 * confirmed the place speaks instead.
 */
async function deriveAdvances(input: {
  readonly owner: PersonRow;
  readonly teamIds: readonly string[];
  readonly now: Date;
  readonly since: Date;
  readonly onlyDivisionId?: string;
}): Promise<MomentsDerived[]> {
  if (input.teamIds.length === 0) return [];
  const database = getDatabase();
  const teamIds = [...input.teamIds];
  const rows = await database
    .selectDistinct({
      sessionId: divisions.sessionId,
      startsAt: sessions.startsAt,
    })
    .from(matches)
    .innerJoin(divisions, eq(divisions.id, matches.divisionId))
    .innerJoin(sessions, eq(sessions.id, divisions.sessionId))
    .innerJoin(liveEventState, eq(liveEventState.sessionId, sessions.id))
    .where(
      and(
        or(
          inArray(matches.teamAId, teamIds),
          inArray(matches.teamBId, teamIds),
        ),
        isNotNull(matches.bracketId),
        isNull(liveEventState.resultsConfirmedAt),
        input.onlyDivisionId
          ? eq(divisions.id, input.onlyDivisionId)
          : gte(matches.completedAt, input.since),
      ),
    )
    .orderBy(desc(sessions.startsAt))
    .limit(LIVE_EVENT_LIMIT);
  if (rows.length === 0) return [];
  const events = await loadLiveEvents(rows.map((row) => row.sessionId));
  const own = new Set(teamIds);
  const found: {
    event: LiveEvent;
    divisionId: string;
    division: string;
    teamId: string;
    team: string;
    teamSize: number;
    stage: string;
    to: string;
    at: string;
  }[] = [];
  for (const event of events.values()) {
    if (event.resultsConfirmedAt) continue;
    for (const division of event.divisions) {
      if (input.onlyDivisionId && division.id !== input.onlyDivisionId)
        continue;
      const team = division.teams.find((item) => own.has(item.id));
      if (!team) continue;
      const rd = resolveDivision(division);
      const path = rd.resolved.paths[team.id];
      // Still in it: a team that is out, or has finished, has its place.
      if (!path || (path.status !== "playing" && path.status !== "waiting")) {
        continue;
      }
      const knockout = division.matches.filter(
        (match) => match.bracket === "winners" || match.bracket === "final",
      );
      const next = path.upcomingMatchIds
        .map((logicalId) => rd.byLogical.get(logicalId))
        .find((match) => match && match.bracket !== "pool");
      const lastWin = knockout
        .filter(
          (match) =>
            match.completedAt &&
            standingResult(match)?.winnerTeamId === team.id,
        )
        .sort(
          (a, b) => Date.parse(b.completedAt!) - Date.parse(a.completedAt!),
        )[0];
      const round =
        next && lastWin
          ? NAMED_ROUNDS.find((item) => item.label.test(matchLabel(rd, next)))
          : undefined;
      const common = {
        event,
        divisionId: division.id,
        division: division.name,
        teamId: team.id,
        team: team.name,
        teamSize: team.memberIds.length,
      };
      if (round && lastWin?.completedAt) {
        found.push({ ...common, ...round, at: lastWin.completedAt });
        continue;
      }
      const pool = rd.resolved.pools.find((item) =>
        item.teamIds.includes(team.id),
      );
      if (
        !pool ||
        !pool.complete ||
        pool.outlook[team.id]?.standing !== "advances" ||
        knockout.length === 0 ||
        lastWin
      ) {
        continue;
      }
      const poolTeams = new Set(pool.teamIds);
      const finished = division.matches
        .flatMap((match) =>
          match.bracket === "pool" &&
          match.completedAt &&
          match.teamAId &&
          poolTeams.has(match.teamAId)
            ? [Date.parse(match.completedAt)]
            : [],
        )
        .sort((a, b) => b - a)[0];
      if (finished === undefined) continue;
      found.push({
        ...common,
        stage: "bracket",
        to: "the bracket",
        at: new Date(finished).toISOString(),
      });
    }
  }
  if (found.length === 0) return [];
  const [organizationById, mates] = await Promise.all([
    loadOrganizations(
      found.flatMap((item) =>
        item.event.session.organizationId
          ? [item.event.session.organizationId]
          : [],
      ),
    ),
    partnersOf({
      ownerId: input.owner.id,
      teamIds: found.map((item) => item.teamId),
    }),
  ]);
  return found.flatMap((item): MomentsDerived[] => {
    const { session } = item.event;
    const publicEvent = PUBLIC_SESSION.has(session.status);
    const moments = momentsForAdvance({
      divisionId: item.divisionId,
      to: item.to,
      stage: item.stage,
      occurredAt: item.at,
      event: session.title,
      division: item.division,
      organization: session.organizationId
        ? organizationById.get(session.organizationId)
        : undefined,
      ...(publicEvent
        ? { next: { label: "See the draw", href: `/events/${session.slug}` } }
        : {}),
    });
    const facts: MomentsCardFacts = {
      owner: cardPerson(input.owner, input.now, publicEvent),
      confirmed: true,
      teamSize: item.teamSize,
      event: session.title,
      division: item.division,
      team: item.team,
      partners: (mates.byTeam.get(item.teamId) ?? []).map((person) =>
        cardPerson(
          person,
          input.now,
          publiclyNamed(person, input.now, {
            hidden: mates.hidden,
            publicEvent,
          }),
        ),
      ),
      seePath: publicEvent ? `/events/${session.slug}` : "/",
    };
    return moments.map((moment) => ({ moment, facts }));
  });
}

// --- Rating, membership, programs -------------------------------------------------------

async function deriveRatings(input: {
  readonly owner: PersonRow;
  readonly now: Date;
}): Promise<MomentsDerived[]> {
  const rows = await getDatabase()
    .select({
      createdAt: ratingEvents.createdAt,
      before: ratingEvents.before,
      after: ratingEvents.after,
    })
    .from(ratingEvents)
    .where(
      and(
        eq(ratingEvents.personId, input.owner.id),
        eq(ratingEvents.discipline, "beach-2s"),
      ),
    )
    .orderBy(asc(ratingEvents.sequence));
  const events = rows.flatMap((row) => {
    const before = numberOf(row.before.display);
    const after = numberOf(row.after.display);
    return before === undefined || after === undefined
      ? []
      : [{ at: iso(row.createdAt), before, after }];
  });
  const owner = cardPerson(input.owner, input.now, false);
  return momentsForRatingHistory(events, {
    personId: input.owner.id,
    isJunior: owner.isMinor,
  }).map((moment) => {
    const event = events.find(
      (candidate) => candidate.at === moment.occurredAt,
    );
    return {
      moment,
      facts: {
        owner,
        confirmed: true,
        ...(event
          ? {
              rating: {
                value: event.after,
                delta: event.after - event.before,
              },
            }
          : {}),
        seePath: "/",
      },
    };
  });
}

async function deriveMemberships(input: {
  readonly owner: PersonRow;
  readonly now: Date;
  readonly since: Date;
  readonly onlyMembershipId?: string;
}): Promise<MomentsDerived[]> {
  const rows = await getDatabase()
    .select({
      id: memberships.id,
      createdAt: memberships.createdAt,
      plan: membershipTiers.name,
      organizationId: membershipTiers.organizationId,
    })
    .from(memberships)
    .innerJoin(membershipTiers, eq(membershipTiers.id, memberships.tierId))
    .where(
      and(
        eq(memberships.personId, input.owner.id),
        inArray(memberships.status, ["active", "trialing"]),
        isNotNull(membershipTiers.organizationId),
        input.onlyMembershipId
          ? eq(memberships.id, input.onlyMembershipId)
          : gte(memberships.createdAt, input.since),
      ),
    );
  const organizationById = await loadOrganizations(
    rows.flatMap((row) => (row.organizationId ? [row.organizationId] : [])),
  );
  return rows.flatMap((row) => {
    const organization = row.organizationId
      ? organizationById.get(row.organizationId)
      : undefined;
    if (!organization) return [];
    return momentsForMembershipJoined({
      membershipId: row.id,
      plan: row.plan,
      occurredAt: iso(row.createdAt),
      organization,
    }).map((moment) => ({
      moment,
      facts: {
        owner: cardPerson(input.owner, input.now, false),
        confirmed: true,
        seePath: "/",
      },
    }));
  });
}

async function derivePrograms(input: {
  readonly owner: PersonRow;
  readonly now: Date;
  readonly since: Date;
  readonly onlyProgramId?: string;
}): Promise<MomentsDerived[]> {
  const rows = await getDatabase()
    .select({
      programId: trainingPrograms.id,
      title: trainingPrograms.title,
      organizationId: trainingPrograms.organizationId,
      // The row was last written when it was marked completed.
      completedAt: trainingProgramParticipants.updatedAt,
    })
    .from(trainingProgramParticipants)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingProgramParticipants.programId),
    )
    .where(
      and(
        eq(trainingProgramParticipants.personId, input.owner.id),
        eq(trainingProgramParticipants.role, "athlete"),
        eq(trainingProgramParticipants.status, "completed"),
        input.onlyProgramId
          ? eq(trainingPrograms.id, input.onlyProgramId)
          : gte(trainingProgramParticipants.updatedAt, input.since),
      ),
    );
  const organizationById = await loadOrganizations(
    rows.flatMap((row) => (row.organizationId ? [row.organizationId] : [])),
  );
  return rows.flatMap((row) =>
    momentsForProgramFinished({
      programId: row.programId,
      program: row.title,
      occurredAt: iso(row.completedAt),
      organization: row.organizationId
        ? organizationById.get(row.organizationId)
        : undefined,
    }).map((moment) => ({
      moment,
      facts: {
        owner: cardPerson(input.owner, input.now, false),
        confirmed: true,
        seePath: "/",
      },
    })),
  );
}

// --- Teams and picks ----------------------------------------------------------------------

/**
 * A training team made: told once the person has opened their reveal, so the
 * moment never gives the result away before it. A withdrawn place is not one.
 */
async function deriveTeamsMade(input: {
  readonly owner: PersonRow;
  readonly now: Date;
  readonly since: Date;
  readonly onlyTeamId?: string;
}): Promise<MomentsDerived[]> {
  const database = getDatabase();
  const rows = await database
    .select({
      teamId: trainingTeams.id,
      team: trainingTeams.name,
      program: trainingPrograms.title,
      organizationId: trainingTeamResults.organizationId,
      openedAt: trainingTeamResults.openedAt,
    })
    .from(trainingTeamResults)
    .innerJoin(trainingTeams, eq(trainingTeams.id, trainingTeamResults.teamId))
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamResults.setId),
    )
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .where(
      and(
        eq(trainingTeamResults.personId, input.owner.id),
        eq(trainingTeamResults.outcome, "made"),
        eq(trainingTeamResults.visible, true),
        isNull(trainingTeamResults.withdrawnAt),
        isNotNull(trainingTeamResults.openedAt),
        eq(trainingTeamSets.status, "published"),
        input.onlyTeamId
          ? eq(trainingTeams.id, input.onlyTeamId)
          : gte(trainingTeamResults.openedAt, input.since),
      ),
    );
  if (rows.length === 0) return [];
  const [organizationById, sizeRows] = await Promise.all([
    loadOrganizations(rows.map((row) => row.organizationId)),
    database
      .select({
        teamId: trainingTeamPlayers.teamId,
        players: sql<number>`count(*)::int`,
      })
      .from(trainingTeamPlayers)
      .where(
        inArray(
          trainingTeamPlayers.teamId,
          rows.map((row) => row.teamId),
        ),
      )
      .groupBy(trainingTeamPlayers.teamId),
  ]);
  return rows.flatMap((row) =>
    !row.openedAt
      ? []
      : momentsForTeamMade({
          teamId: row.teamId,
          team: row.team,
          program: row.program,
          occurredAt: iso(row.openedAt),
          organization: organizationById.get(row.organizationId),
        }).map((moment) => ({
          moment,
          facts: {
            owner: cardPerson(input.owner, input.now, false),
            confirmed: true,
            teamSize:
              sizeRows.find((size) => size.teamId === row.teamId)?.players ?? 1,
            team: row.team,
            seePath: "/",
          },
        })),
  );
}

/**
 * A team entry that became complete: every place claimed and settled, at the
 * time the entry itself recorded. Never for a solo entry. Nothing about what
 * anyone paid is read or said.
 */
async function deriveTeamsComplete(input: {
  readonly owner: PersonRow;
  readonly now: Date;
  readonly since: Date;
}): Promise<MomentsDerived[]> {
  const rows = await getDatabase()
    .select({
      id: teamEntries.id,
      size: teamEntries.expectedTeamSize,
      completedAt: teamEntries.claimedAt,
      team: teams.name,
      event: sessions.title,
      slug: sessions.slug,
      sessionStatus: sessions.status,
      organizationId: organizationOfSession,
    })
    .from(teamEntries)
    .innerJoin(registrations, eq(registrations.id, teamEntries.registrationId))
    .innerJoin(sessions, eq(sessions.id, registrations.sessionId))
    .leftJoin(teams, eq(teams.id, teamEntries.teamId))
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(
      and(
        ownRegistration(),
        inArray(teamEntries.status, ["ready", "confirmed"]),
        sql`${teamEntries.expectedTeamSize} >= 2`,
        gte(teamEntries.claimedAt, input.since),
        or(
          eq(teamEntries.payingPersonId, input.owner.id),
          eq(teamEntries.partnerPersonId, input.owner.id),
          sql`${teamEntries.roster} @> ${JSON.stringify([{ personId: input.owner.id, status: "claimed" }])}::jsonb`,
        ),
      ),
    );
  if (rows.length === 0) return [];
  const organizationById = await loadOrganizations(
    rows.flatMap((row) => (row.organizationId ? [row.organizationId] : [])),
  );
  return rows.flatMap((row) =>
    !row.completedAt
      ? []
      : momentsForEveryday({
          kind: "team-complete",
          id: row.id,
          title: "Your team is complete",
          detail:
            row.size === 2
              ? `You and your partner are in for ${row.event}.`
              : `${row.team ?? "Your team"} has all ${row.size} players for ${row.event}.`,
          occurredAt: iso(row.completedAt),
          organization: row.organizationId
            ? organizationById.get(row.organizationId)
            : undefined,
          ...(PUBLIC_SESSION.has(row.sessionStatus)
            ? { next: { label: "See the event", href: `/events/${row.slug}` } }
            : {}),
        }).map((moment) => ({
          moment,
          facts: {
            owner: cardPerson(input.owner, input.now, false),
            confirmed: true,
            seePath: "/",
          },
        })),
  );
}

/**
 * A pick that came in: a settled market the person held the winning side
 * of. The market's own title is the only thing said; never credits won.
 */
async function derivePicksWon(input: {
  readonly owner: PersonRow;
  readonly now: Date;
  readonly since: Date;
}): Promise<MomentsDerived[]> {
  if (isJunior(input.owner, input.now)) return [];
  const rows = await getDatabase()
    .selectDistinct({
      marketId: predictionMarkets.id,
      title: predictionMarkets.title,
      settledAt: predictionMarkets.settledAt,
    })
    .from(predictionPositions)
    .innerJoin(
      predictionMarkets,
      eq(predictionMarkets.id, predictionPositions.marketId),
    )
    .where(
      and(
        eq(predictionPositions.personId, input.owner.id),
        eq(predictionPositions.status, "won"),
        eq(predictionMarkets.status, "settled"),
        sql`${predictionPositions.side} = ${predictionMarkets.resolvedSide}`,
        gte(predictionMarkets.settledAt, input.since),
      ),
    );
  return rows.flatMap((row) =>
    !row.settledAt
      ? []
      : momentsForEveryday({
          kind: "pick-won",
          id: row.marketId,
          title: "Your pick won",
          detail: row.title,
          occurredAt: iso(row.settledAt),
        }).map((moment) => ({
          moment,
          facts: {
            owner: cardPerson(input.owner, input.now, false),
            confirmed: true,
            seePath: "/",
          },
        })),
  );
}

// --- A person's moments -------------------------------------------------------------------

async function requirePerson(personId: string): Promise<PersonRow> {
  const [person] = await loadPeopleRows([personId]);
  if (!person)
    throw new MomentsError("NOT_FOUND", "This person was not found.");
  return person;
}

/** Every moment the data supports for a person since `since`, newest first. */
export async function derivePlayerMoments(input: {
  readonly personId: string;
  readonly now: Date;
  readonly since?: Date;
}): Promise<MomentsDerived[]> {
  const since =
    input.since ?? new Date(input.now.getTime() - MOMENTS_WINDOW_DAYS * DAY);
  const [owner, teamIds] = await Promise.all([
    requirePerson(input.personId),
    teamIdsOf(input.personId),
  ]);
  const base = { owner, now: input.now, since };
  const groups = await Promise.all([
    deriveMatches({ ...base, teamIds }),
    derivePlacings({ ...base, teamIds }),
    deriveRatings(base),
    deriveMemberships(base),
    derivePrograms(base),
    deriveStreak({ owner, teamIds, now: input.now }),
    deriveAdvances({ ...base, teamIds }),
    deriveTeamsMade(base),
    deriveTeamsComplete(base),
    derivePicksWon(base),
  ]);
  const derived = groups.flat();
  const kept = new Set(
    momentsDedupe(derived.map((item) => item.moment)).map((item) => item.key),
  );
  return derived
    .filter((item) => kept.has(item.moment.key))
    .sort(
      (left, right) =>
        Date.parse(right.moment.occurredAt) -
        Date.parse(left.moment.occurredAt),
    );
}

/** One moment by its key, whenever it happened: what a share link is made from. */
export async function derivePlayerMoment(input: {
  readonly personId: string;
  readonly key: string;
  readonly now: Date;
}): Promise<MomentsDerived | undefined> {
  const [kind, id] = input.key.split(":");
  const owner = await requirePerson(input.personId);
  const base = { owner, now: input.now, since: new Date(0) };
  const uuid = id && /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
  let derived: MomentsDerived[] = [];
  if (kind === "match-won" || kind === "match-lost" || kind === "first-match") {
    if (!uuid) return undefined;
    derived = await deriveMatches({
      ...base,
      teamIds: await teamIdsOf(owner.id),
      onlyMatchId: uuid,
    });
  } else if (kind === "placed" || kind === "division-won") {
    if (!uuid) return undefined;
    derived = await derivePlacings({
      ...base,
      teamIds: await teamIdsOf(owner.id),
      onlyDivisionId: uuid,
    });
  } else if (kind === "rating-milestone") {
    derived = await deriveRatings(base);
  } else if (kind === "membership-joined") {
    if (!uuid) return undefined;
    derived = await deriveMemberships({ ...base, onlyMembershipId: uuid });
  } else if (kind === "program-finished") {
    if (!uuid) return undefined;
    derived = await derivePrograms({ ...base, onlyProgramId: uuid });
  } else if (kind === "advanced") {
    if (!uuid) return undefined;
    derived = await deriveAdvances({
      ...base,
      teamIds: await teamIdsOf(owner.id),
      onlyDivisionId: uuid,
    });
  } else if (kind === "team-made") {
    if (!uuid) return undefined;
    derived = await deriveTeamsMade({ ...base, onlyTeamId: uuid });
  } else if (kind === "streak") {
    derived = await deriveStreak({
      owner,
      teamIds: await teamIdsOf(owner.id),
      now: input.now,
    });
  }
  return derived.find((item) => item.moment.key === input.key);
}

// --- The once-only ledger ---------------------------------------------------------------

async function seenKeys(
  personId: string,
  keys: readonly string[],
): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await getDatabase()
    .select({ key: momentViews.momentKey })
    .from(momentViews)
    .where(
      and(
        eq(momentViews.personId, personId),
        inArray(momentViews.momentKey, [...keys]),
      ),
    );
  return new Set(rows.map((row) => row.key));
}

export async function loadPlayerPending(input: {
  readonly personId: string;
  readonly now: Date;
  readonly subject?: { readonly type: string; readonly id: string };
}): Promise<{ moments: MomentsMoment[] }> {
  const derived = await derivePlayerMoments(input);
  const moments = derived.map((item) => item.moment);
  const seen = await seenKeys(
    input.personId,
    moments.map((item) => item.key),
  );
  return {
    moments: momentsSelectPending(moments, {
      seen,
      now: input.now,
      subject: input.subject,
    }),
  };
}

/** Idempotent: a key already seen stays seen, with its first surface and time. */
export async function markMomentsSeen(input: {
  readonly personId: string;
  readonly keys: readonly string[];
  readonly surface: MomentsSurface;
  readonly now: Date;
}): Promise<{ seen: number }> {
  const keys = [...new Set(input.keys)];
  if (keys.length === 0) return { seen: 0 };
  await getDatabase()
    .insert(momentViews)
    .values(
      keys.map((momentKey) => ({
        personId: input.personId,
        momentKey,
        surface: input.surface,
        seenAt: input.now,
      })),
    )
    .onConflictDoNothing();
  return { seen: keys.length };
}

// --- Staff ---------------------------------------------------------------------------------

/**
 * What a staff member's role lets them be told. `ownOnly`: a coach, who
 * hears about the sessions and events they run or created. `paidState`: may
 * be told the club's first paid booking (never an amount): someone who sees
 * the whole club and may know who has paid.
 */
export function momentsStaffViewer(actor: Pick<ApiActor, "scopes">) {
  const holds = (scope: string) =>
    actor.scopes.includes("*") || actor.scopes.includes(scope);
  const money = moneyVisibilityFor(actor);
  const ownOnly = !holds("sessions:write");
  return { ownOnly, paidState: money.paidState && (!ownOnly || money.amounts) };
}

/**
 * A whole number crossed by an adult on a published training team this
 * person coaches: a note, by the same rule the player's own milestone uses
 * (once per number, ever). A junior's rating is never sent to anyone.
 */
async function coachedMilestones(input: {
  readonly coachId: string;
  readonly organizationId: string;
  readonly now: Date;
  readonly since: Date;
  readonly organization?: MomentsOrganization;
}): Promise<MomentsMoment[]> {
  const database = getDatabase();
  const display = (
    column: typeof ratingEvents.after | typeof ratingEvents.before,
  ) => sql`floor((${column}->>'display')::numeric)`;
  const crossed = await database
    .selectDistinct({ personId: ratingEvents.personId })
    .from(trainingTeamCoaches)
    .innerJoin(trainingTeams, eq(trainingTeams.id, trainingTeamCoaches.teamId))
    .innerJoin(trainingTeamSets, eq(trainingTeamSets.id, trainingTeams.setId))
    .innerJoin(
      trainingTeamPlayers,
      eq(trainingTeamPlayers.teamId, trainingTeams.id),
    )
    .innerJoin(
      ratingEvents,
      eq(ratingEvents.personId, trainingTeamPlayers.personId),
    )
    .where(
      and(
        eq(trainingTeamCoaches.personId, input.coachId),
        eq(trainingTeams.organizationId, input.organizationId),
        eq(trainingTeamSets.status, "published"),
        eq(ratingEvents.discipline, "beach-2s"),
        gte(ratingEvents.createdAt, input.since),
        sql`${display(ratingEvents.after)} > ${display(ratingEvents.before)}`,
      ),
    )
    .limit(20);
  if (crossed.length === 0) return [];
  const personIds = crossed.map((row) => row.personId);
  const [peopleRows, historyRows] = await Promise.all([
    loadPeopleRows(personIds),
    database
      .select({
        personId: ratingEvents.personId,
        createdAt: ratingEvents.createdAt,
        before: ratingEvents.before,
        after: ratingEvents.after,
      })
      .from(ratingEvents)
      .where(
        and(
          inArray(ratingEvents.personId, personIds),
          eq(ratingEvents.discipline, "beach-2s"),
        ),
      )
      .orderBy(asc(ratingEvents.sequence)),
  ]);
  return peopleRows.flatMap((person) => {
    if (person.status !== "active" || isJunior(person, input.now)) return [];
    const events = historyRows.flatMap((row) => {
      const before = numberOf(row.before.display);
      const after = numberOf(row.after.display);
      return row.personId !== person.id ||
        before === undefined ||
        after === undefined
        ? []
        : [{ at: iso(row.createdAt), before, after }];
    });
    return momentsForRatingHistory(events, {
      personId: person.id,
      isJunior: false,
    }).flatMap((milestone) => {
      const whole = /^rating-milestone:whole:(\d+)$/.exec(milestone.key)?.[1];
      return whole && Date.parse(milestone.occurredAt) >= input.since.getTime()
        ? momentsForStaff({
            kind: "player-rating-milestone",
            id: person.id,
            step: whole,
            title: `${person.displayName} reached ${whole}.0`,
            detail: "A player you coach crossed a whole number.",
            occurredAt: milestone.occurredAt,
            organization: input.organization,
          })
        : [];
    });
  });
}

/**
 * Staff moments for one club. A person who manages sessions
 * (`sessions:write`) sees the club's; anyone else (a coach) only the
 * sessions and events they run or created. No amount is ever returned; the
 * first paid booking is told only to roles that may know who has paid.
 */
export async function loadStaffPending(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly now: Date;
}): Promise<{ moments: MomentsMoment[] }> {
  const database = getDatabase();
  const since = new Date(input.now.getTime() - MOMENTS_WINDOW_DAYS * DAY);
  const mineOnly = !momentsStaffViewer(input.actor).ownOnly
    ? undefined
    : or(
        eq(sessions.coachPersonId, input.actor.personId),
        eq(sessions.createdByPersonId, input.actor.personId),
      );
  const inClub = sql`${organizationOfSession} = ${input.organizationId}`;
  const [
    organizationById,
    filledRows,
    publishedRows,
    finishedRows,
    firstPaid,
    milestones,
  ] = await Promise.all([
    loadOrganizations([input.organizationId]),
    database
      .select({
        id: sessions.id,
        title: sessions.title,
        capacity: sessions.capacity,
        booked: sql<number>`count(${registrations.id})::int`,
        filledAt: sql<string>`max(${registrations.createdAt})`,
      })
      .from(sessions)
      .leftJoin(programs, eq(programs.id, sessions.programId))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .innerJoin(
        registrations,
        and(
          eq(registrations.sessionId, sessions.id),
          inArray(registrations.status, ["confirmed", "checked-in"]),
        ),
      )
      .where(
        and(
          inClub,
          mineOnly,
          gte(sessions.endsAt, since),
          inArray(sessions.status, [
            "published",
            "registration-open",
            "live",
            "completed",
          ]),
        ),
      )
      .groupBy(sessions.id, sessions.title, sessions.capacity)
      .having(sql`count(${registrations.id}) >= ${sessions.capacity}`),
    database
      .select({
        id: sessions.id,
        title: sessions.title,
        slug: sessions.slug,
        publishedAt: sessions.publishedAt,
      })
      .from(sessions)
      .leftJoin(programs, eq(programs.id, sessions.programId))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .where(
        and(
          inClub,
          mineOnly,
          // A competition: an event with at least one division.
          sql`EXISTS (SELECT 1 FROM ${divisions} WHERE ${divisions.sessionId} = ${sessions.id})`,
          gte(sessions.publishedAt, since),
          inArray(sessions.status, [
            "published",
            "registration-open",
            "live",
            "completed",
          ]),
        ),
      ),
    database
      .select({
        id: sessions.id,
        title: sessions.title,
        confirmedAt: liveEventState.resultsConfirmedAt,
      })
      .from(liveEventState)
      .innerJoin(sessions, eq(sessions.id, liveEventState.sessionId))
      .leftJoin(programs, eq(programs.id, sessions.programId))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .where(
        and(inClub, mineOnly, gte(liveEventState.resultsConfirmedAt, since)),
      ),
    momentsStaffViewer(input.actor).paidState
      ? database
          .select({ id: orders.id, createdAt: orders.createdAt })
          .from(orders)
          .where(
            and(
              eq(orders.organizationId, input.organizationId),
              inArray(orders.status, ["paid", "partially-refunded"]),
              sql`${orders.totalMinor} > 0`,
              sql`EXISTS (SELECT 1 FROM ${orderItems} WHERE ${orderItems.orderId} = ${orders.id} AND ${orderItems.kind} = 'booking')`,
            ),
          )
          .orderBy(asc(orders.createdAt))
          .limit(1)
      : Promise.resolve([]),
    coachedMilestones({
      coachId: input.actor.personId,
      organizationId: input.organizationId,
      now: input.now,
      since,
    }),
  ]);
  const organization = organizationById.get(input.organizationId);
  const moments = [
    ...filledRows.flatMap((row) => {
      const filledAt = new Date(row.filledAt);
      return Number.isNaN(filledAt.getTime())
        ? []
        : momentsForStaff({
            kind: "session-filled",
            id: row.id,
            title: "Session full",
            detail: `${row.title} is full: ${row.booked} of ${row.capacity}.`,
            occurredAt: iso(filledAt),
            organization,
          });
    }),
    ...publishedRows.flatMap((row) =>
      row.publishedAt
        ? momentsForStaff({
            kind: "event-published",
            id: row.id,
            title: "Event published",
            detail: `${row.title} is open for everyone to see.`,
            occurredAt: iso(row.publishedAt),
            organization,
            next: { label: "See the event page", href: `/events/${row.slug}` },
          })
        : [],
    ),
    ...finishedRows.flatMap((row) =>
      row.confirmedAt
        ? momentsForStaff({
            kind: "tournament-finished",
            id: row.id,
            title: "Results confirmed",
            detail: `${row.title} is finished and every entrant has their place.`,
            occurredAt: iso(row.confirmedAt),
            organization,
          })
        : [],
    ),
    ...firstPaid.flatMap((row) =>
      momentsForStaff({
        kind: "first-paid-booking",
        // Once per club, ever.
        id: input.organizationId,
        title: "First paid booking",
        detail: "Your club took its first paid booking through Duna.",
        occurredAt: iso(row.createdAt),
        organization,
      }),
    ),
    ...milestones.map((item) =>
      organization ? { ...item, organization } : item,
    ),
  ];
  const seen = await seenKeys(
    input.actor.personId,
    moments.map((item) => item.key),
  );
  return { moments: momentsSelectPending(moments, { seen, now: input.now }) };
}

// --- Guardians and visibility -----------------------------------------------------------------

async function isVerifiedGuardian(
  guardianId: string,
  minorId: string,
): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ minorId: guardianships.minorId })
    .from(guardianships)
    .where(
      and(
        eq(guardianships.guardianId, guardianId),
        eq(guardianships.minorId, minorId),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** The caller, or a junior the caller is a verified guardian of. */
async function ownerFor(
  actor: ApiActor,
  personId: string | undefined,
): Promise<{ ownerId: string; role: MomentsShareActor }> {
  if (!personId || personId === actor.personId) {
    return { ownerId: actor.personId, role: "owner" };
  }
  if (!(await isVerifiedGuardian(actor.personId, personId))) {
    throw new MomentsError(
      "FORBIDDEN",
      "You can do this for yourself or for a junior you are a verified guardian of.",
    );
  }
  return { ownerId: personId, role: "guardian" };
}

// --- The medal shelf -----------------------------------------------------------------------------

const EMPTY_SHELF: MomentsShelf = {
  visible: false,
  medals: [],
  counts: { gold: 0, silver: 0, bronze: 0 },
};

/**
 * Medals, most recent first, and a count per metal. Someone else's shelf is
 * listed only when their profile is public (a junior's never is); a hidden
 * profile returns nothing. A verified guardian sees their junior's.
 */
export async function loadShelf(input: {
  readonly actor: ApiActor;
  readonly personId?: string;
  readonly now: Date;
}): Promise<MomentsShelf> {
  const personId = input.personId ?? input.actor.personId;
  if (personId !== input.actor.personId) {
    const [person] = await loadPeopleRows([personId]);
    if (!person) return EMPTY_SHELF;
    const open =
      person.status === "active" &&
      person.profileVisibility === "public" &&
      !isJunior(person, input.now);
    if (!open && !(await isVerifiedGuardian(input.actor.personId, personId))) {
      return EMPTY_SHELF;
    }
  }
  const placings = (await loadPlacings(await teamIdsOf(personId))).filter(
    (row) => row.place <= 3,
  );
  const organizationById = await loadOrganizations(
    placings.flatMap((row) => (row.organizationId ? [row.organizationId] : [])),
  );
  const medals = placings.flatMap((row) => {
    const metal = momentsMetalFor(row.place);
    if (!metal) return [];
    const organization = row.organizationId
      ? organizationById.get(row.organizationId)
      : undefined;
    return [
      {
        key: `${row.place === 1 ? "division-won" : "placed"}:${row.divisionId}`,
        metal,
        place: row.place,
        shared: row.tied,
        label: momentsPlaceLabel(row.place, row.tied),
        event: row.event,
        division: row.division,
        occurredAt: iso(row.confirmedAt),
        ...(organization ? { organization } : {}),
      },
    ];
  });
  const count = (metal: string) =>
    medals.filter((medal) => medal.metal === metal).length;
  return {
    visible: true,
    medals,
    counts: {
      gold: count("gold"),
      silver: count("silver"),
      bronze: count("bronze"),
    },
  };
}

// --- Share links -----------------------------------------------------------------------------------

interface RequestTrace {
  readonly requestId: string;
  readonly ipAddress?: string;
}

const pathOf = (token: string) => `/s/${token}`;
/** 24 random bytes: 192 bits, 32 base64url characters. */
const newToken = () => randomBytes(24).toString("base64url");

const REFUSAL_COPY = {
  "not-shareable": "This moment does not have a share card.",
  "not-confirmed": "A result can be shared once it is confirmed.",
  "guardian-only":
    "A junior's moment can be shared by their verified guardian only.",
} as const;

function sameOptions(left: MomentsShareOptions, right: MomentsShareOptions) {
  return (
    left.showRating === right.showRating &&
    left.hideOpponents === right.hideOpponents
  );
}

async function activeShare(ownerId: string, key: string) {
  const [row] = await getDatabase()
    .select()
    .from(outcomeShares)
    .where(
      and(
        eq(outcomeShares.ownerPersonId, ownerId),
        eq(outcomeShares.momentKey, key),
        isNull(outcomeShares.revokedAt),
      ),
    )
    .limit(1);
  return row;
}

/**
 * Make (or return) the share link for a moment. One active link per owner
 * per moment: the same options return the same link; changed options keep
 * the link and replace its snapshot.
 */
export async function createShare(
  input: {
    readonly actor: ApiActor;
    readonly key: string;
    readonly showRating?: boolean;
    readonly hideOpponents?: boolean;
    readonly personId?: string;
    readonly now: Date;
  } & RequestTrace,
): Promise<{ token: string; path: string; card: MomentsCard }> {
  const { ownerId, role } = await ownerFor(input.actor, input.personId);
  const derived = await derivePlayerMoment({
    personId: ownerId,
    key: input.key,
    now: input.now,
  });
  if (!derived) {
    // Not theirs, not confirmed yet, or not something that happened.
    throw new MomentsError("NOT_FOUND", "This moment was not found.");
  }
  const refusal = momentsShareRefusal({
    moment: derived.moment,
    facts: derived.facts,
    actor: role,
  });
  if (refusal) throw new MomentsError("FORBIDDEN", REFUSAL_COPY[refusal]);
  const options = momentsShareOptions(input);
  const clubLogoUrl = await loadClubLogoUrl(derived.moment.organization?.id);
  const card = momentsBuildCard(
    derived.moment,
    { ...derived.facts, ...(clubLogoUrl ? { clubLogoUrl } : {}) },
    options,
  );
  const database = getDatabase();
  const existing = await activeShare(ownerId, input.key);
  if (existing) {
    if (sameOptions(existing.options, options)) {
      return {
        token: existing.token,
        path: pathOf(existing.token),
        card: momentsCardSchema.parse(existing.card),
      };
    }
    await database
      .update(outcomeShares)
      .set({ card, options, updatedAt: input.now })
      .where(eq(outcomeShares.id, existing.id));
    return { token: existing.token, path: pathOf(existing.token), card };
  }
  const [created] = await database
    .insert(outcomeShares)
    .values({
      token: newToken(),
      ownerPersonId: ownerId,
      createdByPersonId: input.actor.personId,
      momentKey: input.key,
      kind: derived.moment.kind,
      organizationId: derived.moment.organization?.id,
      card,
      options,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: outcomeShares.id, token: outcomeShares.token });
  if (!created) {
    // Two requests at once: the other one made the link.
    const raced = await activeShare(ownerId, input.key);
    if (!raced) throw new MomentsError("CONFLICT", "Try again.");
    return {
      token: raced.token,
      path: pathOf(raced.token),
      card: momentsCardSchema.parse(raced.card),
    };
  }
  await database.insert(auditLog).values({
    organizationId: derived.moment.organization?.id,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "moments.share_created",
    entityType: "outcome-share",
    entityId: created.id,
    reason:
      role === "guardian"
        ? "A guardian made a share link for a junior's moment."
        : "A person made a share link for their own moment.",
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  return { token: created.token, path: pathOf(created.token), card };
}

/** The owner, or the junior's verified guardian. Revoking twice is the same as once. */
export async function revokeShare(
  input: {
    readonly actor: ApiActor;
    readonly token: string;
    readonly now: Date;
  } & RequestTrace,
): Promise<{ revoked: boolean }> {
  const database = getDatabase();
  const [share] = await database
    .select()
    .from(outcomeShares)
    .where(eq(outcomeShares.token, input.token))
    .limit(1);
  if (
    !share ||
    (share.ownerPersonId !== input.actor.personId &&
      !(await isVerifiedGuardian(input.actor.personId, share.ownerPersonId)))
  ) {
    throw new MomentsError("NOT_FOUND", "This share link was not found.");
  }
  if (share.revokedAt) return { revoked: true };
  await database
    .update(outcomeShares)
    .set({
      revokedAt: input.now,
      revokedByPersonId: input.actor.personId,
      updatedAt: input.now,
    })
    .where(
      and(eq(outcomeShares.id, share.id), isNull(outcomeShares.revokedAt)),
    );
  await database.insert(auditLog).values({
    organizationId: share.organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "moments.share_revoked",
    entityType: "outcome-share",
    entityId: share.id,
    reason: "A share link was turned off.",
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  // The files drawn for the link go now, not on their next request.
  await notifyMomentsShareRevoked(share.token);
  return { revoked: true };
}

export async function listShares(input: {
  readonly actor: ApiActor;
  readonly personId?: string;
}) {
  const { ownerId } = await ownerFor(input.actor, input.personId);
  const rows = await getDatabase()
    .select()
    .from(outcomeShares)
    .where(
      and(
        eq(outcomeShares.ownerPersonId, ownerId),
        isNull(outcomeShares.revokedAt),
      ),
    )
    .orderBy(desc(outcomeShares.createdAt));
  return {
    shares: rows.flatMap((row) => {
      const card = momentsCardSchema.safeParse(row.card);
      return card.success
        ? [
            {
              token: row.token,
              path: pathOf(row.token),
              key: row.momentKey,
              kind: card.data.kind,
              headline: card.data.headline,
              options: momentsShareOptions(row.options),
              createdAt: iso(row.createdAt),
            },
          ]
        : [];
    }),
  };
}

/** The public read: the stored snapshot and nothing else. */
export async function loadPublicShare(input: {
  readonly token: string;
}): Promise<
  | { state: "active"; card: MomentsCard }
  | { state: "revoked" }
  | { state: "not-found" }
> {
  const [share] = await getDatabase()
    .select({ card: outcomeShares.card, revokedAt: outcomeShares.revokedAt })
    .from(outcomeShares)
    .where(eq(outcomeShares.token, input.token))
    .limit(1);
  if (!share) return { state: "not-found" };
  if (share.revokedAt) return { state: "revoked" };
  // Parsed on the way out too: a field that is not on the card's list
  // cannot leave, whatever is stored.
  const card = momentsCardSchema.safeParse(share.card);
  return card.success
    ? { state: "active", card: card.data }
    : { state: "not-found" };
}
