"use server";

import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";

/** The tour was finished or skipped. A failed save only means it shows again. */
export async function finishTourAction(): Promise<void> {
  try {
    await (await getServerCaller()).operator.hqTour.finish();
  } catch (error) {
    report(error, { event: "hq.tour.finish_failed" });
  }
}
