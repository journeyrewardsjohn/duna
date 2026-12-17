/**
 * `@duna/ui/native/outcome`: the moment a result lands (the Duna Outcomes
 * board): the mark building, rings, sand and a second ground.
 */
export {
  OUTCOME_TIMING,
  OutcomeMoment,
  type OutcomeKind,
  type OutcomeMomentProps,
  type OutcomeSize,
} from "./OutcomeMoment";
export { sandThrow, seeded, type SandGrain } from "./sand";
export {
  POWDER_AMOUNTS,
  POWDER_ART_CAP,
  POWDER_PARTICLE_CAP,
  powderBudget,
  powderColours,
  PowderBurst,
  type PowderAmount,
  type PowderBurstProps,
} from "./PowderBurst";
export { Medal, type MedalProps } from "./Medal";
export {
  deepGround,
  GROUND_MAX_LUMINANCE,
  groundSpec,
  luminance,
  MomentGround,
  MomentSun,
  SUN_TIMING,
  type MomentGroundProps,
  type MomentGroundTone,
  type MomentSunProps,
} from "./MomentGround";
export {
  medalColours,
  PlaceMedal,
  Podium,
  PODIUM_TIMING,
  type MedalSize,
  type PlaceMedalProps,
  type PodiumProps,
} from "./Podium";
export {
  MEMBERSHIP_TIMING,
  MembershipMoment,
  type MembershipMomentProps,
} from "./MembershipMoment";
export {
  shareCardImageUri,
  shareContent,
  ShareSheet,
  type ShareSheetProps,
} from "./ShareSheet";
export {
  arrangePlacings,
  medalFor,
  ordinal,
  placeLabel,
  shareEmphasis,
  toShareCard,
  type Placing,
  type PowderTone,
  type ShareCardInput,
  type ShareMoment,
} from "../../tideline/outcome/celebration-core";
export { useCountUp, type CountUpOptions } from "./count-up";
