import type { ReportsKind, ReportsOverview } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { buttonClassName, Notice } from "@duna/ui/tideline";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageSection } from "../shell/page-header";
import { HorizontalBars, WeeklyColumns } from "./charts";
import {
  activityHeadline,
  attendanceLine,
  changeVersus,
  dayText,
  EARNING_SOURCE_LABELS,
  earningsHeadline,
  fillBySeries,
  fillingHeadline,
  moneyShort,
  newPeopleHeadline,
  percentText,
  plural,
  previousLabel,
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

/** One figure: what it counts, the number, how it compares, and its rows. */
function Figure({
  label,
  value,
  note,
  href,
  id,
}: {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
  readonly href: string;
  readonly id: string;
}) {
  return (
    <Link
      aria-describedby={`${id}-note`}
      className="rp-figure"
      href={href}
      id={id}
    >
      <span className="rp-figure__label">{label}</span>
      <span className="rp-figure__value">{value}</span>
      <span className="rp-figure__note" id={`${id}-note`}>
        {note || " "}
      </span>
    </Link>
  );
}

export function ReportFigures({
  report,
}: {
  readonly report: ReportsOverview;
}) {
  const against = previousLabel(report.period);
  const { activity, filling, newPeople, earnings, period } = report;
  return (
    <div
      aria-label="This period at a glance"
      className="rp-figures"
      role="group"
    >
      <Figure
        href={reportHref("activity", period.key)}
        id="rp-figure-bookings"
        label="Places booked"
        note={changeVersus(
          activity.bookings,
          activity.previousBookings,
          against,
        )}
        value={activity.bookings.toLocaleString("en-US")}
      />
      <Figure
        href={reportHref("filling", period.key)}
        id="rp-figure-fill"
        label="Places filled"
        note={
          filling.fillPercent === undefined
            ? "No sessions with places"
            : `${filling.booked.toLocaleString("en-US")} of ${filling.capacity.toLocaleString("en-US")} places`
        }
        value={percentText(filling.fillPercent)}
      />
      <Figure
        href={reportHref("new-people", period.key)}
        id="rp-figure-new"
        label="New people"
        note={changeVersus(newPeople.count, newPeople.previousCount, against)}
        value={newPeople.count.toLocaleString("en-US")}
      />
      {earnings ? (
        <Figure
          href={reportHref("earnings", period.key)}
          id="rp-figure-earned"
          label="Collected"
          note={changeVersus(
            earnings.collectedMinor,
            earnings.previousCollectedMinor,
            against,
          ).replace("fewer", "less")}
          value={moneyShort(earnings.collectedMinor, earnings.currency)}
        />
      ) : (
        <Figure
          href={reportHref("slipping", period.key)}
          id="rp-figure-slipping"
          label="Slipping away"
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
  const zone = report.period.timeZone;
  return (
    <PageSection
      aside={
        report.activity.sessions > 0 ? (
          <RowsLink kind="activity" report={report}>
            {`See the ${plural(report.activity.sessions, "session", "sessions")}`}
          </RowsLink>
        ) : null
      }
      id="rp-activity"
      title="How busy were we?"
    >
      <p className="rp-headline">{activityHeadline(report)}</p>
      {report.activity.sessions > 0 ? (
        <>
          <WeeklyColumns
            axisFormat={(value) => value.toLocaleString("en-US")}
            data={report.activity.weekly.map((week) => ({
              key: week.startsAt,
              // A week that began before the period is labelled from its first day.
              label: dayText(
                week.startsAt < report.period.startsAt
                  ? report.period.startsAt
                  : week.startsAt,
                zone,
              ),
              value: week.bookings,
              valueText: week.bookings.toLocaleString("en-US"),
            }))}
            id="rp-activity-chart"
            summary={`Places booked each week, ${report.period.label}.`}
            valueHeader="Places booked"
          />
          <p className="rp-note">{attendanceLine(report)}</p>
        </>
      ) : null}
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
        <HorizontalBars
          axisFormat={(value) => `${value}%`}
          data={shown.map((entry) => ({
            key: entry.title,
            label: entry.title,
            detail: `${plural(entry.sessions, "session", "sessions")} · ${entry.booked} of ${entry.capacity} places`,
            value: entry.percent,
            valueText: `${entry.percent}%`,
          }))}
          id="rp-filling-chart"
          labelHeader="Session"
          max={100}
          summary={`How full each kind of session was, ${report.period.label}, fullest first.`}
          valueHeader="Places filled"
        />
      ) : null}
      {series.length > shown.length ? (
        <p className="rp-note">
          {`${plural(series.length - shown.length, "more kind", "more kinds")} of session in the full list.`}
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
      {earnings.bySource.length > 0 ? (
        <HorizontalBars
          axisFormat={(value) => moneyShort(value, earnings.currency)}
          data={earnings.bySource.map((entry) => ({
            key: entry.source,
            label: EARNING_SOURCE_LABELS[entry.source],
            detail: plural(entry.sales, "sale", "sales"),
            value: entry.amountMinor,
            valueText: moneyShort(entry.amountMinor, earnings.currency),
          }))}
          id="rp-earnings-chart"
          labelHeader="From"
          summary={`What the club collected by what was sold, ${report.period.label}.`}
          valueHeader="Collected"
        />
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
