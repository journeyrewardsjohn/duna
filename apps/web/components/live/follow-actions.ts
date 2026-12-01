"use server";

import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

/**
 * Follow or stop following a team, for a signed-in person
 * (`player.live.followTeam`): their court, time and result notices come to
 * them. A signed-out visitor never reaches this: their pins stay on the device.
 */
export async function setTeamFollowAction(input: {
  readonly sessionId: string;
  readonly teamId: string;
  readonly follow: boolean;
}) {
  return runAction("web.live.follow_team", async () => {
    const caller = await getServerCaller();
    const answer = input.follow
      ? await caller.player.live.followTeam({
          sessionId: input.sessionId,
          teamId: input.teamId,
        })
      : await caller.player.live.unfollowTeam({
          sessionId: input.sessionId,
          teamId: input.teamId,
        });
    return answer.teamIds;
  });
}
