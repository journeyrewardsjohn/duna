"use server";

/**
 * The player's side of Recruiting, each one procedure of
 * `player.recruiting.*` as the signed-in person. Who may fill in and who may
 * put a page up is the API's to decide.
 */
import type {
  RecruitingCollege,
  RecruitingMine,
  RecruitingProfileFields,
  RecruitingSharing,
  RecruitingVideo,
} from "@duna/api";
import type { PlayerCollegeStage } from "@duna/core/recruiting";
import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";

interface Whose {
  readonly personId?: string;
  readonly idempotencyKey: string;
}

function refresh(page: RecruitingMine): RecruitingMine {
  revalidatePath("/app/recruiting");
  return page;
}

export async function saveRecruitingFieldsAction(
  input: Whose & { readonly fields: RecruitingProfileFields },
): Promise<ActionResult<RecruitingMine>> {
  return runAction("web.recruiting.fields_failed", async () =>
    refresh(
      await (await getServerCaller()).player.recruiting.saveProfile(input),
    ),
  );
}

export async function saveRecruitingSharingAction(
  input: Whose & { readonly sharing: RecruitingSharing },
): Promise<ActionResult<RecruitingMine>> {
  return runAction("web.recruiting.sharing_failed", async () =>
    refresh(
      await (await getServerCaller()).player.recruiting.saveSharing(input),
    ),
  );
}

export async function setRecruitingStatusAction(
  input: Whose & { readonly status: "live" | "paused" },
): Promise<ActionResult<RecruitingMine>> {
  return runAction("web.recruiting.status_failed", async () =>
    refresh(
      await (
        await getServerCaller()
      ).player.recruiting.setStatus({ ...input, confirmed: true }),
    ),
  );
}

export async function saveRecruitingCollegesAction(
  input: Whose & {
    readonly colleges: {
      universityId: string;
      stage: PlayerCollegeStage;
      note: string;
      visibleToCollege: boolean;
    }[];
  },
): Promise<ActionResult<RecruitingMine>> {
  return runAction("web.recruiting.colleges_failed", async () =>
    refresh(
      await (await getServerCaller()).player.recruiting.saveColleges(input),
    ),
  );
}

/** The player's own Duna film, to choose from. */
export async function recruitingVideosAction(
  whose: Pick<Whose, "personId">,
): Promise<ActionResult<readonly RecruitingVideo[]>> {
  return runAction(
    "web.recruiting.videos_failed",
    async () =>
      (await (await getServerCaller()).player.recruiting.videos(whose)).videos,
  );
}

export async function findCollegesAction(
  q: string,
): Promise<ActionResult<readonly RecruitingCollege[]>> {
  return runAction(
    "web.recruiting.search_failed",
    async () =>
      (
        await (
          await getServerCaller()
        ).public.recruiting.colleges({ q, limit: 8 })
      ).colleges,
  );
}
