/**
 * Outcome: the Duna mark building to tell how something ended (a team made,
 * a match won, a booking done, a payment failed). Screens put the words
 * around it.
 */
export {
  OUTCOME_TIMING,
  OutcomeMoment,
  type OutcomeKind,
  type OutcomeMomentProps,
  type OutcomeSize,
} from "./outcome-moment";
export {
  planSand,
  SAND_GRAVITY,
  sandPoint,
  type SandGrain,
  type SandPlan,
  type SandPoint,
} from "./sand";
export {
  arrangePlacings,
  COUNT_UP_MS,
  countUpValue,
  juniorName,
  medalFor,
  memberNumberText,
  ordinal,
  parseShareCard,
  placeLabel,
  placeWords,
  planPowder,
  POWDER_TIMING,
  POWDER_TONES,
  puffAt,
  puffAtProgress,
  puffPath,
  seededRandom,
  SHARE_MOMENTS,
  shareCardQuery,
  shareEmphasis,
  speckAt,
  toShareCard,
  type Medal,
  type Placing,
  type PlacingRow,
  type PowderPlan,
  type PowderPuff,
  type PowderTone,
  type ShareCard,
  type ShareCardInput,
  type ShareMoment,
  type SharePerson,
} from "./celebration-core";
export { PowderBurst, type PowderBurstProps } from "./powder-burst";
export {
  PlaceMedal,
  Podium,
  PODIUM_TIMING,
  type MedalSize,
  type PlaceMedalProps,
  type PodiumProps,
} from "./podium";
export {
  MEDAL_BOX,
  MEDAL_GEOMETRY,
  MEDAL_GRADIENTS,
  MEDAL_METALS,
  MEDAL_RATIO,
  MEDAL_RIBBON_DEFAULT,
  MEDAL_VIEWBOX,
  medalArt,
  medalLabel,
  medalMetal,
  medalOrdinal,
  medalRibbon,
  medalWords,
  type MedalMetal,
  type MedalMetalColours,
  type MedalRibbonColours,
} from "./medal-art";
export { MedalArt, type MedalArtProps } from "./medal";
export {
  MEMBERSHIP_TIMING,
  MembershipMoment,
  type MembershipMomentProps,
} from "./membership-moment";
export {
  SHARE_CARD_COLOURS,
  SHARE_CARD_SIZE,
  ShareCardArt,
  type ShareCardArtProps,
  type ShareCardLook,
} from "./share-card-art";
export {
  SHARE_CARD_ROUTE,
  shareCardImageUrl,
  ShareSheet,
  type ShareSheetProps,
} from "./share-sheet";
export { useCountUp, type CountUpOptions } from "./count-up";
