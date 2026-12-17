/**
 * League seasons: one read of a season's whole graph, and the projections
 * every surface uses (HQ detail, my league, public page). Standings and the
 * playoff bracket are derived here from the results, never stored.
 */
import {
  availableSeasonActions,
  computeSeasonStandings,
  isOpenFixture,
  resolvePlayoffBracket,
  seedLeaguePlayoffs,
  type LeagueFixtureStatus,
  type LeagueSeasonFacts,
  type LeagueSeasonStatus,
  type Tiebreaker,
} from "@duna/league-engine";
import {
  getDatabase,
  leagueDivisions,
  leagueFixtures,
  leagueRegistrations,
  leagueSeasonEvents,
  leagueSeasons,
  leagueSubs,
  leagueTeams,
  leagueWeeks,
  people,
} from "@duna/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import type {
  LeagueFixture,
  LeaguePublicSeason,
  LeagueSeasonDetail,
  LeagueSeasonSettings,
  LeagueSeasonSummary,
} from "../../contracts/leagues";
import { registrationWindow } from "./shared";

type Database = Pick<ReturnType<typeof getDatabase>, "select">;

export type SeasonRow = typeof leagueSeasons.$inferSelect;
export type DivisionRow = typeof leagueDivisions.$inferSelect;
export type TeamRow = typeof leagueTeams.$inferSelect;
export type WeekRow = typeof leagueWeeks.$inferSelect;
export type FixtureRow = typeof leagueFixtures.$inferSelect;
export type RegistrationRow = typeof leagueRegistrations.$inferSelect & {
  readonly displayName: string;
};

export interface SeasonGraph {
  readonly season: SeasonRow;
  readonly divisions: readonly DivisionRow[];
  readonly teams: readonly TeamRow[];
  readonly registrations: readonly RegistrationRow[];
  readonly weeks: readonly WeekRow[];
  readonly fixtures: readonly FixtureRow[];
  readonly subs: readonly (typeof leagueSubs.$inferSelect & {
    readonly displayName: string;
  })[];
  readonly events: readonly (typeof leagueSeasonEvents.$inferSelect)[];
}

const activeRegistration = ["pending-payment", "confirmed", "waitlisted"];

export async function loadSeasonRow(
  database: Database,
  organizationId: string,
  seasonId: string,
): Promise<SeasonRow | undefined> {
  const [row] = await database
    .select()
    .from(leagueSeasons)
    .where(
      and(
        eq(leagueSeasons.id, seasonId),
        eq(leagueSeasons.organizationId, organizationId),
      ),
    )
    .limit(1);
  return row;
}

export async function loadSeasonGraph(
  database: Database,
  season: SeasonRow,
): Promise<SeasonGraph> {
  const seasonId = season.id;
  const [divisions, teams, registrations, weeks, fixtures, subs, events] =
    await Promise.all([
      database
        .select()
        .from(leagueDivisions)
        .where(eq(leagueDivisions.seasonId, seasonId))
        .orderBy(
          asc(leagueDivisions.sortOrder),
          asc(leagueDivisions.createdAt),
        ),
      database
        .select()
        .from(leagueTeams)
        .where(eq(leagueTeams.seasonId, seasonId))
        .orderBy(asc(leagueTeams.registeredAt)),
      database
        .select({
          registration: leagueRegistrations,
          displayName: people.displayName,
        })
        .from(leagueRegistrations)
        .innerJoin(people, eq(people.id, leagueRegistrations.personId))
        .where(eq(leagueRegistrations.seasonId, seasonId))
        .orderBy(asc(leagueRegistrations.createdAt))
        .then((rows) =>
          rows.map((row) => ({
            ...row.registration,
            displayName: row.displayName,
          })),
        ),
      database
        .select()
        .from(leagueWeeks)
        .where(eq(leagueWeeks.seasonId, seasonId))
        .orderBy(asc(leagueWeeks.phase), asc(leagueWeeks.weekNumber)),
      database
        .select()
        .from(leagueFixtures)
        .where(eq(leagueFixtures.seasonId, seasonId))
        .orderBy(asc(leagueFixtures.startsAt), asc(leagueFixtures.courtLabel)),
      database
        .select({ sub: leagueSubs, displayName: people.displayName })
        .from(leagueSubs)
        .innerJoin(people, eq(people.id, leagueSubs.personId))
        .where(eq(leagueSubs.seasonId, seasonId))
        .then((rows) =>
          rows.map((row) => ({ ...row.sub, displayName: row.displayName })),
        ),
      database
        .select()
        .from(leagueSeasonEvents)
        .where(eq(leagueSeasonEvents.seasonId, seasonId))
        .orderBy(asc(leagueSeasonEvents.occurredAt)),
    ]);
  return {
    season,
    divisions,
    teams,
    registrations,
    weeks,
    fixtures,
    subs,
    events,
  };
}

export async function loadSeasonGraphs(
  database: Database,
  seasons: readonly SeasonRow[],
): Promise<readonly SeasonGraph[]> {
  if (seasons.length === 0) return [];
  const ids = seasons.map((season) => season.id);
  const [divisions, teams] = await Promise.all([
    database
      .select()
      .from(leagueDivisions)
      .where(inArray(leagueDivisions.seasonId, ids))
      .orderBy(asc(leagueDivisions.sortOrder)),
    database
      .select()
      .from(leagueTeams)
      .where(inArray(leagueTeams.seasonId, ids)),
  ]);
  const weeks = await database
    .select()
    .from(leagueWeeks)
    .where(inArray(leagueWeeks.seasonId, ids))
    .orderBy(asc(leagueWeeks.weekNumber));
  return seasons.map((season) => ({
    season,
    divisions: divisions.filter((row) => row.seasonId === season.id),
    teams: teams.filter((row) => row.seasonId === season.id),
    registrations: [],
    weeks: weeks.filter((row) => row.seasonId === season.id),
    fixtures: [],
    subs: [],
    events: [],
  }));
}

// ---------------------------------------------------------------- derived

export function playingTeams(graph: SeasonGraph, divisionId?: string) {
  return graph.teams.filter(
    (team) =>
      team.status === "registered" &&
      (!divisionId || team.divisionId === divisionId),
  );
}

export function seasonFacts(graph: SeasonGraph): LeagueSeasonFacts {
  const { season } = graph;
  const regularWeekNumber = new Map(
    graph.weeks
      .filter((week) => week.phase === "regular")
      .map((week) => [week.id, week.weekNumber]),
  );
  const openFixturesByWeek: Record<number, number> = {};
  let openPlayoffFixtures = 0;
  for (const fixture of graph.fixtures) {
    if (!isOpenFixture(fixture.status as LeagueFixtureStatus)) continue;
    if (fixture.phase === "playoffs") {
      openPlayoffFixtures += 1;
      continue;
    }
    const week = regularWeekNumber.get(fixture.weekId) ?? 0;
    openFixturesByWeek[week] = (openFixturesByWeek[week] ?? 0) + 1;
  }
  const playoffs = derivePlayoffs(graph);
  return {
    status: season.status as LeagueSeasonStatus,
    weeks: season.weeks,
    currentWeek: season.currentWeek,
    nights: season.nights.length,
    courts: season.courts.length,
    divisions: graph.divisions.map((division) => ({
      id: division.id,
      teams: playingTeams(graph, division.id).length,
    })),
    unplacedPlayers:
      season.format === "individual"
        ? graph.registrations.filter(
            (row) =>
              row.role !== "sub" && !row.teamId && row.status === "confirmed",
          ).length
        : 0,
    playoffsConfigured: Boolean(season.playoff),
    openFixturesByWeek,
    openPlayoffFixtures,
    decidedPlayoffDivisions: playoffs.filter((entry) => entry.champion).length,
  };
}

export function teamNames(graph: SeasonGraph): Record<string, string> {
  return Object.fromEntries(graph.teams.map((team) => [team.id, team.name]));
}

export function divisionStandings(graph: SeasonGraph, divisionId: string) {
  const names = teamNames(graph);
  const teamIds = playingTeams(graph, divisionId).map((team) => team.id);
  const known = new Set(teamIds);
  const results = graph.fixtures
    .filter(
      (fixture) =>
        fixture.divisionId === divisionId &&
        fixture.phase === "regular" &&
        fixture.status === "final" &&
        fixture.teamAId &&
        fixture.teamBId &&
        known.has(fixture.teamAId) &&
        known.has(fixture.teamBId),
    )
    .map((fixture) => ({
      id: fixture.id,
      teamAId: fixture.teamAId!,
      teamBId: fixture.teamBId!,
      sets: fixture.sets,
      winnerTeamId: fixture.winnerTeamId,
      forfeitTeamId: fixture.forfeitTeamId,
    }));
  return computeSeasonStandings({
    teamIds,
    results,
    tiebreakers: graph.season.tiebreakers as Tiebreaker[],
    seed: `${graph.season.id}:${divisionId}`,
  }).map((row) => ({ ...row, teamName: names[row.teamId] ?? "Team" }));
}

/**
 * The playoff bracket per division, rebuilt from the frozen seeds (team
 * `seed`, written when the playoffs start) and the final playoff results.
 */
export function derivePlayoffs(graph: SeasonGraph) {
  const playoff = graph.season.playoff;
  if (!playoff) return [];
  return graph.divisions.flatMap((division) => {
    const seeded = graph.teams
      .filter((team) => team.divisionId === division.id && team.seed !== null)
      .sort((left, right) => left.seed! - right.seed!);
    if (seeded.length < 2) return [];
    const bracket = seedLeaguePlayoffs({
      bracketId: `po-${division.id}`,
      standings: seeded.map((team) => ({
        teamId: team.id,
        rank: team.seed!,
        played: 0,
        wins: 0,
        losses: 0,
        setsFor: 0,
        setsAgainst: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        forfeits: 0,
        tablePoints: 0,
        tiebreakExplanation: [],
      })),
      names: teamNames(graph),
      teams: seeded.length,
      thirdPlace: playoff.thirdPlace,
    });
    const winners: Record<string, string> = {};
    for (const fixture of graph.fixtures) {
      if (
        fixture.phase === "playoffs" &&
        fixture.divisionId === division.id &&
        fixture.status === "final" &&
        fixture.bracketMatchKey &&
        fixture.winnerTeamId
      ) {
        winners[fixture.bracketMatchKey] = fixture.winnerTeamId;
      }
    }
    const resolved = resolvePlayoffBracket(bracket, winners);
    return [{ divisionId: division.id, bracket, ...resolved }];
  });
}

// ------------------------------------------------------------ projections

export function fixtureView(
  fixture: FixtureRow,
  names: Readonly<Record<string, string>>,
): LeagueFixture {
  return {
    id: fixture.id,
    divisionId: fixture.divisionId,
    weekId: fixture.weekId,
    phase: fixture.phase as "regular" | "playoffs",
    round: fixture.round,
    bracketLabel: fixture.bracketLabel,
    teamAId: fixture.teamAId,
    teamBId: fixture.teamBId,
    teamAName: fixture.teamAId ? (names[fixture.teamAId] ?? null) : null,
    teamBName: fixture.teamBId ? (names[fixture.teamBId] ?? null) : null,
    courtLabel: fixture.courtLabel,
    startsAt: fixture.startsAt?.toISOString() ?? null,
    status: fixture.status as LeagueFixture["status"],
    sets: [...fixture.sets],
    winnerTeamId: fixture.winnerTeamId,
    forfeitTeamId: fixture.forfeitTeamId,
    reportedByTeamId: fixture.reportedByTeamId,
    reportedAt: fixture.reportedAt?.toISOString() ?? null,
    disputeReason: fixture.disputeReason,
    resultSource: fixture.resultSource as LeagueFixture["resultSource"],
  };
}

export function summaryView(
  graph: SeasonGraph,
  now: Date,
): LeagueSeasonSummary {
  const { season } = graph;
  const names = teamNames(graph);
  const today = now.toISOString().slice(0, 10);
  const nextWeek = graph.weeks.find((week) => week.playOn >= today);
  return {
    id: season.id,
    slug: season.slug,
    name: season.name,
    summary: season.summary,
    status: season.status as LeagueSeasonSummary["status"],
    format: season.format as LeagueSeasonSummary["format"],
    teamSize: season.teamSize,
    weeks: season.weeks,
    currentWeek: season.currentWeek,
    startsOn: season.startsOn,
    timezone: season.timezone,
    nights: [...season.nights],
    priceMinor: season.priceMinor,
    currency: season.currency,
    priceBasis: season.priceBasis as LeagueSeasonSummary["priceBasis"],
    playoff: season.playoff ?? null,
    divisions: graph.divisions.map((division) => ({
      id: division.id,
      name: division.name,
      maxTeams: division.maxTeams,
      teams: playingTeams(graph, division.id).length,
      waitlisted: graph.teams.filter(
        (team) =>
          team.divisionId === division.id && team.status === "waitlisted",
      ).length,
      championTeamName: division.championTeamId
        ? (names[division.championTeamId] ?? null)
        : null,
    })),
    nextPlayOn:
      season.status === "cancelled" || season.status === "completed"
        ? null
        : (nextWeek?.playOn ?? null),
  };
}

export function settingsOf(season: SeasonRow): LeagueSeasonSettings {
  return {
    name: season.name,
    ...(season.summary ? { summary: season.summary } : {}),
    format: season.format as LeagueSeasonSettings["format"],
    teamSize: season.teamSize,
    weeks: season.weeks,
    startsOn: season.startsOn,
    timezone: season.timezone,
    nights: [...season.nights],
    ...(season.venueId ? { venueId: season.venueId } : {}),
    courts: season.courts.map((court) => ({ ...court })),
    matchMinutes: season.matchMinutes,
    roundsPerWeek: season.roundsPerWeek,
    matchFormat: season.matchFormat,
    priceMinor: season.priceMinor,
    currency: season.currency,
    priceBasis: season.priceBasis as LeagueSeasonSettings["priceBasis"],
    rosterMin: season.rosterMin,
    rosterMax: season.rosterMax,
    subsAllowed: season.subsAllowed,
    subApprovalRequired: season.subApprovalRequired,
    tiebreakers: season.tiebreakers as LeagueSeasonSettings["tiebreakers"],
    playoff: season.playoff ?? null,
    ...(season.registrationClosesAt
      ? { registrationClosesAt: season.registrationClosesAt.toISOString() }
      : {}),
  };
}

function rosterEntry(row: RegistrationRow) {
  return {
    registrationId: row.id,
    personId: row.personId,
    displayName: row.displayName,
    role: row.role as "captain" | "player" | "sub",
    status: row.status as
      "pending-payment" | "confirmed" | "waitlisted" | "cancelled" | "refunded",
  };
}

export function teamView(graph: SeasonGraph, team: TeamRow) {
  return {
    id: team.id,
    divisionId: team.divisionId,
    name: team.name,
    status: team.status as
      "pending-payment" | "registered" | "waitlisted" | "withdrawn",
    seed: team.seed,
    captainPersonId: team.captainPersonId,
    roster: graph.registrations
      .filter(
        (row) =>
          row.teamId === team.id && activeRegistration.includes(row.status),
      )
      .map(rosterEntry),
  };
}

function weeksView(graph: SeasonGraph) {
  const names = teamNames(graph);
  return graph.weeks
    .slice()
    .sort(
      (left, right) =>
        left.playOn.localeCompare(right.playOn) ||
        left.weekNumber - right.weekNumber,
    )
    .map((week) => ({
      id: week.id,
      phase: week.phase as "regular" | "playoffs",
      weekNumber: week.weekNumber,
      playOn: week.playOn,
      originalPlayOn: week.originalPlayOn,
      note: week.note,
      fixtures: graph.fixtures
        .filter((fixture) => fixture.weekId === week.id)
        .map((fixture) => fixtureView(fixture, names)),
    }));
}

function standingsView(graph: SeasonGraph) {
  return graph.divisions.map((division) => ({
    divisionId: division.id,
    rows: divisionStandings(graph, division.id).map((row) => ({
      teamId: row.teamId,
      teamName: row.teamName,
      rank: row.rank,
      played: row.played,
      wins: row.wins,
      losses: row.losses,
      setsFor: row.setsFor,
      setsAgainst: row.setsAgainst,
      pointsFor: row.pointsFor,
      pointsAgainst: row.pointsAgainst,
      forfeits: row.forfeits,
      tiebreak: [...row.tiebreakExplanation],
    })),
  }));
}

function playoffsView(graph: SeasonGraph) {
  const names = teamNames(graph);
  const derived = derivePlayoffs(graph);
  return graph.divisions
    .filter((division) =>
      graph.fixtures.some(
        (fixture) =>
          fixture.phase === "playoffs" && fixture.divisionId === division.id,
      ),
    )
    .map((division) => {
      const entry = derived.find((row) => row.divisionId === division.id);
      return {
        divisionId: division.id,
        championTeamId: division.championTeamId ?? entry?.champion ?? null,
        runnerUpTeamId: division.runnerUpTeamId ?? entry?.runnerUp ?? null,
        fixtures: graph.fixtures
          .filter(
            (fixture) =>
              fixture.phase === "playoffs" &&
              fixture.divisionId === division.id,
          )
          .sort((left, right) => left.round - right.round)
          .map((fixture) => fixtureView(fixture, names)),
      };
    });
}

export function detailView(graph: SeasonGraph, now: Date): LeagueSeasonDetail {
  const { season } = graph;
  return {
    ...summaryView(graph, now),
    version: season.version,
    settings: settingsOf(season),
    divisionIds: graph.divisions.map((division) => division.id),
    cancelReason: season.cancelReason,
    actions: availableSeasonActions(seasonFacts(graph)).map((entry) => ({
      action: entry.action,
      allowed: entry.allowed,
      ...(entry.reason ? { reason: entry.reason } : {}),
    })),
    teams: graph.teams
      .filter((team) => team.status !== "withdrawn")
      .map((team) => ({ ...teamView(graph, team), joinCode: team.joinCode })),
    unplaced: graph.registrations
      .filter(
        (row) =>
          row.role !== "sub" &&
          !row.teamId &&
          activeRegistration.includes(row.status),
      )
      .map((row) => ({ ...rosterEntry(row), divisionId: row.divisionId })),
    subPool: graph.registrations
      .filter((row) => row.role === "sub" && row.status === "confirmed")
      .map(rosterEntry),
    schedule: weeksView(graph),
    standings: standingsView(graph),
    playoffs: playoffsView(graph),
    subs: graph.subs.map((sub) => ({
      id: sub.id,
      weekId: sub.weekId,
      teamId: sub.teamId,
      personId: sub.personId,
      displayName: sub.displayName,
      status: sub.status as "requested" | "approved" | "declined",
    })),
    history: graph.events.map((event) => ({
      action: event.action,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      week: event.week,
      occurredAt: event.occurredAt.toISOString(),
      reason: event.reason,
    })),
    paidRegistrations: graph.registrations.filter(
      (row) => row.orderId && row.status === "confirmed" && row.amountMinor > 0,
    ).length,
  };
}

export function publicView(
  graph: SeasonGraph,
  organization: {
    readonly slug: string;
    readonly name: string;
    readonly demo: boolean;
  },
  now: Date,
): LeaguePublicSeason {
  const { season } = graph;
  const { open, waitlistOnly } = registrationWindow(season, now);
  return {
    ...summaryView(graph, now),
    organization: { slug: organization.slug, name: organization.name },
    demo: organization.demo,
    courts: season.courts.map((court) => court.label),
    teams: graph.teams
      .filter(
        (team) => team.status === "registered" || team.status === "waitlisted",
      )
      .map((team) => ({
        id: team.id,
        divisionId: team.divisionId,
        name: team.name,
        status: team.status as "registered" | "waitlisted",
      })),
    // Before the schedule is published nothing is announced.
    schedule: season.schedulePublishedAt ? weeksView(graph) : [],
    standings: season.schedulePublishedAt ? standingsView(graph) : [],
    playoffs: playoffsView(graph),
    registration: {
      open,
      waitlist: waitlistOnly,
      closesAt: season.registrationClosesAt?.toISOString() ?? null,
    },
    play: {
      matchMinutes: season.matchMinutes,
      roundsPerWeek: season.roundsPerWeek,
      matchFormat: season.matchFormat,
      rosterMin: season.rosterMin,
      rosterMax: season.rosterMax,
      subsAllowed: season.subsAllowed,
      subApprovalRequired: season.subApprovalRequired,
    },
  };
}
