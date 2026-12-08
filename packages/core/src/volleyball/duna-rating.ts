/**
 * The one source of truth for Duna Rating starting levels.
 *
 * The rating engine (`@duna/rating`) starts players from this table and the
 * onboarding summary shows the same numbers, so what a player is told is
 * exactly what gets applied. The public scale runs 1–8.
 */

/** A Duna Rating at or above this is professional level. */
export const DUNA_RATING_PRO_THRESHOLD = 6;

/**
 * A player with no confirmed result for this long is shown as inactive and
 * marked inactive. They keep their profile, their rating and their place in
 * the Duna rankings (ranked at their rating as it reads today).
 */
export const DUNA_RATING_INACTIVE_MONTHS = 24;

function monthsBetween(from: Date, to: Date): number {
  return (
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (to.getUTCMonth() - from.getUTCMonth()) -
    (to.getUTCDate() < from.getUTCDate() ? 1 : 0)
  );
}

/** True once the last confirmed result is 24 months or more ago. */
export function isDunaRatingInactive(
  lastResultAt: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!lastResultAt) return false;
  const last = new Date(lastResultAt);
  if (!Number.isFinite(last.getTime())) return false;
  return monthsBetween(last, now) >= DUNA_RATING_INACTIVE_MONTHS;
}

/** "Last played Mar 2023", or undefined without a confirmed result. */
export function dunaRatingLastPlayed(
  lastResultAt: string | Date | null | undefined,
): string | undefined {
  if (!lastResultAt) return undefined;
  const last = new Date(lastResultAt);
  if (!Number.isFinite(last.getTime())) return undefined;
  const month = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(last);
  return `Last played ${month}`;
}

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
}

export const dunaRatingLevelPriors: Readonly<
  Record<DunaRatingLevel, DunaRatingLevelPrior>
> = {
  elite: {
    label: "Elite professional",
    display: 7,
    phi: 200,
  },
  pro: {
    label: "Professional tour",
    display: 6.5,
    phi: 210,
  },
  "semi-pro": {
    label: "Semi-pro or national tour",
    display: 6,
    phi: 220,
  },
  collegiate: {
    label: "Collegiate",
    display: 5,
    phi: 240,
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
 * The starting Duna Rating an onboarding profile implies. It is a starting
 * point only: results replace it as they arrive.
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

/**
 * How the Duna Rating works, in plain words. Served by the MCP
 * `get_rating_methodology` tool and summarised on the public rating page.
 */
export const dunaRatingMethodology = {
  version: "duna-rating-2.2",
  scale:
    "One number from 1 to 8 for beach doubles. About 1–2 is new to the game, 2–3 pickup, 3–4 local tournaments, 4–6 collegiate, and 6 and above professional. The best players in the world sit near 7–8.",
  sections: [
    {
      heading: "Where you start",
      body: "Before any result, a rating starts from the level you compete at: elite professional 7, professional tour 6.5, semi-pro or national tour 6, collegiate about 5, local tournaments about 3.5, pickup about 2.5, new about 1.5. A start is a best guess with wide uncertainty, not a result.",
    },
    {
      heading: "Verified results set the level",
      body: "Imported tournament results carry the level of the event they were played at (for example an Elite16 or AVP main draw is elite, a qualifier one step lower). Players first enter at that level, and the ratings then spread out by results, so the top of the world is earned from matches, not assigned. A level is only a starting point: results alone decide where anyone ends up.",
    },
    {
      heading: "Professional main draws",
      body: "Reaching the main draw of a professional event (past its qualifier) is evidence of level: each new main-draw event adds 0.05 to a rating, once per event and 0.3 at most. Playing in qualifiers adds nothing beyond the results themselves. It is a one-time step, not a floor: results move the rating from there in either direction.",
    },
    {
      heading: "Every match is evidence",
      body: "Each confirmed match compares the result with what the ratings expected, in the same units: half of the result is the win, compared with the chance of winning; half is the share of points won, compared with the share teams that far apart usually take (about 59 to 41 for a full level's gap). So taking more points than expected counts for a team even in a loss, a win with fewer points than expected counts for less, and a lopsided score moves a rating more than a close one. The weaker partner carries more of the team's share, and the same teams meeting again soon count for less. Each match counts once, even when it was imported from more than one source, and partners who are rated the same share a result equally.",
    },
    {
      heading: "How sure we are",
      body: "Every rating carries its uncertainty. Early matches move a rating a lot; it settles as confirmed results grow, shown as Provisional, Developing, Reliable or Locked with the number of confirmed results. A settled rating can gain at most 0.35 in a week; a provisional one is free to find its level.",
    },
    {
      heading: "Time away",
      body: "A year or two without results barely changes how well someone plays; three to five years does. For the first 12 months after a player's last confirmed result nothing changes. From 12 to 36 months the number stays the same but the rating becomes less certain, so its confidence steps down and the first matches back move it more. From 36 months the rating also eases down by 0.1 a year, at most 0.6 in all. Ageing alone never hides a rating. A player with no confirmed result in 24 months is marked inactive. Everyone with a Duna Rating stays in the Duna rankings, ranked by their rating as it reads today, so time away shows in the order.",
    },
    {
      heading: "Corrections",
      body: "A result counts once both sides confirm it or it comes from a verified source. If a result is disputed or corrected later, every rating is replayed from the corrected history and everyone involved is told how their rating moved.",
    },
    {
      heading: "Tested before it ships",
      body: "Every change to the model is checked by a walk-forward backtest that predicts each match before learning from it. A new model must predict at least as well as the one it replaces.",
    },
  ],
} as const;
