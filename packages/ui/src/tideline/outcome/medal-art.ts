/**
 * The medal, as plain data: one drawing for the web (`MedalArt`), the share
 * card image and the native apps. A disc with the Duna Crest and the place
 * numeral, hung from a ribbon in the event's or club's colour.
 *
 * Nothing here touches React or the DOM: geometry in a 100 x 128 box, colours
 * from the token table, and the few rules (which metal, which ribbon, the
 * words). Draw the shapes in the order of `medalLayers`; the numeral is text
 * and is set by each platform in Geist (Jost never sets a numeral).
 */
import { tidelineTokens } from "../tokens/tokens";
import { medalFor, ordinal } from "./celebration-core";

const t = tidelineTokens.color.light;

export type MedalMetal = "gold" | "silver" | "bronze";

/** The drawing's box. Every number below is in these units. */
export const MEDAL_BOX = { width: 100, height: 128 } as const;
export const MEDAL_VIEWBOX = "0 0 100 128";
/** Height over width: a medal 44 wide is 56.3 tall. */
export const MEDAL_RATIO = MEDAL_BOX.height / MEDAL_BOX.width;

const DISC = { cx: 50, cy: 82 } as const;

export const MEDAL_GEOMETRY = {
  /** The shadow the disc casts on the ground. */
  shadow: { cx: DISC.cx, cy: DISC.cy + 2, r: 44, opacity: 0.26 },
  /** The outer rim. */
  rim: { ...DISC, r: 44 },
  /** The face inside the rim. */
  face: { ...DISC, r: 39.5 },
  /** The inner ring: a dark line with a light line just inside it (a bevel). */
  ring: { ...DISC, r: 33.5, width: 1.1, opacity: 0.7 },
  ringLight: { ...DISC, r: 32.2, width: 0.9, opacity: 0.5 },
  /** The soft highlight, top left: light falling on the metal. */
  highlight: { cx: 36, cy: 64, rx: 27, ry: 21, opacity: 0.55 },
  /** The ribbon: two straps that cross behind the top of the disc. */
  ribbon: {
    left: "M14 0H40L63 50H37Z",
    right: "M86 0H60L37 50H63Z",
    /** A lighter line down the middle of each strap. */
    leftStripe: "M24.5 0H29.5L52.5 50H47.5Z",
    rightStripe: "M75.5 0H70.5L47.5 50H52.5Z",
    /** The left strap sits behind the right one: it is shaded. */
    leftShade: 0.22,
    stripeOpacity: 0.9,
    /** A hairline so a dark ribbon still reads on a dark ground. */
    edgeWidth: 0.8,
    edgeOpacity: 0.3,
  },
  /**
   * The Crest, engraved above the numeral. `transform` places the brand
   * book's geometry (the line, then the three crests inside
   * `crestsTransform`) in the medal's box.
   */
  crest: {
    transform: "translate(44.82 53) scale(0.1757) translate(-16 -13)",
    line: { x: 16, y: 13, width: 10, height: 74 },
    crestsTransform: "translate(33 0)",
    paths: [
      "M3.04 13A8 40 0 0 1 3.04 87L0 87L0 13Z",
      "M9.12 13A24 40 0 0 1 9.12 87L5.7 87A15 40 0 0 0 5.7 13Z",
      "M15.96 13A42 40 0 0 1 15.96 87L11.78 87A31 40 0 0 0 11.78 13Z",
    ],
    opacity: 0.78,
  },
  /** The place numeral: Geist 600, centred on (cx, cy). */
  numeral: { cx: 50, cy: 91, size: 36, weight: 600 },
  /**
   * The sheen: a slanted band of light that crosses the face once on
   * arrival, clipped to the face. `from` and `to` are its x offsets.
   */
  sheen: {
    band: "M-16 36H4L-12 128H-32Z",
    from: 0,
    to: 150,
    opacity: 0.6,
    durationMs: 900,
    delayMs: 420,
  },
} as const;

export interface MedalMetalColours {
  /** The brightest point: where the light lands. */
  readonly light: string;
  /** The metal itself. */
  readonly face: string;
  /** The rim, the ring and the far side of the face. */
  readonly deep: string;
  /** The darkest edge of the rim. */
  readonly shade: string;
  /** The numeral and the Crest (Night court, 5.8:1 or more on every face). */
  readonly ink: string;
}

/**
 * Gold from Dune and Hardwood, silver from Salt and slate, bronze from deep
 * Hardwood. Metal is the same in light and dark themes.
 */
export const MEDAL_METALS: Record<MedalMetal, MedalMetalColours> = {
  gold: {
    light: t["dune-100"],
    face: t["medal-gold"],
    deep: t["brand-hardwood"],
    shade: t["hardwood-500"],
    ink: t["on-medal"],
  },
  silver: {
    light: t["ink-0"],
    face: t["medal-silver"],
    deep: t["medal-silver-deep"],
    shade: t["ink-500"],
    ink: t["on-medal"],
  },
  bronze: {
    light: t["hardwood-200"],
    face: t["medal-bronze"],
    deep: t["medal-bronze-deep"],
    shade: t["hardwood-700"],
    ink: t["on-medal"],
  },
};

type MedalTone = Exclude<keyof MedalMetalColours, "ink">;
const stop = (at: number, tone: MedalTone) => ({ at, tone }) as const;

/** Gradient stops, 0 to 1, top left to bottom right. */
export const MEDAL_GRADIENTS = {
  /** Linear, across the rim. */
  rim: {
    from: { x: 0.15, y: 0.05 },
    to: { x: 0.85, y: 0.95 },
    stops: [
      stop(0, "light"),
      stop(0.32, "face"),
      stop(0.7, "deep"),
      stop(1, "shade"),
    ],
  },
  /** Radial, on the face: centre and radius as fractions of the face's box. */
  face: {
    centre: { x: 0.36, y: 0.3 },
    radius: 0.85,
    stops: [stop(0, "light"), stop(0.42, "face"), stop(1, "deep")],
  },
} as const;

/** The ribbon's own colours. */
export interface MedalRibbonColours {
  readonly fill: string;
  readonly stripe: string;
  readonly edge: string;
}

const NIGHT_COURT = t["brand-night-court"];
const SOLAR = t["brand-solar"].toLowerCase();

/** The default ribbon: Night court. */
export const MEDAL_RIBBON_DEFAULT = NIGHT_COURT;

/**
 * The ribbon in the event's or club's colour (`#rrggbb`). Anything else, and
 * Solar (it is for live only), gives Night court. The stripe is Dune, or
 * Salt when the ribbon is itself warm sand.
 */
export function medalRibbon(colour?: string | null): MedalRibbonColours {
  const asked = colour?.trim().toLowerCase();
  const valid =
    asked && /^#[0-9a-f]{6}$/.test(asked) && asked !== SOLAR ? asked : null;
  const fill = valid ?? NIGHT_COURT;
  const dune = t["brand-dune"].toLowerCase();
  return {
    fill,
    stripe: fill === dune ? t["brand-salt"] : t["brand-dune"],
    edge: t["on-sf"],
  };
}

/** Which metal a final place earns: 1st to 3rd. From 4th down, none. */
export const medalMetal: (place: number) => MedalMetal | null = medalFor;

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
export const medalOrdinal = ordinal;

/** The place in words: "1st place", "3rd place, shared". */
export function medalWords(place: number, shared = false): string {
  return `${medalOrdinal(place)} place${shared ? ", shared" : ""}`;
}

/** The short form beside a medal or on a chip: "3rd", "3rd, shared". */
export function medalLabel(place: number, shared = false): string {
  return `${medalOrdinal(place)}${shared ? ", shared" : ""}`;
}

/**
 * Everything a platform needs to draw one medal: the metal's colours, the
 * ribbon's, and the numeral. Null when the place earns no medal (draw the
 * place chip with `medalLabel`).
 */
export function medalArt(input: {
  readonly place: number;
  readonly ribbon?: string | null;
}): {
  readonly metal: MedalMetal;
  readonly colours: MedalMetalColours;
  readonly ribbon: MedalRibbonColours;
  readonly numeral: string;
} | null {
  const metal = medalMetal(input.place);
  if (!metal) return null;
  return {
    metal,
    colours: MEDAL_METALS[metal],
    ribbon: medalRibbon(input.ribbon),
    numeral: String(input.place),
  };
}
