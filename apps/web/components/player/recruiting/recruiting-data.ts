import "server-only";

import type { RecruitingMine, RecruitingVideo } from "@duna/api";
import { getServerCaller } from "@/lib/api";
import { settleServerRead, type ServerRead } from "@/lib/server-read";

/** Someone's recruiting page. The API checks a junior is theirs. */
export async function loadRecruitingPage(
  personId?: string,
): Promise<ServerRead<RecruitingMine>> {
  const caller = await getServerCaller();
  return settleServerRead(
    () => caller.player.recruiting.mine(personId ? { personId } : {}),
    "web.recruiting.mine_failed",
  );
}

/** Their Duna film. The page works without it: the picker asks again. */
export async function loadRecruitingVideos(
  personId?: string,
): Promise<readonly RecruitingVideo[] | undefined> {
  const caller = await getServerCaller();
  const loaded = await settleServerRead(
    () => caller.player.recruiting.videos(personId ? { personId } : {}),
    "web.recruiting.videos_failed",
  );
  return loaded.ok ? loaded.value.videos : undefined;
}
