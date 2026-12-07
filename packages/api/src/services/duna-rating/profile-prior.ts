/**
 * The `rating.profile-prior` workflow job: when a player saves their
 * onboarding answers, their Duna Rating starts from what they told us.
 *
 * - No confirmed results yet: the prior becomes the rating.
 * - A few results (fewer than 12): the projection is replayed, so the
 *   results are re-rated from the new starting point. Exact and idempotent.
 * - Plenty of results: nothing changes; results speak for themselves.
 *
 * A self-reported answer never sets a floor; only verified competition does.
 */
import { auditLog, getDatabase, ratings } from "@duna/db";
import { applyProfilePrior, ratingForUnknownEntry } from "@duna/rating";
import { and, eq } from "drizzle-orm";
import { stableHash } from "../../canonical";
import { loadProfilePriors, rebuildDunaRatingProjection } from "./projection";

const SPARSE_RESULTS = 12;

export async function applyDunaRatingProfilePrior(input: {
  readonly personId: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<{ readonly outcome: "applied" | "replayed" | "unchanged" }> {
  const database = getDatabase();
  const prior = (await loadProfilePriors([input.personId])).get(input.personId);
  if (!prior) return { outcome: "unchanged" };
  const row = await database.query.ratings.findFirst({
    where: and(
      eq(ratings.personId, input.personId),
      eq(ratings.discipline, "beach-2s"),
    ),
  });
  if (row && row.ratedMatches >= SPARSE_RESULTS)
    return { outcome: "unchanged" };
  if (row && row.ratedMatches > 0) {
    await rebuildDunaRatingProjection({
      reason:
        "A player with few results saved their competition level; their results were re-rated from it.",
      requestId: input.requestId,
      now: input.now,
    });
    return { outcome: "replayed" };
  }
  const state = applyProfilePrior({
    state: {
      ...ratingForUnknownEntry(input.personId),
      ...(row?.verifiedFloor ? { floorDisplay: row.verifiedFloor } : {}),
    },
    prior,
  });
  const values = {
    mu: state.mu,
    phi: state.phi,
    sigma: state.sigma,
    display: state.display,
    confidence: state.confidence,
    current52WeekPeak: state.display,
    ratedMatches: 0,
    weeklyPositiveDisplayGain: 0,
    weeklyGainWindowStart: input.now,
    updatedAt: input.now,
  };
  await database.batch([
    database
      .insert(ratings)
      .values({
        personId: input.personId,
        discipline: "beach-2s",
        ...values,
      })
      .onConflictDoUpdate({
        target: [ratings.personId, ratings.discipline],
        set: values,
        // A result that landed meanwhile wins over the prior.
        setWhere: eq(ratings.ratedMatches, 0),
      }),
    database.insert(auditLog).values({
      actorPersonId: input.personId,
      actorType: "system",
      action: "rating.profile-prior.applied",
      entityType: "person",
      entityId: input.personId,
      afterHash: stableHash({ level: prior.level, display: prior.display }),
      reason:
        "The player's onboarding answers set their starting Duna Rating (a prior, never a floor).",
      traceId: input.requestId,
      createdAt: input.now,
    }),
  ]);
  return { outcome: "applied" };
}
