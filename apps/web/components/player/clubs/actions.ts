"use server";

/**
 * Club profile actions, each one procedure of `player.clubProfiles.*` as the
 * signed-in person. Who may fill in, say yes and take a page down is the
 * API's to decide.
 */
import type { ClubProfile } from "@duna/api";
import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";

interface Whose {
  readonly organizationId: string;
  readonly personId?: string;
}

function refresh(profile: ClubProfile): ClubProfile {
  revalidatePath("/app/profile", "layout");
  return profile;
}

export async function fillClubProfileAction(
  input: Whose & { readonly answers: { fieldId: string; value: string }[] },
): Promise<ActionResult<ClubProfile>> {
  return runAction("web.clubs.fill_failed", async () =>
    refresh(await (await getServerCaller()).player.clubProfiles.fill(input)),
  );
}

export async function answerSharingAction(
  input: Whose & {
    readonly answer: "yes" | "no";
    readonly askedAt: string;
  },
): Promise<ActionResult<ClubProfile>> {
  return runAction("web.clubs.answer_failed", async () =>
    refresh(
      await (await getServerCaller()).player.clubProfiles.answerSharing(input),
    ),
  );
}

export async function stopSharingAction(
  input: Whose,
): Promise<ActionResult<ClubProfile>> {
  return runAction("web.clubs.stop_failed", async () =>
    refresh(
      await (await getServerCaller()).player.clubProfiles.stopSharing(input),
    ),
  );
}
