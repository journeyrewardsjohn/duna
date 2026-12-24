import "server-only";

import type { RecruitingMine } from "@duna/api";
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
