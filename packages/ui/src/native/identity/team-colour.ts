/**
 * A club team's colour (the eight keys of the program-teams palette, which
 * never uses the live colour) as Tideline tokens. `ground` is deep enough to carry white
 * text and glass (the reveal crosses to it, the team page sits on it);
 * `swatch` is the lighter tone for a dot or a chip on a light ground. None
 * is a saturated blue: "tide" is the deep end of the tide ramp.
 */
import type { NativeTokens } from "../tokens";

export const TEAM_COLOUR_KEYS = [
  "night",
  "tide",
  "reef",
  "kelp",
  "dune",
  "hardwood",
  "dusk",
  "slate",
] as const;
export type TeamColourKey = (typeof TEAM_COLOUR_KEYS)[number];

export interface TeamColour {
  readonly key: TeamColourKey;
  /** The word for it, for VoiceOver and a legend. */
  readonly name: string;
  readonly ground: string;
  readonly swatch: string;
}

type Ramp = NativeTokens["ramp"];
type Brand = NativeTokens["brand"];

const SPEC: Record<
  TeamColourKey,
  {
    readonly name: string;
    readonly ground: (ramp: Ramp, brand: Brand) => string;
    readonly swatch: (ramp: Ramp, brand: Brand) => string;
  }
> = {
  night: {
    name: "Night",
    ground: (_ramp, brand) => brand["night-court"],
    swatch: (_ramp, brand) => brand["night-court"],
  },
  tide: {
    name: "Tide",
    ground: (ramp) => ramp["tide-900"],
    swatch: (ramp) => ramp["tide-400"],
  },
  reef: {
    name: "Reef",
    ground: (ramp) => ramp["sea-700"],
    swatch: (ramp) => ramp["sea-400"],
  },
  kelp: {
    name: "Kelp",
    ground: (ramp) => ramp["dune-800"],
    swatch: (ramp) => ramp["dune-600"],
  },
  dune: {
    name: "Dune",
    ground: (ramp) => ramp["dune-700"],
    swatch: (_ramp, brand) => brand.dune,
  },
  hardwood: {
    name: "Hardwood",
    ground: (ramp) => ramp["hardwood-700"],
    swatch: (_ramp, brand) => brand.hardwood,
  },
  dusk: {
    name: "Dusk",
    ground: (ramp) => ramp["dusk-700"],
    swatch: (ramp) => ramp["dusk-500"],
  },
  slate: {
    name: "Slate",
    ground: (ramp) => ramp["haze-800"],
    swatch: (ramp) => ramp["haze-500"],
  },
};

export function isTeamColourKey(value: string): value is TeamColourKey {
  return (TEAM_COLOUR_KEYS as readonly string[]).includes(value);
}

/** The colour for a key; an unknown key reads as Night. */
export function teamColour(
  key: string,
  tokens: Pick<NativeTokens, "ramp" | "brand">,
): TeamColour {
  const resolved: TeamColourKey = isTeamColourKey(key) ? key : "night";
  const spec = SPEC[resolved];
  return {
    key: resolved,
    name: spec.name,
    ground: spec.ground(tokens.ramp, tokens.brand),
    swatch: spec.swatch(tokens.ramp, tokens.brand),
  };
}
