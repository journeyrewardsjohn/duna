/**
 * The Pro badge, as plain data: one drawing for the web (`ProBadge`) and the
 * native apps. A small heraldic shield in Night Court, rimmed in Dune, with
 * the Duna Crest engraved in Dune: the mark of a player whose Duna Rating is
 * at or above the Pro threshold (`DUNA_RATING_PRO_THRESHOLD` in @duna/core).
 *
 * Geometry is in a 40 x 46 box. Below 20 px the micro crest replaces the
 * full one, as the brand mark does. Nothing here touches React or the DOM.
 */
import { CRESTS, MICRO_CREST, NET } from "../../brand/geometry";
import { tidelineTokens } from "../tokens/tokens";

const t = tidelineTokens.color.light;

export const PRO_BADGE_BOX = { width: 40, height: 46 } as const;
export const PRO_BADGE_VIEWBOX = "0 0 40 46";
export const PRO_BADGE_RATIO = PRO_BADGE_BOX.width / PRO_BADGE_BOX.height;

/** Render heights, in px or pt. `sm` sits in dense rows, `lg` on a profile. */
export const PRO_BADGE_SIZES = { sm: 16, md: 20, lg: 28 } as const;
export type ProBadgeSize = keyof typeof PRO_BADGE_SIZES;

/** Below this height the micro crest is engraved instead of the full one. */
export const PRO_BADGE_MICRO_BELOW = 20;

export const PRO_BADGE_GEOMETRY = {
  shield:
    "M20 1.5L37 6.6V21.4C37 32.2 30.2 40.6 20 44.5C9.8 40.6 3 32.2 3 21.4V6.6Z",
  /** The Dune rim, drawn as a stroke just inside the shield. */
  rim: "M20 4.3L34.4 8.6V21.4C34.4 30.6 28.7 37.8 20 41.6C11.3 37.8 5.6 30.6 5.6 21.4V8.6Z",
  rimWidth: 1.3,
  /** The crest (brand book units) placed in the shield's upper middle. */
  crestTransform: "translate(20 22.6) scale(0.255) translate(-45.5 -50)",
  net: NET,
  crests: CRESTS,
  microCrest: MICRO_CREST,
  /** The light falling on the top of the shield. */
  sheen: "M3 6.6L20 1.5L37 6.6V14C28 11.2 12 11.2 3 14Z",
  sheenOpacity: 0.1,
} as const;

export const PRO_BADGE_COLORS = {
  shieldTop: t["mesh-night-court-b"],
  shieldBottom: t["brand-night-court"],
  rim: t["brand-dune"],
  crest: t["brand-dune"],
  sheen: t["ink-0"],
} as const;

/** The word next to the shield, and what a screen reader hears. */
export const PRO_BADGE_WORD = "Pro";
export function proBadgeLabel(rating?: number | null): string {
  return typeof rating === "number"
    ? `Pro: Duna Rating ${rating.toFixed(1)}`
    : "Pro: Duna Rating 6.0 or higher";
}

export function usesMicroCrest(height: number): boolean {
  return height < PRO_BADGE_MICRO_BELOW;
}
