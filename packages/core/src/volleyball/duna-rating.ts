/**
 * The one source of truth for Duna Rating starting levels.
 *
 * The rating engine (`@duna/rating`) starts players from this table and the
 * onboarding summary shows the same numbers, so what a player is told is
 * exactly what gets applied. The public scale runs 1–8.
 */

/** A Duna Rating at or above this is professional level. */
export const DUNA_RATING_PRO_THRESHOLD = 6;

export function isDunaRatingPro(display: number | null | undefined): boolean {
  return (
    typeof display === "number" &&
    Number.isFinite(display) &&
    display >= DUNA_RATING_PRO_THRESHOLD
  );
}

export const dunaRatingLevels = [
  "elite",
  "pro",
  "semi-pro",
  "collegiate",
  "local-tournament",
  "pickup",
  "new",
] as const;

export type DunaRatingLevel = (typeof dunaRatingLevels)[number];

export interface DunaRatingLevelPrior {
  readonly label: string;
  /** Starting Duna Rating at this level before any result. */
  readonly display: number;
  /**
   * Starting uncertainty (rating points on the internal 400-per-level
   * scale). Wide on purpose: the first results move a rating quickly.
   */
  readonly phi: number;
  /**
   * The lowest Duna Rating verified competition at this level allows.
   * Only verified evidence (imported results, world rankings) sets it; a
   * self-reported answer never does.
   */
  readonly verifiedFloor?: number;
}

export const dunaRatingLevelPriors: Readonly<
  Record<DunaRatingLevel, DunaRatingLevelPrior>
> = {
  elite: {
    label: "Elite professional",
    display: 7,
    phi: 200,
    verifiedFloor: 6,
  },
  pro: {
    label: "Professional tour",
    display: 6.5,
    phi: 210,
    verifiedFloor: 5.5,
  },
  "semi-pro": {
    label: "Semi-pro or national tour",
    display: 6,
    phi: 220,
    verifiedFloor: 5,
  },
  collegiate: {
    label: "Collegiate",
    display: 5,
    phi: 240,
    verifiedFloor: 4,
  },
  "local-tournament": { label: "Local tournaments", display: 3.5, phi: 280 },
  pickup: { label: "Pickup", display: 2.5, phi: 320 },
  new: { label: "New to the game", display: 1.5, phi: 350 },
};

/** Where someone starts when nothing at all is known about them. */
export const dunaRatingUnknownEntry = { display: 2, phi: 350 } as const;

export type DunaRatingPlayingExperience =
  "professional" | "collegiate" | "local-tournaments" | "pickup" | "not-set";

export type DunaRatingTourTier = "elite" | "pro" | "semi-pro";

export interface DunaRatingStartingAnswers {
  /** The onboarding answer to "At what level do you compete?". */
  readonly level: DunaRatingPlayingExperience;
  readonly yearsPlaying?: number | null;
  /** The strongest tier among the player's professional tours, if any. */
  readonly tourTier?: DunaRatingTourTier | null;
  /** Beach unless every tour the player named is indoor. */
  readonly discipline?: "beach" | "indoor" | null;
}

export interface DunaRatingStartingPrior {
  readonly level: DunaRatingLevel;
  readonly display: number;
  readonly phi: number;
}

/** Missing years widen the starting uncertainty. */
const MISSING_YEARS_PHI = 40;
/** How much indoor level carries to sand: an indoor pro starts near college. */
const INDOOR_TO_BEACH = 0.6;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function cappedYears(
  value: number | null | undefined,
  cap: number,
): number | undefined {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.min(cap, Math.max(0, value));
}

/**
 * The starting Duna Rating an onboarding profile implies. It is a prior
 * only: it never sets a floor, and results replace it as they arrive.
 */
export function dunaRatingStartingPrior(
  answers: DunaRatingStartingAnswers,
): DunaRatingStartingPrior {
  const at = (
    level: DunaRatingLevel,
    display: number,
    widen = 0,
  ): DunaRatingStartingPrior => ({
    level,
    display: round2(display),
    phi: Math.min(350, dunaRatingLevelPriors[level].phi + widen),
  });
  const years = (cap: number) => cappedYears(answers.yearsPlaying, cap);
  switch (answers.level) {
    case "professional": {
      const level: DunaRatingLevel = answers.tourTier ?? "semi-pro";
      const display = dunaRatingLevelPriors[level].display;
      if (answers.discipline !== "indoor") return at(level, display);
      return at("collegiate", 3 + (display - 3) * INDOOR_TO_BEACH, 60);
    }
    case "collegiate": {
      const played = years(4);
      if (played === undefined) return at("collegiate", 5, MISSING_YEARS_PHI);
      return at("collegiate", 4.8 + played * 0.1);
    }
    case "local-tournaments": {
      const played = years(4);
      if (played === undefined) {
        return at("local-tournament", 3.5, MISSING_YEARS_PHI);
      }
      return at("local-tournament", 3.4 + played * 0.2);
    }
    case "pickup": {
      const played = years(4);
      if (played === undefined) return at("pickup", 2.5, MISSING_YEARS_PHI);
      if (played === 0) return at("new", 1.5);
      return at("pickup", 2.2 + (played - 1) * 0.2);
    }
    case "not-set": {
      const played = years(1);
      if (played === 0) return at("new", 1.5);
      return {
        level: "new",
        display: dunaRatingUnknownEntry.display,
        phi: dunaRatingUnknownEntry.phi,
      };
    }
  }
}

/** Display points per unit of phi: one standard deviation either side. */
const RANGE_PER_PHI = 1 / 400;

/**
 * The starting range the onboarding summary shows: the centre is exactly
 * the rating that gets applied; the range is one standard deviation of the
 * starting uncertainty either side, kept inside 1–8.
 */
export function dunaRatingStartingRange(answers: DunaRatingStartingAnswers): {
  readonly centre: number;
  readonly low: number;
  readonly high: number;
} {
  const prior = dunaRatingStartingPrior(answers);
  const half = Math.round(prior.phi * RANGE_PER_PHI * 10) / 10;
  return {
    centre: prior.display,
    low: round2(Math.max(1, prior.display - half)),
    high: round2(Math.min(8, prior.display + half)),
  };
}
