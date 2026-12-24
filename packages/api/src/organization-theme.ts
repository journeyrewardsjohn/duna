/**
 * A club's saved theme (`organization_themes`) as every surface reads it: the
 * storefront, HQ, and the invitations a club sends.
 */
import type { organizationThemes } from "@duna/db";
import type { OperatorWorkspace } from "./contracts";

export type OrganizationTheme = OperatorWorkspace["theme"];

export const DEFAULT_THEME: OrganizationTheme = {
  palette: {
    primary: "#517986",
    accent: "#BDD2D9",
    sand: "#E5F1F5",
    ink: "#2D4D57",
    canvas: "#F6F5F1",
    success: "#2F6B3A",
    clubHue: 220.25,
    clubChroma: 0.0489,
  },
  typography: {
    heading: "Satoshi",
    body: "Satoshi",
  },
  fontLicenseConfirmed: false,
  safeFallbackFont: "Arial, Helvetica, sans-serif",
  cardStyle: "soft",
  profileLayout: "editorial",
};

function normalizeThemePalette(
  palette: (typeof organizationThemes.$inferSelect)["palette"],
): OrganizationTheme["palette"] {
  return {
    ...DEFAULT_THEME.palette,
    ...palette,
  };
}

export function organizationThemeView(
  row: typeof organizationThemes.$inferSelect,
): OrganizationTheme {
  return {
    brandDisplayName: row.brandDisplayName ?? undefined,
    membershipProgramName: row.membershipProgramName ?? undefined,
    logoUrl: row.logoUrl ?? undefined,
    markUrl: row.markUrl ?? undefined,
    logoLightUrl: row.logoLightUrl ?? undefined,
    logoDarkUrl: row.logoDarkUrl ?? undefined,
    logos: row.logoSet ?? undefined,
    heroMediaType:
      row.heroMediaType === "image" || row.heroMediaType === "video"
        ? row.heroMediaType
        : undefined,
    heroMediaUrl: row.heroMediaUrl ?? undefined,
    heroPosterUrl: row.heroPosterUrl ?? undefined,
    tagline: row.tagline ?? undefined,
    profileSummary: row.profileSummary ?? undefined,
    brandVoice: row.brandVoice ?? undefined,
    palette: normalizeThemePalette(row.palette),
    typography: row.typography,
    fontLicenseConfirmed: row.fontLicenseConfirmed,
    safeFallbackFont: row.safeFallbackFont,
    cardStyle:
      row.cardStyle === "crisp" || row.cardStyle === "borderless"
        ? row.cardStyle
        : "soft",
    profileLayout: row.profileLayout,
    publishedAt: row.publishedAt?.toISOString(),
  };
}
