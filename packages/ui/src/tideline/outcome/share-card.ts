/**
 * `@duna/ui/tideline/share-card`: the share card's rules and drawing without
 * the rest of Tideline, for the image route (`apps/web/app/api/og/share`)
 * and any server code that builds a card URL.
 */
export {
  parseShareCard,
  shareCardQuery,
  toShareCard,
  type ShareCard,
  type ShareCardInput,
  type ShareMoment,
} from "./celebration-core";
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
  POWDER_STILL,
  type ShareCardFormat,
  type ShareCardLook,
  SHARE_CARD_COLOURS,
  SHARE_CARD_SIZE,
  ShareCardArt,
} from "./share-card-art";
