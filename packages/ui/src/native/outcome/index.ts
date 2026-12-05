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
  POWDER_PARTICLE_CAP,
  powderBudget,
  powderColours,
  PowderBurst,
  type PowderAmount,
  type PowderBurstProps,
} from "./PowderBurst";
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
