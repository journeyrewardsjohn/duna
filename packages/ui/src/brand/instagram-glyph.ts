/**
 * Instagram's app glyph, the one third-party colour logo Duna shows (owner
 * direction, 7 December 2026: the onboarding's Instagram step, beside the
 * question and as the handle field's leading icon). Stored once here and
 * drawn by the web `InstagramGlyph` (`@duna/ui/tideline`) and the native
 * one (`@duna/ui/native`) from the same data.
 *
 * Instagram's brand rules apply: never recolour, stretch, outline, shadow
 * or animate it; keep clear space of at least half its size around it
 * (`INSTAGRAM_GLYPH_CLEAR_SPACE`); show it at 20 px or more beside its own
 * name or a handle. Nothing else in Duna uses its colours.
 *
 * The geometry and gradient follow the glyph Meta publishes in its
 * Instagram brand resources. It was written out here, not downloaded: when
 * the owner adds the file from those resources, replace this data with its
 * paths and stops, unchanged.
 */

/** The glyph's own square grid. */
export const INSTAGRAM_GLYPH_VIEWBOX = 24;

/** Clear space on every side, as a share of the rendered size. */
export const INSTAGRAM_GLYPH_CLEAR_SPACE = 0.5;

/** The rounded square, the lens and the flash, filled even-odd. */
export const INSTAGRAM_GLYPH_PATH = [
  // The rounded square, outside and inside.
  "M6.5 0H17.5A6.5 6.5 0 0 1 24 6.5V17.5A6.5 6.5 0 0 1 17.5 24H6.5A6.5 6.5 0 0 1 0 17.5V6.5A6.5 6.5 0 0 1 6.5 0Z",
  "M6.6 2.15H17.4A4.45 4.45 0 0 1 21.85 6.6V17.4A4.45 4.45 0 0 1 17.4 21.85H6.6A4.45 4.45 0 0 1 2.15 17.4V6.6A4.45 4.45 0 0 1 6.6 2.15Z",
  // The lens, outside and inside.
  "M12 6.15A5.85 5.85 0 1 1 12 17.85A5.85 5.85 0 1 1 12 6.15Z",
  "M12 8.25A3.75 3.75 0 1 1 12 15.75A3.75 3.75 0 1 1 12 8.25Z",
  // The flash.
  "M18.4 4.2A1.4 1.4 0 1 1 18.4 7A1.4 1.4 0 1 1 18.4 4.2Z",
].join("");

export interface InstagramGradientStop {
  readonly offset: number;
  readonly color: string;
  readonly opacity: number;
}

export interface InstagramGradient {
  readonly id: "warm" | "cool";
  /** Centre and radius in glyph units (user space). */
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly stops: readonly InstagramGradientStop[];
}

/**
 * The glyph's two radial fills, painted in order: the warm sweep from the
 * lower left, then the cool corner at the upper left over it.
 */
export const INSTAGRAM_GLYPH_GRADIENTS: readonly InstagramGradient[] = [
  {
    id: "warm",
    cx: 6.4,
    cy: 25.85,
    r: 31,
    stops: [
      { offset: 0, color: "#FFDD55", opacity: 1 },
      { offset: 0.1, color: "#FFDD55", opacity: 1 },
      { offset: 0.5, color: "#FF543E", opacity: 1 },
      { offset: 1, color: "#C837AB", opacity: 1 },
    ],
  },
  {
    id: "cool",
    cx: -4.05,
    cy: 1.75,
    r: 13.8,
    stops: [
      { offset: 0, color: "#3771C8", opacity: 1 },
      { offset: 0.128, color: "#3771C8", opacity: 1 },
      { offset: 1, color: "#6600FF", opacity: 0 },
    ],
  },
];
