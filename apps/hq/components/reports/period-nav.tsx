"use client";

import type { ReportsPeriodKey } from "@duna/api";
import { SubNav } from "@duna/ui/tideline";
import { renderNextLink } from "../money/money-subnav";
import { REPORT_PERIODS } from "./reports-model";

/**
 * The period switch: four links, the current one marked. The period lives
 * in the address (`?period=`), so a report is shareable and Back works.
 */
export function ReportsPeriodNav({
  current,
  basePath,
}: {
  readonly current: ReportsPeriodKey;
  /** "/reports" or "/reports/filling". */
  readonly basePath: string;
}) {
  return (
    <SubNav
      current={current}
      items={REPORT_PERIODS.map((period) => ({
        id: period.key,
        label: period.label,
        href: `${basePath}?period=${period.key}`,
      }))}
      label="Report period"
      renderLink={renderNextLink}
    />
  );
}
