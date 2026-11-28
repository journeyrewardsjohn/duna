import { Chip } from "@duna/ui/tideline";
import type { Metadata } from "next";
import {
  ActivitySection,
  EarningsSection,
  FillingSection,
  NewPeopleSection,
  ReportFigures,
  SlippingSection,
} from "@/components/reports/report-blocks";
import { loadReports, reportsContext } from "@/components/reports/reports-data";
import { periodFrom } from "@/components/reports/reports-model";
import {
  ReportsBlockState,
  ReportsScreen,
} from "@/components/reports/reports-screen";

export const metadata: Metadata = { title: "Reports" };

/**
 * Reports (H-REPORTS, H13): the questions a club owner asks, for one
 * period. How busy were we, what is filling, who is new, who is slipping
 * away, and (for people who may see money) what we earned and from what.
 * Every number links to the rows behind it.
 */
export default async function ReportsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ period?: string }>;
}) {
  const period = periodFrom((await searchParams).period);
  const context = await reportsContext();
  const loaded = context.canRead ? await loadReports(period) : undefined;
  const report = loaded?.state === "ok" ? loaded.data : undefined;
  return (
    <ReportsScreen
      askLabel="Reports"
      askStarters={[
        "How are we doing this month?",
        "Which sessions have the most room?",
        "Who hasn't played in a while?",
      ]}
      basePath="/reports"
      description={
        report
          ? `How ${context.organization} is doing · ${report.period.label}${
              report.period.toDate && report.period.key !== "last-90-days"
                ? " so far"
                : ""
            }`
          : `How ${context.organization} is doing`
      }
      meta={
        report ? (
          <>
            <Chip
              kind="metric"
              value={report.club.members.toLocaleString("en-US")}
            >
              Members
            </Chip>
            <Chip
              kind="metric"
              value={report.club.courts.toLocaleString("en-US")}
            >
              Courts
            </Chip>
          </>
        ) : undefined
      }
      period={period}
      title="Reports"
    >
      {loaded && loaded.state !== "ok" ? (
        <div className="hqs-state">
          <ReportsBlockState
            loaded={loaded}
            organization={context.organization}
            retryHref={`/reports?period=${period}`}
          />
        </div>
      ) : report ? (
        <>
          <ReportFigures report={report} />
          <div className="rp-grid">
            <ActivitySection report={report} />
            <FillingSection report={report} />
            <NewPeopleSection report={report} />
            <SlippingSection report={report} />
            <EarningsSection
              canSetUpPayments={context.canSetUpPayments}
              report={report}
            />
          </div>
        </>
      ) : null}
    </ReportsScreen>
  );
}
