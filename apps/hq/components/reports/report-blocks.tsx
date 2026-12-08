import type { ReportsKind, ReportsOverview } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  BarChart,
  buttonClassName,
  Notice,
  StatTile,
  TrendChart,
} from "@duna/ui/tideline";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageSection } from "../shell/page-header";
import {
  activityHeadline,
  attendanceLine,
  bookingsByWeek,
  changeVersus,
  dayText,
  earningsBySourceSeries,
  earningsByWeek,
  earningsHeadline,
  fillBySeries,
  fillChartSeries,
  fillingHeadline,
  longerPeriod,
  moneyShort,
  newPeopleHeadline,
  percentText,
  plural,
  previousLabel,
  REPORT_PERIODS,
  showsWeeks,
  slippingHeadline,
} from "./reports-model";

const SHOWN = 5;
const SHOWN_SERIES = 8;

export function reportHref(
  kind: ReportsKind,
  period: ReportsOverview["period"]["key"],
): string {
  return `${hqHref("reportsDetail", { report: kind })}?period=${period}`;
}

function RowsLink({
  kind,
  report,
  children,
}: {
  readonly kind: ReportsKind;
  readonly report: ReportsOverview;
  readonly children: ReactNode;
}) {
  return (
    <Link className="rp-link" href={reportHref(kind, report.period.key)}>
      {children}
    </Link>
  );
}

/**
 * One week is not a trend: say so and offer the next longer period, so the
 * section never ends at a single bar.
 */
function LongerPeriodNote({ report }: { readonly report: ReportsOverview }) {
  const next = longerPeriod(report.period.key);
  const label = REPORT_PERIODS.find((period) => period.key === next)!.label;
  return (
    <p className="rp-note">
      Week by week shows once a period spans two weeks.{" "}
      <Link className="rp-link" href={`${hqHref("reports")}?period=${next}`}>
        {`See ${label.toLowerCase()}`}
      </Link>
    </p>
  );
}

export function ReportFigures({
  report,
}: {
  readonly report: ReportsOverview;
}) {
  const against = previousLabel(report.period);
  const { activity, filling, newPeople, earnings, period } = report;
  const collected = earningsByWeek(report);
  return (
    <div
      aria-label="This period at a glance"
      className="rp-figures"
      role="group"
    >
      <StatTile
        href={reportHref("activity", period.key)}
        id="rp-figure-bookings"
        label="Places booked"
        linkComponent={Link}
        note={changeVersus(
          activity.bookings,
          activity.previousBookings,
          against,
        )}
        trend={
          showsWeeks(activity.weekly)
            ? { series: bookingsByWeek(report) }
            : undefined
        }
        value={activity.bookings.toLocaleString("en-US")}
      />
      <StatTile
        href={reportHref("filling", period.key)}
        id="rp-figure-fill"
        label="Places filled"
        linkComponent={Link}
        note={
          filling.fillPercent === undefined
            ? "No sessions with places"
            : `${filling.booked.toLocaleString("en-US")} of ${filling.capacity.toLocaleString("en-US")} places`
        }
        value={percentText(filling.fillPercent)}
      />
      <StatTile
        href={reportHref("new-people", period.key)}
        id="rp-figure-new"
        label="New people"
        linkComponent={Link}
        note={changeVersus(newPeople.count, newPeople.previousCount, against)}
        value={newPeople.count.toLocaleString("en-US")}
      />
      {earnings ? (
        <StatTile
          href={reportHref("earnings", period.key)}
          id="rp-figure-earned"
          label="Collected"
          linkComponent={Link}
          note={changeVersus(
            earnings.collectedMinor,
            earnings.previousCollectedMinor,
            against,
          ).replace("fewer", "less")}
          trend={
            collected && showsWeeks(collected.data)
              ? {
                  series: collected,
                  format: { kind: "money", currency: earnings.currency },
                }
              : undefined
          }
          value={moneyShort(earnings.collectedMinor, earnings.currency)}
        />
      ) : (
        <StatTile
          href={reportHref("slipping", period.key)}
          id="rp-figure-slipping"
          label="Slipping away"
          linkComponent={Link}
          note="Quiet three weeks or more"
          value={report.slipping.count.toLocaleString("en-US")}
        />
      )}
    </div>
  );
}

export function ActivitySection({
  report,
}: {
  readonly report: ReportsOverview;
}) {
  const { activity } = report;
  return (
    <PageSection
      aside={
        activity.sessions > 0 ? (
          <RowsLink kind="activity" report={report}>
            {`See the ${plural(activity.sessions, "session", "sessions")}`}
          </RowsLink>
        ) : null
      }
      id="rp-activity"
      title="How busy were we?"
    >
      <p className="rp-headline">{activityHeadline(report)}</p>
      {activity.sessions === 0 ? (
        <p className="rp-note">
          Bookings show here once sessions are on the schedule.{" "}
          <Link className="rp-link" href={hqHref("schedule")}>
            Open the schedule
          </Link>
        </p>
      ) : (
        <>
          {showsWeeks(activity.weekly) ? (
            <BarChart
              categoryHeader="Week starting"
              label="Places booked each week"
              series={[bookingsByWeek(report)]}
            />
          ) : (
            <LongerPeriodNote report={report} />
          )}
          <p className="rp-note">{attendanceLine(report)}</p>
        </>
      )}
    </PageSection>
  );
}

export function FillingSection({
  report,
}: {
  readonly report: ReportsOverview;
}) {
  const series = fillBySeries(report.filling.rows);
  const shown = series.slice(0, SHOWN_SERIES);
  return (
    <PageSection
      aside={
        series.length > 0 ? (
          <RowsLink kind="filling" report={report}>
            See every session
          </RowsLink>
        ) : null
      }
      id="rp-filling"
      title="What is filling, and what is not"
    >
      <p className="rp-headline">{fillingHeadline(report)}</p>
      {shown.length > 0 ? (
        <BarChart
          categoryHeader="Session"
          format={{ kind: "percent" }}
          label="How full each kind of session was"
          max={100}
          orientation="horizontal"
          series={[fillChartSeries(shown)]}
          summary={`How full each kind of session was, ${report.period.label}, fullest first.`}
        />
      ) : null}
      {series.length > shown.length ? (
        <p className="rp-note">
          {`${plural(series.length - shown.length, "more kind", "more kinds")} of session in `}
          <RowsLink kind="filling" report={report}>
            the full list
          </RowsLink>
          .
        </p>
      ) : null}
    </PageSection>
  );
}

function PeopleList({
  items,
}: {
  readonly items: readonly {
    readonly personId: string;
    readonly name: string;
    readonly meta: string;
  }[];
}) {
  return (
    <ul className="rp-people">
      {items.map((item) => (
        <li key={item.personId}>
          <Link href={hqHref("member", { personId: item.personId })}>
            {item.name}
          </Link>
          <span>{item.meta}</span>
        </li>
      ))}
    </ul>
  );
}

function namesNote(
  scope: ReportsOverview["newPeople"]["rowsScope"],
): string | undefined {
  return scope === "coached" ? "Showing the people you coach." : undefined;
}

export function NewPeopleSection({
  report,
}: {
  readonly report: ReportsOverview;
}) {
  const { newPeople } = report;
  const zone = report.period.timeZone;
  const relationship = {
    player: "Player",
    member: "Member",
    guardian: "Parent",
  };
  return (
    <PageSection
      aside={
        newPeople.rows && newPeople.rows.length > 0 ? (
          <RowsLink kind="new-people" report={report}>
            See everyone new
          </RowsLink>
        ) : null
      }
      id="rp-new"
      title="Who is new?"
    >
      <p className="rp-headline">{newPeopleHeadline(report)}</p>
      {newPeople.rows === undefined ? (
        newPeople.count > 0 ? (
          <p className="rp-note">
            Names are shown to people who can see the club's members.
          </p>
        ) : null
      ) : newPeople.rows.length > 0 ? (
        <>
          <PeopleList
            items={newPeople.rows.slice(0, SHOWN).map((row) => ({
              personId: row.personId,
              name: row.displayName,
              meta: [
                `${relationship[row.relationship]} · joined ${dayText(row.joinedAt, zone)}`,
                row.firstSessionAt
                  ? `first played ${dayText(row.firstSessionAt, zone)}`
                  : "hasn't played yet",
              ].join(" · "),
            }))}
          />
          {namesNote(newPeople.rowsScope) ? (
            <p className="rp-note">{namesNote(newPeople.rowsScope)}</p>
          ) : null}
        </>
      ) : newPeople.count > 0 ? (
        <p className="rp-note">None of them are people you coach yet.</p>
      ) : null}
    </PageSection>
  );
}

export function SlippingSection({
  report,
}: {
  readonly report: ReportsOverview;
}) {
  const { slipping } = report;
  const zone = report.period.timeZone;
  return (
    <PageSection
      aside={
        slipping.rows && slipping.rows.length > 0 ? (
          <RowsLink kind="slipping" report={report}>
            See everyone
          </RowsLink>
        ) : null
      }
      id="rp-slipping"
      title="Who is slipping away?"
    >
      <p className="rp-headline">{slippingHeadline(report)}</p>
      {slipping.rows === undefined ? (
        slipping.count > 0 ? (
          <p className="rp-note">
            Names are shown to people who can see the club's members.
          </p>
        ) : null
      ) : slipping.rows.length > 0 ? (
        <>
          <PeopleList
            items={slipping.rows.slice(0, SHOWN).map((row) => ({
              personId: row.personId,
              name: row.displayName,
              meta: `Last played ${dayText(row.lastPlayedAt, zone)} · ${plural(
                row.daysQuiet,
                "day",
                "days",
              )} quiet · ${plural(row.sessionsBefore, "session", "sessions")} before`,
            }))}
          />
          {namesNote(slipping.rowsScope) ? (
            <p className="rp-note">{namesNote(slipping.rowsScope)}</p>
          ) : null}
        </>
      ) : slipping.count > 0 ? (
        <p className="rp-note">None of them are people you coach.</p>
      ) : null}
    </PageSection>
  );
}

export function EarningsSection({
  report,
  canSetUpPayments,
}: {
  readonly report: ReportsOverview;
  readonly canSetUpPayments: boolean;
}) {
  const earnings = report.earnings;
  if (!earnings) return null;
  const headline = earningsHeadline(report);
  const money = { kind: "money", currency: earnings.currency } as const;
  const weekly = earningsByWeek(report);
  const weeks = weekly && showsWeeks(weekly.data) ? weekly : undefined;
  return (
    <PageSection
      aside={
        earnings.rows.length > 0 ? (
          <RowsLink kind="earnings" report={report}>
            See every sale
          </RowsLink>
        ) : null
      }
      className="rp-wide"
      id="rp-earnings"
      title="What did we earn, and from what?"
    >
      {!report.club.paymentsReady ? (
        <Notice
          action={
            canSetUpPayments ? (
              <Link
                className={buttonClassName({
                  size: "sm",
                  variant: "secondary",
                })}
                href={hqHref("moneyDunaPay")}
              >
                Open Duna Pay setup
              </Link>
            ) : undefined
          }
          title="Payments aren't set up yet"
          tone="warning"
        >
          Card payments start once Duna Pay setup is finished. Until then,
          earnings only include sales recorded another way.
        </Notice>
      ) : null}
      <p className="rp-headline">{headline}</p>
      {earnings.collectedMinor > 0 ? (
        <div className="rp-pair">
          {weeks ? (
            <div className="rp-pair__item">
              <h3 className="rp-subhead">Each week</h3>
              <TrendChart
                categoryHeader="Week starting"
                format={money}
                label="Collected each week"
                series={[weeks]}
              />
            </div>
          ) : null}
          {earnings.bySource.length > 0 ? (
            <div className="rp-pair__item">
              <h3 className="rp-subhead">By what was sold</h3>
              <BarChart
                categoryHeader="From"
                format={money}
                label="Collected by what was sold"
                orientation="horizontal"
                series={[earningsBySourceSeries(earnings)]}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="rp-note">
        Paid orders, before refunds.{" "}
        <Link className="rp-link" href={hqHref("money")}>
          Refunds and payouts are in Money
        </Link>
        .
      </p>
    </PageSection>
  );
}
