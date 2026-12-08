/**
 * Duna Rating levels in the engine: where a player starts before results
 * speak, and how an event maps to a level. The numbers live in `@duna/core` (`dunaRatingLevelPriors`), the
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

/**
 * A player's first rating when they enter the pool through verified
 * competition at `level`: that level's prior. Results decide from there.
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

/** Q1, CQ, LL (lucky loser) and "Qualification" rounds are the qualifier. */
export function isQualifierRound(roundLabel: string | null | undefined) {
  return QUALIFIER_ROUND.test((roundLabel ?? "").trim());
}
const ELITE_TITLE =
  /elite ?16|bpt elite|beach elite|world champ|olympi|\bheritage\b|avp (gold|pro series)|avp league(?!.*qualifier)/i;
const PRO_TITLE =
  /\bcontender\b|\bchallenge\b|\bfivb\b|beach pro tour|\bwcq\b|olyqu|continental cup/i;
const SEMI_PRO_TITLE = /futures?\b|avp ?next|national tour|\bnvl\b/i;
const COLLEGIATE_TITLE = /\bncaa\b|collegiate|college|university|\bnaia\b/i;

/**
 * The legacy archive names professional tour stops by their host city alone
 * ("Gstaad", "The Hague", "Torquay") and amateur events descriptively ("Blue
 * Sky Adult April '25", "Fudpucker 4 Player Coed A & M/W Open"). A bare place
 * name (letters only, at most three words, no event words) is a tour stop.
 */
const AMATEUR_WORDS =
  /\b(adult|coed|open|player|players|juniors?|youth|kids|league|clinic|classic|series|tournament|big money|america|stay|play|charity|rec|recreational|club|tryout|camp|road|street|avenue|usa)\b/i;

export function isBarePlaceName(title: string): boolean {
  const trimmed = title.trim();
  if (!/^[\p{L}\uFFFD][\p{L}\uFFFD' .-]*$/u.test(trimmed)) return false;
  if (trimmed.split(/\s+/).length > 3) return false;
  return !AMATEUR_WORDS.test(trimmed);
}

const LEGACY_ARCHIVE = "duna-legacy-archive";

/** Sources that publish professional tour results themselves. */
function isProFeed(source: string): boolean {
  return (
    source === "bvbinfo" ||
    source.startsWith("avp") ||
    source.startsWith("fivb")
  );
}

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
 * 2. A title that names the tour: Elite16, BPT Elite, World Championships,
 *    Olympics and AVP main-tour (Heritage, Gold, Pro Series, League) events
 *    are elite; Challenge, AVP Contender and FIVB events are pro; Futures,
 *    AVP Next and national tours are semi-pro; NCAA and college are
 *    collegiate. Other AVP-branded events (America, Big Money, Stay & Play,
 *    Juniors) are not identified as professional.
 * 3. A professional feed (bvbinfo, AVP, FIVB) records professional draws:
 *    bvbinfo and AVP are elite, FIVB pro.
 * 4. Any other source (the legacy archive, volleyball-life): professional
 *    only when the event is positively identified as a pro tour stop: a
 *    professional feed lists an event of the same name
 *    (`corroboratedProEvent`), or the legacy archive names it by a bare host
 *    city, its convention for tour stops (`isBarePlaceName`). Otherwise local
 *    tournaments. A source's own "professional" flag is not enough.
 * 5. With no import record at all, the match's own verification decides:
 *    imported-professional is pro, imported-amateur local.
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
  /** A professional feed lists an event with this title. */
  readonly corroboratedProEvent?: boolean;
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
    if (SEMI_PRO_TITLE.test(title)) return "semi-pro";
    if (PRO_TITLE.test(title)) return "pro";
    if (COLLEGIATE_TITLE.test(title)) return "collegiate";
    if (source === "bvbinfo" || source.startsWith("avp")) return "elite";
    if (source.startsWith("fivb")) return "pro";
    if (source) {
      const tourStop =
        input.corroboratedProEvent ||
        (source === LEGACY_ARCHIVE && isBarePlaceName(title));
      return tourStop ? "pro" : "local-tournament";
    }
    if (input.verification === "imported-professional") return "pro";
    if (input.verification === "imported-amateur") return "local-tournament";
    return undefined;
  })();
  if (!level) return undefined;
  return isQualifierRound(input.roundLabel) ? demoteForQualifier(level) : level;
}

/** Normalised event name for matching across sources. */
export function proEventKey(title: string | null | undefined): string {
  return (title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export { isProFeed };

export type ProfilePriorInput = DunaRatingStartingAnswers;
export type ProfilePrior = DunaRatingStartingPrior;

/** The starting prior an onboarding profile implies (see `@duna/core`). */
export const profilePrior = dunaRatingStartingPrior;

/**
 * Applies an onboarding prior. With no confirmed results the prior becomes
 * the rating; with a few results it pulls the rating part of the way, less
 * with every result; once results are plentiful it changes nothing.
 */
export function applyProfilePrior(input: {
  readonly state: RatingState;
  readonly prior: ProfilePrior;
  readonly sparseThreshold?: number;
}): RatingState {
  const threshold = Math.max(1, input.sparseThreshold ?? 12);
  const { state, prior } = input;
  const priorMu = muFromDisplay(prior.display);
  if (state.ratedMatches === 0) {
    const mu = priorMu;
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
  const mu = state.mu * (1 - weight) + priorMu * weight;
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
