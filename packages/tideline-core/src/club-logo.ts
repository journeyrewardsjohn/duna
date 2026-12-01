/**
 * A club's logos and the one rule for which logo a surface draws
 * (docs/product/club-brand.md, "Four logo slots"). A club can give Duna up
 * to four: a square and a horizontal logo, each for light grounds and for
 * dark grounds. Only one is needed; every surface asks `resolveClubLogo`
 * for the shape it has room for and the ground it sits on, and gets the
 * best logo the club has, else nothing (the surface draws the monogram).
 */
import {
  foregroundFor,
  NIGHT_COURT,
  parseHexColor,
  relativeLuminance,
  SALT,
  type Rgb,
} from "./club-mark";

export type ClubLogoShape = "square" | "wide";
/** The ground a logo is drawn for: a logo "for light" is usually dark. */
export type ClubLogoGround = "light" | "dark";
export type ClubLogoSlot = `${ClubLogoShape}-${ClubLogoGround}`;

export const CLUB_LOGO_SLOTS = [
  "square-light",
  "square-dark",
  "wide-light",
  "wide-dark",
] as const satisfies readonly ClubLogoSlot[];

export interface ClubLogoEntry {
  /** A PNG every surface can draw (512 px square, or 800 px wide). */
  readonly url: string;
  /** The safe SVG, where the club gave one and it is used as it came. */
  readonly vectorUrl?: string;
  /** A ground the club put behind it; `transparent` sits on the surface's own. */
  readonly backing: "transparent" | "light" | "dark";
  /**
   * Whether the logo itself is mostly light or mostly dark (measured when it
   * was saved). A light logo is not borrowed onto a light ground when the
   * club has anything better.
   */
  readonly tone?: ClubLogoTone;
}

export type ClubLogoTone = "light" | "dark" | "mixed";

/** A clear logo of a ground's own tone would vanish on it. */
export function readsOn(entry: ClubLogoEntry, ground: ClubLogoGround): boolean {
  return entry.backing !== "transparent" || entry.tone !== ground;
}

/** A logo's tone from its pixels: the mean brightness of what is visible. */
export function logoTone(pixels: {
  readonly data: ArrayLike<number>;
}): ClubLogoTone {
  let area = 0;
  let light = 0;
  for (let at = 0; at < pixels.data.length; at += 4) {
    const alpha = pixels.data[at + 3]! / 255;
    if (alpha < 0.05) continue;
    area += alpha;
    light +=
      alpha *
      relativeLuminance({
        r: pixels.data[at]!,
        g: pixels.data[at + 1]!,
        b: pixels.data[at + 2]!,
      });
  }
  if (area === 0) return "mixed";
  const mean = light / area;
  return mean > 0.6 ? "light" : mean < 0.12 ? "dark" : "mixed";
}

export type ClubLogoSet = Partial<Record<ClubLogoSlot, ClubLogoEntry>>;

export const slotOf = (
  shape: ClubLogoShape,
  ground: ClubLogoGround,
): ClubLogoSlot => `${shape}-${ground}`;

export function partsOfSlot(slot: ClubLogoSlot): {
  shape: ClubLogoShape;
  ground: ClubLogoGround;
} {
  const [shape, ground] = slot.split("-") as [ClubLogoShape, ClubLogoGround];
  return { shape, ground };
}

export interface ResolvedClubLogo {
  readonly entry: ClubLogoEntry;
  /** The slot the logo came from. */
  readonly from: ClubLogoSlot;
  /** The club gave a logo for exactly this shape and ground. */
  readonly exact: boolean;
  readonly shapeBorrowed: boolean;
  readonly groundBorrowed: boolean;
}

const other = {
  light: "dark",
  dark: "light",
  square: "wide",
  wide: "square",
} as const;

/**
 * The logo for a shape on a ground. In order: the club's own logo for that
 * shape and ground; the same shape drawn for the other ground; the other
 * shape for this ground; the other shape for the other ground. A borrowed
 * logo that would vanish on this ground (a light logo on a light ground,
 * with nothing behind it) is passed over when a later one reads. Null when
 * the club has no logo at all.
 */
export function resolveClubLogo(
  set: ClubLogoSet | null | undefined,
  want: { readonly shape: ClubLogoShape; readonly ground: ClubLogoGround },
): ResolvedClubLogo | null {
  if (!set) return null;
  const { shape, ground } = want;
  const order: readonly [ClubLogoShape, ClubLogoGround][] = [
    [shape, ground],
    [shape, other[ground]],
    [other[shape], ground],
    [other[shape], other[ground]],
  ];
  const found = order
    .map(([s, g]) => ({ s, g, entry: set[slotOf(s, g)] }))
    .filter((item): item is typeof item & { entry: ClubLogoEntry } =>
      Boolean(item.entry?.url),
    );
  if (found.length === 0) return null;
  const pick =
    found[0]!.s === shape && found[0]!.g === ground
      ? found[0]!
      : (found.find((item) => readsOn(item.entry, ground)) ?? found[0]!);
  return {
    entry: pick.entry,
    from: slotOf(pick.s, pick.g),
    exact: pick.s === shape && pick.g === ground,
    shapeBorrowed: pick.s !== shape,
    groundBorrowed: pick.g !== ground,
  };
}

const shapeWords = { square: "square", wide: "horizontal" } as const;

/**
 * What the screen says under a slot the club has not filled: where its logo
 * comes from and what would improve it. Null for a slot with its own logo.
 */
export function slotFallbackNote(
  set: ClubLogoSet | null | undefined,
  slot: ClubLogoSlot,
): string | null {
  const want = partsOfSlot(slot);
  const resolved = resolveClubLogo(set, want);
  if (!resolved)
    return "No logo yet. Your club shows its initials on your colour.";
  if (resolved.exact) return null;
  const source = partsOfSlot(resolved.from);
  if (resolved.shapeBorrowed)
    return `Using your ${shapeWords[source.shape]} logo here until you add a ${shapeWords[want.shape]} one.`;
  return `Using the ${source.ground} version: add a ${want.ground} one if this is hard to read.`;
}

/** The address a web surface draws: the vector where there is one. */
export const clubLogoUrl = (
  entry: ClubLogoEntry,
  surface: "web" | "native" | "email" = "web",
): string => (surface === "web" ? (entry.vectorUrl ?? entry.url) : entry.url);

/** The four fields a club's theme held before the slots (still read for old clubs). */
export interface LegacyClubLogos {
  readonly logoUrl?: string | null;
  readonly markUrl?: string | null;
  readonly logoLightUrl?: string | null;
  readonly logoDarkUrl?: string | null;
}

/**
 * A club's logo set: the slots it saved, or the same thing read from the
 * older theme fields (`logoDarkUrl` was "for light backgrounds",
 * `logoLightUrl` "for dark backgrounds", `markUrl` an edge-to-edge tile).
 */
export function clubLogoSet(
  theme:
    | (LegacyClubLogos & { readonly logos?: ClubLogoSet | null })
    | null
    | undefined,
): ClubLogoSet {
  if (!theme) return {};
  if (theme.logos && Object.keys(theme.logos).length) return theme.logos;
  const plain = (url: string): ClubLogoEntry => ({
    url,
    backing: "transparent",
  });
  const set: { -readonly [K in ClubLogoSlot]?: ClubLogoEntry } = {};
  const forLight = theme.logoDarkUrl ?? theme.logoUrl;
  const forDark = theme.logoLightUrl ?? theme.logoUrl;
  if (forLight) set["square-light"] = plain(forLight);
  if (forDark) set["square-dark"] = plain(forDark);
  if (!forLight && !forDark && theme.markUrl) {
    set["square-light"] = { url: theme.markUrl, backing: "light" };
  }
  return set;
}

/**
 * What a club mark draws for this club: its square logo for the ground its
 * colour makes (on the colour when the logo is clear, edge to edge when it
 * carries its own ground), or nothing (the monogram). Spread into
 * `ClubMark` / `clubMarkModel`.
 */
export function clubMarkLogo(
  set: ClubLogoSet | null | undefined,
  color: string | null | undefined,
  surface: "web" | "native" | "email" = "web",
): {
  readonly logo: string | null;
  readonly tile: string | null;
  readonly source: "logo" | "tile" | "monogram";
} {
  const dark = color ? foregroundFor(color).foreground === SALT : true;
  const resolved = resolveClubLogo(set, {
    shape: "square",
    ground: dark ? "dark" : "light",
  });
  if (!resolved) return { logo: null, tile: null, source: "monogram" };
  const url = clubLogoUrl(resolved.entry, surface);
  return resolved.entry.backing === "transparent"
    ? { logo: url, tile: null, source: "logo" }
    : { logo: null, tile: url, source: "tile" };
}

/**
 * The horizontal logo for a wide space on a ground, only when the club has
 * a horizontal logo (a square one is never stretched into a wordmark: the
 * surface draws the mark and the name instead).
 */
export function clubWordmark(
  set: ClubLogoSet | null | undefined,
  ground: ClubLogoGround,
  surface: "web" | "native" | "email" = "web",
): { readonly url: string; readonly backing: ClubLogoEntry["backing"] } | null {
  const resolved = resolveClubLogo(set, { shape: "wide", ground });
  if (!resolved || resolved.shapeBorrowed) return null;
  // A horizontal logo that would vanish here: the mark and the name instead.
  if (!resolved.exact && !readsOn(resolved.entry, ground)) return null;
  return {
    url: clubLogoUrl(resolved.entry, surface),
    backing: resolved.entry.backing,
  };
}

// ------------------------------------------------------------- legibility

/** The grounds a logo is checked against: the page white / Salt, and Night Court. */
export const CLUB_LOGO_GROUNDS: Record<ClubLogoGround, string> = {
  light: SALT,
  dark: NIGHT_COURT,
};

export interface LogoLegibility {
  /** Share of the logo's visible area that stands out from the ground (0–1). */
  readonly visible: number;
  readonly hardToSee: boolean;
  /** Plain words when it is hard to see; null otherwise. */
  readonly warning: string | null;
}

/** A pixel stands out when its contrast with the ground is at least this. */
const STANDS_OUT = 1.6;
/** A logo is hard to see when less than this share of it stands out. */
const ENOUGH = 0.35;

/**
 * Whether a logo can be seen on a ground: the share of its visible pixels
 * (weighted by opacity) that contrast with the ground. A white logo on a
 * light ground scores near 0; a logo with any strong mark scores well.
 */
export function logoLegibility(
  pixels: {
    readonly width: number;
    readonly height: number;
    readonly data: ArrayLike<number>;
  },
  ground: ClubLogoGround | string,
): LogoLegibility {
  const hex =
    ground === "light" || ground === "dark"
      ? CLUB_LOGO_GROUNDS[ground]
      : ground;
  const base = parseHexColor(hex) ?? parseHexColor(SALT)!;
  const groundLuminance = relativeLuminance(base);
  let area = 0;
  let clear = 0;
  for (let at = 0; at < pixels.data.length; at += 4) {
    const alpha = pixels.data[at + 3]! / 255;
    if (alpha < 0.05) continue;
    // What is actually seen: the pixel over the ground.
    const seen: Rgb = {
      r: pixels.data[at]! * alpha + base.r * (1 - alpha),
      g: pixels.data[at + 1]! * alpha + base.g * (1 - alpha),
      b: pixels.data[at + 2]! * alpha + base.b * (1 - alpha),
    };
    const luminance = relativeLuminance(seen);
    const ratio =
      (Math.max(luminance, groundLuminance) + 0.05) /
      (Math.min(luminance, groundLuminance) + 0.05);
    area += alpha;
    if (ratio >= STANDS_OUT) clear += alpha;
  }
  if (area === 0)
    return {
      visible: 0,
      hardToSee: true,
      warning: "Nothing shows here: this logo is empty.",
    };
  const visible = clear / area;
  const hardToSee = visible < ENOUGH;
  const dark = groundLuminance < 0.2;
  return {
    visible,
    hardToSee,
    warning: hardToSee
      ? `This logo is hard to see on a ${dark ? "dark" : "light"} background. Put a ${dark ? "light" : "dark"} ground behind it, or add a ${dark ? "light" : "dark"}-coloured version.`
      : null,
  };
}

/** A club's colour and logos, as the API returns them for a wallet's cards. */
export interface ClubIdentityLike {
  readonly organizationId: string;
  readonly color: string | null;
  readonly logos: ClubLogoSet;
}

/**
 * Cards with their club's colour and logo on the mark. A card whose club
 * has neither is returned untouched (its monogram on a generated colour).
 */
export function withClubIdentities<
  T extends { readonly id: string; readonly club: { readonly name: string } },
>(
  cards: readonly T[],
  identities: readonly ClubIdentityLike[],
  surface: "web" | "native" = "web",
  organizationOf: (card: T) => string = (card) => card.id,
): T[] {
  const byClub = new Map(identities.map((item) => [item.organizationId, item]));
  return cards.map((card) => {
    const identity = byClub.get(organizationOf(card));
    if (!identity) return card;
    const mark = clubMarkLogo(identity.logos, identity.color, surface);
    return {
      ...card,
      club: {
        ...card.club,
        ...(identity.color ? { color: identity.color } : {}),
        ...(mark.source === "monogram" ? {} : mark),
      },
    };
  });
}
