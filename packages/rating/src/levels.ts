/**
 * Duna Rating levels in the engine: where a player starts before results
 * speak, the floor verified competition guarantees, and how an event maps to
 * a level. The numbers live in `@duna/core` (`dunaRatingLevelPriors`), the
 * one table the onboarding summary also reads.
 *
 * A level prior is a starting point with a wide uncertainty, never a result:
 * the replay moves everyone from there, so the top of the world is earned
 * from match data, not assigned.
 */
import {
  dunaRatingLevelPriors,
  dunaRatingLevels,
  dunaRatingStartingPrior,
  dunaRatingUnknownEntry,
  type DunaRatingLevel,
  type DunaRatingStartingAnswers,
  type DunaRatingStartingPrior,
} from "@duna/core/volleyball/duna-rating";
import {
  confidenceFromPhi,
  createInitialRating,
  displayFromMu,
  muFromDisplay,
  type RatingState,
} from "./index";

export const competitionLevels = dunaRatingLevels;
export type CompetitionLevel = DunaRatingLevel;
export const competitionLevelPriors = dunaRatingLevelPriors;
export const unknownEntryPrior = dunaRatingUnknownEntry;

const levelRank: Readonly<Record<CompetitionLevel, number>> = {
  elite: 6,
  pro: 5,
  "semi-pro": 4,
  collegiate: 3,
  "local-tournament": 2,
  pickup: 1,
  new: 0,
};

export function higherCompetitionLevel(
  left: CompetitionLevel | undefined,
  right: CompetitionLevel | undefined,
): CompetitionLevel | undefined {
  if (!left) return right;
  if (!right) return left;
  return levelRank[left] >= levelRank[right] ? left : right;
}

export function verifiedFloorForLevel(
  level: CompetitionLevel | undefined,
): number | undefined {
  return level ? competitionLevelPriors[level].verifiedFloor : undefined;
}

/**
 * A player's first rating when they enter the pool through verified
 * competition at `level`: that level's prior, held at its floor.
 */
export function ratingForVerifiedLevel(input: {
  readonly playerId: string;
  readonly level: CompetitionLevel;
}): RatingState {
  const prior = competitionLevelPriors[input.level];
  return createInitialRating({
    playerId: input.playerId,
    mu: muFromDisplay(prior.display),
    phi: prior.phi,
    ...(prior.verifiedFloor === undefined
      ? {}
      : { floorDisplay: prior.verifiedFloor }),
  });
}

/** A player's first rating when nothing is known about them. */
export function ratingForUnknownEntry(playerId: string): RatingState {
  return createInitialRating({
    playerId,
    mu: muFromDisplay(unknownEntryPrior.display),
    phi: unknownEntryPrior.phi,
  });
}

const QUALIFIER_ROUND = /^(q\d|cq|ll)|qualif/i;
const ELITE_TITLE =
  /elite ?16|bpt elite|world champ|olympi|avp (gold|heritage|pro series)/i;
const PRO_TITLE = /challenge|world tour|\bwcq\b|olyqu|continental cup/i;
const SEMI_PRO_TITLE = /futures?\b|avp next|national tour|\bnvl\b/i;
const COLLEGIATE_TITLE = /\bncaa\b|collegiate|college|university|\bnaia\b/i;
const LOCAL_TITLE = /avp america|\bcoed\b|\bopen\b|amateur/i;

function demoteForQualifier(level: CompetitionLevel): CompetitionLevel {
  if (level === "elite") return "pro";
  if (level === "pro") return "semi-pro";
  return level;
}

/**
 * Maps an imported result's event to a competition level. Rules, first match
 * wins, then a qualifying round drops elite to pro and pro to semi-pro:
 *
 * 1. The event's own category (FIVB: Elite, Challenger, Future, OlyQu, WCQ;
 *    AVP League; AVP double-elimination main draws).
 * 2. The event title (Elite16, BPT Elite, World Championships, Olympics → elite;
 *    Challenge, world tour → pro; Futures, AVP Next, national tours →
 *    semi-pro; NCAA and college → collegiate).
 * 3. The source: bvbinfo and AVP sources record professional main draws
 *    (elite). Then titles naming AVP America, an open or coed → local
 *    tournaments. Then the FIVB feed defaults to pro, volleyball-life to local.
 * 4. The verification it was imported with: professional → pro,
 *    amateur → local tournaments.
 *
 * Returns undefined for a result that carries no level (a Duna-native match):
 * those players enter at their profile prior instead.
 */
export function competitionLevelForEvent(input: {
  readonly source?: string | null;
  readonly title?: string | null;
  readonly category?: string | null;
  readonly roundLabel?: string | null;
  readonly verification?: string | null;
}): CompetitionLevel | undefined {
  const category = (input.category ?? "").trim().toLowerCase();
  const title = input.title ?? "";
  const source = (input.source ?? "").toLowerCase();
  const level = ((): CompetitionLevel | undefined => {
    if (category === "elite" || category.startsWith("avp league")) {
      return "elite";
    }
    if (category === "double elimination") return "elite";
    if (["challenger", "challenge", "olyqu", "wcq"].includes(category)) {
      return "pro";
    }
    if (category === "future" || category === "futures") return "semi-pro";
    if (ELITE_TITLE.test(title)) return "elite";
    if (PRO_TITLE.test(title)) return "pro";
    if (SEMI_PRO_TITLE.test(title)) return "semi-pro";
    if (COLLEGIATE_TITLE.test(title)) return "collegiate";
    // bvbinfo and the AVP feeds record professional main draws, whose
    // titles are often just "<City> Open".
    if (source === "bvbinfo" || source.startsWith("avp")) return "elite";
    if (LOCAL_TITLE.test(title)) return "local-tournament";
    if (source.startsWith("fivb")) return "pro";
    if (source === "volleyball-life") return "local-tournament";
    if (input.verification === "imported-professional") return "pro";
    if (input.verification === "imported-amateur") return "local-tournament";
    return undefined;
  })();
  if (!level) return undefined;
  return QUALIFIER_ROUND.test((input.roundLabel ?? "").trim())
    ? demoteForQualifier(level)
    : level;
}

export type ProfilePriorInput = DunaRatingStartingAnswers;
export type ProfilePrior = DunaRatingStartingPrior;

/** The starting prior an onboarding profile implies (see `@duna/core`). */
export const profilePrior = dunaRatingStartingPrior;

/**
 * Applies an onboarding prior. With no confirmed results the prior becomes
 * the rating; with a few results it pulls the rating part of the way, less
 * with every result; once results are plentiful it changes nothing. A
 * verified floor always holds.
 */
export function applyProfilePrior(input: {
  readonly state: RatingState;
  readonly prior: ProfilePrior;
  readonly sparseThreshold?: number;
}): RatingState {
  const threshold = Math.max(1, input.sparseThreshold ?? 12);
  const { state, prior } = input;
  const priorMu = muFromDisplay(prior.display);
  const floorMu =
    state.floorDisplay === undefined
      ? -Infinity
      : muFromDisplay(state.floorDisplay);
  if (state.ratedMatches === 0) {
    const mu = Math.max(priorMu, floorMu);
    return {
      ...state,
      mu,
      phi: prior.phi,
      display: displayFromMu(mu),
      confidence: confidenceFromPhi(prior.phi),
    };
  }
  const weight = 0.5 * Math.max(0, 1 - state.ratedMatches / threshold);
  if (weight <= 0) return state;
  const mu = Math.max(state.mu * (1 - weight) + priorMu * weight, floorMu);
  return { ...state, mu, display: displayFromMu(mu) };
}

/**
 * Whole levels (3 through 7) a rating crossed on its way up. A drop never
 * counts; the caller keeps each level to one celebration per person.
 */
export function wholeLevelsCrossedUpward(
  beforeDisplay: number,
  afterDisplay: number,
): readonly number[] {
  const crossed: number[] = [];
  for (let level = 3; level <= 7; level += 1) {
    if (beforeDisplay < level && afterDisplay >= level) crossed.push(level);
  }
  return crossed;
}

export interface RatingAccuracy {
  readonly confidence: RatingState["confidence"];
  readonly confirmedResults: number;
  /** Roughly how far the true level could be either side, in display points. */
  readonly plusOrMinus: number;
}

/** The "how sure are we" signal players see next to their Duna Rating. */
export function ratingAccuracy(state: {
  readonly phi: number;
  readonly ratedMatches: number;
}): RatingAccuracy {
  return {
    confidence: confidenceFromPhi(state.phi),
    confirmedResults: state.ratedMatches,
    plusOrMinus: Math.round(((1.96 * state.phi) / 400) * 10) / 10,
  };
}
