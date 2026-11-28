"use server";

import type { ReportsKind, ReportsPeriodKey } from "@duna/api";
import { log } from "@duna/observability";
import { getServerContext } from "@/lib/api";
import { loadReports, reportsContext } from "@/components/reports/reports-data";
import {
  periodFrom,
  REPORT_META,
  reportFileName,
  reportKindFrom,
  reportTable,
  toCsv,
} from "@/components/reports/reports-model";
import type { ReportsActionResult } from "@/components/reports/reports-result";

/**
 * Downloads one report's rows as CSV (H-REPORTS). Built on the server from
 * the same answer the screen shows, so the role rules are the API's: no
 * earnings file without money access, no names file without members access.
 * The screen confirms before a file that names people. Logs carry the report
 * and a count, never a name or an amount.
 */
export async function exportReportAction(input: {
  readonly report: ReportsKind;
  readonly period: ReportsPeriodKey;
}): Promise<
  ReportsActionResult<{
    readonly csv: string;
    readonly count: number;
    readonly fileName: string;
  }>
> {
  const { requestId } = await getServerContext();
  const kind = reportKindFrom(input.report);
  const context = await reportsContext();
  if (!kind) {
    return {
      ok: false,
      code: "invalid",
      message: "That report doesn't exist. Nothing was downloaded.",
      reference: requestId,
    };
  }
  if (!context.capabilities.export) {
    log.info("hq.reports.action_needs_api", { action: "export" });
    return {
      ok: false,
      code: "not-configured",
      message:
        "Downloading reports isn't switched on yet. Nothing was downloaded.",
      reference: requestId,
    };
  }
  const loaded = await loadReports(periodFrom(input.period));
  if (loaded.state !== "ok") {
    return {
      ok: false,
      code: loaded.state === "denied" ? "denied" : "failed",
      message:
        loaded.state === "denied"
          ? "You need access to reports to download one. Nothing was downloaded."
          : "The report can't be read right now. Nothing was downloaded.",
      reference: loaded.state === "error" ? loaded.reference : requestId,
    };
  }
  const table = reportTable(loaded.data, kind);
  if (!table) {
    log.info("hq.reports.action_denied", { action: "export", report: kind });
    return {
      ok: false,
      code: "denied",
      message: REPORT_META[kind].money
        ? "Only people who can see the club's money can download earnings. Nothing was downloaded."
        : "Only people who can see members can download a list of names. Nothing was downloaded.",
      reference: requestId,
    };
  }
  log.info("hq.reports.exported", { report: kind, count: table.rows.length });
  return {
    ok: true,
    data: {
      csv: toCsv([table.header, ...table.rows]),
      count: table.rows.length,
      fileName: reportFileName(kind, loaded.data.period),
    },
  };
}
