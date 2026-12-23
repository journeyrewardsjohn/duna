import "server-only";

/**
 * The reads behind club profiles (docs/product/club-profiles.md), through
 * `player.clubProfiles.*` as the signed-in person. The API checks that a
 * junior is theirs to look after.
 */
import type { ClubProfile, ClubProfileMine } from "@duna/api";
import { getServerCaller } from "@/lib/api";
import { settleServerRead, type ServerRead } from "@/lib/server-read";

export async function loadMyClubProfiles(): Promise<
  ServerRead<ClubProfileMine>
> {
  const caller = await getServerCaller();
  return settleServerRead(
    () => caller.player.clubProfiles.mine(),
    "web.clubs.mine_failed",
  );
}

/** The page, or undefined when the club has none about this person. */
export async function loadMyClubProfile(input: {
  readonly organizationId: string;
  readonly personId?: string;
}): Promise<ServerRead<ClubProfile | undefined>> {
  const caller = await getServerCaller();
  return settleServerRead(async () => {
    try {
      return await caller.player.clubProfiles.get(input);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "NOT_FOUND" || code === "FORBIDDEN") return undefined;
      throw error;
    }
  }, "web.clubs.get_failed");
}
