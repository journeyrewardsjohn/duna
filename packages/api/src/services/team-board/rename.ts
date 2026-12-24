/**
 * Gives a team its own name, or takes it away so the team goes by its
 * players again (docs/product/team-board.md). Allowed while matches are
 * played: a name moves nobody. The draw's copy of the name changes with it.
 */
import { comparableName } from "@duna/core/team-list";
import {
  auditLog,
  divisions,
  getTransactionalDatabase,
  people,
  registrations,
  teamEntries,
  teams,
} from "@duna/db";
import { and, eq } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type {
  TeamBoardRenameInput,
  TeamBoardRenameResult,
} from "../../contracts/team-board";
import { divisionTeams } from "./import";
import { boardDivision, renameInDraw, shownTeamName } from "./move";
import { TeamBoardError, type TeamBoardContext } from "./shared";

export async function renameTeam(
  context: TeamBoardContext,
  input: Omit<TeamBoardRenameInput, "idempotencyKey">,
): Promise<TeamBoardRenameResult> {
  const { now } = context;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await boardDivision(transaction, context.organizationId, input.divisionId);
    // The lock adding a list takes too: two teams never get one name at once.
    await transaction
      .select({ id: divisions.id })
      .from(divisions)
      .where(eq(divisions.id, input.divisionId))
      .for("update");
    await transaction
      .select({ id: teamEntries.id })
      .from(teamEntries)
      .where(eq(teamEntries.id, input.teamEntryId))
      .for("update");
    const [row] = await transaction
      .select({ entry: teamEntries, captainName: people.displayName })
      .from(teamEntries)
      .innerJoin(
        registrations,
        eq(teamEntries.registrationId, registrations.id),
      )
      .innerJoin(people, eq(teamEntries.payingPersonId, people.id))
      .where(
        and(
          eq(teamEntries.id, input.teamEntryId),
          eq(registrations.divisionId, input.divisionId),
        ),
      )
      .limit(1);
    if (!row) throw new TeamBoardError("NOT_FOUND", "That team was not found.");
    const { entry, captainName } = row;
    const current = await divisionTeams(transaction, input.divisionId);
    if (
      entry.selectionStatus === "withdrawn" ||
      !current.named.some((team) => team.id === entry.id)
    ) {
      throw new TeamBoardError(
        "PRECONDITION_FAILED",
        "This team is no longer in this division.",
      );
    }
    if (entry.teamName !== input.previousName) {
      throw new TeamBoardError(
        "CONFLICT",
        "Someone else just changed this team's name. Check it and try again.",
      );
    }
    if (input.name) {
      const wanted = comparableName(input.name);
      if (
        current.named.some(
          (team) =>
            team.id !== entry.id && comparableName(team.name) === wanted,
        )
      ) {
        throw new TeamBoardError(
          "PRECONDITION_FAILED",
          `There is already a team called ${input.name} here.`,
        );
      }
    }
    const name = shownTeamName({
      teamName: input.name,
      captainName,
      roster: entry.roster,
    });
    await transaction
      .update(teamEntries)
      .set({ teamName: input.name, updatedAt: now })
      .where(eq(teamEntries.id, entry.id));
    if (entry.teamId) {
      await transaction
        .update(teams)
        .set({ name, updatedAt: now })
        .where(eq(teams.id, entry.teamId));
      await renameInDraw(
        transaction,
        input.divisionId,
        new Map([[entry.teamId, name]]),
      );
    }
    await transaction.insert(auditLog).values({
      organizationId: context.organizationId,
      actorPersonId: context.actor.personId,
      actorType: "person",
      action: "tournament.team_renamed",
      entityType: "team-entry",
      entityId: entry.id,
      beforeHash: stableHash({ teamName: entry.teamName }),
      afterHash: stableHash({ teamName: input.name }),
      reason: "Named on the team board.",
      traceId: context.requestId,
      ipAddress: context.ipAddress,
      createdAt: now,
    });
    return { divisionId: input.divisionId, teamEntryId: entry.id, name };
  });
}
