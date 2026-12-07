/**
 * League reads: HQ's season list, a player's own seasons and "my league", and
 * the public season page. Public reads use the replica (latency-tolerant);
 * anything a player acts on next reads the primary.
 */
import { isOpenFixture, type LeagueFixtureStatus } from "@duna/league-engine";
import {
  getDatabase,
  getReadOnlyDatabase,
  leagueRegistrations,
  leagueSeasons,
  organizations,
  sessions,
} from "@duna/db";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { isDemoOrganizationRow } from "../../demo-workspaces";
import { notFound, type LeagueContext } from "./shared";
import {
  fixtureView,
  loadSeasonGraph,
  loadSeasonGraphs,
  publicView,
  summaryView,
  teamNames,
  teamView,
  type SeasonGraph,
} from "./store";

export async function listSeasons(context: LeagueContext) {
  const database = getDatabase();
  const seasons = await database
    .select()
    .from(leagueSeasons)
    .where(eq(leagueSeasons.organizationId, context.organizationId))
    .orderBy(desc(leagueSeasons.startsOn));
  const graphs = await loadSeasonGraphs(database, seasons);
  return { seasons: graphs.map((graph) => summaryView(graph, context.now)) };
}

async function organizationBySlug(slug: string) {
  const [organization] = await getReadOnlyDatabase()
    .select({
      id: organizations.id,
      slug: organizations.slug,
      name: organizations.name,
      demoKind: organizations.demoKind,
      systemKey: organizations.systemKey,
    })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!organization || organization.systemKey)
    notFound("This club was not found.");
  return organization;
}

export async function publicClubSeasons(input: {
  readonly organizationSlug: string;
  readonly now: Date;
}) {
  const organization = await organizationBySlug(input.organizationSlug);
  const database = getReadOnlyDatabase();
  const seasons = await database
    .select()
    .from(leagueSeasons)
    .where(
      and(
        eq(leagueSeasons.organizationId, organization.id),
        ne(leagueSeasons.status, "draft"),
      ),
    )
    .orderBy(desc(leagueSeasons.startsOn));
  const graphs = await loadSeasonGraphs(database, seasons);
  return {
    demo: isDemoOrganizationRow(organization),
    seasons: graphs.map((graph) => summaryView(graph, input.now)),
  };
}

export async function publicSeason(input: {
  readonly organizationSlug: string;
  readonly seasonSlug: string;
  readonly now: Date;
}) {
  const organization = await organizationBySlug(input.organizationSlug);
  const database = getReadOnlyDatabase();
  const [season] = await database
    .select()
    .from(leagueSeasons)
    .where(
      and(
        eq(leagueSeasons.organizationId, organization.id),
        eq(leagueSeasons.slug, input.seasonSlug),
        ne(leagueSeasons.status, "draft"),
      ),
    )
    .limit(1);
  if (!season) notFound();
  const graph = await loadSeasonGraph(database, season);
  return publicView(
    graph,
    {
      slug: organization.slug,
      name: organization.name,
      demo: isDemoOrganizationRow(organization),
    },
    input.now,
  );
}

const active = ["pending-payment", "confirmed", "waitlisted"];

/** The player's next open fixture (this week's match). */
function nextFixture(graph: SeasonGraph, teamId: string | null) {
  if (!teamId) return null;
  const names = teamNames(graph);
  const mine = graph.fixtures
    .filter(
      (fixture) =>
        (fixture.teamAId === teamId || fixture.teamBId === teamId) &&
        isOpenFixture(fixture.status as LeagueFixtureStatus),
    )
    .sort(
      (left, right) =>
        (left.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (right.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
    );
  return mine[0] ? fixtureView(mine[0], names) : null;
}

export async function mySeasons(actor: ApiActor, now: Date) {
  const database = getDatabase();
  const rows = await database
    .select({
      registration: leagueRegistrations,
      season: leagueSeasons,
      slug: organizations.slug,
    })
    .from(leagueRegistrations)
    .innerJoin(
      leagueSeasons,
      eq(leagueSeasons.id, leagueRegistrations.seasonId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, leagueSeasons.organizationId),
    )
    .where(
      and(
        eq(leagueRegistrations.personId, actor.personId),
        inArray(leagueRegistrations.status, active),
      ),
    )
    .orderBy(desc(leagueSeasons.startsOn));
  const seasons = [];
  for (const row of rows) {
    const graph = await loadSeasonGraph(database, row.season);
    const team = graph.teams.find(
      (entry) => entry.id === row.registration.teamId,
    );
    seasons.push({
      season: summaryView(graph, now),
      organizationSlug: row.slug,
      teamName: team?.name ?? null,
      registrationStatus: row.registration.status as
        | "pending-payment"
        | "confirmed"
        | "waitlisted"
        | "cancelled"
        | "refunded",
      thisWeek: nextFixture(graph, row.registration.teamId),
    });
  }
  return { seasons };
}

export async function myLeagueSeason(
  actor: ApiActor,
  seasonId: string,
  now: Date,
) {
  const database = getDatabase();
  const [row] = await database
    .select({ registration: leagueRegistrations, season: leagueSeasons })
    .from(leagueRegistrations)
    .innerJoin(
      leagueSeasons,
      eq(leagueSeasons.id, leagueRegistrations.seasonId),
    )
    .where(
      and(
        eq(leagueRegistrations.seasonId, seasonId),
        eq(leagueRegistrations.personId, actor.personId),
        inArray(leagueRegistrations.status, active),
      ),
    )
    .limit(1);
  if (!row) notFound("You are not in this season.");
  const [organization] = await database
    .select({
      slug: organizations.slug,
      name: organizations.name,
      demoKind: organizations.demoKind,
    })
    .from(organizations)
    .where(eq(organizations.id, row.season.organizationId))
    .limit(1);
  const graph = await loadSeasonGraph(database, row.season);
  const registrationRow = graph.registrations.find(
    (entry) => entry.id === row.registration.id,
  )!;
  const team =
    graph.teams.find((entry) => entry.id === row.registration.teamId) ?? null;
  const names = teamNames(graph);
  const teamId = team?.id ?? null;
  return {
    season: publicView(
      graph,
      {
        slug: organization?.slug ?? "",
        name: organization?.name ?? "",
        demo: isDemoOrganizationRow(organization),
      },
      now,
    ),
    registration: {
      registrationId: registrationRow.id,
      personId: registrationRow.personId,
      displayName: registrationRow.displayName,
      role: registrationRow.role as "captain" | "player" | "sub",
      status: registrationRow.status as
        | "pending-payment"
        | "confirmed"
        | "waitlisted"
        | "cancelled"
        | "refunded",
      divisionId: registrationRow.divisionId,
    },
    team: team
      ? {
          ...teamView(graph, team),
          // Only the team's players see the code that lets teammates join.
          joinCode: team.joinCode,
        }
      : null,
    thisWeek: nextFixture(graph, teamId),
    myFixtures: teamId
      ? graph.fixtures
          .filter(
            (fixture) =>
              fixture.teamAId === teamId || fixture.teamBId === teamId,
          )
          .map((fixture) => fixtureView(fixture, names))
      : [],
    subPool: graph.registrations
      .filter((entry) => entry.role === "sub" && entry.status === "confirmed")
      .map((entry) => ({
        personId: entry.personId,
        displayName: entry.displayName,
      })),
    mySubs: teamId
      ? graph.subs
          .filter((sub) => sub.teamId === teamId)
          .map((sub) => ({
            id: sub.id,
            weekId: sub.weekId,
            teamId: sub.teamId,
            displayName: sub.displayName,
            status: sub.status as "requested" | "approved" | "declined",
          }))
      : [],
  };
}

/**
 * Where a retired single-session league's event page goes now: the season
 * migration 0146 made from it (docs/product/leagues.md).
 */
export async function seasonForLegacyEvent(sessionSlug: string) {
  const [row] = await getReadOnlyDatabase()
    .select({
      organizationSlug: organizations.slug,
      seasonSlug: leagueSeasons.slug,
    })
    .from(leagueSeasons)
    .innerJoin(sessions, eq(sessions.id, leagueSeasons.legacySessionId))
    .innerJoin(
      organizations,
      eq(organizations.id, leagueSeasons.organizationId),
    )
    .where(
      and(eq(sessions.slug, sessionSlug), ne(leagueSeasons.status, "draft")),
    )
    .limit(1);
  return row ?? null;
}
