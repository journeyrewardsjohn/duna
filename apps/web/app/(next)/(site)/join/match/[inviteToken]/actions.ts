"use server";

import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

/** A guest of a reported match claims their place with their Duna profile. */
export async function claimMatchParticipantInvitationAction(input: {
  readonly inviteToken: string;
  readonly provisionalPersonId: string;
  readonly correctedDisplayName?: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly claimed: true }>> {
  return runAction("web.join.match_claim_failed", async () => {
    const caller = await getServerCaller();
    await caller.player.claimMatchParticipantInvitation({
      inviteToken: input.inviteToken,
      provisionalPersonId: input.provisionalPersonId,
      correctedDisplayName: input.correctedDisplayName,
      idempotencyKey: input.idempotencyKey,
    });
    return { claimed: true as const };
  });
}
