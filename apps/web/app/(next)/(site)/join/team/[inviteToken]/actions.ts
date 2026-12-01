"use server";

import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

/** A coach or staff member accepts a club's invitation to its team. */
export async function claimTeamInvitationAction(input: {
  readonly inviteToken: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly claimed: true }>> {
  return runAction("web.join.team_claim_failed", async () => {
    const caller = await getServerCaller();
    await caller.player.claimStaffInvitation(input);
    return { claimed: true as const };
  });
}
