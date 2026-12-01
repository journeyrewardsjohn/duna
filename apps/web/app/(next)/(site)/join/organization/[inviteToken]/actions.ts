"use server";

import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

/** A player (or a minor's guardian) accepts a club's invitation. */
export async function claimOrganizationInvitationAction(input: {
  readonly inviteToken: string;
  readonly idempotencyKey: string;
}): Promise<
  ActionResult<{
    readonly nextPath?: string;
    readonly guardianReviewRequired: boolean;
  }>
> {
  return runAction("web.join.organization_claim_failed", async () => {
    const caller = await getServerCaller();
    const result = await caller.player.claimOrganizationInvitation({
      inviteToken: input.inviteToken,
      idempotencyKey: input.idempotencyKey,
    });
    return {
      ...(result.nextPath ? { nextPath: result.nextPath } : {}),
      guardianReviewRequired: Boolean(result.guardianReviewRequired),
    };
  });
}
