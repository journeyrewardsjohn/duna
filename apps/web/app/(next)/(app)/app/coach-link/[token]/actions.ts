"use server";

import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

/**
 * The signed-in player account confirms showing its player profile on a
 * coach's staff profile. The account is the session's, never the link's.
 */
export async function confirmCoachLinkAction(input: {
  readonly token: string;
}): Promise<ActionResult<{ readonly organizationName: string }>> {
  return runAction("web.coach_link.confirm_failed", async () => {
    const caller = await getServerCaller();
    const result = await caller.player.staffProfiles.confirmLink({
      token: input.token,
    });
    return { organizationName: result.organizationName };
  });
}
