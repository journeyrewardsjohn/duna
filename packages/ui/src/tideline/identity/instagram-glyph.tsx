/**
 * Instagram's app glyph, drawn from the one shared asset
 * (`packages/ui/src/brand/instagram-glyph.ts`). The only third-party colour
 * logo in Duna: never recolour it, and keep its clear space (the component
 * pads itself by half its size unless `clearSpace={false}` sits it in a
 * field that already gives that room).
 */
import { useId } from "react";
import {
  INSTAGRAM_GLYPH_CLEAR_SPACE,
  INSTAGRAM_GLYPH_GRADIENTS,
  INSTAGRAM_GLYPH_PATH,
  INSTAGRAM_GLYPH_VIEWBOX,
} from "../../brand/instagram-glyph";
import { cx } from "../base/cx";

export interface InstagramGlyphProps {
  /** Rendered size in px; 20 or more. */
  size?: number;
  /** Pads the glyph by its clear space. Default on. */
  clearSpace?: boolean;
  /** Names it when it stands alone; decorative beside the word "Instagram". */
  label?: string;
  className?: string;
}

export function InstagramGlyph({
  size = 24,
  clearSpace = true,
  label,
  className,
}: InstagramGlyphProps) {
  const id = useId().replaceAll(":", "");
  const px = Math.max(20, size);
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={cx("td-instagram", className)}
      role={label ? "img" : undefined}
      style={{
        padding: clearSpace ? px * INSTAGRAM_GLYPH_CLEAR_SPACE : 0,
      }}
    >
      <svg
        focusable="false"
        height={px}
        viewBox={`0 0 ${INSTAGRAM_GLYPH_VIEWBOX} ${INSTAGRAM_GLYPH_VIEWBOX}`}
        width={px}
      >
        <defs>
          {INSTAGRAM_GLYPH_GRADIENTS.map((gradient) => (
            <radialGradient
              cx={gradient.cx}
              cy={gradient.cy}
              gradientUnits="userSpaceOnUse"
              id={`${id}-${gradient.id}`}
              key={gradient.id}
              r={gradient.r}
            >
              {gradient.stops.map((stop) => (
                <stop
                  key={stop.offset}
                  offset={stop.offset}
                  stopColor={stop.color}
                  stopOpacity={stop.opacity}
                />
              ))}
            </radialGradient>
          ))}
        </defs>
        {INSTAGRAM_GLYPH_GRADIENTS.map((gradient) => (
          <path
            d={INSTAGRAM_GLYPH_PATH}
            fill={`url(#${id}-${gradient.id})`}
            fillRule="evenodd"
            key={gradient.id}
          />
        ))}
      </svg>
    </span>
  );
}
