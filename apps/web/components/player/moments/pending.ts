import type { MomentsMoment } from "@duna/api";
import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";
import { type RingLevelUp, ringLevelUp } from "./moments-model";

/**
 * The signed-in person's unseen moment about one thing: the page that is
 * open (a match result, an event match). The server answers only for a
 * confirmed result, so nothing shows before the other side confirms. A
 * failure here never costs the person the page.
 */
export async function pendingMomentsFor(subject: {
  readonly type: MomentsMoment["subject"]["type"];
  readonly id: string;
}): Promise<MomentsMoment[]> {
  try {
    const caller = await getServerCaller();
    return (await caller.player.moments.pending({ subject, surface: "web" }))
      .moments;
  } catch (error) {
    report(error, { event: "web.moments.pending_failed" });
    return [];
  }
}

/**
 * The level-up the person's RatingRing celebrates: the highest whole level
 * crossed that they have not seen (the server's once-only ledger). Null for
 * none, while acting for someone else, or on any failure.
 */
export async function pendingLevelUp(
  personId: string | null | undefined,
): Promise<RingLevelUp | null> {
  if (!personId) return null;
  try {
    const caller = await getServerCaller();
    const { moments } = await caller.player.moments.pending({
      subject: { type: "rating", id: personId },
      surface: "web",
    });
    return ringLevelUp(moments);
  } catch (error) {
    report(error, { event: "web.moments.level_up_failed" });
    return null;
  }
}
