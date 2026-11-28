"use client";

import type { ReportsKind, ReportsPeriodKey } from "@duna/api";
import { Button, useAction, useConfirm } from "@duna/ui/tideline";
import { exportReportAction } from "@/app/(next)/(hq)/reports/actions";
import { reportFailure, unwrap } from "./reports-result";

function download(csv: string, fileName: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const unit = (count: number, report: ReportsKind) =>
  report === "earnings"
    ? `${count} ${count === 1 ? "sale" : "sales"}`
    : report === "new-people" || report === "slipping"
      ? `${count} ${count === 1 ? "person" : "people"}`
      : `${count} ${count === 1 ? "session" : "sessions"}`;

/**
 * Downloads a report's rows as a spreadsheet file. A file that names people
 * is confirmed first (what is in it, how many, keep it private); a file of
 * sessions or sales downloads straight away.
 */
export function ExportReportButton({
  report,
  period,
  count,
  periodLabel,
  personal,
}: {
  readonly report: ReportsKind;
  readonly period: ReportsPeriodKey;
  readonly count: number;
  readonly periodLabel: string;
  readonly personal: boolean;
}) {
  const confirm = useConfirm();
  const perform = async () => {
    const result = unwrap(await exportReportAction({ report, period }));
    download(result.csv, result.fileName);
    return result;
  };
  const plain = useAction(perform, {
    messages: {
      success: (result) => `Downloaded ${unit(result.count, report)}`,
      error: "Could not download the report. Nothing was downloaded.",
    },
    report: reportFailure("hq.reports.export_failed"),
  });
  if (count === 0) return null;
  if (!personal) {
    return (
      <Button {...plain.buttonProps} size="sm" variant="secondary">
        Download CSV
      </Button>
    );
  }
  const what = unit(count, report);
  return (
    <>
      <Button
        onClick={() =>
          void confirm.run({
            tier: "strong",
            title: `Download ${what}?`,
            description:
              "A spreadsheet file with each person's name and the dates in this report. No contact details, health or payment details are in it.",
            scope: `${what} · ${periodLabel}`,
            consequence:
              "Anyone you share the file with can read these names. Keep it somewhere only the club can open.",
            verb: `Download ${what}`,
            cancelLabel: "Don't download",
            agentConfirm: `Downloads a file naming ${what}`,
            perform,
            success: (result) => `Downloaded ${unit(result.count, report)}`,
            report: reportFailure("hq.reports.export_failed"),
          })
        }
        size="sm"
        variant="secondary"
      >
        Download CSV
      </Button>
      {confirm.dialog}
    </>
  );
}
