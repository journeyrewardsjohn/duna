import type { ReportsKind, ReportsOverview } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { EmptyState, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AccessDeniedState } from "@/lib/access-state";
import { ExportReportButton } from "@/components/reports/export-button";
import { loadReports, reportsContext } from "@/components/reports/reports-data";
import {
  activityHeadline,
  dateTimeText,
  dayText,
  EARNING_SOURCE_LABELS,
  earningsHeadline,
  fillingHeadline,
  money,
  newPeopleHeadline,
  periodFrom,
  REPORT_META,
  reportKindFrom,
  slippingHeadline,
} from "@/components/reports/reports-model";
import {
  ReportsBlockState,
  ReportsScreen,
} from "@/components/reports/reports-screen";

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ report: string }>;
}): Promise<Metadata> {
  const kind = reportKindFrom((await params).report);
  return { title: kind ? `${REPORT_META[kind].title} · Reports` : "Reports" };
}

interface Column {
  readonly header: string;
  readonly numeric?: boolean;
}

interface Table {
  readonly columns: readonly Column[];
  readonly rows: readonly {
    readonly key: string;
    readonly cells: ReactNode[];
  }[];
  readonly truncated: boolean;
  readonly empty: string;
}

const relationship = { player: "Player", member: "Member", guardian: "Parent" };

function personLink(personId: string, name: string) {
  return <Link href={hqHref("member", { personId })}>{name}</Link>;
}

/** The rows behind a report's number, as the screen shows them. */
function tableFor(
  report: ReportsOverview,
  kind: ReportsKind,
): Table | undefined {
  const zone = report.period.timeZone;
  switch (kind) {
    case "activity":
    case "filling": {
      const source = kind === "activity" ? report.activity : report.filling;
      return {
        // The figures first, so a phone shows them before it scrolls.
        columns: [
          { header: "Session" },
          { header: "Booked", numeric: true },
          { header: "Places", numeric: true },
          { header: "Filled", numeric: true },
          { header: "When" },
          { header: "Came", numeric: true },
          { header: "No-shows", numeric: true },
        ],
        rows: source.rows.map((row) => ({
          key: row.sessionId,
          cells: [
            row.title,
            row.booked,
            row.capacity,
            row.capacity > 0
              ? `${Math.round((row.booked / row.capacity) * 100)}%`
              : "—",
            dateTimeText(row.startsAt, zone),
            row.attended ?? "Not recorded",
            row.noShows ?? "Not recorded",
          ],
        })),
        truncated: source.truncated,
        empty: "No sessions ran in this period.",
      };
    }
    case "new-people": {
      const rows = report.newPeople.rows;
      if (!rows) return undefined;
      return {
        columns: [
          { header: "Name" },
          { header: "Joined" },
          { header: "As" },
          { header: "First played" },
        ],
        rows: rows.map((row) => ({
          key: row.personId,
          cells: [
            personLink(row.personId, row.displayName),
            dayText(row.joinedAt, zone),
            relationship[row.relationship],
            row.firstSessionAt
              ? dayText(row.firstSessionAt, zone)
              : "Hasn't played yet",
          ],
        })),
        truncated: report.newPeople.truncated,
        empty: "No one new joined in this period.",
      };
    }
    case "slipping": {
      const rows = report.slipping.rows;
      if (!rows) return undefined;
      return {
        columns: [
          { header: "Name" },
          { header: "Last played" },
          { header: "Days quiet", numeric: true },
          { header: "Sessions before", numeric: true },
        ],
        rows: rows.map((row) => ({
          key: row.personId,
          cells: [
            personLink(row.personId, row.displayName),
            dayText(row.lastPlayedAt, zone),
            row.daysQuiet,
            row.sessionsBefore,
          ],
        })),
        truncated: report.slipping.truncated,
        empty: "No regulars are slipping away.",
      };
    }
    case "earnings": {
      const earnings = report.earnings;
      if (!earnings) return undefined;
      return {
        columns: [
          { header: "Date" },
          { header: "What" },
          { header: "From" },
          { header: "Amount", numeric: true },
        ],
        rows: earnings.rows.map((row, index) => ({
          key: `${row.orderId}-${index}`,
          cells: [
            dayText(row.paidAt, zone),
            row.description,
            EARNING_SOURCE_LABELS[row.source],
            money(row.amountMinor, earnings.currency),
          ],
        })),
        truncated: earnings.truncated,
        empty: "No paid orders in this period.",
      };
    }
  }
}

function headlineFor(report: ReportsOverview, kind: ReportsKind): string {
  switch (kind) {
    case "activity":
      return activityHeadline(report);
    case "filling":
      return fillingHeadline(report);
    case "new-people":
      return newPeopleHeadline(report);
    case "slipping":
      return slippingHeadline(report);
    case "earnings":
      return earningsHeadline(report) ?? "";
  }
}

/**
 * The rows behind one report's number (H-REPORTS): every session, every
 * new person, everyone slipping away, or every sale, for the period, with a
 * CSV download. Names and money follow the API's answer for this viewer.
 */
export default async function ReportRowsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ report: string }>;
  readonly searchParams: Promise<{ period?: string }>;
}) {
  const kind = reportKindFrom((await params).report);
  if (!kind) notFound();
  const period = periodFrom((await searchParams).period);
  const context = await reportsContext();
  const loaded = context.canRead ? await loadReports(period) : undefined;
  const report = loaded?.state === "ok" ? loaded.data : undefined;
  const meta = REPORT_META[kind];
  const table = report ? tableFor(report, kind) : undefined;
  const basePath = hqHref("reportsDetail", { report: kind });
  return (
    <ReportsScreen
      actions={
        report && table && context.capabilities.export ? (
          <ExportReportButton
            count={table.rows.length}
            period={period}
            periodLabel={report.period.label}
            personal={meta.personal}
            report={kind}
          />
        ) : undefined
      }
      askLabel={`${meta.title} report`}
      askStarters={[meta.question]}
      back={{ href: `${hqHref("reports")}?period=${period}`, label: "Reports" }}
      basePath={basePath}
      crumb={meta.title}
      description={
        report ? `${meta.question} · ${report.period.label}` : meta.question
      }
      period={period}
      title={meta.title}
    >
      {loaded && loaded.state !== "ok" ? (
        <div className="hqs-state">
          <ReportsBlockState
            loaded={loaded}
            organization={context.organization}
            retryHref={`${basePath}?period=${period}`}
          />
        </div>
      ) : report && !table ? (
        <div className="hqs-state">
          <AccessDeniedState
            area={
              meta.money ? "The club's earnings" : "Names of the club's people"
            }
            compact
            grantedBy={`an owner of ${context.organization}`}
          />
        </div>
      ) : report && table ? (
        <section
          aria-labelledby="rp-rows-headline"
          className="hqs-section rp-rows"
        >
          <p className="rp-headline" id="rp-rows-headline">
            {headlineFor(report, kind)}
          </p>
          {report.newPeople.rowsScope === "coached" && meta.personal ? (
            <p className="rp-note">Showing the people you coach.</p>
          ) : null}
          {table.rows.length === 0 ? (
            <EmptyState icon="info" title={table.empty} />
          ) : (
            <div className="rp-table-wrap">
              <table className="rp-table">
                <thead>
                  <tr>
                    {table.columns.map((column) => (
                      <th
                        data-numeric={column.numeric || undefined}
                        key={column.header}
                        scope="col"
                      >
                        {column.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.key}>
                      {row.cells.map((cell, index) =>
                        index === 0 ? (
                          <th key={index} scope="row">
                            {cell}
                          </th>
                        ) : (
                          <td
                            data-numeric={
                              table.columns[index]?.numeric || undefined
                            }
                            data-quiet={
                              typeof cell === "string" &&
                              (cell === "Not recorded" ||
                                cell === "Hasn't played yet")
                                ? true
                                : undefined
                            }
                            key={index}
                          >
                            {cell}
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {table.truncated ? (
            <Notice tone="info" title="Showing the first 500 rows">
              Choose a shorter period to see the rest.
            </Notice>
          ) : null}
        </section>
      ) : null}
    </ReportsScreen>
  );
}
