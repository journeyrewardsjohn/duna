/**
 * What a family sees of a place that asks for their answer: the answer, how
 * long they have, what joining costs and, when they said no, the lower team
 * they took instead.
 */
import {
  catalogItems,
  catalogPrices,
  getDatabase,
  organizations,
  trainingPrograms,
  trainingTeamResults,
  trainingTeamSets,
  trainingTeams,
} from "@duna/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import type {
  trainingTeamsInvitationSchema,
  trainingTeamsOfferingSchema,
} from "../../contracts/training-teams";

export type Invitation = z.infer<typeof trainingTeamsInvitationSchema>;
type Offering = z.infer<typeof trainingTeamsOfferingSchema>;

/** After this moment only the club can change a place. */
export function answeringClosed(answerBy: Date | null, now: Date): boolean {
  return answerBy !== null && answerBy <= now;
}

/** The program's own offering, when families can open it on the club's page. */
export async function programOffering(
  programId: string,
): Promise<Offering | undefined> {
  const [item] = await getDatabase()
    .select({
      id: catalogItems.id,
      title: catalogItems.title,
      slug: catalogItems.slug,
      clubSlug: organizations.slug,
    })
    .from(trainingPrograms)
    .innerJoin(
      catalogItems,
      eq(catalogItems.id, trainingPrograms.catalogItemId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingPrograms.organizationId),
    )
    .where(
      and(
        eq(trainingPrograms.id, programId),
        eq(catalogItems.status, "active"),
        inArray(catalogItems.visibility, ["public", "members"]),
      ),
    );
  if (!item?.clubSlug) return undefined;
  const [price] = await getDatabase()
    .select({
      amountMinor: catalogPrices.amountMinor,
      currency: catalogPrices.currency,
      interval: catalogPrices.recurringInterval,
    })
    .from(catalogPrices)
    .where(
      and(
        eq(catalogPrices.catalogItemId, item.id),
        eq(catalogPrices.active, true),
        eq(catalogPrices.paymentKind, "card"),
      ),
    )
    .orderBy(asc(catalogPrices.amountMinor))
    .limit(1);
  const interval = price?.interval;
  return {
    title: item.title,
    href: `/clubs/${encodeURIComponent(item.clubSlug)}/products/${encodeURIComponent(item.slug)}`,
    ...(price && price.amountMinor !== null && price.currency
      ? { fromMinor: price.amountMinor, currency: price.currency }
      : {}),
    ...(interval === "week" || interval === "month" || interval === "year"
      ? { recurringInterval: interval }
      : {}),
  };
}

/** Undefined when the club's list does not ask for an answer. */
export async function loadInvitation(
  resultId: string,
  now: Date,
): Promise<Invitation | undefined> {
  const [row] = await getDatabase()
    .select({
      personId: trainingTeamResults.personId,
      answer: trainingTeamResults.answer,
      declineReason: trainingTeamResults.declineReason,
      steppedToTeamId: trainingTeamResults.steppedToTeamId,
      answerBy: trainingTeamSets.answerBy,
      programId: trainingTeamSets.programId,
    })
    .from(trainingTeamResults)
    .innerJoin(
      trainingTeamSets,
      eq(trainingTeamSets.id, trainingTeamResults.setId),
    )
    .where(eq(trainingTeamResults.id, resultId));
  if (!row?.answer) return undefined;
  const [offering, steppedTo] = await Promise.all([
    programOffering(row.programId),
    row.steppedToTeamId
      ? loadSteppedTo(row.steppedToTeamId, row.personId)
      : undefined,
  ]);
  return {
    answer: row.answer as Invitation["answer"],
    ...(row.answerBy ? { answerBy: row.answerBy.toISOString() } : {}),
    closed: row.answer === "pending" && answeringClosed(row.answerBy, now),
    ...(row.declineReason
      ? { declineReason: row.declineReason as Invitation["declineReason"] }
      : {}),
    ...(steppedTo ? { steppedTo } : {}),
    ...(offering ? { offering } : {}),
  };
}

async function loadSteppedTo(
  teamId: string,
  personId: string,
): Promise<Invitation["steppedTo"]> {
  const [team] = await getDatabase()
    .select({
      teamId: trainingTeams.id,
      name: trainingTeams.name,
      setId: trainingTeams.setId,
      programTitle: trainingPrograms.title,
    })
    .from(trainingTeams)
    .innerJoin(trainingTeamSets, eq(trainingTeamSets.id, trainingTeams.setId))
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .where(eq(trainingTeams.id, teamId));
  if (!team) return undefined;
  const [result] = await getDatabase()
    .select({ id: trainingTeamResults.id })
    .from(trainingTeamResults)
    .where(
      and(
        eq(trainingTeamResults.setId, team.setId),
        eq(trainingTeamResults.personId, personId),
      ),
    );
  return {
    teamId: team.teamId,
    name: team.name,
    programTitle: team.programTitle,
    ...(result ? { resultId: result.id } : {}),
  };
}
