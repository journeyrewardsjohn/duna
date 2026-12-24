import "server-only";

import { legalDocument } from "@duna/core/legal-documents";
import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";
import { webUrl } from "../settings/settings-data";
import { demoTestCookie } from "../shell/hq-session";
import type { ShellSession } from "../shell/session-types";
import { DEMO_CLUB_TERMS_COOKIE } from "./terms-paths";

export interface PendingClubTerms {
  readonly version: string;
  /** The day they take effect, written out. */
  readonly effective: string;
  readonly links: {
    readonly terms: string;
    readonly dunaPay: string;
    readonly privacy: string;
  };
}

/**
 * The HQ Terms this owner still has to agree to for the club. Nobody but an
 * owner is asked, and a failed read asks next time.
 */
export async function pendingClubTerms(
  session: ShellSession,
): Promise<PendingClubTerms | null> {
  if (session.access !== "operator" || !session.roles.includes("owner")) {
    return null;
  }
  try {
    const caller = await getServerCaller();
    const [terms, asked] = await Promise.all([
      caller.operator.legal.terms(),
      demoTestCookie(DEMO_CLUB_TERMS_COOKIE),
    ]);
    if (terms.accepted && asked !== "ask") return null;
    return {
      version: terms.version,
      effective: new Intl.DateTimeFormat("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(new Date(`${terms.effectiveDate}T12:00:00Z`)),
      links: {
        terms: webUrl(legalDocument("hq-terms").path),
        dunaPay: webUrl(legalDocument("duna-pay").path),
        privacy: webUrl(legalDocument("privacy").path),
      },
    };
  } catch (error) {
    report(error, { event: "hq.legal.terms_status_failed" });
    return null;
  }
}
