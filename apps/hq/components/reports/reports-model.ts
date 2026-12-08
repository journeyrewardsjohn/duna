/**
 * Reports (H-REPORTS): pure helpers for the screens. Headlines in plain
 * words, the period switch, chart series, and the CSV for each report.
 *
 * Nothing here invents a figure. A number the answer does not carry (fill
 * with no sessions, attendance nobody recorded, money for someone who may
 * not see it) is said to be unavailable, never shown as zero.
 */
import type {
  ReportsKind,
  ReportsOverview,
  ReportsPeriodKey,
  ReportsSessionRow,
} from "@duna/api";
import { formatMoney } from "@duna/core";
import type { ChartSeries } from "@duna/ui/tideline";

export const REPORT_PERIODS: readonly {
  readonly key: ReportsPeriodKey;
  readonly label: string;
}[] = [
  { key: "this-week", label: "This week" },
  { key: "this-month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "last-90-days", label: "Last 90 days" },
];

export const DEFAULT_PERIOD: ReportsPeriodKey = "this-month";

export function periodFrom(value: string | undefined): ReportsPeriodKey {
  return (
    REPORT_PERIODS.find((period) => period.key === value)?.key ?? DEFAULT_PERIOD
  );
}

export const REPORT_KINDS: readonly ReportsKind[] = [
  "activity",
  "filling",
  "new-people",
  "slipping",
  "earnings",
];

export function reportKindFrom(value: string): ReportsKind | undefined {
  return REPORT_KINDS.find((kind) => kind === value);
}

/** Each report's name, the question it answers, and whether its rows name people. */
export const REPORT_META: Readonly<
  Record<
    ReportsKind,
    {
      readonly title: string;
      readonly question: string;
      readonly personal: boolean;
      readonly money: boolean;
    }
  >
> = {
  activity: {
    title: "Bookings",
    question: "How busy were we?",
    personal: false,
    money: false,
  },
  filling: {
    title: "What is filling",
    question: "What is filling, and what is not?",
    personal: false,
    money: false,
  },
  "new-people": {
    title: "New people",
    question: "Who is new?",
    personal: true,
    money: false,
  },
  slipping: {
    title: "Slipping away",
    question: "Who is slipping away?",
    personal: true,
    money: false,
  },
  earnings: {
    title: "Earnings",
    question: "What did we earn, and from what?",
    personal: false,
    money: true,
  },
};

/** The previous period in words: "October", "last week", "the 90 days before". */
export function previousLabel(period: ReportsOverview["period"]): string {
  switch (period.key) {
    case "this-week":
      return "last week";
    case "last-90-days":
      return "the 90 days before";
    default:
      return new Intl.DateTimeFormat("en-US", {
        month: "long",
        timeZone: period.timeZone,
      }).format(new Date(Date.parse(period.previousStartsAt) + 86_400_000 * 3));
  }
}

/** "this month", "in November", "this week", "in the last 90 days". */
export function periodPhrase(period: ReportsOverview["period"]): string {
  switch (period.key) {
    case "this-week":
      return "this week";
    case "this-month":
      return "this month";
    case "last-month":
      return `in ${period.label.split(" ")[0]}`;
    case "last-90-days":
      return "in the last 90 days";
  }
}

export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** "12% more than October", "the same as last week", "" when there is no base. */
export function changeVersus(
  current: number,
  previous: number,
  against: string,
): string {
  if (previous === 0) return current === 0 ? `the same as ${against}` : "";
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return `about the same as ${against}`;
  return `${Math.abs(change)}% ${change > 0 ? "more" : "fewer"} than ${against}`;
}

export function percentText(value: number | undefined): string {
  return value === undefined ? "Not available" : `${Math.round(value)}%`;
}

export function money(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor, currency);
}

/** Whole currency units for chart axes and figures ($12,480). */
export function moneyShort(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Math.round(amountMinor / 100));
}

export function dayText(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone,
  }).format(new Date(iso));
}

export function dateTimeText(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

// --------------------------------------------------------------- charts

/** A week's axis label; a week that began before the period starts at its first day. */
export function weekLabel(
  weekStartsAt: string,
  period: ReportsOverview["period"],
): string {
  return dayText(
    weekStartsAt < period.startsAt ? period.startsAt : weekStartsAt,
    period.timeZone,
  );
}

/** Week by week only means something with two weeks or more. */
export function showsWeeks(weeks: readonly unknown[]): boolean {
  return weeks.length >= 2;
}

/** The longer period to suggest when this one is too short for a trend. */
export function longerPeriod(key: ReportsPeriodKey): ReportsPeriodKey {
  return key === "this-week" ? "this-month" : "last-90-days";
}

/** Places booked each week, as a chart series. */
export function bookingsByWeek(report: ReportsOverview): ChartSeries {
  return {
    id: "bookings",
    label: "Places booked",
    data: report.activity.weekly.map((week) => ({
      key: week.startsAt,
      label: weekLabel(week.startsAt, report.period),
      value: week.bookings,
    })),
  };
}

/** Money collected each week (minor units); absent without money access. */
export function earningsByWeek(
  report: ReportsOverview,
): ChartSeries | undefined {
  const earnings = report.earnings;
  if (!earnings) return undefined;
  return {
    id: "collected",
    label: "Collected",
    tone: "hardwood",
    data: earnings.weekly.map((week) => ({
      key: week.startsAt,
      label: weekLabel(week.startsAt, report.period),
      value: week.amountMinor,
    })),
  };
}

/** How full each kind of session was (percent), fullest first. */
export function fillChartSeries(series: readonly SeriesFill[]): ChartSeries {
  return {
    id: "filled",
    label: "Places filled",
    data: series.map((entry) => ({
      key: entry.title,
      label: entry.title,
      value: entry.percent,
      detail: `${plural(entry.sessions, "session", "sessions")} · ${entry.booked} of ${entry.capacity} places`,
    })),
  };
}

/** What was collected from each kind of sale (minor units), largest first. */
export function earningsBySourceSeries(
  earnings: NonNullable<ReportsOverview["earnings"]>,
): ChartSeries {
  return {
    id: "by-source",
    label: "Collected",
    tone: "hardwood",
    data: [...earnings.bySource]
      .sort((a, b) => b.amountMinor - a.amountMinor)
      .map((entry) => ({
        key: entry.source,
        label: EARNING_SOURCE_LABELS[entry.source],
        value: entry.amountMinor,
        detail: plural(entry.sales, "sale", "sales"),
      })),
  };
}

export interface SeriesFill {
  readonly title: string;
  readonly sessions: number;
  readonly booked: number;
  readonly capacity: number;
  readonly percent: number;
}

/** Sessions grouped by name (a weekly clinic is one line), fullest first. */
export function fillBySeries(rows: readonly ReportsSessionRow[]): SeriesFill[] {
  const groups = new Map<
    string,
    { sessions: number; booked: number; capacity: number }
  >();
  for (const row of rows) {
    const group = groups.get(row.title) ?? {
      sessions: 0,
      booked: 0,
      capacity: 0,
    };
    group.sessions += 1;
    group.booked += row.booked;
    group.capacity += row.capacity;
    groups.set(row.title, group);
  }
  return [...groups.entries()]
    .filter(([, group]) => group.capacity > 0)
    .map(([title, group]) => ({
      title,
      ...group,
      percent: Math.round((group.booked / group.capacity) * 100),
    }))
    .sort((a, b) => b.percent - a.percent || a.title.localeCompare(b.title));
}

export const EARNING_SOURCE_LABELS: Readonly<
  Record<
    NonNullable<ReportsOverview["earnings"]>["bySource"][number]["source"],
    string
  >
> = {
  sessions: "Sessions and events",
  courts: "Court hire",
  memberships: "Memberships and plans",
  shop: "Shop",
  other: "Other",
};

// ------------------------------------------------------------- headlines

export function activityHeadline(report: ReportsOverview): string {
  const { activity, period } = report;
  if (activity.sessions === 0) {
    return `No sessions ran ${periodPhrase(period)}.`;
  }
  const change = changeVersus(
    activity.bookings,
    activity.previousBookings,
    previousLabel(period),
  );
  return `${plural(activity.bookings, "place", "places")} booked across ${plural(
    activity.sessions,
    "session",
    "sessions",
  )} ${periodPhrase(period)}${change ? `, ${change}` : ""}.`;
}

export function attendanceLine(report: ReportsOverview): string {
  const attendance = report.activity.attendance;
  if (!attendance) {
    return "Attendance: not recorded for these sessions yet.";
  }
  return `Attendance recorded: ${plural(attendance.attended, "person came", "people came")}, ${plural(
    attendance.noShows,
    "no-show",
    "no-shows",
  )}.`;
}

export function fillingHeadline(report: ReportsOverview): string {
  const series = fillBySeries(report.filling.rows);
  if (report.filling.fillPercent === undefined || series.length === 0) {
    return `Nothing with places ran ${periodPhrase(report.period)}, so there is no fill to show.`;
  }
  const best = series[0]!;
  const worst = series.at(-1)!;
  const overall = `Sessions were ${percentText(report.filling.fillPercent)} full ${periodPhrase(
    report.period,
  )}`;
  if (series.length === 1) return `${overall}.`;
  return `${overall}. ${best.title} fills best (${best.percent}%); ${worst.title} has the most room (${worst.percent}%).`;
}

export function newPeopleHeadline(report: ReportsOverview): string {
  const { newPeople, period } = report;
  if (newPeople.count === 0) {
    return `No one new joined ${periodPhrase(period)}.`;
  }
  const change = changeVersus(
    newPeople.count,
    newPeople.previousCount,
    previousLabel(period),
  );
  return `${plural(newPeople.count, "person", "people")} joined ${periodPhrase(period)}${
    change ? `, ${change}` : ""
  }.`;
}

export function slippingHeadline(report: ReportsOverview): string {
  const count = report.slipping.count;
  if (count === 0) {
    return "No regulars are slipping away: everyone who played recently has played again or has something booked.";
  }
  return `${plural(count, "regular has", "regulars have")} not played for three weeks or more and ${
    count === 1 ? "has" : "have"
  } nothing booked.`;
}

export function earningsHeadline(report: ReportsOverview): string | undefined {
  const earnings = report.earnings;
  if (!earnings) return undefined;
  if (earnings.collectedMinor === 0) {
    return `No paid orders ${periodPhrase(report.period)}.`;
  }
  const change = changeVersus(
    earnings.collectedMinor,
    earnings.previousCollectedMinor,
    previousLabel(report.period),
  ).replace("fewer", "less");
  const top = [...earnings.bySource].sort(
    (a, b) => b.amountMinor - a.amountMinor,
  )[0];
  const share = top
    ? ` Most came from ${EARNING_SOURCE_LABELS[top.source].toLowerCase()} (${Math.round(
        (top.amountMinor / earnings.collectedMinor) * 100,
      )}%).`
    : "";
  return `${moneyShort(earnings.collectedMinor, earnings.currency)} collected ${periodPhrase(
    report.period,
  )}${change ? `, ${change}` : ""}.${share}`;
}

// ------------------------------------------------------------------ CSV

function csvCell(value: string): string {
  // A leading formula character is neutralised so a spreadsheet won't run it.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

const isoDay = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(iso));

const decimal = (minor: number) => (minor / 100).toFixed(2);

/**
 * A report's rows as a table: the header, then one line per row. Undefined
 * when the answer does not carry those rows for this viewer (no money, or
 * no names): the caller refuses the download rather than sending a blank.
 */
export function reportTable(
  report: ReportsOverview,
  kind: ReportsKind,
): { readonly header: string[]; readonly rows: string[][] } | undefined {
  const zone = report.period.timeZone;
  switch (kind) {
    case "activity":
    case "filling": {
      const rows =
        kind === "activity" ? report.activity.rows : report.filling.rows;
      return {
        header: [
          "Session",
          "Date",
          "Places",
          "Booked",
          "Fill %",
          "Came",
          "No-shows",
        ],
        rows: rows.map((row) => [
          row.title,
          isoDay(row.startsAt, zone),
          String(row.capacity),
          String(row.booked),
          row.capacity > 0
            ? String(Math.round((row.booked / row.capacity) * 100))
            : "",
          row.attended === undefined ? "" : String(row.attended),
          row.noShows === undefined ? "" : String(row.noShows),
        ]),
      };
    }
    case "new-people": {
      const rows = report.newPeople.rows;
      if (!rows) return undefined;
      return {
        header: ["Name", "Joined", "As", "First session"],
        rows: rows.map((row) => [
          row.displayName,
          isoDay(row.joinedAt, zone),
          row.relationship,
          row.firstSessionAt ? isoDay(row.firstSessionAt, zone) : "",
        ]),
      };
    }
    case "slipping": {
      const rows = report.slipping.rows;
      if (!rows) return undefined;
      return {
        header: [
          "Name",
          "Last played",
          "Days quiet",
          "Sessions in the 12 weeks before",
        ],
        rows: rows.map((row) => [
          row.displayName,
          isoDay(row.lastPlayedAt, zone),
          String(row.daysQuiet),
          String(row.sessionsBefore),
        ]),
      };
    }
    case "earnings": {
      const earnings = report.earnings;
      if (!earnings) return undefined;
      return {
        header: ["Date", "What", "From", `Amount (${earnings.currency})`],
        rows: earnings.rows.map((row) => [
          isoDay(row.paidAt, zone),
          row.description,
          EARNING_SOURCE_LABELS[row.source],
          decimal(row.amountMinor),
        ]),
      };
    }
  }
}

export function reportFileName(
  kind: ReportsKind,
  period: ReportsOverview["period"],
): string {
  return `${kind}-${period.key}-${isoDay(period.startsAt, period.timeZone)}.csv`;
}
