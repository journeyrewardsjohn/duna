import type { ReportsOverview, ReportsPeriodKey } from "@duna/api";
import { log, report } from "@duna/observability";
import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { procedurePaths } from "../people/people-data";
import { getHqSession, hasScope } from "../shell/hq-session";
import type { ShellSession } from "../shell/session-types";
import {
  capabilitiesFrom,
  type ReportsCapabilities,
} from "./reports-capabilities";

/**
 * Reports' read (H-REPORTS): `operator.reports.overview` for one period,
 * turned into an honest result: the answer; "you need access"; "not
 * configured yet" (the procedure is not served); or a failure with its
 * reference. What the viewer may see (money, names) is decided by the API;
 * the screen renders what the answer carries and nothing else.
 */
export type ReportsLoaded =
  | { readonly state: "ok"; readonly data: ReportsOverview }
  | { readonly state: "denied" }
  | { readonly state: "not-configured" }
  | { readonly state: "error"; readonly reference: string };

export interface ReportsContext {
  readonly session: ShellSession;
  readonly organization: string;
  readonly canRead: boolean;
  /** May open Duna Pay setup (the payments notice's link). */
  readonly canSetUpPayments: boolean;
  readonly capabilities: ReportsCapabilities;
}

export const reportsContext = cache(async (): Promise<ReportsContext> => {
  const session = await getHqSession();
  return {
    session,
    organization: session.organization?.name ?? "your club",
    canRead: hasScope(session, "reports:read"),
    canSetUpPayments: hasScope(session, "payments:write"),
    capabilities: capabilitiesFrom(procedurePaths()),
  };
});

export const loadReports = cache(
  async (period: ReportsPeriodKey): Promise<ReportsLoaded> => {
    const { capabilities } = await reportsContext();
    if (!capabilities.overview) {
      log.info("hq.reports.not_configured", { period });
      return { state: "not-configured" };
    }
    try {
      const caller = await getServerCaller();
      return {
        state: "ok",
        data: await caller.operator.reports.overview({ period }),
      };
    } catch (error) {
      if (isPermissionDenied(error)) return { state: "denied" };
      const reference = report(error, {
        event: "hq.reports.load_failed",
        tags: { period },
      });
      return { state: "error", reference };
    }
  },
);
