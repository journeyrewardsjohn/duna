/**
 * Accepting or declining a place on a team, when the club's published list
 * asks families for an answer.
 *
 * A family declining over cost or travel is shown the lower team the club
 * chose, only while it has room. Taking it is one step with the decline:
 * both lists are locked and the room counted again, so either the family
 * ends on the lower team or nothing changes and they keep their first place
 * (model `TeamInvitation` in docs/state-machines/tla). Once the answer-by
 * time has passed only staff change a place.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  people,
  trainingProgramParticipants,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeamSets,
  trainingTeams,
} from "@duna/db";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type {
  trainingTeamsDeclineInputSchema,
  trainingTeamsRevealSchema,
  trainingTeamsStepDownInputSchema,
  trainingTeamsStepDownSchema,
} from "../../contracts/training-teams";
import type { ApiActor } from "../../context";
import { syncProgramTeams } from "../club-teams/program-teams";
import {
  activateParticipants,
  recordChange,
  type SetRow,
} from "./draft-service";
import { answeringClosed, programOffering } from "./invitation-read";
import { buildTeamPage, openResult } from "./player-service";
import {
  audit,
  conflict,
  followedPeople,
  forbidden,
  notFound,
  type Reader,
  type Transaction,
} from "./shared";

export interface AnswerContext {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}
type Reveal = z.infer<typeof trainingTeamsRevealSchema>;
type ResultRow = typeof trainingTeamResults.$inferSelect;
type TeamRow = typeof trainingTeams.$inferSelect;

const FULL =
  "That team filled up a moment ago. You still have your first place.";

/** The result, when the caller may answer it: an adult for themself or a junior. */
async function resultToAnswer(
  actor: ApiActor,
  resultId: string,
): Promise<ResultRow> {
  const mine = await followedPeople(actor);
  const [row] = await getDatabase()
    .select({ result: trainingTeamResults, isMinor: people.isMinor })
    .from(trainingTeamResults)
    .innerJoin(people, eq(people.id, trainingTeamResults.personId))
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamResults.setId),
    )
    .where(
      and(
        eq(trainingTeamResults.id, resultId),
        inArray(trainingTeamResults.personId, mine),
        eq(trainingTeamResults.visible, true),
        isNull(trainingTeamResults.withdrawnAt),
        eq(trainingTeamSets.status, "published"),
      ),
    );
  if (!row || !row.result.answer) notFound("This invitation was not found.");
  if (row.isMinor && row.result.personId === actor.personId) {
    forbidden("Ask your parent or guardian to answer this.");
  }
  return row.result;
}

/** Locks the lists in one order for everyone, so two answers never deadlock. */
async function lockSets(
  tx: Transaction,
  setIds: readonly string[],
): Promise<Map<string, SetRow>> {
  const rows = await tx
    .select()
    .from(trainingTeamSets)
    .where(inArray(trainingTeamSets.id, [...new Set(setIds)]))
    .orderBy(asc(trainingTeamSets.id))
    .for("update");
  return new Map(rows.map((row) => [row.id, row]));
}

/** Read again under the lock: staff may have moved or removed the player. */
async function pendingResult(
  tx: Transaction,
  resultId: string,
  set: SetRow | undefined,
  now: Date,
): Promise<ResultRow & { teamId: string }> {
  const [result] = await tx
    .select()
    .from(trainingTeamResults)
    .where(eq(trainingTeamResults.id, resultId));
  if (!result || !set || result.withdrawnAt || !result.teamId) {
    notFound("This invitation was not found.");
  }
  if (result.answer !== "pending") {
    conflict("This was already answered. Ask the club if it should change.");
  }
  if (answeringClosed(set.answerBy, now)) {
    conflict("The time to answer has passed. Ask the club about this place.");
  }
  return { ...result, teamId: result.teamId };
}

/** After an answer: the lists moved on, and so do the club's teams. */
async function bumpVersions(
  tx: Transaction,
  setIds: readonly string[],
  now: Date,
  actorPersonId: string,
) {
  await tx
    .update(trainingTeamSets)
    .set({ version: sql`${trainingTeamSets.version} + 1`, updatedAt: now })
    .where(inArray(trainingTeamSets.id, [...new Set(setIds)]));
  for (const setId of new Set(setIds)) {
    await syncProgramTeams(tx, setId, { now, actorPersonId });
  }
}

const scope = (context: AnswerContext, organizationId: string) => ({
  ...context,
  organizationId,
});

export async function acceptInvitation(
  context: AnswerContext,
  resultId: string,
): Promise<Reveal> {
  const { actor, now } = context;
  const found = await resultToAnswer(actor, resultId);
  if (found.answer !== "accepted") {
    await getTransactionalDatabase().transaction(async (tx) => {
      const set = (await lockSets(tx, [found.setId])).get(found.setId);
      const result = await pendingResult(tx, resultId, set, now);
      await tx
        .update(trainingTeamResults)
        .set({
          answer: "accepted",
          answeredAt: now,
          answeredByPersonId: actor.personId,
          updatedAt: now,
        })
        .where(eq(trainingTeamResults.id, result.id));
      await activateParticipants(tx, set!.programId, [result.personId], now);
      const ctx = scope(context, result.organizationId);
      await recordChange({ tx, set: set! }, ctx, {
        kind: "accepted",
        teamId: result.teamId,
        personId: result.personId,
      });
      await audit(tx, ctx, {
        action: "training-teams.invitation.accept",
        entityType: "training_team_result",
        entityId: result.id,
        before: { answer: "pending" },
        after: { answer: "accepted" },
        reason: "Place on the team accepted",
      });
      await bumpVersions(tx, [result.setId], now, actor.personId);
    });
  }
  return openResult(actor, resultId, now);
}

// ------------------------------------------------------------- step down

interface StepDownTeam {
  readonly team: TeamRow;
  readonly programId: string;
  readonly placesLeft?: number;
}

/**
 * The lower team the club chose for this one, when this player could join it
 * right now: published, with room, and the player on no team of its list
 * (but the one they are declining).
 */
async function openStepDown(
  database: Reader,
  fromTeamId: string,
  personId: string,
): Promise<StepDownTeam | undefined> {
  const [from] = await database
    .select({ stepDownTeamId: trainingTeams.stepDownTeamId })
    .from(trainingTeams)
    .where(eq(trainingTeams.id, fromTeamId));
  if (!from?.stepDownTeamId) return undefined;
  const [row] = await database
    .select({ team: trainingTeams, programId: trainingTeamSets.programId })
    .from(trainingTeams)
    .innerJoin(trainingTeamSets, eq(trainingTeamSets.id, trainingTeams.setId))
    .where(
      and(
        eq(trainingTeams.id, from.stepDownTeamId),
        eq(trainingTeams.status, "active"),
        eq(trainingTeamSets.status, "published"),
      ),
    );
  if (!row) return undefined;
  const placements = await database
    .select({
      teamId: trainingTeamPlayers.teamId,
      personId: trainingTeamPlayers.personId,
    })
    .from(trainingTeamPlayers)
    .where(eq(trainingTeamPlayers.setId, row.team.setId));
  const elsewhere = placements.some(
    (item) => item.personId === personId && item.teamId !== fromTeamId,
  );
  if (elsewhere) return undefined;
  if (row.team.playerLimit === null) return row;
  const placesLeft =
    row.team.playerLimit -
    placements.filter((item) => item.teamId === row.team.id).length;
  return placesLeft > 0 ? { ...row, placesLeft } : undefined;
}

const leadsToStepDown = (reason: string) =>
  reason === "cost" || reason === "travel";

export async function readStepDown(
  actor: ApiActor,
  input: z.output<typeof trainingTeamsStepDownInputSchema>,
  now: Date,
): Promise<z.infer<typeof trainingTeamsStepDownSchema>> {
  const result = await resultToAnswer(actor, input.resultId);
  if (
    result.answer !== "pending" ||
    !result.teamId ||
    !leadsToStepDown(input.reason)
  ) {
    return {};
  }
  const lower = await openStepDown(
    getDatabase(),
    result.teamId,
    result.personId,
  );
  const team = lower && (await buildTeamPage(lower.team.id, now));
  if (!team) return {};
  const offering = await programOffering(lower.programId);
  return {
    offer: {
      // Names of the players stay with the team until this one joins it.
      team: { ...team, players: [] },
      ...(lower.placesLeft !== undefined
        ? { placesLeft: lower.placesLeft }
        : {}),
      ...(offering ? { offering } : {}),
    },
  };
}

// --------------------------------------------------------------- decline

export async function declineInvitation(
  context: AnswerContext,
  input: z.output<typeof trainingTeamsDeclineInputSchema>,
): Promise<Reveal> {
  const { actor, now } = context;
  const found = await resultToAnswer(actor, input.resultId);
  if (input.takeTeamId && !leadsToStepDown(input.reason)) {
    conflict("Another team is offered when the reason is cost or travel.");
  }
  const lowerSetId = input.takeTeamId
    ? await setOfTeam(input.takeTeamId)
    : undefined;
  if (input.takeTeamId && !lowerSetId) conflict(FULL);
  await getTransactionalDatabase().transaction(async (tx) => {
    const sets = await lockSets(tx, [
      found.setId,
      ...(lowerSetId ? [lowerSetId] : []),
    ]);
    const set = sets.get(found.setId);
    const result = await pendingResult(tx, found.id, set, now);
    const lower = input.takeTeamId
      ? await openStepDown(tx, result.teamId, result.personId)
      : undefined;
    if (input.takeTeamId && lower?.team.id !== input.takeTeamId) {
      conflict(FULL);
    }
    const ctx = scope(context, result.organizationId);
    await leaveTeam(tx, set!, result, now);
    await tx
      .update(trainingTeamResults)
      .set({
        answer: "declined",
        answeredAt: now,
        answeredByPersonId: actor.personId,
        declineReason: input.reason,
        declineNote: input.note ?? null,
        steppedToTeamId: lower?.team.id ?? null,
        updatedAt: now,
      })
      .where(eq(trainingTeamResults.id, result.id));
    await recordChange({ tx, set: set! }, ctx, {
      kind: "declined",
      teamId: result.teamId,
      personId: result.personId,
    });
    if (lower) {
      await joinTeam(tx, sets.get(lower.team.setId)!, lower, result, ctx);
    }
    await audit(tx, ctx, {
      action: "training-teams.invitation.decline",
      entityType: "training_team_result",
      entityId: result.id,
      before: { answer: "pending", teamId: result.teamId },
      after: {
        answer: "declined",
        reason: input.reason,
        steppedToTeamId: lower?.team.id ?? null,
      },
      reason: "Place on the team declined",
    });
    await bumpVersions(tx, [...sets.keys()], now, actor.personId);
  });
  return openResult(actor, input.resultId, now);
}

async function setOfTeam(teamId: string): Promise<string | undefined> {
  const [team] = await getDatabase()
    .select({ setId: trainingTeams.setId })
    .from(trainingTeams)
    .where(eq(trainingTeams.id, teamId));
  return team?.setId;
}

async function leaveTeam(
  tx: Transaction,
  set: SetRow,
  result: ResultRow,
  now: Date,
) {
  await tx
    .delete(trainingTeamPlayers)
    .where(
      and(
        eq(trainingTeamPlayers.setId, set.id),
        eq(trainingTeamPlayers.personId, result.personId),
      ),
    );
  // Someone already training in the program stays in it.
  await tx
    .update(trainingProgramParticipants)
    .set({ status: "removed", updatedAt: now })
    .where(
      and(
        eq(trainingProgramParticipants.programId, set.programId),
        eq(trainingProgramParticipants.personId, result.personId),
        eq(trainingProgramParticipants.status, "invited"),
      ),
    );
}

/**
 * The lower place, accepted. In the same list the person has one result, so
 * it now stands for the lower team; in another program's list they get (or
 * reopen) a result of their own there.
 */
async function joinTeam(
  tx: Transaction,
  set: SetRow,
  lower: StepDownTeam,
  from: ResultRow,
  ctx: ReturnType<typeof scope>,
) {
  const { now, actor } = ctx;
  await tx.insert(trainingTeamPlayers).values({
    teamId: lower.team.id,
    setId: set.id,
    personId: from.personId,
    addedByPersonId: actor.personId,
    createdAt: now,
    updatedAt: now,
  });
  const accepted = {
    outcome: "made",
    teamId: lower.team.id,
    visible: true,
    withdrawnAt: null,
    openedAt: now,
    answer: "accepted",
    answeredAt: now,
    answeredByPersonId: actor.personId,
    declineReason: null,
    declineNote: null,
    steppedToTeamId: null,
    updatedAt: now,
  };
  await tx
    .insert(trainingTeamResults)
    .values({
      ...accepted,
      setId: set.id,
      organizationId: from.organizationId,
      personId: from.personId,
      notifiedAt: now,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: [trainingTeamResults.setId, trainingTeamResults.personId],
      set: accepted,
    });
  await activateParticipants(tx, lower.programId, [from.personId], now);
  await recordChange({ tx, set }, ctx, {
    kind: "accepted",
    teamId: lower.team.id,
    fromTeamId: from.teamId,
    personId: from.personId,
  });
}
