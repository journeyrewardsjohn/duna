/**
 * Demo fixtures: reports (owner: H-REPORTS). The raw facts
 * `operator.reports.overview` reads in demo mode (no Duna Database), built
 * from a `now` the caller passes so every period has data.
 *
 * Four weekly sessions over the last six months, who joined, who played,
 * and paid order lines. The named people are the demo club's own (Maya
 * Chen, Jordan Smith, Ava and Elena Patel, Noah Martinez: the HQ People demo
 * list); everyone else is a place count only. Prices are illustrative; no
 * real people, no real money.
 */
import { demoId } from "./ids";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** The demo club is in Los Angeles; this keeps evening sessions in the evening. */
const LA_OFFSET_MS = 8 * HOUR_MS;

export const reportsDemoPeople = {
  maya: { id: "10000000-0000-4000-8000-000000000201", name: "Maya Chen" },
  jordan: { id: "10000000-0000-4000-8000-000000000202", name: "Jordan Smith" },
  ava: { id: "10000000-0000-4000-8000-000000000203", name: "Ava Patel" },
  elena: { id: "10000000-0000-4000-8000-000000000204", name: "Elena Patel" },
  noah: { id: "10000000-0000-4000-8000-000000000205", name: "Noah Martinez" },
} as const;

/** The weekly sessions: weekday (0 Sunday), local hour, places, price. */
const series = [
  {
    key: 1,
    title: "Tuesday evening clinic",
    weekday: 2,
    hour: 18,
    capacity: 12,
    priceMinor: 3_500,
    fill: [12, 11, 12, 10, 12, 11],
  },
  {
    key: 2,
    title: "Junior development",
    weekday: 3,
    hour: 16,
    capacity: 10,
    priceMinor: 2_500,
    fill: [5, 4, 6, 4, 3, 5],
  },
  {
    key: 3,
    title: "Thursday league night",
    weekday: 4,
    hour: 19,
    capacity: 24,
    priceMinor: 2_000,
    fill: [20, 22, 18, 24, 21, 19],
  },
  {
    key: 4,
    title: "Saturday open play",
    weekday: 6,
    hour: 9,
    capacity: 16,
    priceMinor: 1_500,
    fill: [14, 16, 12, 15, 9, 13],
  },
] as const;

const WEEKS_BACK = 27;
const WEEKS_AHEAD = 3;

export interface ReportsDemoFacts {
  readonly sessions: {
    id: string;
    title: string;
    startsAt: string;
    capacity: number;
    status: string;
  }[];
  readonly registrations: {
    sessionId: string;
    personId: string;
    status: string;
  }[];
  readonly attendance: {
    sessionId: string;
    personId: string;
    status: string;
  }[];
  readonly joined: {
    personId: string;
    displayName: string;
    relationship: "player" | "member" | "guardian";
    joinedAt: string;
  }[];
  readonly plays: {
    personId: string;
    displayName: string;
    sessionStartsAt: string;
  }[];
  readonly sales: {
    orderId: string;
    paidAt: string;
    kind: string;
    description: string;
    amountMinor: number;
  }[];
}

/** Local midnight (Los Angeles, approximately) of the day `now` is in. */
function localMidnight(nowMs: number): number {
  const local = nowMs - LA_OFFSET_MS;
  return local - (local % DAY_MS) + LA_OFFSET_MS;
}

export function reportsDemoFacts(now: Date): ReportsDemoFacts {
  const nowMs = now.getTime();
  const midnight = localMidnight(nowMs);
  const weekday = new Date(midnight - LA_OFFSET_MS).getUTCDay();
  const sunday = midnight - weekday * DAY_MS;
  const facts: ReportsDemoFacts = {
    sessions: [],
    registrations: [],
    attendance: [],
    joined: [],
    plays: [],
    sales: [],
  };
  let order = 0;
  let seat = 0;
  const people = reportsDemoPeople;

  for (let week = -WEEKS_BACK; week <= WEEKS_AHEAD; week += 1) {
    for (const entry of series) {
      const startsAtMs =
        sunday +
        week * 7 * DAY_MS +
        entry.weekday * DAY_MS +
        entry.hour * HOUR_MS;
      const index = (week + WEEKS_BACK) * series.length + entry.key;
      const id = demoId("reports", 1_000 + index);
      const past = startsAtMs < nowMs;
      const pattern = entry.fill[(week + WEEKS_BACK) % entry.fill.length]!;
      // Sessions ahead are still filling.
      const booked = past ? pattern : Math.max(1, Math.round(pattern * 0.6));
      facts.sessions.push({
        id,
        title: entry.title,
        startsAt: new Date(startsAtMs).toISOString(),
        capacity: entry.capacity,
        status: past ? "completed" : "registration-open",
      });
      for (let place = 0; place < booked; place += 1) {
        seat += 1;
        const personId = demoId("reports", 100_000 + seat);
        facts.registrations.push({
          sessionId: id,
          personId,
          status: "confirmed",
        });
        // Attendance is recorded for the last six weeks.
        if (past && startsAtMs > nowMs - 42 * DAY_MS) {
          facts.attendance.push({
            sessionId: id,
            personId,
            status: place === 0 && entry.key !== 1 ? "no-show" : "attended",
          });
        }
      }
      if (past && booked > 0) {
        order += 1;
        facts.sales.push({
          orderId: demoId("reports", 10_000 + order),
          paidAt: new Date(startsAtMs - 2 * DAY_MS).toISOString(),
          kind: "ticket",
          description: `${entry.title} · ${booked} places`,
          amountMinor: booked * entry.priceMinor,
        });
      }
      // Named players: Maya plays Tuesdays; Jordan Thursdays since he
      // joined; Noah played Saturdays until six weeks ago; Ava has started.
      const play = (person: { id: string; name: string }) =>
        facts.plays.push({
          personId: person.id,
          displayName: person.name,
          sessionStartsAt: new Date(startsAtMs).toISOString(),
        });
      if (entry.key === 1) play(people.maya);
      if (entry.key === 3 && startsAtMs > nowMs - 40 * DAY_MS)
        play(people.jordan);
      if (
        entry.key === 4 &&
        startsAtMs < nowMs - 45 * DAY_MS &&
        startsAtMs > nowMs - 160 * DAY_MS
      )
        play(people.noah);
      if (entry.key === 2 && startsAtMs > nowMs - 8 * DAY_MS) play(people.ava);
    }
    // Court hire through the week, and memberships on the first Monday.
    const weekStart = sunday + week * 7 * DAY_MS;
    if (weekStart + 3 * DAY_MS < nowMs) {
      order += 1;
      facts.sales.push({
        orderId: demoId("reports", 10_000 + order),
        paidAt: new Date(weekStart + 3 * DAY_MS + 15 * HOUR_MS).toISOString(),
        kind: "booking",
        description: `Court hire · ${8 + ((week + WEEKS_BACK) % 5)} hours`,
        amountMinor: (8 + ((week + WEEKS_BACK) % 5)) * 4_000,
      });
    }
    if ((week + WEEKS_BACK) % 4 === 0 && weekStart + DAY_MS < nowMs) {
      order += 1;
      facts.sales.push({
        orderId: demoId("reports", 10_000 + order),
        paidAt: new Date(weekStart + DAY_MS + 10 * HOUR_MS).toISOString(),
        kind: "catalog-plan",
        description: "Performance membership · 6 renewals",
        amountMinor: 6 * 18_500,
      });
    }
  }

  facts.joined.push(
    {
      personId: people.maya.id,
      displayName: people.maya.name,
      relationship: "member",
      joinedAt: new Date(nowMs - 180 * DAY_MS).toISOString(),
    },
    {
      personId: people.jordan.id,
      displayName: people.jordan.name,
      relationship: "member",
      joinedAt: new Date(nowMs - 40 * DAY_MS).toISOString(),
    },
    {
      personId: people.elena.id,
      displayName: people.elena.name,
      relationship: "guardian",
      joinedAt: new Date(nowMs - 9 * DAY_MS).toISOString(),
    },
    {
      personId: people.ava.id,
      displayName: people.ava.name,
      relationship: "player",
      joinedAt: new Date(nowMs - 9 * DAY_MS).toISOString(),
    },
  );
  return facts;
}
