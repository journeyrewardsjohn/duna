/**
 * The top of a club's own invitation: its film or photograph, its mark and
 * its name, so the person knows at once who is asking. Only a look the club
 * has published is shown; without one, its logo or monogram stands alone.
 */
import type { InvitationClub } from "@duna/api";
import { ClubMark } from "@duna/ui/tideline";
import { ClubMedia } from "@/components/club/club-media";
import { clubThemeView } from "@/components/club/theme";

export function clubMedia(club: InvitationClub) {
  const { hero } = clubThemeView(club.theme);
  return hero ? (
    <ClubMedia
      alt={`${club.name}, from the club`}
      className="jn-media"
      priority
      {...hero}
    />
  ) : undefined;
}

export function ClubName({ club }: { readonly club: InvitationClub }) {
  const { color, mark } = clubThemeView(club.theme);
  return (
    <span className="jn-club">
      <ClubMark
        color={color ?? club.primaryColor ?? null}
        decorative
        logo={mark.logo ?? club.logoUrl ?? null}
        name={club.name}
        size="lg"
        {...(mark.tile ? { tile: mark.tile } : {})}
      />
      <span className="jn-club__name">{club.name}</span>
    </span>
  );
}
