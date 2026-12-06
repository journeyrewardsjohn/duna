"use server";

/**
 * Moments actions, each one procedure of `player.moments.*` as the signed-in
 * person. The API decides what may be shared and by whom (a junior's link is
 * the guardian's to make and to take down); a page never grants that.
 */
import type { MomentsShareLinkOutput } from "@duna/api";
import { getServerCaller } from "@/lib/api";
import "@/lib/moment-revoke";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";

export async function markMomentsSeenAction(
  keys: readonly string[],
): Promise<ActionResult<{ seen: number }>> {
  return runAction("web.moments.mark_seen_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.moments.markSeen({ keys: [...keys], surface: "web" });
  });
}

export async function shareMomentAction(input: {
  readonly key: string;
  readonly showRating: boolean;
  readonly hideOpponents: boolean;
}): Promise<ActionResult<MomentsShareLinkOutput>> {
  return runAction("web.moments.share_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.moments.share.create(input);
  });
}

export async function stopSharingMomentAction(
  token: string,
): Promise<ActionResult<{ revoked: boolean }>> {
  return runAction("web.moments.revoke_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.moments.share.revoke({ token });
  });
}
