/**
 * Preview builds only: one event day's desk part-way through, so every state
 * of Courts and the score sheet can be seen without an API. Example teams
 * and scores; a change answers as it would and saves nothing.
 */
import { liveDemoEvent, liveDemoIds } from "@duna/core/demo/live";
import type {
  LiveDesk,
  LiveMatchCard,
  ResultPreview,
  StaffPlayer,
} from "./types";

const DIVISION = { id: liveDemoIds.division, name: "Open" };
const court = (number: number) => ({
  id: `pv-court-${number}`,
  name: `Court ${number}`,
});
const team = (index: number, name: string) => ({
  id: `pv-team-${index}`,
  name,
});
const T = {
  lewis: team(1, "Mara Lewis / Theo Park"),
  haas: team(2, "Haas / Brandt"),
  ortega: team(3, "Ortega / Lim"),
  stone: team(4, "Stone / Reyes"),
  williams: team(5, "Noa Williams / Kai Ortega"),
  brooks: team(6, "Ana Lim / Lena Brooks"),
  cole: team(7, "Juno Reyes / Sam Cole"),
  rivera: team(8, "Rivera / Cruz"),
  diaz: team(9, "Diaz / Ward"),
  kim: team(10, "Kim / Novak"),
  lang: team(11, "Lang / Price"),
  abe: team(12, "Abe / Flores"),
};

export const previewDeskEvent = {
  id: liveDemoIds.session,
  slug: liveDemoIds.slug,
  title: liveDemoEvent.session.title,
  status: "live",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};

function match(
  id: string,
  input: Partial<LiveMatchCard> &
    Pick<LiveMatchCard, "label" | "state" | "sideA" | "sideB">,
): LiveMatchCard {
  return {
    id,
    divisionId: DIVISION.id,
    divisionName: DIVISION.name,
    bracket: "pool",
    round: 1,
    position: 1,
    ...input,
  };
}

export type PreviewRole = "director" | "scorer";

/**
 * LIVE-FINISH: the same desk before the event is live, with the schedule
 * published. Every match is as it stands before a point: its court and time,
 * nothing in play, nothing to rule on.
 */
export function previewPublishedDesk(desk: LiveDesk, nowMs: number): LiveDesk {
  const before = (played: LiveMatchCard): LiveMatchCard => {
    const card = { ...played };
    for (const key of [
      "score",
      "points",
      "scorekeeper",
      "activity",
      "startedAt",
      "calledAt",
      "delayedMinutes",
    ] as const)
      delete card[key];
    return {
      ...card,
      state: card.sideA.team && card.sideB.team ? "ready" : "waiting",
      ...(card.scheduledAt
        ? {
            scheduledAt: new Date(
              Date.parse(card.scheduledAt) + 90 * 60_000,
            ).toISOString(),
          }
        : {}),
    };
  };
  return {
    ...desk,
    version: `${desk.version}.published`,
    event: {
      ...desk.event,
      status: "published",
      phase: "upcoming",
      courtsShown: true,
      schedulePublishedAt: new Date(nowMs - 45 * 60_000).toISOString(),
    },
    courts: desk.courts.map((entry) => {
      const first = entry.now ?? entry.next;
      return {
        court: entry.court,
        ...(first ? { next: before(first) } : {}),
        later: entry.later + (entry.now && entry.next ? 1 : 0),
      };
    }),
    queue: desk.queue.map((entry) => ({
      ...entry,
      match: before(entry.match),
    })),
    proposals: [],
    delays: [],
    needsDecision: [],
    calls: [],
  };
}

export function previewDesk(
  role: PreviewRole,
  nowMs: number,
  applied: ReadonlySet<string> = new Set(),
): LiveDesk {
  const slot = Math.floor(nowMs / 600_000) * 600_000;
  const at = (minutes: number) =>
    new Date(slot + minutes * 60_000).toISOString();
  const live1 = match("pv-m1", {
    streams: 2,
    label: "Semi-final 1",
    bracket: "winners",
    state: "live",
    sideA: { team: T.ortega },
    sideB: { team: T.haas },
    court: court(1),
    scheduledAt: at(-30),
    startedAt: at(-28),
    score: {
      sets: [
        [21, 17],
        [18, 17],
      ],
    },
    // M-LIVE-2: the officiating team keeps this court's score from the
    // Player app (staff see the surface and when they were last heard).
    scorekeeper: {
      displayName: "Mara Lewis",
      capacity: "officiating_team",
      surface: "player",
      claimedAt: at(-28),
      lastSeenAt: at(0),
    },
    activity: {
      kind: "scorekeeper-started",
      capacity: "officiating_team",
      at: at(-28),
    },
  });
  const next3 = match("pv-m3", {
    label: "Pool A, match 5",
    pool: "A",
    state: applied.has("call:pv-m3") ? "called" : "ready",
    sideA: { team: T.brooks },
    sideB: { team: T.cole },
    court: court(3),
    scheduledAt: at(-10),
    ...(applied.has("call:pv-m3") ? { calledAt: at(0) } : {}),
  });
  const live4 = match("pv-m4", {
    streams: 1,
    label: "Pool B, match 4",
    pool: "B",
    state: "live",
    sideA: { team: T.diaz },
    sideB: { team: T.kim },
    court: court(4),
    scheduledAt: at(-20),
    score: { sets: [[15, 12]] },
    // A scorekeeper hidden from event search: the capacity alone. The club
    // locked this match to staff.
    scorekeeper: {
      capacity: "entrant",
      surface: "player",
      claimedAt: at(-19),
      lastSeenAt: at(-1),
    },
    scoringLockedToStaff: role === "director",
  });
  const ready5 = match("pv-m5", {
    label: "Pool B, match 6",
    pool: "B",
    state: "ready",
    sideA: { team: T.lewis },
    sideB: { team: T.stone },
    scheduledAt: at(-10),
    ...(applied.has("assign:pv-m5") ? { court: court(5) } : {}),
  });
  const live7 = match("pv-m7", {
    label: "Pool A, match 4",
    pool: "A",
    state: "live",
    sideA: { team: T.williams },
    sideB: { team: T.rivera },
    court: court(7),
    scheduledAt: at(-20),
    score: { sets: [[18, 14]] },
  });
  const delayed8 = match("pv-m8", {
    label: "Pool C, match 3",
    pool: "C",
    state: "ready",
    sideA: { team: T.lang },
    sideB: { team: T.abe },
    court: court(8),
    scheduledAt: at(-12),
    delayedMinutes: 10,
  });
  const final = match("pv-final", {
    label: "Championship",
    bracket: "winners",
    round: 2,
    state: "waiting",
    sideA: { awaiting: "Winner of Semi-final 1" },
    sideB: { awaiting: "Winner of Semi-final 2" },
    court: court(1),
    scheduledAt: at(60),
  });
  const pending = match("pv-m9", {
    label: "Pool C, match 2",
    pool: "C",
    state: "result-pending",
    sideA: { team: T.lang },
    sideB: { team: T.diaz },
    court: court(6),
    scheduledAt: at(-60),
    score: { sets: [[21, 19]], winnerTeamId: T.lang.id, provisional: true },
  });
  const director = role === "director";
  const allCourts: LiveDesk["courts"] = [
    { court: court(1), now: live1, next: final, later: 0 },
    { court: court(2), later: 0 },
    { court: court(3), next: next3, later: 1 },
    { court: court(4), now: live4, later: 2 },
    applied.has("assign:pv-m5")
      ? { court: court(5), next: ready5, later: 0 }
      : { court: court(5), later: 0 },
    { court: court(6), later: 0 },
    { court: court(7), now: live7, later: 1 },
    { court: court(8), next: delayed8, later: 0 },
  ];
  // A scorer's desk holds only the court of the match assigned to them.
  const courts = director ? allCourts : allCourts.slice(0, 1);
  return {
    event: previewDeskEvent,
    version: `preview.${role}.${[...applied].sort().join(",")}`,
    scope: director ? "all" : "assigned",
    can: {
      assignCourts: director,
      recordResults: director,
      callTeams: director,
      delay: director,
      score: true,
    },
    autoAssignCourts: applied.has("auto:on") && !applied.has("auto:off"),
    courts,
    queue:
      director && !applied.has("assign:pv-m5")
        ? [{ position: 1, match: ready5, free: true }]
        : [],
    proposals:
      director && !applied.has("assign:pv-m5")
        ? [
            {
              matchId: ready5.id,
              courtId: court(5).id,
              reason: "next-in-queue",
            },
          ]
        : [],
    delays: director
      ? [
          {
            match: delayed8,
            minutes: 10,
            reason: "Waiting on a team from Court 4.",
            at: at(-12),
          },
        ]
      : [],
    needsDecision: director ? [pending] : [],
    calls: applied.has("call:pv-m3")
      ? [
          {
            id: liveDemoIds.call,
            matchId: next3.id,
            calledAt: at(0),
            called: 4,
            opened: 1,
          },
        ]
      : [],
    counts: {
      matches: 14,
      decided: 6,
      live: 3,
      ready: 3,
      waiting: 2,
      courtsInUse: 3,
      courtsFree: 3,
    },
  };
}

/** What ending the preview semi-final would change. Nothing is saved. */
export function previewResultPreview(
  desk: LiveDesk,
  matchId: string,
  winner: "A" | "B",
): ResultPreview {
  const found = desk.courts
    .flatMap((entry) => [entry.now, entry.next])
    .find((entry) => entry?.id === matchId);
  const source = found ?? desk.needsDecision[0]!;
  const winning = (winner === "A" ? source.sideA.team : source.sideB.team)!;
  const final = desk.courts
    .flatMap((entry) => [entry.next])
    .find((entry) => entry?.id === "pv-final");
  return {
    match: source,
    winner: winning,
    downstream:
      final && source.id === "pv-m1"
        ? [
            {
              match: { ...final, sideA: { team: winning } },
              change: "teams-set",
              before: {},
              after: { teamA: winning },
            },
          ]
        : [],
    blocked: [],
    ratingAlreadyApplied: false,
    canConfirm: true,
    previewHash: "preview-hash",
  };
}

/** Preview staff search over the same example teams. */
export function previewStaffSearch(
  query: string,
  desk: LiveDesk,
): StaffPlayer[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const matches = desk.courts.flatMap((entry) =>
    [entry.now, entry.next].filter((item): item is LiveMatchCard =>
      Boolean(item),
    ),
  );
  const results: StaffPlayer[] = [];
  let index = 0;
  for (const entry of Object.values(T)) {
    for (const name of entry.name.split(" / ")) {
      index += 1;
      if (!name.includes(" ")) continue;
      if (
        !name
          .toLowerCase()
          .split(/\s+/)
          .some((word) => word.startsWith(needle))
      )
        continue;
      const now = matches.find(
        (item) =>
          item.sideA.team?.id === entry.id || item.sideB.team?.id === entry.id,
      );
      const call = now
        ? desk.calls.find((item) => item.matchId === now.id)
        : undefined;
      results.push({
        personId: `pv-person-${index}`,
        name,
        junior: name.startsWith("Juno") || name.startsWith("Sam"),
        team: entry,
        division: DIVISION,
        status: now
          ? {
              kind:
                now.state === "live"
                  ? "live"
                  : now.state === "called"
                    ? "called"
                    : "next",
              matchLabel: now.label,
              ...(now.court ? { court: now.court } : {}),
              ...(now.scheduledAt ? { scheduledAt: now.scheduledAt } : {}),
            }
          : { kind: "waiting" },
        ...(now ? { matchId: now.id } : {}),
        ...(index % 3 === 0
          ? {}
          : { checkedInAt: desk.delays[0]?.at ?? new Date().toISOString() }),
        ...(call ? { call: { calledAt: call.calledAt } } : {}),
      });
    }
  }
  return results.slice(0, 20);
}
