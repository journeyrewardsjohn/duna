/**
 * Reports (H-REPORTS): turns the club's raw facts for a period into the
 * answer `operator.reports.overview` returns. Pure, so the database and
 * demo paths give the same shape and the rules are unit-tested once.
 *
 * Definitions (also the copy on the screen):
 * - a booking is a place taken in a session that runs in the period
 *   (cancelled, refunded, waitlisted, invited and unpaid holds excluded);
 * - fill is places booked over places offered, across sessions that run;
 * - someone new joined the club (player, member or parent) in the period;
 * - someone is slipping away when they last played three to twelve weeks
 *   before the end of the period and have nothing since and nothing booked;
 * - earnings are paid orders in the period, before refunds, by what was
 *   sold. Only built when the actor may see money.
 */
import type {
  ReportsEarningSource,
  ReportsOverview,
  ReportsPeriod,
  ReportsSessionRow,
} from "../../contracts/reports";
import { daysBetween, weekOf, weeksOf } from "./period";

export const REPORTS_ROW_LIMIT = 500;
type ReportsCurrency = NonNullable<ReportsOverview["earnings"]>["currency"];
const DAY_MS = 86_400_000;
const QUIET_FROM_DAYS = 21;
const QUIET_UNTIL_DAYS = 84;

/** Registration states that hold a place. */
const BOOKED = new Set(["confirmed", "checked-in"]);

export interface ReportsFacts {
  readonly club: {
    readonly members: number;
    readonly courts: number;
    readonly paymentsReady: boolean;
    readonly currency: ReportsCurrency;
  };
  /** Sessions that start in [previousStartsAt, endsAt). */
  readonly sessions: readonly {
    readonly id: string;
    readonly title: string;
    readonly startsAt: string;
    readonly capacity: number;
    readonly status: string;
  }[];
  readonly registrations: readonly {
    readonly sessionId: string;
    readonly personId: string;
    readonly status: string;
  }[];
  readonly attendance: readonly {
    readonly sessionId: string;
    readonly personId: string;
    readonly status: string;
  }[];
  /** People who joined in [previousStartsAt, endsAt). */
  readonly joined: readonly {
    readonly personId: string;
    readonly displayName: string;
    readonly relationship: "player" | "member" | "guardian";
    readonly joinedAt: string;
  }[];
  /**
   * Every booked session a person has from twelve weeks before the quiet
   * window to the far future (so "nothing booked" can be checked).
   */
  readonly plays: readonly {
    readonly personId: string;
    readonly displayName: string;
    readonly sessionStartsAt: string;
  }[];
  /** Paid order lines in [previousStartsAt, endsAt); absent without money access. */
  readonly sales?: readonly {
    readonly orderId: string;
    readonly paidAt: string;
    readonly kind: string;
    readonly description: string;
    readonly amountMinor: number;
  }[];
}

export interface ReportsAudience {
  readonly money: boolean;
  /** Which person rows the actor may see: none, the whole club, or these ids. */
  readonly people: "none" | "club" | ReadonlySet<string>;
}

/** What an order line was for, from its kind. */
export function earningSource(kind: string): ReportsEarningSource {
  const value = kind.toLowerCase();
  if (/plan|membership|subscription|pass|pack/.test(value))
    return "memberships";
  if (/booking|court|rental/.test(value)) return "courts";
  if (/product|merch|shop|inventory|retail/.test(value)) return "shop";
  if (
    /ticket|registration|session|class|clinic|lesson|event|division|service|camp|program/.test(
      value,
    )
  )
    return "sessions";
  return "other";
}

const SOURCE_ORDER: readonly ReportsEarningSource[] = [
  "sessions",
  "courts",
  "memberships",
  "shop",
  "other",
];

function within(at: string, from: string, to: string): boolean {
  const ms = Date.parse(at);
  return ms >= Date.parse(from) && ms < Date.parse(to);
}

function capped<T>(rows: readonly T[]): { rows: T[]; truncated: boolean } {
  return {
    rows: rows.slice(0, REPORTS_ROW_LIMIT),
    truncated: rows.length > REPORTS_ROW_LIMIT,
  };
}

function percent(booked: number, capacity: number): number | undefined {
  if (capacity <= 0) return undefined;
  return Math.min(100, Math.round((booked / capacity) * 1000) / 10);
}

function sessionRows(
  facts: ReportsFacts,
  from: string,
  to: string,
): ReportsSessionRow[] {
  const booked = new Map<string, number>();
  for (const registration of facts.registrations) {
    if (!BOOKED.has(registration.status)) continue;
    booked.set(
      registration.sessionId,
      (booked.get(registration.sessionId) ?? 0) + 1,
    );
  }
  const attended = new Map<string, { attended: number; noShows: number }>();
  for (const row of facts.attendance) {
    if (row.status !== "attended" && row.status !== "no-show") continue;
    const entry = attended.get(row.sessionId) ?? { attended: 0, noShows: 0 };
    if (row.status === "attended") entry.attended += 1;
    else entry.noShows += 1;
    attended.set(row.sessionId, entry);
  }
  return facts.sessions
    .filter(
      (session) =>
        session.status !== "draft" &&
        session.status !== "cancelled" &&
        within(session.startsAt, from, to),
    )
    .map((session) => {
      const recorded = attended.get(session.id);
      return {
        sessionId: session.id,
        title: session.title,
        startsAt: session.startsAt,
        capacity: session.capacity,
        booked: Math.min(booked.get(session.id) ?? 0, session.capacity),
        ...(recorded
          ? { attended: recorded.attended, noShows: recorded.noShows }
          : {}),
      };
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

function rowsAllowed(audience: ReportsAudience, personId: string): boolean {
  if (audience.people === "none") return false;
  if (audience.people === "club") return true;
  return audience.people.has(personId);
}

function rowsScope(audience: ReportsAudience) {
  if (audience.people === "none") return {};
  return {
    rowsScope:
      audience.people === "club" ? ("club" as const) : ("coached" as const),
  };
}

export function composeReports(input: {
  readonly period: ReportsPeriod;
  readonly now: Date;
  readonly facts: ReportsFacts;
  readonly audience: ReportsAudience;
}): ReportsOverview {
  const { period, facts, audience } = input;
  const weeks = weeksOf(period);

  // Activity and filling.
  const current = sessionRows(facts, period.startsAt, period.endsAt);
  const previous = sessionRows(
    facts,
    period.previousStartsAt,
    period.previousEndsAt,
  );
  const sum = (
    rows: readonly ReportsSessionRow[],
    key: "booked" | "capacity",
  ) => rows.reduce((total, row) => total + row[key], 0);
  const bookings = sum(current, "booked");
  const capacity = sum(current, "capacity");
  const weeklyBookings = new Map(weeks.map((week) => [week, 0]));
  for (const row of current) {
    const week = weekOf(Date.parse(row.startsAt), period.timeZone);
    weeklyBookings.set(week, (weeklyBookings.get(week) ?? 0) + row.booked);
  }
  const recorded = current.filter((row) => row.attended !== undefined);
  const activityRows = capped(current);
  const fillingRows = capped(
    [...current]
      .filter((row) => row.capacity > 0)
      .sort(
        (a, b) =>
          b.booked / b.capacity - a.booked / a.capacity ||
          Date.parse(a.startsAt) - Date.parse(b.startsAt),
      ),
  );
  const fillPercent = percent(bookings, capacity);
  const previousFill = percent(
    sum(previous, "booked"),
    sum(previous, "capacity"),
  );

  // New people (one row per person: the first way they joined).
  const firstJoin = new Map<string, ReportsFacts["joined"][number]>();
  for (const row of [...facts.joined].sort(
    (a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt),
  )) {
    if (!firstJoin.has(row.personId)) firstJoin.set(row.personId, row);
  }
  const joined = [...firstJoin.values()];
  const newInPeriod = joined.filter((row) =>
    within(row.joinedAt, period.startsAt, period.endsAt),
  );
  const newBefore = joined.filter((row) =>
    within(row.joinedAt, period.previousStartsAt, period.previousEndsAt),
  );
  const playsByPerson = new Map<string, number[]>();
  const nameOf = new Map<string, string>();
  for (const play of facts.plays) {
    const list = playsByPerson.get(play.personId) ?? [];
    list.push(Date.parse(play.sessionStartsAt));
    playsByPerson.set(play.personId, list);
    nameOf.set(play.personId, play.displayName);
  }
  for (const list of playsByPerson.values()) list.sort((a, b) => a - b);
  const newRows = capped(
    newInPeriod
      .filter((row) => rowsAllowed(audience, row.personId))
      .sort((a, b) => Date.parse(b.joinedAt) - Date.parse(a.joinedAt))
      .map((row) => {
        const first = playsByPerson.get(row.personId)?.[0];
        return {
          personId: row.personId,
          displayName: row.displayName,
          joinedAt: row.joinedAt,
          relationship: row.relationship,
          ...(first !== undefined
            ? { firstSessionAt: new Date(first).toISOString() }
            : {}),
        };
      }),
  );

  // Slipping away, as of the end of the period (or now, while it runs).
  const asOf = Math.min(input.now.getTime(), Date.parse(period.endsAt));
  const quietFrom = asOf - QUIET_UNTIL_DAYS * DAY_MS;
  const quietTo = asOf - QUIET_FROM_DAYS * DAY_MS;
  const slipping = [...playsByPerson.entries()]
    .flatMap(([personId, times]) => {
      const past = times.filter((time) => time <= asOf);
      const last = past.at(-1);
      if (last === undefined) return [];
      if (times.some((time) => time > last)) return []; // something booked
      if (last < quietFrom || last > quietTo) return [];
      return [
        {
          personId,
          displayName: nameOf.get(personId) ?? "",
          lastPlayedAt: new Date(last).toISOString(),
          daysQuiet: daysBetween(last, asOf),
          sessionsBefore: past.filter(
            (time) => time >= last - QUIET_UNTIL_DAYS * DAY_MS,
          ).length,
        },
      ];
    })
    .sort(
      (a, b) =>
        b.sessionsBefore - a.sessionsBefore || a.daysQuiet - b.daysQuiet,
    );
  const slippingRows = capped(
    slipping.filter((row) => rowsAllowed(audience, row.personId)),
  );

  const answer: ReportsOverview = {
    period,
    generatedAt: input.now.toISOString(),
    access: { money: audience.money, people: audience.people !== "none" },
    club: {
      members: facts.club.members,
      courts: facts.club.courts,
      paymentsReady: facts.club.paymentsReady,
    },
    activity: {
      bookings,
      previousBookings: sum(previous, "booked"),
      sessions: current.length,
      ...(recorded.length > 0
        ? {
            attendance: {
              attended: recorded.reduce((t, r) => t + (r.attended ?? 0), 0),
              noShows: recorded.reduce((t, r) => t + (r.noShows ?? 0), 0),
            },
          }
        : {}),
      weekly: weeks.map((week) => ({
        startsAt: week,
        bookings: weeklyBookings.get(week) ?? 0,
      })),
      rows: activityRows.rows,
      truncated: activityRows.truncated,
    },
    filling: {
      capacity,
      booked: bookings,
      ...(fillPercent !== undefined ? { fillPercent } : {}),
      ...(previousFill !== undefined
        ? { previousFillPercent: previousFill }
        : {}),
      rows: fillingRows.rows,
      truncated: fillingRows.truncated,
    },
    newPeople: {
      count: newInPeriod.length,
      previousCount: newBefore.length,
      ...(audience.people === "none" ? {} : { rows: newRows.rows }),
      ...rowsScope(audience),
      truncated: newRows.truncated,
    },
    slipping: {
      count: slipping.length,
      ...(audience.people === "none" ? {} : { rows: slippingRows.rows }),
      ...rowsScope(audience),
      truncated: slippingRows.truncated,
    },
  };
  if (!audience.money || !facts.sales) return answer;

  const sales = facts.sales;
  const inPeriod = sales.filter((sale) =>
    within(sale.paidAt, period.startsAt, period.endsAt),
  );
  const before = sales.filter((sale) =>
    within(sale.paidAt, period.previousStartsAt, period.previousEndsAt),
  );
  const bySource = new Map<
    ReportsEarningSource,
    { amountMinor: number; orders: Set<string> }
  >();
  const weeklyAmount = new Map(weeks.map((week) => [week, 0]));
  for (const sale of inPeriod) {
    const source = earningSource(sale.kind);
    const entry = bySource.get(source) ?? { amountMinor: 0, orders: new Set() };
    entry.amountMinor += sale.amountMinor;
    entry.orders.add(sale.orderId);
    bySource.set(source, entry);
    const week = weekOf(Date.parse(sale.paidAt), period.timeZone);
    weeklyAmount.set(week, (weeklyAmount.get(week) ?? 0) + sale.amountMinor);
  }
  const earningRows = capped(
    [...inPeriod]
      .sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt))
      .map((sale) => ({
        orderId: sale.orderId,
        paidAt: sale.paidAt,
        description: sale.description,
        source: earningSource(sale.kind),
        amountMinor: sale.amountMinor,
      })),
  );
  return {
    ...answer,
    earnings: {
      currency: facts.club.currency,
      collectedMinor: inPeriod.reduce((t, s) => t + s.amountMinor, 0),
      previousCollectedMinor: before.reduce((t, s) => t + s.amountMinor, 0),
      bySource: SOURCE_ORDER.flatMap((source) => {
        const entry = bySource.get(source);
        return entry
          ? [
              {
                source,
                amountMinor: entry.amountMinor,
                sales: entry.orders.size,
              },
            ]
          : [];
      }),
      weekly: weeks.map((week) => ({
        startsAt: week,
        amountMinor: weeklyAmount.get(week) ?? 0,
      })),
      rows: earningRows.rows,
      truncated: earningRows.truncated,
    },
  };
}
