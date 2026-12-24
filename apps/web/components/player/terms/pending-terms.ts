import "server-only";

import { report } from "@duna/observability";
import { cookies } from "next/headers";
import { getServerCaller } from "@/lib/api";
import { demoSwitchesAllowed } from "../demo";
import { DEMO_TERMS_COOKIE } from "./terms-paths";

/** The terms this player still has to agree to. A failed read asks next time. */
export async function pendingTerms(): Promise<{
  readonly version: string;
  /** The day they take effect, written out. */
  readonly effective: string;
} | null> {
  try {
    const caller = await getServerCaller();
    const terms = await caller.player.legal.terms();
    const asked =
      !terms.accepted ||
      (demoSwitchesAllowed() && (await cookies()).has(DEMO_TERMS_COOKIE));
    return asked
      ? {
          version: terms.version,
          effective: new Intl.DateTimeFormat("en-US", {
            dateStyle: "long",
            timeZone: "UTC",
          }).format(new Date(`${terms.effectiveDate}T12:00:00Z`)),
        }
      : null;
  } catch (error) {
    report(error, { event: "web.legal.terms_status_failed" });
    return null;
  }
}
