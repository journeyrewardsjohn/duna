/** A club's own page about one player, from the staff side. */
import {
  clubPlayerProfiles,
  getDatabase,
  getTransactionalDatabase,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import type {
  ClubProfile,
  clubProfileAskInputSchema,
  clubProfileLeftInputSchema,
  clubProfileSaveInputSchema,
} from "../../contracts/club-profiles";
import {
  audit,
  badRequest,
  conflict,
  forbidden,
  isTrainingManager,
  notFound,
  type TrainingContext,
} from "../training-programs/shared";
import {
  isEmptyContent,
  loadClubPeople,
  loadClubs,
  loadFields,
  loadTeams,
  loadValues,
  lockFields,
  lockProfile,
  mayWriteProfiles,
  profileView,
  publicContent,
  requireClubPlayer,
  writeAnswers,
} from "./shared";

const LEFT = "They left the club, so this page can be read but not changed.";

export async function staffProfile(
  context: TrainingContext,
  personId: string,
): Promise<ClubProfile> {
  await requireClubPlayer(context, personId);
  const [clubs, persons, fields, teams, [row]] = await Promise.all([
    loadClubs([context.organizationId]),
    loadClubPeople([personId]),
    loadFields([context.organizationId]),
    loadTeams(context.organizationId, [personId], context.now),
    getDatabase()
      .select()
      .from(clubPlayerProfiles)
      .where(
        and(
          eq(clubPlayerProfiles.organizationId, context.organizationId),
          eq(clubPlayerProfiles.personId, personId),
        ),
      ),
  ]);
  const club = clubs.get(context.organizationId);
  const person = persons.get(personId);
  if (!club || !person) notFound("This person was not found in your club.");
  const values = row ? await loadValues([row.id]) : undefined;
  return profileView({
    club,
    person,
    row,
    fields,
    values: row ? values?.get(row.id) : undefined,
    teams: teams.get(personId),
    reader: "staff",
    canAnswer: false,
    canEdit: mayWriteProfiles(context.actor),
  });
}

export async function saveProfile(
  context: TrainingContext,
  input: z.output<typeof clubProfileSaveInputSchema>,
): Promise<ClubProfile> {
  if (!mayWriteProfiles(context.actor)) {
    forbidden("Only coaches and managers can change a club profile.");
  }
  await requireClubPlayer(context, input.personId);
  const values = {
    jerseyNumber: input.jerseyNumber,
    position: input.position || null,
    headline: input.headline || null,
    photoUrl: input.photoUrl,
    filmUrl: input.filmUrl,
    updatedAt: context.now,
  };
  await getTransactionalDatabase().transaction(async (tx) => {
    const fields = await lockFields(tx, context.organizationId);
    const row = await lockProfile(tx, context.organizationId, input.personId, {
      now: context.now,
    });
    if (row!.leftAt) conflict(LEFT);
    await tx
      .update(clubPlayerProfiles)
      .set(values)
      .where(eq(clubPlayerProfiles.id, row!.id));
    await writeAnswers(tx, {
      profileId: row!.id,
      fields,
      filledBy: "staff",
      answers: input.answers,
      actorPersonId: context.actor.personId,
      now: context.now,
    });
    await audit(tx, context, {
      action: "club-profile.saved",
      entityType: "club-player-profile",
      entityId: row!.id,
      after: { ...values, answers: input.answers },
      reason: "Changed a player's club profile",
    });
  });
  return staffProfile(context, input.personId);
}

/** Asks the family for a yes to exactly what the page says now. */
export async function askToShare(
  context: TrainingContext,
  input: z.output<typeof clubProfileAskInputSchema>,
): Promise<ClubProfile> {
  if (!isTrainingManager(context.actor)) {
    forbidden("Only an owner or a manager can ask to show a player publicly.");
  }
  await requireClubPlayer(context, input.personId);
  await getTransactionalDatabase().transaction(async (tx) => {
    const fields = await lockFields(tx, context.organizationId);
    const row = await lockProfile(tx, context.organizationId, input.personId);
    if (!row) badRequest("Fill in the page first.");
    if (row.leftAt) conflict(LEFT);
    const values = await loadValues([row.id], tx);
    const teams = await loadTeams(
      context.organizationId,
      [input.personId],
      context.now,
      tx,
    );
    const asked = publicContent(
      row,
      fields,
      values.get(row.id),
      teams.get(input.personId) ?? [],
    );
    if (isEmptyContent(asked)) {
      badRequest("There is nothing to show yet. Fill in the page first.");
    }
    await tx
      .update(clubPlayerProfiles)
      .set({ asked, askedAt: context.now, updatedAt: context.now })
      .where(eq(clubPlayerProfiles.id, row.id));
    await audit(tx, context, {
      action: "club-profile.share.asked",
      entityType: "club-player-profile",
      entityId: row.id,
      after: asked,
      reason: "Asked the family to show this profile on the website",
    });
  });
  log.info("club-profiles.share.asked", {
    organizationId: context.organizationId,
  });
  return staffProfile(context, input.personId);
}

/** Leaving takes the page off the website; coming back starts private. */
export async function setLeft(
  context: TrainingContext,
  input: z.output<typeof clubProfileLeftInputSchema>,
): Promise<ClubProfile> {
  if (!isTrainingManager(context.actor)) {
    forbidden("Only an owner or a manager can say a player left.");
  }
  await requireClubPlayer(context, input.personId);
  await getTransactionalDatabase().transaction(async (tx) => {
    const row = await lockProfile(tx, context.organizationId, input.personId);
    if (!row) notFound("This player has no club profile yet.");
    if (Boolean(row.leftAt) === input.left) return;
    await tx
      .update(clubPlayerProfiles)
      .set({
        leftAt: input.left ? context.now : null,
        asked: null,
        askedAt: null,
        shared: null,
        sharedAt: null,
        declinedAt: null,
        updatedAt: context.now,
      })
      .where(eq(clubPlayerProfiles.id, row.id));
    await audit(tx, context, {
      action: input.left ? "club-profile.left" : "club-profile.returned",
      entityType: "club-player-profile",
      entityId: row.id,
      reason: input.left ? "The player left the club" : "The player is back",
    });
  });
  return staffProfile(context, input.personId);
}
