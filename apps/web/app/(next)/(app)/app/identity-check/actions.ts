"use server";

import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";
import { runAction } from "@/components/player/server-action";

/**
 * The ID check on a professional profile claim
 * (`player.profileClaimIdentity`). Each action answers an `ActionResult`.
 */
export async function identityCheckStatusAction(claimId: string) {
  return runAction("web.identity_check.status", async () => {
    const caller = await getServerCaller();
    return caller.player.profileClaimIdentity.status({ claimId });
  });
}

/** Opens the Stripe-hosted check; the browser returns to duna.coach. */
export async function startIdentityCheckAction(claimId: string) {
  return runAction("web.identity_check.start", async () => {
    const caller = await getServerCaller();
    return caller.player.profileClaimIdentity.start({
      claimId,
      platform: "web",
      idempotencyKey: crypto.randomUUID(),
    });
  });
}

/** Sends the claim to review marked unverified. */
export async function sendWithoutVerifyingAction(claimId: string) {
  return runAction("web.identity_check.skip", async () => {
    const caller = await getServerCaller();
    const view = await caller.player.profileClaimIdentity.sendWithoutVerifying({
      claimId,
    });
    revalidatePath("/app/identity-check");
    return view;
  });
}
