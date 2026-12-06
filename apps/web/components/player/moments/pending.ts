import type { MomentsMoment } from "@duna/api";
import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";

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
