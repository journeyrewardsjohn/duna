"use server";

import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

/** A parent or guardian accepts a child's invitation; consent is recorded. */
export async function claimGuardianInvitationAction(input: {
  readonly token: string;
  readonly consentConfirmed: true;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly claimed: true }>> {
  return runAction("web.join.guardian_claim_failed", async () => {
    const caller = await getServerCaller();
    await caller.player.claimGuardianInvitation(input);
    return { claimed: true as const };
  });
}
