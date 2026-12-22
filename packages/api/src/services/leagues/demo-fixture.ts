/**
 * Demo mode (no Duna Database): one season in week 4 of 8, built in memory
 * from the real engine and projections, so HQ's league screens can be
 * opened without a database. Nothing is saved; writes are refused.
 */
import {
  addDays,
  generateLeagueSchedule,
  weekdayOf,
} from "@duna/league-engine";
import { detailView, publicView, summaryView, type SeasonGraph } from "./store";
import { localToUtc } from "./shared";

export const DEMO_LEAGUE_SEASON_ID = "7f000000-0000-4000-8000-000000000001";
const ORG = "7f000000-0000-4000-8000-0000000000ff";
const DIVISION = "7f000000-0000-4000-8000-000000000002";
const NAMES = [
  "Sandbaggers",
  "Net Results",
  "Dig Deep",
  "Block Party",
  "Side Out",
  "Set to Kill",
];
const uuid = (prefix: string, index: number) =>
  `7f0000${prefix}-0000-4000-8000-${String(index).padStart(12, "0")}`;

function demoGraph(now: Date): SeasonGraph {
  const today = now.toISOString().slice(0, 10);
  const tuesday = addDays(today, -((weekdayOf(today) - 2 + 7) % 7));
  const startsOn = addDays(tuesday, -21);
  const at = new Date(`${startsOn}T00:00:00Z`);
  const teams = NAMES.map((name, index) => ({
    id: uuid("01", index + 1),
    seasonId: DEMO_LEAGUE_SEASON_ID,
    divisionId: DIVISION,
    organizationId: ORG,
    name,
    captainPersonId: null,
    status: "registered",
    joinCode: `DEMO${index + 1}XYZ`,
    seed: null,
    registeredAt: at,
    createdAt: at,
    updatedAt: at,
  }));
  const schedule = generateLeagueSchedule({
    startsOn,
    weeks: 8,
    nights: [{ weekday: 2, startsAt: "18:00", endsAt: "21:00" }],
    courts: ["Court 1", "Court 2", "Court 3"],
    matchMinutes: 45,
    roundsPerWeek: 1,
    divisions: [{ id: DIVISION, teamIds: teams.map((team) => team.id) }],
  });
  const weeks = schedule.weeks.map((week) => ({
    id: uuid("02", week.week),
    seasonId: DEMO_LEAGUE_SEASON_ID,
    organizationId: ORG,
    phase: "regular",
    weekNumber: week.week,
    playOn: week.date,
    originalPlayOn: null,
    note: null,
    remindedAt: null,
    createdAt: at,
    updatedAt: at,
  }));
  const fixtures = schedule.matches.map((match, index) => {
    const played = match.week < 4;
    const aWins = index % 3 !== 1;
    return {
      id: uuid("03", index + 1),
      seasonId: DEMO_LEAGUE_SEASON_ID,
      organizationId: ORG,
      divisionId: DIVISION,
      weekId: uuid("02", match.week),
      phase: "regular",
      round: match.round,
      bracketMatchKey: null,
      bracketLabel: null,
      teamAId: match.teamAId,
      teamBId: match.teamBId,
      courtLabel: match.court,
      courtId: null,
      startsAt: localToUtc(match.date, match.time, "America/Los_Angeles"),
      status: played ? "final" : "scheduled",
      sets: played
        ? aWins
          ? [{ a: 21, b: 15 + (index % 5) }]
          : [{ a: 17 + (index % 3), b: 21 }]
        : [],
      winnerTeamId: played ? (aWins ? match.teamAId : match.teamBId) : null,
      forfeitTeamId: null,
      reportedByPersonId: null,
      reportedByTeamId: null,
      reportedAt: null,
      disputedByPersonId: null,
      disputeReason: null,
      disputedAt: null,
      resultSource: played ? "operator" : null,
      finalizedByPersonId: null,
      finalizedAt: played ? at : null,
      createdAt: at,
      updatedAt: at,
    };
  });
  return {
    season: {
      id: DEMO_LEAGUE_SEASON_ID,
      organizationId: ORG,
      legacySessionId: null,
      slug: "tuesday-night-coed-league",
      name: "Tuesday Night Coed League",
      summary:
        "Coed doubles, Tuesdays 6–9 pm. Eight weeks, top four to the playoffs.",
      status: "in-season",
      format: "fixed-teams",
      teamSize: 2,
      weeks: 8,
      currentWeek: 4,
      startsOn,
      timezone: "America/Los_Angeles",
      nights: [{ weekday: 2, startsAt: "18:00", endsAt: "21:00" }],
      venueId: null,
      courts: [
        { label: "Court 1" },
        { label: "Court 2" },
        { label: "Court 3" },
      ],
      matchMinutes: 45,
      roundsPerWeek: 1,
      matchFormat: { sets: 1, pointsTo: 21 },
      priceMinor: 16_000,
      currency: "USD",
      priceBasis: "team",
      rosterMin: 2,
      rosterMax: 3,
      subsAllowed: true,
      subApprovalRequired: true,
      tiebreakers: [],
      playoff: { teams: 4, thirdPlace: true },
      registrationClosesAt: null,
      catalogItemId: null,
      catalogVariantId: null,
      schedulePublishedAt: at,
      completedAt: null,
      cancelledAt: null,
      cancelReason: null,
      version: 1,
      createdByPersonId: null,
      createdAt: at,
      updatedAt: at,
    },
    divisions: [
      {
        id: DIVISION,
        seasonId: DEMO_LEAGUE_SEASON_ID,
        organizationId: ORG,
        name: "Coed",
        sortOrder: 0,
        maxTeams: 8,
        championTeamId: null,
        runnerUpTeamId: null,
        createdAt: at,
        updatedAt: at,
      },
    ],
    teams,
    registrations: [],
    weeks,
    fixtures,
    subs: [],
    events: [],
  };
}

export function demoLeagueSeasons(now: Date) {
  return { seasons: [summaryView(demoGraph(now), now)] };
}

export function demoLeagueSeason(now: Date) {
  return detailView(demoGraph(now), now);
}

/** The organisation the demo season's public page belongs to. */
export const DEMO_LEAGUE_ORGANIZATION = {
  slug: "demo-club",
  name: "Demo Beach Club",
} as const;
export const DEMO_LEAGUE_OPEN_SLUG = "wednesday-doubles";
export const DEMO_LEAGUE_IN_SEASON_SLUG = "tuesday-coed";

/**
 * Demo mode's public season pages: the in-season league above, and one
 * taking entries (five of eight teams in, registration closing in three
 * days), so the join page can be seen and tested without a database.
 */
export function demoPublicSeason(seasonSlug: string, now: Date) {
  const organization = { ...DEMO_LEAGUE_ORGANIZATION, demo: true };
  if (seasonSlug === DEMO_LEAGUE_IN_SEASON_SLUG) {
    const graph = demoGraph(now);
    return publicView(
      { ...graph, season: { ...graph.season, slug: seasonSlug } },
      organization,
      now,
    );
  }
  if (seasonSlug !== DEMO_LEAGUE_OPEN_SLUG) return null;
  const graph = demoGraph(now);
  const today = now.toISOString().slice(0, 10);
  // The Wednesday at least nine days out.
  const startsOn = addDays(
    addDays(today, 9),
    (3 - weekdayOf(addDays(today, 9)) + 7) % 7,
  );
  return publicView(
    {
      ...graph,
      season: {
        ...graph.season,
        slug: seasonSlug,
        name: "Wednesday Night Doubles",
        summary:
          "Competitive 2s under the lights. Eight weeks of matches, a real table and a playoff night to finish.",
        status: "registration-open",
        currentWeek: 0,
        startsOn,
        nights: [{ weekday: 3, startsAt: "18:30", endsAt: "21:30" }],
        matchFormat: { sets: 3, pointsTo: 21 },
        matchMinutes: 50,
        roundsPerWeek: 1,
        priceMinor: 12_000,
        registrationClosesAt: new Date(
          now.getTime() + ((3 * 24 + 5) * 60 + 17) * 60_000,
        ),
        schedulePublishedAt: null,
      },
      teams: graph.teams.slice(0, 5),
      weeks: [],
      fixtures: [],
    },
    organization,
    now,
  );
}
