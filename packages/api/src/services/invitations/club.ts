/**
 * The club as an invitation shows it: its name, its logo and colour, and,
 * once the club has published its look, its theme (cover, film, words). The
 * page a person opens and the email that brought them there read the same.
 */
import { getDatabase, organizationThemes, organizations } from "@duna/db";
import { clubLogoSet, resolveClubLogo } from "@duna/tideline-core";
import { eq } from "drizzle-orm";
import type { InvitationClub } from "../../contracts";
import { organizationThemeView } from "../../organization-theme";
import { type ClubEmailLook, mailImage } from "./club-email";

export async function loadInvitationClub(
  organizationId: string,
): Promise<InvitationClub> {
  const [row] = await getDatabase()
    .select({ organization: organizations, theme: organizationThemes })
    .from(organizations)
    .leftJoin(
      organizationThemes,
      eq(organizationThemes.organizationId, organizations.id),
    )
    .where(eq(organizations.id, organizationId))
    .limit(1);
  if (!row) throw new Error("The inviting club could not be found.");
  const { organization } = row;
  const theme = row.theme ? organizationThemeView(row.theme) : undefined;
  return {
    name: organization.name,
    slug: organization.slug,
    logoUrl:
      resolveClubLogo(clubLogoSet(theme), { shape: "square", ground: "light" })
        ?.entry.url ?? undefined,
    primaryColor: theme?.palette.primary,
    // A look the club hasn't published stays its own; its logo and colour
    // are already on everything it sends.
    ...(theme?.publishedAt ? { theme } : {}),
  };
}

export function emailLook(club: InvitationClub): ClubEmailLook {
  const theme = club.theme;
  return {
    name: club.theme?.brandDisplayName?.trim() || club.name,
    logoUrl: club.logoUrl,
    primaryColor: club.primaryColor,
    coverUrl: mailImage(
      theme?.heroMediaType === "video"
        ? theme.heroPosterUrl
        : (theme?.heroPosterUrl ?? theme?.heroMediaUrl),
    ),
  };
}
