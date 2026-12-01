/**
 * Tideline 5 site parts: Glass, PhotoWash, the floating layer
 * (FloatingAction, FloatingBar, NoticePill) and the section headline.
 * Guide: docs/design/tideline-5.md.
 */
export { Glass, GlassCard, type GlassProps, type GlassVariant } from "./glass";
export {
  GLASS_GROUND_ATTRIBUTE,
  GLASS_GROUND_WARNING,
  hasGlassGround,
} from "./glass-check";
export { PhotoWash, type PhotoWashProps } from "./photo-wash";
export {
  FloatingAction,
  FloatingBar,
  NoticePill,
  type FloatingActionProps,
  type FloatingBarProps,
  type NoticePillProps,
} from "./floating";
export { SectionHeadline, type SectionHeadlineProps } from "./section-headline";
