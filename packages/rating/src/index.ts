export type RatingConfidence =
  "Provisional" | "Developing" | "Reliable" | "Locked";

export interface RatingState {
  readonly playerId: string;
  readonly mu: number;
  readonly phi: number;
  readonly sigma: number;
  readonly display: number;
  readonly confidence: RatingConfidence;
  readonly ratedMatches: number;
  readonly weeklyPositiveDisplayGain: number;
  /**
   * The lowest display verified competition allows (for example 6.0 after a
   * main draw on a professional tour). Self-reported answers never set it.
   */
  readonly floorDisplay?: number;
}

export interface SetScore {
  readonly a: number;
  readonly b: number;
}

export interface RatingPlayerInput {
  readonly state: RatingState;
  readonly partnershipSynergyMu?: number;
}

export interface RatingExplanation {
  readonly expectedWinProbability: number;
  readonly actualResult: number;
  readonly pointShare: number;
  readonly marginMultiplier: number;
  readonly responsibilityWeight: number;
  readonly verificationWeight: number;
  readonly repeatOpponentWeight: number;
  readonly preMatchPhi: number;
  readonly rawMuDelta: number;
  readonly appliedMuDelta: number;
  readonly displayDelta: number;
  readonly cappedByWeeklyGain: boolean;
  /** How far the player's own uncertainty scaled this match's movement. */
  readonly uncertaintyWeight: number;
  readonly heldByVerifiedFloor: boolean;
}

export interface RatingUpdate {
  readonly playerId: string;
  readonly before: RatingState;
  readonly after: RatingState;
  readonly explanation: RatingExplanation;
}

export interface MatchRatingResult {
  readonly expectedTeamA: number;
  readonly teamStrengthA: number;
  readonly teamStrengthB: number;
  readonly updates: readonly RatingUpdate[];
}

export interface RatingConfig {
  readonly weakLinkAlpha: number;
  /** Movement for a player at the reference uncertainty. */
  readonly baseK: number;
  /** A player at this phi moves exactly baseK; movement scales with phi². */
  readonly referencePhi: number;
  readonly minimumUncertaintyWeight: number;
  readonly maximumUncertaintyWeight: number;
  readonly weeklyDisplayGainCap: number;
  /** The weekly gain cap applies only once phi has settled to this. */
  readonly settledPhi: number;
  readonly minimumPhi: number;
  readonly repeatOpponentWindowDays: number;
}

export interface RatingPrediction {
  readonly expectedTeamA: number;
  readonly actualTeamA: 0 | 1;
}

export interface RatingCalibrationBucket {
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly predictions: number;
  readonly averageExpected: number;
  readonly observedWinRate: number;
}

export interface RatingEvaluation {
  readonly sampleSize: number;
  readonly accuracy: number;
  readonly brierScore: number;
  readonly calibration: readonly RatingCalibrationBucket[];
}

export interface ExternalRatingPrior {
  readonly source: "truvolley" | "bvbinfo" | "fivb" | "manual";
  readonly display: number;
  readonly confidence: number;
  readonly evidenceMatches?: number;
}

export const defaultRatingConfig: RatingConfig = {
  weakLinkAlpha: 0.62,
  baseK: 56,
  referencePhi: 100,
  minimumUncertaintyWeight: 0.5,
  maximumUncertaintyWeight: 3,
  weeklyDisplayGainCap: 0.35,
  settledPhi: 130,
  minimumPhi: 45,
  repeatOpponentWindowDays: 30,
};

const DISPLAY_MIN = 1;
const DISPLAY_MAX = 8;
const RECREATIONAL_ANCHOR_MU = 1500;
const RECREATIONAL_ANCHOR_DISPLAY = 3;
const MU_PER_DISPLAY_POINT = 400;

function round(value: number, digits = 8): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function displayFromMu(mu: number): number {
  if (!Number.isFinite(mu)) {
    throw new Error("mu must be finite");
  }
  return round(
    clamp(
      RECREATIONAL_ANCHOR_DISPLAY +
        (mu - RECREATIONAL_ANCHOR_MU) / MU_PER_DISPLAY_POINT,
      DISPLAY_MIN,
      DISPLAY_MAX,
    ),
    2,
  );
}

/** Glicko's scale factor: ln(10) / 400. */
const GLICKO_Q = Math.log(10) / 400;

export function confidenceFromPhi(phi: number): RatingConfidence {
  if (phi > 220) return "Provisional";
  if (phi > 130) return "Developing";
  if (phi > 65) return "Reliable";
  return "Locked";
}

export function createInitialRating(input: {
  readonly playerId: string;
  readonly mu?: number;
  readonly phi?: number;
  readonly sigma?: number;
  readonly floorDisplay?: number;
}): RatingState {
  const floorMu =
    input.floorDisplay === undefined
      ? undefined
      : muFromDisplay(input.floorDisplay);
  const mu = Math.max(input.mu ?? RECREATIONAL_ANCHOR_MU, floorMu ?? -Infinity);
  const phi = input.phi ?? 350;
  return {
    playerId: input.playerId,
    mu,
    phi,
    sigma: input.sigma ?? 0.06,
    display: displayFromMu(mu),
    confidence: confidenceFromPhi(phi),
    ratedMatches: 0,
    weeklyPositiveDisplayGain: 0,
    ...(input.floorDisplay === undefined
      ? {}
      : { floorDisplay: input.floorDisplay }),
  };
}

/** Raises (never lowers) a player's verified floor and lifts them onto it. */
export function withVerifiedFloor(
  state: RatingState,
  floorDisplay: number | undefined,
): RatingState {
  if (floorDisplay === undefined) return state;
  const floor = Math.max(state.floorDisplay ?? DISPLAY_MIN, floorDisplay);
  const mu = Math.max(state.mu, muFromDisplay(floor));
  return {
    ...state,
    mu,
    display: displayFromMu(mu),
    floorDisplay: floor,
  };
}

function teamStrength(
  team: readonly [RatingPlayerInput, RatingPlayerInput],
  weakLinkAlpha: number,
): {
  readonly mu: number;
  readonly phi: number;
  readonly responsibility: readonly [number, number];
} {
  if (weakLinkAlpha <= 0.5 || weakLinkAlpha >= 1) {
    throw new Error("weakLinkAlpha must be greater than 0.5 and below 1");
  }
  const [first, second] = team;
  const firstIsWeaker = first.state.mu <= second.state.mu;
  const weak = firstIsWeaker ? first : second;
  const strong = firstIsWeaker ? second : first;
  const synergy =
    ((first.partnershipSynergyMu ?? 0) + (second.partnershipSynergyMu ?? 0)) /
    2;
  const mu =
    weak.state.mu * weakLinkAlpha +
    strong.state.mu * (1 - weakLinkAlpha) +
    synergy;
  const phi = Math.sqrt(
    weak.state.phi ** 2 * weakLinkAlpha ** 2 +
      strong.state.phi ** 2 * (1 - weakLinkAlpha) ** 2,
  );
  return {
    mu: round(mu),
    phi: round(phi),
    responsibility: firstIsWeaker
      ? [weakLinkAlpha, 1 - weakLinkAlpha]
      : [1 - weakLinkAlpha, weakLinkAlpha],
  };
}

function g(phi: number): number {
  const scaled = phi / 173.7178;
  return 1 / Math.sqrt(1 + (3 * scaled ** 2) / Math.PI ** 2);
}

function expectedScore(
  teamMu: number,
  opponentMu: number,
  opponentPhi: number,
) {
  return 1 / (1 + 10 ** ((-g(opponentPhi) * (teamMu - opponentMu)) / 400));
}

function deriveResult(setScores: readonly SetScore[]): {
  readonly winnerA: boolean;
  readonly actualA: number;
  readonly pointShareA: number;
  readonly marginMultiplier: number;
} {
  if (setScores.length === 0) {
    throw new Error("At least one set score is required");
  }
  let setsA = 0;
  let setsB = 0;
  let pointsA = 0;
  let pointsB = 0;
  for (const set of setScores) {
    if (
      !Number.isSafeInteger(set.a) ||
      !Number.isSafeInteger(set.b) ||
      set.a < 0 ||
      set.b < 0 ||
      set.a === set.b
    ) {
      throw new Error("Set scores must be non-negative integer decisions");
    }
    if (set.a > set.b) setsA += 1;
    else setsB += 1;
    pointsA += set.a;
    pointsB += set.b;
  }
  if (setsA === setsB) {
    throw new Error("Match must have a set winner");
  }
  const totalPoints = pointsA + pointsB;
  const pointShareA = totalPoints === 0 ? 0.5 : pointsA / totalPoints;
  const winnerA = setsA > setsB;
  const binary = winnerA ? 1 : 0;
  const marginSignal = clamp((pointShareA - 0.5) * 2, -1, 1);
  const actualA = clamp(binary * 0.8 + (0.5 + marginSignal / 2) * 0.2, 0, 1);
  const marginMultiplier = 1 + Math.min(0.35, Math.abs(marginSignal) * 0.35);
  return {
    winnerA,
    actualA: round(actualA),
    pointShareA: round(pointShareA),
    marginMultiplier: round(marginMultiplier),
  };
}

export function performanceEvidenceFromSetScores(
  setScores: readonly SetScore[],
): {
  readonly actualTeamA: number;
  readonly pointShareTeamA: number;
  readonly marginMultiplier: number;
} {
  const result = deriveResult(setScores);
  return {
    actualTeamA: result.actualA,
    pointShareTeamA: result.pointShareA,
    marginMultiplier: result.marginMultiplier,
  };
}

/**
 * Glicko's information update: one result shrinks uncertainty by how much a
 * match between these strengths can tell us, so early matches settle a
 * rating quickly and later ones refine it.
 */
function nextPhi(input: {
  readonly phi: number;
  readonly opponentPhi: number;
  readonly expected: number;
  readonly evidenceWeight: number;
  readonly minimumPhi: number;
}): number {
  const gOpponent = g(input.opponentPhi);
  const information =
    GLICKO_Q ** 2 *
    gOpponent ** 2 *
    input.expected *
    (1 - input.expected) *
    clamp(input.evidenceWeight, 0, 1);
  const precision = 1 / input.phi ** 2 + information;
  return round(clamp(1 / Math.sqrt(precision), input.minimumPhi, 350), 4);
}

function applyPlayerUpdate(input: {
  readonly player: RatingPlayerInput;
  readonly responsibilityWeight: number;
  readonly teamDeltaMu: number;
  readonly expectedWinProbability: number;
  readonly actualResult: number;
  readonly pointShare: number;
  readonly marginMultiplier: number;
  readonly verificationWeight: number;
  readonly repeatOpponentWeight: number;
  readonly opponentPhi: number;
  readonly config: RatingConfig;
}): RatingUpdate {
  const before = input.player.state;
  const normalizedResponsibility = input.responsibilityWeight * 2;
  const uncertaintyWeight = clamp(
    (before.phi / input.config.referencePhi) ** 2,
    input.config.minimumUncertaintyWeight,
    input.config.maximumUncertaintyWeight,
  );
  const rawMuDelta =
    input.teamDeltaMu * normalizedResponsibility * uncertaintyWeight;
  const rawDisplayDelta = rawMuDelta / MU_PER_DISPLAY_POINT;
  // A provisional rating is still finding its level: only a settled one is
  // held to the weekly gain cap.
  const capped = before.phi <= input.config.settledPhi;
  const remainingPositiveGain = capped
    ? Math.max(
        0,
        input.config.weeklyDisplayGainCap - before.weeklyPositiveDisplayGain,
      )
    : Infinity;
  const appliedDisplayDelta =
    rawDisplayDelta > 0
      ? Math.min(rawDisplayDelta, remainingPositiveGain)
      : rawDisplayDelta;
  const unflooredMu = before.mu + appliedDisplayDelta * MU_PER_DISPLAY_POINT;
  const floorMu =
    before.floorDisplay === undefined
      ? -Infinity
      : muFromDisplay(before.floorDisplay);
  const mu = round(Math.max(unflooredMu, floorMu), 5);
  const appliedMuDelta = mu - before.mu;
  const phi =
    input.verificationWeight * input.repeatOpponentWeight > 0
      ? nextPhi({
          phi: before.phi,
          opponentPhi: input.opponentPhi,
          expected: input.expectedWinProbability,
          evidenceWeight: input.verificationWeight * input.repeatOpponentWeight,
          minimumPhi: input.config.minimumPhi,
        })
      : before.phi;
  const display = displayFromMu(mu);
  const displayDelta = round(display - before.display, 2);
  const after: RatingState = {
    ...before,
    mu,
    phi,
    display,
    confidence: confidenceFromPhi(phi),
    ratedMatches: before.ratedMatches + 1,
    weeklyPositiveDisplayGain: round(
      before.weeklyPositiveDisplayGain + Math.max(0, appliedDisplayDelta),
      4,
    ),
  };
  return {
    playerId: before.playerId,
    before,
    after,
    explanation: {
      expectedWinProbability: round(input.expectedWinProbability, 5),
      actualResult: round(input.actualResult, 5),
      pointShare: round(input.pointShare, 5),
      marginMultiplier: round(input.marginMultiplier, 5),
      responsibilityWeight: round(input.responsibilityWeight, 5),
      verificationWeight: round(input.verificationWeight, 5),
      repeatOpponentWeight: round(input.repeatOpponentWeight, 5),
      preMatchPhi: before.phi,
      rawMuDelta: round(rawMuDelta, 5),
      appliedMuDelta: round(appliedMuDelta, 5),
      displayDelta,
      cappedByWeeklyGain:
        rawDisplayDelta > 0 && appliedDisplayDelta < rawDisplayDelta,
      uncertaintyWeight: round(uncertaintyWeight, 5),
      heldByVerifiedFloor: unflooredMu < floorMu,
    },
  };
}

export function rateDoublesPerformance(input: {
  readonly teamA: readonly [RatingPlayerInput, RatingPlayerInput];
  readonly teamB: readonly [RatingPlayerInput, RatingPlayerInput];
  readonly actualTeamA: number;
  readonly pointShareTeamA: number;
  readonly marginMultiplier: number;
  readonly verificationWeight: number;
  readonly previousPairMeetingsInWindow?: number;
  readonly repeatOpponentWeight?: number;
  /**
   * The verified floor of the competition the match was played at (from
   * `competitionLevelPriors`). Every participant's floor rises to it.
   */
  readonly verifiedFloorDisplay?: number;
  readonly config?: Partial<RatingConfig>;
}): MatchRatingResult {
  if (input.verificationWeight < 0 || input.verificationWeight > 1) {
    throw new Error("verificationWeight must be between 0 and 1");
  }
  if (
    input.actualTeamA < 0 ||
    input.actualTeamA > 1 ||
    input.pointShareTeamA < 0 ||
    input.pointShareTeamA > 1 ||
    input.marginMultiplier <= 0
  ) {
    throw new Error("Match performance values are outside their valid range");
  }
  const config = { ...defaultRatingConfig, ...input.config };
  const floored = (
    team: readonly [RatingPlayerInput, RatingPlayerInput],
  ): readonly [RatingPlayerInput, RatingPlayerInput] =>
    input.verifiedFloorDisplay === undefined
      ? team
      : [
          {
            ...team[0],
            state: withVerifiedFloor(team[0].state, input.verifiedFloorDisplay),
          },
          {
            ...team[1],
            state: withVerifiedFloor(team[1].state, input.verifiedFloorDisplay),
          },
        ];
  const teamA = floored(input.teamA);
  const teamB = floored(input.teamB);
  const strengthA = teamStrength(teamA, config.weakLinkAlpha);
  const strengthB = teamStrength(teamB, config.weakLinkAlpha);
  const expectedA = expectedScore(strengthA.mu, strengthB.mu, strengthB.phi);
  const meetingNumber = (input.previousPairMeetingsInWindow ?? 0) + 1;
  const repeatOpponentWeight =
    input.repeatOpponentWeight ?? 1 / Math.sqrt(meetingNumber);
  const teamDeltaMu =
    config.baseK *
    (input.actualTeamA - expectedA) *
    input.marginMultiplier *
    input.verificationWeight *
    repeatOpponentWeight;

  const commonA = {
    expectedWinProbability: expectedA,
    actualResult: input.actualTeamA,
    pointShare: input.pointShareTeamA,
    marginMultiplier: input.marginMultiplier,
    verificationWeight: input.verificationWeight,
    repeatOpponentWeight,
    opponentPhi: strengthB.phi,
    config,
  };
  const commonB = {
    expectedWinProbability: 1 - expectedA,
    actualResult: 1 - input.actualTeamA,
    pointShare: 1 - input.pointShareTeamA,
    marginMultiplier: input.marginMultiplier,
    verificationWeight: input.verificationWeight,
    repeatOpponentWeight,
    opponentPhi: strengthA.phi,
    config,
  };
  return {
    expectedTeamA: round(expectedA, 5),
    teamStrengthA: strengthA.mu,
    teamStrengthB: strengthB.mu,
    updates: [
      applyPlayerUpdate({
        player: teamA[0],
        responsibilityWeight: strengthA.responsibility[0],
        teamDeltaMu,
        ...commonA,
      }),
      applyPlayerUpdate({
        player: teamA[1],
        responsibilityWeight: strengthA.responsibility[1],
        teamDeltaMu,
        ...commonA,
      }),
      applyPlayerUpdate({
        player: teamB[0],
        responsibilityWeight: strengthB.responsibility[0],
        teamDeltaMu: -teamDeltaMu,
        ...commonB,
      }),
      applyPlayerUpdate({
        player: teamB[1],
        responsibilityWeight: strengthB.responsibility[1],
        teamDeltaMu: -teamDeltaMu,
        ...commonB,
      }),
    ],
  };
}

export function rateDoublesMatch(input: {
  readonly teamA: readonly [RatingPlayerInput, RatingPlayerInput];
  readonly teamB: readonly [RatingPlayerInput, RatingPlayerInput];
  readonly setScores: readonly SetScore[];
  readonly verificationWeight: number;
  readonly previousPairMeetingsInWindow?: number;
  readonly verifiedFloorDisplay?: number;
  readonly config?: Partial<RatingConfig>;
}): MatchRatingResult {
  const result = deriveResult(input.setScores);
  return rateDoublesPerformance({
    teamA: input.teamA,
    teamB: input.teamB,
    actualTeamA: result.actualA,
    pointShareTeamA: result.pointShareA,
    marginMultiplier: result.marginMultiplier,
    verificationWeight: input.verificationWeight,
    previousPairMeetingsInWindow: input.previousPairMeetingsInWindow,
    ...(input.verifiedFloorDisplay === undefined
      ? {}
      : { verifiedFloorDisplay: input.verifiedFloorDisplay }),
    config: input.config,
  });
}

export function resetWeeklyGain(state: RatingState): RatingState {
  return { ...state, weeklyPositiveDisplayGain: 0 };
}

/**
 * Converts a public 1–8 Duna Rating into the internal mean. External ratings
 * are always treated as priors; imported match evidence remains authoritative.
 */
export function muFromDisplay(display: number): number {
  if (!Number.isFinite(display)) {
    throw new Error("display must be finite");
  }
  return round(
    RECREATIONAL_ANCHOR_MU +
      (clamp(display, DISPLAY_MIN, DISPLAY_MAX) - RECREATIONAL_ANCHOR_DISPLAY) *
        MU_PER_DISPLAY_POINT,
  );
}

/**
 * Blends a sparse Duna state with a mapped external prior. The influence
 * decays to zero as verified Duna evidence accumulates.
 */
export function blendExternalPrior(input: {
  readonly state: RatingState;
  readonly prior: ExternalRatingPrior;
  readonly sparseThreshold?: number;
  readonly blendCap?: number;
}): RatingState {
  const sparseThreshold = Math.max(1, input.sparseThreshold ?? 12);
  const blendCap = clamp(input.blendCap ?? 0.45, 0, 0.75);
  const evidenceDecay = clamp(
    1 - input.state.ratedMatches / sparseThreshold,
    0,
    1,
  );
  const priorConfidence = clamp(input.prior.confidence, 0, 1);
  const evidenceConfidence = clamp(
    (input.prior.evidenceMatches ?? 0) / sparseThreshold,
    0.25,
    1,
  );
  const weight =
    blendCap * evidenceDecay * priorConfidence * evidenceConfidence;
  if (weight <= 0) return input.state;

  const mu =
    input.state.mu * (1 - weight) + muFromDisplay(input.prior.display) * weight;
  const phi = clamp(input.state.phi * (1 - weight * 0.35), 55, 350);
  return {
    ...input.state,
    mu: round(mu),
    phi: round(phi),
    display: displayFromMu(mu),
    confidence: confidenceFromPhi(phi),
  };
}

export * from "./levels";

/**
 * A display-only signal used alongside a player's Sand Rating. It never
 * mutates rating state and therefore cannot double-count professional form.
 */
export function worldRankingSignal(rank: number): number {
  if (!Number.isInteger(rank) || rank < 1) {
    throw new Error("rank must be a positive integer");
  }
  return round(700 * Math.exp(-(rank - 1) / 70), 2);
}

export function evaluatePredictions(
  predictions: readonly RatingPrediction[],
  bucketCount = 10,
): RatingEvaluation {
  if (!Number.isInteger(bucketCount) || bucketCount < 2 || bucketCount > 20) {
    throw new Error("bucketCount must be an integer between 2 and 20");
  }
  if (predictions.length === 0) {
    return {
      sampleSize: 0,
      accuracy: 0,
      brierScore: 0,
      calibration: [],
    };
  }
  const safe = predictions.map((prediction) => ({
    expectedTeamA: clamp(prediction.expectedTeamA, 0, 1),
    actualTeamA: prediction.actualTeamA,
  }));
  const accuracy =
    safe.filter(
      (prediction) =>
        (prediction.expectedTeamA >= 0.5 ? 1 : 0) === prediction.actualTeamA,
    ).length / safe.length;
  const brierScore =
    safe.reduce(
      (total, prediction) =>
        total + (prediction.expectedTeamA - prediction.actualTeamA) ** 2,
      0,
    ) / safe.length;
  const calibration = Array.from({ length: bucketCount }, (_, index) => {
    const lowerBound = index / bucketCount;
    const upperBound = (index + 1) / bucketCount;
    const rows = safe.filter((prediction) => {
      const bucket = Math.min(
        bucketCount - 1,
        Math.floor(prediction.expectedTeamA * bucketCount),
      );
      return bucket === index;
    });
    return {
      lowerBound: round(lowerBound, 2),
      upperBound: round(upperBound, 2),
      predictions: rows.length,
      averageExpected:
        rows.length === 0
          ? 0
          : round(
              rows.reduce(
                (total, prediction) => total + prediction.expectedTeamA,
                0,
              ) / rows.length,
              4,
            ),
      observedWinRate:
        rows.length === 0
          ? 0
          : round(
              rows.reduce(
                (total, prediction) => total + prediction.actualTeamA,
                0,
              ) / rows.length,
              4,
            ),
    };
  });
  return {
    sampleSize: safe.length,
    accuracy: round(accuracy, 4),
    brierScore: round(brierScore, 4),
    calibration,
  };
}

export * from "./backtest";
