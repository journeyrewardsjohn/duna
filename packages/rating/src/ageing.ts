/**
 * Inactivity ageing: what time away from confirmed results does to a Duna
 * Rating. In beach volleyball a year or two away barely changes ability;
 * three to five years does.
 *
 * - Up to `graceDays` since the last confirmed result: nothing changes.
 * - After that, uncertainty grows with time the way Glicko's does
 *   (phi² + c² per year), so the confidence label steps down and the first
 *   matches back move the rating more. The number shown stays the same, and
 *   ageing alone never makes a rating provisional (which would hide it).
 * - From `decayStartDays`, the rating also eases down by `decayPerYear`,
 *   never more than `maxDecay` in total.
 *
 * Ageing is a pure function of the state at the last result and the time
 * since: it is applied when a rating is read and when a returning player's
 * next result is rated, so nothing needs a nightly job, and applying it to
 * the same stored state always gives the same answer.
 */
import {
  confidenceFromPhi,
  displayFromMu,
  muFromDisplay,
  type RatingState,
} from "./index";

export interface RatingAgeingConfig {
  readonly graceDays: number;
  /** Glicko's c, per year: phi² grows by c² for each year past the grace. */
  readonly phiGrowthPerYear: number;
  readonly decayStartDays: number;
  /** Display points lost per year past `decayStartDays`. */
  readonly decayPerYear: number;
  /** The most ageing can take off, in display points. */
  readonly maxDecay: number;
  /**
   * Ageing never makes a rating provisional (above 220), so an inactive
   * player keeps showing their number; it only steps down to Developing.
   */
  readonly maximumPhi: number;
}

export const defaultRatingAgeingConfig: RatingAgeingConfig = {
  graceDays: 365,
  phiGrowthPerYear: 150,
  decayStartDays: 3 * 365,
  decayPerYear: 0.1,
  maxDecay: 0.6,
  maximumPhi: 215,
};

const DAY_MS = 86_400_000;

/** Whole days between the last confirmed result and `at` (never negative). */
export function daysSinceResult(
  lastResultAt: Date | string | null | undefined,
  at: Date,
): number | undefined {
  if (!lastResultAt) return undefined;
  const last = new Date(lastResultAt).getTime();
  if (!Number.isFinite(last)) return undefined;
  return Math.max(0, (at.getTime() - last) / DAY_MS);
}

/** How much ageing has taken off and added, without applying it. */
export function ratingAgeing(
  days: number | undefined,
  config: Partial<RatingAgeingConfig> = {},
): { readonly decay: number; readonly phiGrowthSquared: number } {
  const settings = { ...defaultRatingAgeingConfig, ...config };
  if (days === undefined || days <= settings.graceDays) {
    return { decay: 0, phiGrowthSquared: 0 };
  }
  const yearsPastGrace = (days - settings.graceDays) / 365;
  const yearsPastDecay = Math.max(0, (days - settings.decayStartDays) / 365);
  return {
    decay: Math.min(settings.maxDecay, settings.decayPerYear * yearsPastDecay),
    phiGrowthSquared: settings.phiGrowthPerYear ** 2 * yearsPastGrace,
  };
}

/**
 * The rating as it stands at `at`, given the state at the last confirmed
 * result. Returns the same object when nothing has aged.
 */
export function ageRating(
  state: RatingState,
  input: {
    readonly lastResultAt: Date | string | null | undefined;
    readonly at: Date;
    readonly config?: Partial<RatingAgeingConfig>;
  },
): RatingState {
  const settings = { ...defaultRatingAgeingConfig, ...input.config };
  const { decay, phiGrowthSquared } = ratingAgeing(
    daysSinceResult(input.lastResultAt, input.at),
    settings,
  );
  if (decay === 0 && phiGrowthSquared === 0) return state;
  const phi = Math.max(
    state.phi,
    Math.min(settings.maximumPhi, Math.sqrt(state.phi ** 2 + phiGrowthSquared)),
  );
  const mu =
    decay > 0
      ? Math.max(
          muFromDisplay(1),
          state.mu - (muFromDisplay(2) - muFromDisplay(1)) * decay,
        )
      : state.mu;
  return {
    ...state,
    mu,
    phi: Math.round(phi * 10_000) / 10_000,
    display: displayFromMu(mu),
    confidence: confidenceFromPhi(phi),
  };
}

/**
 * A stored display aged to `at`: the same as `ageRating(...).display`, for
 * reads that only have the display and the last result date.
 */
export function agedDisplay(
  display: number,
  lastResultAt: Date | string | null | undefined,
  at: Date,
  config: Partial<RatingAgeingConfig> = {},
): number {
  const { decay } = ratingAgeing(daysSinceResult(lastResultAt, at), config);
  if (decay === 0) return display;
  return Math.round(Math.max(1, display - decay) * 100) / 100;
}
