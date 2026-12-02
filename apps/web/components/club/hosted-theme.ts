import { clubLogoSet, resolveClubLogo } from "@duna/tideline-core";

import {
  clubThemeView,
  contrast,
  NIGHT_COURT,
  parseHex,
  SALT,
  type StorefrontTheme,
  toHex,
} from "./theme";

/**
 * The club-themed passage on duna.coach (CONNECT, Part 3): the sign-in,
 * sign-up and "Continue to <club>'s website" pages a member sees when a club
 * sends them here. Built on `clubThemeView` (the same tokens as
 * `/clubs/[slug]`), plus what a short hosted page needs that the club page
 * does not:
 *
 * - the club's ground and ink from its palette, used only when the pair
 *   reads at WCAG 4.5:1 (otherwise Salt and Night Court);
 * - the club's heading face, only when the club confirmed its font licence,
 *   with the club's own safe fallback after it; without the licence, the
 *   safe fallback alone (Duna never loads a club font file, so a licensed
 *   face shows only where the visitor already has it);
 * - the club's logo for the page's ground (`resolveClubLogo`) when it is an
 *   https or same-site image, else nothing
 *   (the page shows the club's name in the heading face, never a broken
 *   image).
 *
 * A club with no published theme still gets its name; the rest stays Duna.
 */
export interface HostedClubView {
  readonly name: string;
  readonly logo?: string;
  readonly themed: boolean;
  readonly style: Readonly<Record<`--${string}`, string>>;
}

const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/;
const DEFAULT_FALLBACK = "Arial, Helvetica, sans-serif";
const GENERIC = new Set(["serif", "sans-serif", "system-ui", "monospace"]);

/** A CSS font list from a club's typed fallback, or Duna's safe default. */
export function safeFontList(value: string | undefined): string {
  const parts = (value ?? "")
    .split(",")
    .map((part) => part.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  if (
    parts.length === 0 ||
    parts.length > 6 ||
    !parts.every((part) => FONT_NAME.test(part))
  ) {
    return DEFAULT_FALLBACK;
  }
  return parts
    .map((part) => (GENERIC.has(part) ? part : `"${part}"`))
    .join(", ");
}

/** The heading face: the club's own when licensed, else its safe fallback. */
export function hostedHeadingFont(theme: StorefrontTheme | undefined): string {
  const fallback = safeFontList(theme?.safeFallbackFont);
  const heading = theme?.typography.heading?.trim();
  if (theme?.fontLicenseConfirmed && heading && FONT_NAME.test(heading)) {
    return `"${heading}", ${fallback}`;
  }
  return fallback;
}

/** An image the page may load: https, or a path on this site. */
export function safeImageUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\")
  ) {
    return value;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function hostedClubView(
  theme: StorefrontTheme | undefined,
  organizationName: string,
): HostedClubView {
  const view = clubThemeView(theme);
  const name = view.displayName ?? organizationName;
  if (!view.themed || !theme) {
    return { name, themed: false, style: {} };
  }
  const canvas = parseHex(theme.palette.canvas);
  const ink = parseHex(theme.palette.ink);
  const ground =
    canvas && ink && contrast(toHex(canvas), toHex(ink)) >= 4.5
      ? { ground: toHex(canvas), ink: toHex(ink) }
      : { ground: SALT, ink: NIGHT_COURT };
  // The page's own ground decides which of the club's logos is drawn (the
  // same resolver as every other surface); a light logo is never put on a
  // light page when the club has one that reads.
  const onDark =
    contrast(ground.ground, SALT) > contrast(ground.ground, NIGHT_COURT);
  const logo = safeImageUrl(
    resolveClubLogo(clubLogoSet(theme), {
      shape: "square",
      ground: onDark ? "dark" : "light",
    })?.entry.url,
  );
  return {
    name,
    themed: true,
    ...(logo ? { logo } : {}),
    style: {
      ...view.style,
      "--hosted-ground": ground.ground,
      "--hosted-ink": ground.ink,
      "--hosted-heading-font": hostedHeadingFont(theme),
    },
  };
}
