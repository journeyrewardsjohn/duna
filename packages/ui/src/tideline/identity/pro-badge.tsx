import { useId } from "react";
import { isDunaRatingPro } from "@duna/core";
import { cx } from "../base/cx";
import {
  PRO_BADGE_COLORS as C,
  PRO_BADGE_GEOMETRY as G,
  PRO_BADGE_RATIO,
  PRO_BADGE_SIZES,
  PRO_BADGE_VIEWBOX,
  PRO_BADGE_WORD,
  proBadgeLabel,
  usesMicroCrest,
  type ProBadgeSize,
} from "./pro-badge-art";

export interface ProBadgeProps {
  /**
   * The player's Duna Rating. The badge draws only at or above the Pro threshold;
   * pass nothing with `force` where the threshold was checked upstream.
   */
  readonly rating?: number | null;
  readonly force?: boolean;
  readonly size?: ProBadgeSize;
  /** Show the word "Pro" beside the shield. Default true from `md` up. */
  readonly word?: boolean;
  readonly className?: string;
}

/** The shield alone, for places that draw their own frame. */
export function ProBadgeShield({ height }: { readonly height: number }) {
  const id = useId().replaceAll(":", "");
  return (
    <svg
      aria-hidden="true"
      className="td-pro-badge__shield"
      focusable="false"
      height={height}
      viewBox={PRO_BADGE_VIEWBOX}
      width={Math.round(height * PRO_BADGE_RATIO * 10) / 10}
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={C.shieldTop} />
          <stop offset="1" stopColor={C.shieldBottom} />
        </linearGradient>
      </defs>
      <path d={G.shield} fill={`url(#${id}-fill)`} />
      <path d={G.sheen} fill={C.sheen} opacity={G.sheenOpacity} />
      <path
        d={G.rim}
        fill="none"
        stroke={C.rim}
        strokeLinejoin="miter"
        strokeWidth={G.rimWidth}
      />
      <g fill={C.crest} transform={G.crestTransform}>
        <rect
          height={G.net.height}
          width={G.net.width}
          x={G.net.x}
          y={G.net.y}
        />
        {usesMicroCrest(height) ? (
          <path d={G.microCrest} />
        ) : (
          G.crests.map((crest) => <path d={crest} key={crest} />)
        )}
      </g>
    </svg>
  );
}

/**
 * The Pro badge: a Night Court shield with the Duna Crest, beside a name
 * wherever a rating or a player shows. It draws for a Duna Rating above the
 * Pro threshold and is named for screen readers ("Pro: Duna Rating 6.4").
 */
export function ProBadge({
  rating,
  force = false,
  size = "sm",
  word,
  className,
}: ProBadgeProps) {
  if (!force && !isDunaRatingPro(rating)) return null;
  const height = PRO_BADGE_SIZES[size];
  const showWord = word ?? size !== "sm";
  return (
    <span
      aria-label={proBadgeLabel(rating)}
      className={cx("td-pro-badge", `td-pro-badge--${size}`, className)}
      role="img"
      title={proBadgeLabel(rating)}
    >
      <ProBadgeShield height={height} />
      {showWord ? (
        <span aria-hidden="true" className="td-pro-badge__word">
          {PRO_BADGE_WORD}
        </span>
      ) : null}
    </span>
  );
}
