/**
 * A pro tournament for the preview (no account): invented teams, one
 * semifinal in play, one to come, finished pools and quarterfinals, and the
 * picks a person would have on them. It carries no tour's name or mark: it
 * is Duna's own example, and nothing a person does in it is saved.
 *
 * `preview-open-delayed` is the same event whose results stopped arriving a
 * quarter of an hour ago, so the delayed state can be looked at.
 */
import type { PickMarket, WalletPick } from "../predictions/pick-model";
import type {
  TourEvent,
  TourMatch,
  TourStanding,
  TourTeam,
} from "./tour-model";

export const PREVIEW_TOUR_SLUG = "preview-open";
export const PREVIEW_TOUR_DELAYED_SLUG = "preview-open-delayed";
export const PREVIEW_CREDITS = 1_240;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function id(n: number): string {
  return `5a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function team(key: string, a: string, b: string, seed: number): TourTeam {
  return {
    key,
    label: `${a.split(" ").at(-1)} / ${b.split(" ").at(-1)}`,
    players: [{ name: a }, { name: b }],
    seed,
    countryCode: "US",
  };
}

const TEAMS = {
  ortega: team("t-ortega", "Dani Ortega", "Sam Lim", 1),
  haas: team("t-haas", "Jo Haas", "Kit Brandt", 4),
  rivera: team("t-rivera", "Ana Rivera", "Mel Cruz", 2),
  brooks: team("t-brooks", "Tess Brooks", "Lia Moreno", 3),
  park: team("t-park", "Jin Park", "Remy Stone", 5),
  novak: team("t-novak", "Ida Novak", "Bea Castillo", 6),
  ward: team("t-ward", "Nia Ward", "Zoe Abara", 7),
  chen: team("t-chen", "Mei Chen", "Uma Patel", 8),
} as const;

const TBD: TourTeam = { key: "tbd", label: "TBD", players: [] };

function match(
  n: number,
  roundLabel: string,
  teamA: TourTeam,
  teamB: TourTeam,
  at: number,
  status: TourMatch["status"],
  sets: readonly (readonly [number, number])[],
  court?: string,
): TourMatch {
  const scored = sets.map(([a, b]) => ({ a, b }));
  const wonA = scored.filter((set) => set.a > set.b).length;
  const wonB = scored.length - wonA;
  return {
    id: id(n),
    roundLabel,
    scheduledAt: new Date(at).toISOString(),
    ...(court ? { court } : {}),
    teamA,
    teamB,
    sets: scored,
    ...(status === "completed"
      ? { winnerSide: wonA > wonB ? ("A" as const) : ("B" as const) }
      : {}),
    status,
    watchOptions: [],
  };
}

function standings(
  matches: readonly TourMatch[],
  teams: readonly TourTeam[],
): readonly TourStanding[] {
  return teams
    .map((entry) => {
      const mine = matches.filter(
        (m) => m.teamA.key === entry.key || m.teamB.key === entry.key,
      );
      let wins = 0;
      let pointsFor = 0;
      let pointsAgainst = 0;
      for (const m of mine) {
        const isA = m.teamA.key === entry.key;
        if ((m.winnerSide === "A") === isA) wins += 1;
        for (const set of m.sets) {
          pointsFor += isA ? set.a : set.b;
          pointsAgainst += isA ? set.b : set.a;
        }
      }
      return {
        team: entry,
        wins,
        losses: mine.length - wins,
        pointsFor,
        pointsAgainst,
      };
    })
    .sort(
      (a, b) =>
        b.wins - a.wins ||
        b.pointsFor - b.pointsAgainst - (a.pointsFor - a.pointsAgainst),
    );
}

export function previewTourEvent(now: number, slug: string): TourEvent {
  const delayed = slug === PREVIEW_TOUR_DELAYED_SLUG;
  const yesterday = now - 22 * HOUR;
  const T = TEAMS;
  const poolA = [
    match(
      1,
      "Pool A",
      T.ortega,
      T.chen,
      yesterday,
      "completed",
      [
        [21, 12],
        [21, 15],
      ],
      "Court 1",
    ),
    match(
      2,
      "Pool A",
      T.haas,
      T.park,
      yesterday + 50 * MINUTE,
      "completed",
      [
        [21, 18],
        [19, 21],
        [15, 12],
      ],
      "Court 1",
    ),
    match(
      3,
      "Pool A",
      T.ortega,
      T.park,
      yesterday + 2 * HOUR,
      "completed",
      [
        [21, 16],
        [21, 17],
      ],
      "Court 2",
    ),
    match(
      4,
      "Pool A",
      T.haas,
      T.chen,
      yesterday + 3 * HOUR,
      "completed",
      [
        [21, 14],
        [21, 19],
      ],
      "Court 2",
    ),
  ];
  const poolB = [
    match(
      5,
      "Pool B",
      T.rivera,
      T.ward,
      yesterday + 10 * MINUTE,
      "completed",
      [
        [21, 13],
        [21, 18],
      ],
      "Court 3",
    ),
    match(
      6,
      "Pool B",
      T.brooks,
      T.novak,
      yesterday + HOUR,
      "completed",
      [
        [18, 21],
        [21, 17],
        [15, 11],
      ],
      "Court 3",
    ),
    match(
      7,
      "Pool B",
      T.rivera,
      T.novak,
      yesterday + 2 * HOUR,
      "completed",
      [
        [21, 19],
        [21, 16],
      ],
      "Court 4",
    ),
    match(
      8,
      "Pool B",
      T.brooks,
      T.ward,
      yesterday + 3 * HOUR,
      "completed",
      [
        [21, 15],
        [21, 12],
      ],
      "Court 4",
    ),
  ];
  const quarters = [
    match(
      9,
      "Quarterfinal",
      T.ortega,
      T.park,
      now - 4 * HOUR,
      "completed",
      [
        [21, 15],
        [21, 17],
      ],
      "Stadium court",
    ),
    match(
      10,
      "Quarterfinal",
      T.haas,
      T.novak,
      now - 4 * HOUR + 5 * MINUTE,
      "completed",
      [
        [21, 19],
        [17, 21],
        [15, 13],
      ],
      "Court 2",
    ),
    match(
      11,
      "Quarterfinal",
      T.rivera,
      T.chen,
      now - 3 * HOUR,
      "completed",
      [
        [21, 11],
        [21, 14],
      ],
      "Stadium court",
    ),
    match(
      12,
      "Quarterfinal",
      T.brooks,
      T.ward,
      now - 3 * HOUR + 5 * MINUTE,
      "completed",
      [
        [21, 18],
        [21, 19],
      ],
      "Court 2",
    ),
  ];
  const semis = [
    match(
      13,
      "Semifinal",
      T.ortega,
      T.haas,
      now - 35 * MINUTE,
      "live",
      [
        [21, 17],
        [18, 16],
      ],
      "Stadium court",
    ),
    match(
      14,
      "Semifinal",
      T.rivera,
      T.brooks,
      now + 70 * MINUTE,
      "scheduled",
      [],
      "Court 2",
    ),
  ];
  const final = [
    match(
      15,
      "Final",
      TBD,
      TBD,
      now + 22 * HOUR,
      "scheduled",
      [],
      "Stadium court",
    ),
  ];
  const matches = [...poolA, ...poolB, ...quarters, ...semis, ...final];
  const entries = Object.values(T);
  return {
    id: id(900),
    slug,
    name: "Golden Hour Open",
    location: "Hermosa Beach, California",
    countryCode: "US",
    category: "Example pro event",
    source: "preview",
    genderCategory: "Women",
    startsOn: new Date(yesterday).toISOString().slice(0, 10),
    endsOn: new Date(now + 22 * HOUR).toISOString().slice(0, 10),
    status: "live",
    live: true,
    teamCount: entries.length,
    matchCount: matches.length,
    lastSyncedAt: new Date(now - (delayed ? 14 : 2) * MINUTE).toISOString(),
    editorial: {
      summary:
        "An example event for the preview: eight teams, two pools, then a bracket to Sunday's final.",
      venueName: "Hermosa Beach Pier courts",
    },
    watchOptions: [],
    winnerPrediction: {
      entries: [T.ortega, T.haas, T.rivera, T.brooks].map((entry) => ({
        externalTeamId: entry.key,
        label: entry.label,
        countryCode: entry.countryCode,
        seed: entry.seed,
      })),
    },
    teamEntries: entries.map((entry) => ({
      externalTeamId: entry.key,
      label: entry.label,
      seed: entry.seed,
      countryCode: entry.countryCode,
      players: entry.players,
    })),
    podium: {},
    pools: [
      {
        name: "Pool A",
        completedMatches: 4,
        matchCount: 4,
        standings: standings(poolA, [T.ortega, T.haas, T.park, T.chen]),
      },
      {
        name: "Pool B",
        completedMatches: 4,
        matchCount: 4,
        standings: standings(poolB, [T.rivera, T.brooks, T.novak, T.ward]),
      },
    ],
    liveStandings: [],
    bracket: [
      { key: "quarterfinal", label: "Quarterfinals", matches: quarters },
      { key: "semifinal", label: "Semifinals", matches: semis },
      { key: "final", label: "Final", matches: final },
    ],
    matches,
  };
}

function market(
  n: number,
  subject: TourMatch,
  input: {
    readonly status: PickMarket["status"];
    readonly yes: number;
    readonly people: number;
    readonly resolvedSide?: "yes" | "no";
    readonly mine?: PickMarket["viewer"]["positions"];
  },
): PickMarket {
  return {
    id: id(n),
    subjectType: "pro-match",
    subjectId: subject.id,
    title: `${subject.teamA.label} vs ${subject.teamB.label}`,
    yesLabel: subject.teamA.label,
    noLabel: subject.teamB.label,
    status: input.status,
    yesPriceBps: input.yes * 100,
    noPriceBps: (100 - input.yes) * 100,
    lastYesPriceBps: input.yes * 100,
    participantCount: input.people,
    ...(subject.scheduledAt ? { locksAt: subject.scheduledAt } : {}),
    ...(input.resolvedSide ? { resolvedSide: input.resolvedSide } : {}),
    history: [],
    viewer: {
      authenticated: false,
      positions: input.mine ?? [],
      orders: [],
    },
  };
}

/** The preview's picks by match id: closed (in play), open, settled, voided. */
export function previewTourMarkets(
  event: TourEvent,
): Readonly<Record<string, PickMarket>> {
  const find = (label: string, index = 0) =>
    event.matches.filter((entry) => entry.roundLabel === label)[index]!;
  const semi1 = find("Semifinal", 0);
  const semi2 = find("Semifinal", 1);
  const quarter1 = find("Quarterfinal", 0);
  const quarter2 = find("Quarterfinal", 1);
  const quarter3 = find("Quarterfinal", 2);
  return {
    [semi1.id]: market(501, semi1, {
      status: "locked",
      yes: 62,
      people: 148,
      mine: [
        {
          side: "yes",
          shares: 16,
          costCredits: 10,
          payoutCredits: 0,
          status: "open",
        },
      ],
    }),
    [semi2.id]: market(502, semi2, { status: "open", yes: 45, people: 96 }),
    [quarter1.id]: market(503, quarter1, {
      status: "settled",
      yes: 99,
      people: 120,
      resolvedSide: "yes",
      mine: [
        {
          side: "yes",
          shares: 15,
          costCredits: 10,
          payoutCredits: 15,
          status: "won",
        },
      ],
    }),
    [quarter2.id]: market(504, quarter2, {
      status: "void",
      yes: 50,
      people: 40,
      mine: [
        {
          side: "no",
          shares: 0,
          costCredits: 25,
          payoutCredits: 25,
          status: "void",
        },
      ],
    }),
    // Settled for Chen / Patel before the score was corrected to Rivera / Cruz.
    [quarter3.id]: market(505, quarter3, {
      status: "settled",
      yes: 1,
      people: 88,
      resolvedSide: "no",
      mine: [
        {
          side: "yes",
          shares: 12,
          costCredits: 10,
          payoutCredits: 0,
          status: "lost",
        },
      ],
    }),
  };
}

/** "Who wins it": one question a team, in the preview. */
export function previewWinnerMarkets(
  event: TourEvent,
): readonly { readonly externalTeamId: string; readonly market: PickMarket }[] {
  const prices = [38, 14, 27, 21];
  return (event.winnerPrediction?.entries ?? []).map((entry, index) => ({
    externalTeamId: entry.externalTeamId,
    market: {
      id: id(600 + index),
      subjectType: "pro-event-team",
      subjectId: `${event.id}:${entry.externalTeamId}`,
      title: `Will ${entry.label} win ${event.name}?`,
      yesLabel: `${entry.label} wins`,
      noLabel: `${entry.label} does not win`,
      status: "open" as const,
      yesPriceBps: (prices[index] ?? 20) * 100,
      noPriceBps: (100 - (prices[index] ?? 20)) * 100,
      lastYesPriceBps: (prices[index] ?? 20) * 100,
      participantCount: 60 + index * 7,
      history: [],
      viewer: { authenticated: false, positions: [], orders: [] },
    },
  }));
}

/** The preview's wallet positions, for "My picks". */
export function previewWalletPicks(
  event: TourEvent,
  now: number,
): readonly WalletPick[] {
  const markets = previewTourMarkets(event);
  return Object.values(markets).flatMap((entry) =>
    entry.viewer.positions.map((position, index) => ({
      id: `${entry.id}:${position.side}:${index}`,
      marketId: entry.id,
      title: entry.title,
      selectedLabel: position.side === "yes" ? entry.yesLabel : entry.noLabel,
      ...(entry.resolvedSide
        ? {
            resolvedLabel:
              entry.resolvedSide === "yes" ? entry.yesLabel : entry.noLabel,
          }
        : {}),
      side: position.side,
      shares: position.shares,
      costCredits: position.costCredits,
      payoutCredits: position.payoutCredits,
      status:
        position.status === "won" ||
        position.status === "lost" ||
        position.status === "void"
          ? position.status
          : ("open" as const),
      marketStatus: entry.status,
      subjectType: entry.subjectType,
      subjectId: entry.subjectId,
      marketPath: `/events/${event.slug}/match/preview/${entry.subjectId}`,
      updatedAt: new Date(now).toISOString(),
    })),
  );
}
