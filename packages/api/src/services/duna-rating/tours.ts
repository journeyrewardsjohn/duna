/**
 * Which tier a professional tour is, for the onboarding prior.
 *
 * Interim lookup: the pro-tour catalog (`@duna/core/volleyball/pro-tours`,
 * with `strongestProTourTier`) lands with the onboarding work and replaces
 * this file. Unknown tour ids carry no tier, so the prior falls back to the
 * semi-pro start.
 */
import type { DunaRatingTourTier } from "@duna/core/volleyball/duna-rating";

const tierRank: Readonly<Record<DunaRatingTourTier, number>> = {
  elite: 3,
  pro: 2,
  "semi-pro": 1,
};

const TOUR_TIERS: Readonly<Record<string, DunaRatingTourTier>> = {
  "fivb-beach-pro-tour-elite16": "elite",
  "fivb-beach-pro-tour-challenge": "pro",
  "fivb-beach-pro-tour-futures": "semi-pro",
  "avp-pro": "elite",
  "avp-league": "elite",
  "avp-next": "semi-pro",
};

export function tourTierOf(
  tourIds: readonly string[],
): DunaRatingTourTier | null {
  let best: DunaRatingTourTier | null = null;
  for (const tourId of tourIds) {
    const tier = TOUR_TIERS[tourId];
    if (tier && (!best || tierRank[tier] > tierRank[best])) best = tier;
  }
  return best;
}
