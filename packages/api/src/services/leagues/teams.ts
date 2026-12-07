/**
 * League teams in HQ: add a team (a club entering a team it was paid for at
 * the desk, or a comped team), withdraw a team, move a waitlisted team in,
 * and form teams from individual sign-ups.
 */
import { formLeagueTeams } from "@duna/league-engine";
import {
  getTransactionalDatabase,
  leagueRegistrations,
  leagueTeams,
  people,
} from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";
import { loadSeasonForContext } from "./lifecycle";
import {
  assertWriter,
  audit,
  badRequest,
  conflict,
  newJoinCode,
  notFound,
  preconditionFailed,
  type LeagueContext,
} from "./shared";
import { playingTeams, type SeasonGraph } from "./store";

const beforeSchedule = ["draft", "registration-open", "registration-closed"];

export function divisionIsFull(
  graph: SeasonGraph,
  divisionId: string,
  now: Date,
) {
  const division = graph.divisions.find((row) => row.id === divisionId);
  if (!division?.maxTeams) return false;
  // An unpaid entry holds its place for 30 minutes of checkout.
  const holding = graph.teams.filter(
    (team) =>
      team.divisionId === divisionId &&
      team.status === "pending-payment" &&
      now.getTime() - team.createdAt.getTime() < 30 * 60_000,
  ).length;
  return playingTeams(graph, divisionId).length + holding >= division.maxTeams;
}

export function activePersonIds(graph: SeasonGraph): Set<string> {
  return new Set(
    graph.registrations
      .filter((row) =>
        ["pending-payment", "confirmed", "waitlisted"].includes(row.status),
      )
      .map((row) => row.personId),
  );
}

export async function addLeagueTeam(
  context: LeagueContext,
  input: {
    readonly seasonId: string;
    readonly divisionId: string;
    readonly name: string;
    readonly memberPersonIds: readonly string[];
    readonly captainPersonId?: string;
  },
) {
  assertWriter(context);
  const graph = await loadSeasonForContext(context, input.seasonId);
  const { season } = graph;
  if (!beforeSchedule.includes(season.status)) {
    preconditionFailed("Teams are added before the schedule is published.");
  }
  if (!graph.divisions.some((division) => division.id === input.divisionId)) {
    notFound("That division is not in this season.");
  }
  const members = [...new Set(input.memberPersonIds)];
  if (members.length > season.rosterMax) {
    badRequest(`A team has at most ${season.rosterMax} players.`);
  }
  const taken = activePersonIds(graph);
  if (members.some((personId) => taken.has(personId))) {
    conflict("Someone on this team is already in the season.");
  }
  if (members.length > 0) {
    const found = await getTransactionalDatabase()
      .select({ id: people.id })
      .from(people)
      .where(inArray(people.id, members));
    if (found.length !== members.length)
      notFound("A team member was not found.");
  }
  const captain = input.captainPersonId ?? members[0] ?? null;
  if (captain && !members.includes(captain)) {
    badRequest("The captain must be on the team.");
  }
  const status = divisionIsFull(graph, input.divisionId, context.now)
    ? "waitlisted"
    : "registered";
  const teamId = crypto.randomUUID();
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.insert(leagueTeams).values({
      id: teamId,
      seasonId: season.id,
      divisionId: input.divisionId,
      organizationId: context.organizationId,
      name: input.name,
      captainPersonId: captain,
      status,
      joinCode: newJoinCode(),
      registeredAt: context.now,
      createdAt: context.now,
      updatedAt: context.now,
    });
    if (members.length > 0) {
      await transaction.insert(leagueRegistrations).values(
        members.map((personId) => ({
          seasonId: season.id,
          divisionId: input.divisionId,
          organizationId: context.organizationId,
          personId,
          teamId,
          role: personId === captain ? "captain" : "player",
          status: status === "waitlisted" ? "waitlisted" : "confirmed",
          createdAt: context.now,
          updatedAt: context.now,
        })),
      );
    }
    await audit(transaction, context, {
      action: "league.team_added",
      entityType: "league-team",
      entityId: teamId,
      after: { ...input, status },
      reason: "Added a team in HQ.",
    });
  });
  return { teamId, status };
}

async function loadTeam(context: LeagueContext, teamId: string) {
  const [team] = await getTransactionalDatabase()
    .select()
    .from(leagueTeams)
    .where(
      and(
        eq(leagueTeams.id, teamId),
        eq(leagueTeams.organizationId, context.organizationId),
      ),
    )
    .limit(1);
  if (!team) notFound("This team was not found.");
  return { team, graph: await loadSeasonForContext(context, team.seasonId) };
}

/** Withdraw before the schedule is published. Refunds are made from Money. */
export async function withdrawLeagueTeam(
  context: LeagueContext,
  teamId: string,
) {
  assertWriter(context);
  const { team, graph } = await loadTeam(context, teamId);
  if (!beforeSchedule.includes(graph.season.status)) {
    preconditionFailed(
      "The schedule is published: record forfeits for this team's matches instead.",
    );
  }
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .update(leagueTeams)
      .set({ status: "withdrawn", updatedAt: context.now })
      .where(eq(leagueTeams.id, team.id));
    await transaction
      .update(leagueRegistrations)
      .set({ status: "cancelled", updatedAt: context.now })
      .where(
        and(
          eq(leagueRegistrations.teamId, team.id),
          inArray(leagueRegistrations.status, [
            "pending-payment",
            "confirmed",
            "waitlisted",
          ]),
        ),
      );
    await audit(transaction, context, {
      action: "league.team_withdrawn",
      entityType: "league-team",
      entityId: team.id,
      before: { status: team.status },
      reason: "Withdrew a team.",
    });
  });
  return { teamId: team.id, status: "withdrawn" as const };
}

/** Move a waitlisted team into the season. */
export async function promoteLeagueTeam(
  context: LeagueContext,
  teamId: string,
) {
  assertWriter(context);
  const { team, graph } = await loadTeam(context, teamId);
  if (team.status !== "waitlisted")
    preconditionFailed("This team is not waitlisted.");
  if (!beforeSchedule.includes(graph.season.status)) {
    preconditionFailed("The schedule is published.");
  }
  // A waitlisted team pays when it is moved in (its captain is asked to).
  const unpaid = graph.season.priceMinor > 0;
  const status = unpaid ? "pending-payment" : "registered";
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .update(leagueTeams)
      .set({ status, updatedAt: context.now, createdAt: context.now })
      .where(eq(leagueTeams.id, team.id));
    await transaction
      .update(leagueRegistrations)
      .set({
        status: unpaid ? "pending-payment" : "confirmed",
        updatedAt: context.now,
      })
      .where(
        and(
          eq(leagueRegistrations.teamId, team.id),
          eq(leagueRegistrations.status, "waitlisted"),
        ),
      );
    await audit(transaction, context, {
      action: "league.team_promoted",
      entityType: "league-team",
      entityId: team.id,
      after: { status },
      reason: "Moved a team off the waitlist.",
    });
  });
  return { teamId: team.id, status };
}

/** Individual sign-ups in a division become balanced teams. */
export async function formLeagueTeamsFromSignups(
  context: LeagueContext,
  input: { readonly seasonId: string; readonly divisionId: string },
) {
  assertWriter(context);
  const graph = await loadSeasonForContext(context, input.seasonId);
  const { season } = graph;
  if (season.format !== "individual") {
    preconditionFailed("This season takes whole teams.");
  }
  if (!beforeSchedule.includes(season.status)) {
    preconditionFailed("Teams are formed before the schedule is published.");
  }
  const signups = graph.registrations.filter(
    (row) =>
      row.divisionId === input.divisionId &&
      row.role !== "sub" &&
      !row.teamId &&
      row.status === "confirmed",
  );
  const formed = formLeagueTeams({
    players: signups.map((row) => ({ personId: row.personId })),
    teamSize: season.teamSize,
  });
  if (formed.teams.length === 0) {
    preconditionFailed(
      `At least ${season.teamSize} confirmed sign-ups are needed.`,
    );
  }
  const existing = graph.teams.filter(
    (team) => team.divisionId === input.divisionId,
  ).length;
  const byPerson = new Map(signups.map((row) => [row.personId, row]));
  const created: string[] = [];
  await getTransactionalDatabase().transaction(async (transaction) => {
    for (const [index, members] of formed.teams.entries()) {
      const teamId = crypto.randomUUID();
      created.push(teamId);
      await transaction.insert(leagueTeams).values({
        id: teamId,
        seasonId: season.id,
        divisionId: input.divisionId,
        organizationId: context.organizationId,
        name: `Team ${existing + index + 1}`,
        captainPersonId: members[0] ?? null,
        status: "registered",
        joinCode: newJoinCode(),
        registeredAt: context.now,
        createdAt: context.now,
        updatedAt: context.now,
      });
      for (const [position, personId] of members.entries()) {
        await transaction
          .update(leagueRegistrations)
          .set({
            teamId,
            role: position === 0 ? "captain" : "player",
            updatedAt: context.now,
          })
          .where(eq(leagueRegistrations.id, byPerson.get(personId)!.id));
      }
    }
    await audit(transaction, context, {
      action: "league.teams_formed",
      entityType: "league-season",
      entityId: season.id,
      after: { divisionId: input.divisionId, teams: formed.teams.length },
      reason: "Formed teams from individual sign-ups.",
    });
  });
  return { teamIds: created, unplaced: formed.unplaced.length };
}
