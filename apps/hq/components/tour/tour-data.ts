import "server-only";

import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";
import type { ShellSession } from "../shell/session-types";

/** Whether to open the tour now. A failed read opens nothing. */
export async function loadTour(session: ShellSession) {
  if (session.access !== "operator") return { due: false, director: false };
  try {
    return await (await getServerCaller()).operator.hqTour.status();
  } catch (error) {
    report(error, { event: "hq.tour.status_failed" });
    return { due: false, director: false };
  }
}
