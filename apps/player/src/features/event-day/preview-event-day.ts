/**
 * Preview builds only: one tournament day part-way through pool play, so
 * every state of the event day can be seen on every device shape without an
 * API. Example teams and scores (the demo event's people); never sent
 * anywhere. Times are set around now so the day always reads as today.
 */
import { liveDemoEvent, liveDemoIds } from "@duna/core/demo/live";
import type {
  EventSnapshot,
  LiveMatchCard,
  PlayerEventDay,
  PlayerSearchResult,
  PublicPlayerDay,
} from "./types";

const TEN_MINUTES = 10 * 60_000;
const DIVISION = { id: liveDemoIds.division, name: "Open" };
const COURTS = Array.from({ length: 8 }, (_unused, index) => ({
  id: `pv-court-${index + 1}`,
  name: `Court ${index + 1}`,
}));
const court = (number: number) => COURTS[number - 1]!;

const team = (index: number, name: string, seed: number) => ({
  id: `pv-team-${index}`,
  name,
  seed,
});
const [mine, haas, ortega, stone] = [
  team(1, "Mara Lewis / Theo Park", 3),
  team(2, "Haas / Brandt", 1),
  team(3, "Ortega / Lim", 5),
  team(4, "Stone / Reyes", 7),
];
const [williams, brooks, cole, rivera] = [
  team(5, "Noa Williams / Kai Ortega", 2),
  team(6, "Ana Lim / Lena Brooks", 4),
  team(7, "Juno R. / Sam C.", 6),
  team(8, "Rivera / Cruz", 8),
];

export const previewEvent = {
  id: liveDemoIds.session,
  slug: liveDemoIds.slug,
  title: liveDemoEvent.session.title,
  status: "live",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};

export type PreviewScenario =
  | "normal"
  | "changed"
  | "called"
  | "bracket"
  | "guardian"
  /** M-LIVE-2: my match has a reported score nobody confirmed. */
  | "pending"
  /** The club marked the event finished; results are not confirmed yet. */
  | "finished"
  /** Results confirmed: final placings and prize money. */
  | "confirmed"
  /**
   * LIVE-FINISH: the club published the schedule and has not gone live.
   * Every match has its court and time; nothing is in play.
   */
  | "published"
  /** My next match was delayed by a director. */
  | "delayed"
  /**
   * One day with a forfeit, a bye, a result corrected after play and a
   * delayed match, so every row state can be seen at once.
   */
  | "states";

/** The finished example event (the server's second demo event). */
export const previewClassic = {
  id: "00000000-0000-4000-8000-00000000c1a5",
  slug: "golden-hour-classic",
  title: "Golden Hour Classic",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};

/** A copy of `value` without the named fields. */
function without<T extends object, K extends keyof T>(
  value: T,
  keys: readonly K[],
): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) delete copy[key];
  return copy;
}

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

/** The day and the event around `nowMs`. */
export function previewLiveDay(
  scenario: PreviewScenario,
  nowMs: number,
  moved = false,
): { readonly day: PlayerEventDay; readonly snapshot: EventSnapshot } {
  const slot = Math.ceil(nowMs / TEN_MINUTES) * TEN_MINUTES;
  const at = (minutes: number) =>
    new Date(slot + minutes * 60_000).toISOString();
  const myCourt = scenario === "changed" && moved ? court(5) : court(7);
  const over = scenario === "finished" || scenario === "confirmed";
  const playoffs = scenario === "bracket" || over;
  const pending = scenario === "pending";
  const published = scenario === "published";
  const states = scenario === "states";
  const delayed = scenario === "delayed" || states;

  const poolB = [
    match("pv-b1", {
      label: "Pool B, match 1",
      pool: "B",
      state: "decided",
      sideA: { team: mine },
      sideB: { team: ortega },
      court: court(5),
      scheduledAt: at(-100),
      completedAt: at(-70),
      score: states
        ? { sets: [], winnerTeamId: mine.id, forfeit: true }
        : { sets: [[21, 17]], winnerTeamId: mine.id },
    }),
    match("pv-b2", {
      label: "Pool B, match 2",
      pool: "B",
      position: 2,
      state: "decided",
      sideA: { team: haas },
      sideB: { team: stone },
      court: court(6),
      scheduledAt: at(-100),
      completedAt: at(-72),
      score: { sets: [[21, 12]], winnerTeamId: haas.id },
    }),
    match("pv-b3", {
      label: "Pool B, match 3",
      pool: "B",
      position: 3,
      state: "decided",
      sideA: { team: stone },
      sideB: { team: mine },
      court: court(6),
      scheduledAt: at(-50),
      completedAt: at(-22),
      score: { sets: [[21, 19]], winnerTeamId: stone.id },
      // The club corrected this result: the mark and its time are public,
      // the reason is not.
      corrected: { at: at(-14), afterPlay: states },
      activity: { kind: "result-corrected", at: at(-14) },
    }),
    match("pv-b4", {
      label: "Pool B, match 4",
      pool: "B",
      position: 4,
      state: playoffs ? "decided" : "live",
      sideA: { team: haas },
      sideB: { team: ortega },
      court: court(7),
      scheduledAt: at(-20),
      startedAt: at(-18),
      score: playoffs
        ? { sets: [[21, 15]], winnerTeamId: haas.id }
        : { sets: [[14, 11]] },
      ...(playoffs
        ? {}
        : {
            points: {
              setIndex: 0,
              serving: "A" as const,
              setsWon: [0, 0] as [number, number],
              entries: 26,
            },
            scorekeeper: {
              displayName: "Dana Cole",
              capacity: "staff" as const,
            },
            activity: {
              kind: "scoring-taken-over" as const,
              capacity: "staff" as const,
              at: at(-6),
            },
          }),
    }),
    match("pv-b5", {
      label: "Pool B, match 5",
      pool: "B",
      position: 5,
      state: playoffs
        ? "decided"
        : pending
          ? "result-pending"
          : scenario === "called"
            ? "called"
            : "ready",
      sideA: { team: mine },
      sideB: { team: haas },
      court: myCourt,
      scheduledAt: at(pending ? -30 : delayed ? 25 : 10),
      ...(delayed ? { delayedMinutes: 15 } : {}),
      ...(pending
        ? {
            // Kept by a player of the match: it waits for the other team.
            score: {
              sets: [[18, 21]] as [number, number][],
              winnerTeamId: haas.id,
              provisional: true,
            },
            completedAt: at(-4),
          }
        : {}),
      ...(scenario === "called" ? { calledAt: at(-1) } : {}),
      ...(playoffs
        ? { score: { sets: [[21, 18]], winnerTeamId: mine.id } }
        : {}),
      ...(scenario === "changed" && moved
        ? {
            courtChange: {
              from: court(7),
              to: court(5),
              at: new Date(nowMs).toISOString(),
            },
          }
        : {}),
    }),
    match("pv-b6", {
      label: "Pool B, match 6",
      pool: "B",
      position: 6,
      state: playoffs ? "decided" : "ready",
      sideA: { team: ortega },
      sideB: { team: stone },
      court: court(8),
      scheduledAt: at(60),
      ...(playoffs
        ? { score: { sets: [[21, 16]], winnerTeamId: ortega.id } }
        : {}),
    }),
  ];
  const poolA = [
    match("pv-a1", {
      label: "Pool A, match 1",
      pool: "A",
      state: "decided",
      sideA: { team: williams },
      sideB: { team: rivera },
      court: court(1),
      scheduledAt: at(-100),
      score: { sets: [[21, 14]], winnerTeamId: williams.id },
    }),
    match("pv-a2", {
      label: "Pool A, match 2",
      pool: "A",
      position: 2,
      state: playoffs ? "decided" : "live",
      sideA: { team: brooks },
      sideB: { team: cole },
      court: court(2),
      scheduledAt: at(-20),
      score: playoffs
        ? { sets: [[21, 13]], winnerTeamId: brooks.id }
        : { sets: [[9, 12]] },
      // A scorekeeper hidden from event search: the capacity alone.
      ...(playoffs
        ? {}
        : {
            scorekeeper: { capacity: "entrant" as const },
            activity: {
              kind: "scorekeeper-started" as const,
              capacity: "entrant" as const,
              at: at(-19),
            },
          }),
    }),
    match("pv-a3", {
      label: "Pool A, match 3",
      pool: "A",
      position: 3,
      state: playoffs ? "decided" : "live",
      sideA: { team: williams },
      sideB: { team: cole },
      court: court(4),
      scheduledAt: at(-20),
      score: playoffs
        ? { sets: [[21, 10]], winnerTeamId: williams.id }
        : { sets: [[17, 16]] },
    }),
  ];
  const semiOne = match("pv-s1", {
    label: "Semi-final 1",
    bracket: "winners",
    round: 1,
    position: 1,
    state: over ? "decided" : playoffs ? "live" : "waiting",
    sideA: playoffs ? { team: haas } : { awaiting: "1st in Pool B" },
    sideB: playoffs ? { team: brooks } : { awaiting: "2nd in Pool A" },
    court: court(1),
    scheduledAt: at(over ? -150 : playoffs ? -10 : 120),
    ...(over
      ? { score: { sets: [[21, 18]], winnerTeamId: haas.id } }
      : playoffs
        ? {
            score: { sets: [[18, 17]] },
            scorekeeper: {
              displayName: "Mara Lewis",
              capacity: "officiating_team" as const,
            },
            activity: {
              kind: "scorekeeper-started" as const,
              capacity: "officiating_team" as const,
              at: at(-10),
            },
          }
        : {}),
  });
  const semiTwo = match("pv-s2", {
    label: "Semi-final 2",
    bracket: "winners",
    round: 1,
    position: 2,
    state: over ? "decided" : playoffs ? "ready" : "waiting",
    sideA: playoffs ? { team: williams } : { awaiting: "1st in Pool A" },
    sideB: playoffs ? { team: mine } : { awaiting: "2nd in Pool B" },
    court: court(2),
    scheduledAt: at(over ? -140 : playoffs ? 10 : 120),
    ...(over
      ? {
          score: {
            sets: [[21, 19]] as [number, number][],
            winnerTeamId: williams.id,
          },
          completedAt: at(-110),
        }
      : {}),
  });
  const final = match("pv-f", {
    label: "Championship",
    bracket: "winners",
    round: 2,
    position: 1,
    state: over ? "decided" : "waiting",
    sideA: over ? { team: haas } : { awaiting: "Winner of Semi-final 1" },
    sideB: over ? { team: williams } : { awaiting: "Winner of Semi-final 2" },
    court: court(1),
    scheduledAt: at(over ? -90 : playoffs ? 70 : 180),
    ...(over
      ? {
          score: {
            sets: [
              [21, 18],
              [21, 19],
            ] as [number, number][],
            winnerTeamId: williams.id,
          },
          completedAt: at(-50),
        }
      : {}),
  });

  const row = (
    entry: (typeof mine)[],
    index: number,
    record: [number, number, number, number],
    standing: "advances" | "out" | "open",
  ) => ({
    team: entry[0]!,
    rank: index + 1,
    played: record[0] + record[1],
    wins: record[0],
    losses: record[1],
    setsFor: record[0],
    setsAgainst: record[1],
    pointsFor: record[2],
    pointsAgainst: record[3],
    standing,
  });
  const playedPools = [
    {
      key: "A",
      complete: playoffs,
      played: playoffs ? 6 : 1,
      total: 6,
      advanceCount: 2,
      rows: [
        row([williams], 0, [playoffs ? 3 : 1, 0, 63, 38], "advances"),
        row([brooks], 1, [playoffs ? 2 : 0, playoffs ? 1 : 0, 51, 44], "open"),
        row([cole], 2, [0, playoffs ? 2 : 0, 23, 42], "open"),
        row([rivera], 3, [0, 1, 14, 21], "open"),
      ],
    },
    {
      key: "B",
      complete: playoffs,
      played: playoffs ? 6 : 3,
      total: 6,
      advanceCount: 2,
      rows: playoffs
        ? [
            row([haas], 0, [2, 1, 60, 48], "advances"),
            row([mine], 1, [2, 1, 61, 56], "advances"),
            row([ortega], 2, [1, 2, 53, 58], "out"),
            row([stone], 3, [1, 2, 49, 61], "out"),
          ]
        : [
            row([haas], 0, [1, 0, 21, 12], "open"),
            row([mine], 1, [1, 1, 40, 38], "open"),
            row([stone], 2, [1, 1, 33, 40], "open"),
            row([ortega], 3, [0, 1, 17, 21], "open"),
          ],
    },
  ];

  // Before a point is played a pool is its teams in seed order.
  const pools = published
    ? playedPools.map((pool) => ({
        ...pool,
        complete: false,
        played: 0,
        rows: [...pool.rows]
          .sort((a, b) => a.team.seed - b.team.seed)
          .map((entry, index) =>
            row([entry.team], index, [0, 0, 0, 0], "open"),
          ),
      }))
    : playedPools;

  // A bye: one team and nobody across the net; it goes through unplayed.
  const bye = match("pv-w1", {
    label: "Play-in",
    bracket: "winners",
    round: 0,
    position: 1,
    state: "walkover",
    sideA: { team: mine },
    sideB: {},
    scheduledAt: at(-130),
    score: { sets: [], winnerTeamId: mine.id },
  });

  const played = [...poolA, ...poolB, semiOne, semiTwo, final];
  // Published, not live: every match as it stands before a point is played,
  // the whole day moved to start an hour from now.
  const everyMatch = published
    ? played.map((entry) => {
        const card = without(entry, [
          "score",
          "points",
          "scorekeeper",
          "activity",
          "corrected",
          "completedAt",
          "startedAt",
          "calledAt",
        ]);
        return {
          ...card,
          state:
            card.sideA.team && card.sideB.team
              ? ("ready" as const)
              : ("waiting" as const),
          ...(card.scheduledAt
            ? {
                scheduledAt: new Date(
                  Date.parse(card.scheduledAt) + 160 * 60_000,
                ).toISOString(),
              }
            : {}),
        };
      })
    : played;
  const card = (id: string) => everyMatch.find((item) => item.id === id)!;
  const courts = COURTS.map((entry) => {
    const here = everyMatch.filter((item) => item.court?.id === entry.id);
    const now = here.find((item) => item.state === "live");
    const next = here.find(
      (item) => item.state === "ready" || item.state === "called",
    );
    return {
      court: entry,
      ...(now ? { now } : {}),
      ...(next ? { next } : {}),
    };
  });
  const event = over
    ? {
        ...previewClassic,
        status: "completed",
        phase:
          scenario === "confirmed"
            ? ("confirmed" as const)
            : ("finished" as const),
      }
    : published
      ? {
          ...previewEvent,
          status: "published",
          phase: "upcoming" as const,
          courtsShown: true,
          schedulePublishedAt: at(-45),
        }
      : { ...previewEvent, phase: "live" as const, courtsShown: true };
  const snapshot: EventSnapshot = {
    changed: true,
    version: `preview.${scenario}.${moved ? 2 : 1}`,
    event,
    courts,
    divisions: [
      {
        id: DIVISION.id,
        name: DIVISION.name,
        format: "pool-play",
        pools,
        matches: everyMatch,
        ...(over ? { championTeamId: williams.id } : {}),
      },
    ],
  };

  const myMatches = playoffs
    ? [poolB[0]!, poolB[2]!, poolB[4]!, semiTwo]
    : published
      ? [card("pv-b1"), card("pv-b3"), card("pv-b5")]
      : states
        ? [bye, poolB[0]!, poolB[2]!, poolB[4]!]
        : [poolB[0]!, poolB[2]!, poolB[4]!];
  const next = over
    ? undefined
    : playoffs
      ? semiTwo
      : published
        ? card("pv-b1")
        : poolB[4]!;
  const target = (item: LiveMatchCard, opponent: string) => ({
    id: item.id,
    label: item.label,
    ...(item.court ? { court: item.court } : {}),
    ...(item.scheduledAt ? { scheduledAt: item.scheduledAt } : {}),
    opponent: { awaiting: opponent },
  });
  const day: PlayerEventDay = {
    event,
    version: snapshot.version,
    person: { name: scenario === "guardian" ? "Juno R." : "Mara Lewis" },
    ...(next ? { next } : {}),
    entries: [
      {
        division: { ...DIVISION, format: "pool-play" },
        team: mine,
        matches: myMatches,
        ...(next ? { next } : {}),
        path: over
          ? { teamId: mine.id, status: "eliminated", place: 3, placeTied: true }
          : playoffs
            ? {
                teamId: mine.id,
                status: "playing",
                next: {
                  matchId: semiTwo.id,
                  ifWin: {
                    outcome: {
                      kind: "match",
                      byes: 0,
                      match: target(final, "Winner of Semi-final 1"),
                    },
                    then: {
                      ifWin: { kind: "champion" },
                      ifLose: { kind: "place", place: 2, tied: false },
                    },
                  },
                  ifLose: {
                    outcome: { kind: "place", place: 3, tied: true },
                  },
                },
              }
            : {
                teamId: mine.id,
                status: "pool-play",
                pool: {
                  key: "B",
                  rank: 2,
                  bestRank: 1,
                  worstRank: 3,
                  standing: "open",
                  complete: false,
                  advanceCount: 2,
                  remainingMatches: 3,
                  byRank: [
                    {
                      rank: 1,
                      outcome: {
                        outcome: {
                          kind: "match",
                          byes: 0,
                          match: target(semiOne, "2nd in Pool A"),
                        },
                        then: {
                          ifWin: {
                            kind: "match",
                            byes: 0,
                            match: target(final, "Winner of Semi-final 2"),
                          },
                          ifLose: { kind: "place", place: 3, tied: true },
                        },
                      },
                    },
                    {
                      rank: 2,
                      outcome: {
                        outcome: {
                          kind: "match",
                          byes: 0,
                          match: target(semiTwo, "1st in Pool A"),
                        },
                      },
                    },
                    {
                      rank: 3,
                      outcome: {
                        outcome: { kind: "pool-out", pool: "B", rank: 3 },
                      },
                    },
                  ],
                },
              },
      },
    ],
    ...(scenario === "called" && next
      ? {
          call: {
            id: liveDemoIds.call,
            matchId: next.id,
            court: next.court!,
            calledAt: at(-1),
          },
        }
      : {}),
    followedTeamIds: [],
  };
  // What the format fixes next starts with the first result.
  if (published)
    return {
      day: {
        ...day,
        entries: day.entries.map((entry) => without(entry, ["path"])),
      },
      snapshot,
    };
  return { day, snapshot };
}

/**
 * The event as a reader the club does not show courts to gets it
 * (`event.courtsShown: false`): no court on any match and no court list.
 */
export function withoutCourts(snapshot: EventSnapshot): EventSnapshot {
  const bare = (card: LiveMatchCard): LiveMatchCard =>
    without(card, ["court", "courtChange"]);
  return {
    ...snapshot,
    version: `${snapshot.version}.no-courts`,
    event: { ...snapshot.event, courtsShown: false },
    courts: [],
    divisions: snapshot.divisions.map((division) => ({
      ...division,
      matches: division.matches.map(bare),
    })),
  };
}

/** Preview search: the event's teams and players by the start of a name. */
export function previewSearch(
  query: string,
  nowMs: number,
): PlayerSearchResult[] {
  const { snapshot } = previewLiveDay("normal", nowMs);
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const statusOf = (teamId: string): PlayerSearchResult["status"] => {
    const matches = snapshot.divisions[0]!.matches.filter(
      (item) =>
        item.sideA.team?.id === teamId || item.sideB.team?.id === teamId,
    );
    const live = matches.find((item) => item.state === "live");
    if (live)
      return {
        kind: "live",
        matchLabel: live.label,
        ...(live.court ? { court: live.court } : {}),
      };
    const next = matches.find((item) => item.state === "ready");
    if (next)
      return {
        kind: "next",
        matchLabel: next.label,
        ...(next.court ? { court: next.court } : {}),
        ...(next.scheduledAt ? { scheduledAt: next.scheduledAt } : {}),
      };
    return { kind: "waiting" };
  };
  const teams = [mine, haas, ortega, stone, williams, brooks, cole, rivera];
  const results: PlayerSearchResult[] = [];
  for (const entry of teams) {
    const players = entry.name.split(" / ");
    for (const [index, name] of players.entries()) {
      const words = name.toLowerCase().split(/\s+/);
      if (!words.some((word) => word.startsWith(needle))) continue;
      // Surname-only pairs ("Haas / Brandt") are found as their team.
      if (words.length < 2) continue;
      results.push({
        kind: "player",
        playerKey: `pv-${entry.id}-${index}`,
        name,
        team: entry,
        division: DIVISION,
        status: statusOf(entry.id),
      });
    }
    if (
      entry.name.toLowerCase().startsWith(needle) ||
      players.some(
        (name) => !name.includes(" ") && name.toLowerCase().startsWith(needle),
      )
    )
      results.push({
        kind: "team",
        name: entry.name,
        team: entry,
        division: DIVISION,
        status: statusOf(entry.id),
      });
  }
  return results.slice(0, 20);
}

/** Preview player page: the team's day from the same event. */
export function previewPlayerDay(
  result: Pick<PlayerSearchResult, "name" | "team">,
  nowMs: number,
): PublicPlayerDay {
  const { day, snapshot } = previewLiveDay("normal", nowMs);
  const matches = snapshot.divisions[0]!.matches.filter(
    (item) =>
      item.sideA.team?.id === result.team.id ||
      item.sideB.team?.id === result.team.id,
  );
  const next = matches.find(
    (item) => item.state === "live" || item.state === "ready",
  );
  const own = result.team.id === mine.id ? day.entries[0]!.path : undefined;
  return {
    event: previewEvent,
    version: snapshot.version,
    person: { name: result.name },
    ...(next ? { next } : {}),
    entries: [
      {
        division: { ...DIVISION, format: "pool-play" },
        team: result.team,
        matches,
        ...(next ? { next } : {}),
        ...(own ? { path: own } : {}),
      },
    ],
  };
}

/** Preview player page from a route's subject (an example key or team id). */
export function previewSubjectDay(
  subject:
    | { readonly kind: "player"; readonly playerKey: string }
    | { readonly kind: "team"; readonly teamId: string },
  nowMs: number,
): PublicPlayerDay {
  const teams = [mine, haas, ortega, stone, williams, brooks, cole, rivera];
  if (subject.kind === "team") {
    const found = teams.find((entry) => entry.id === subject.teamId) ?? mine;
    return previewPlayerDay({ name: found.name, team: found }, nowMs);
  }
  const parts = /^pv-(pv-team-\d+)-(\d+)$/.exec(subject.playerKey);
  const found = teams.find((entry) => entry.id === parts?.[1]) ?? mine;
  const name = found.name.split(" / ")[Number(parts?.[2] ?? 0)] ?? found.name;
  return previewPlayerDay({ name, team: found }, nowMs);
}

/* ---------- M-LIVE-2: results, prize money and members-only entry ---------- */

/** `public.live.finalResults` for the finished example event. */
export function previewFinalResults(
  scenario: PreviewScenario,
): import("./types").FinalResults {
  const confirmed = scenario === "confirmed";
  return {
    changed: true,
    version: `preview.results.${scenario}`,
    phase: confirmed
      ? "confirmed"
      : scenario === "finished"
        ? "finished"
        : "live",
    resultsVersion: confirmed ? 1 : 0,
    ...(confirmed
      ? { confirmedAt: new Date(Date.now() - 40 * 60_000).toISOString() }
      : {}),
    divisions: confirmed
      ? [
          {
            id: DIVISION.id,
            name: DIVISION.name,
            placings: [
              { place: 1, tied: false, team: williams },
              { place: 2, tied: false, team: haas },
              { place: 3, tied: true, team: mine },
              { place: 3, tied: true, team: brooks },
              { place: 5, tied: true, team: ortega },
              { place: 5, tied: true, team: stone },
              { place: 5, tied: true, team: cole },
              { place: 5, tied: true, team: rivera },
            ],
          },
        ]
      : [],
  };
}

/**
 * `public.live.prizes`: the finished event paid fixed amounts; the event in
 * play pays out a share of its entry fees, still a projection. Illustrative
 * amounts, as in the server's demo.
 */
export function previewPrizes(
  scenario: PreviewScenario,
): import("./types").EventPrizes {
  const fixed = scenario === "finished" || scenario === "confirmed";
  return {
    divisions: [
      fixed
        ? {
            divisionId: DIVISION.id,
            name: DIVISION.name,
            mode: "fixed",
            currency: "USD",
            poolMinor: 95_000,
            table: [
              { from: 1, to: 1, amountMinor: 50_000 },
              { from: 2, to: 2, amountMinor: 25_000 },
              { from: 3, to: 4, amountMinor: 10_000 },
            ],
          }
        : {
            divisionId: DIVISION.id,
            name: DIVISION.name,
            mode: "percent_of_fees",
            currency: "USD",
            poolMinor: 57_600,
            poolShareBps: 6_000,
            basis: "projected",
            entries: 8,
            table: [
              { from: 1, to: 1, amountMinor: 28_800, shareBps: 5_000 },
              { from: 2, to: 2, amountMinor: 17_280, shareBps: 3_000 },
              { from: 3, to: 4, amountMinor: 5_760, shareBps: 2_000 },
            ],
          },
    ],
    total: fixed
      ? { poolMinor: 95_000, currency: "USD", projected: false }
      : { poolMinor: 57_600, currency: "USD", projected: true },
  };
}

/** `public.live.entryAccess`: the Open is for members; names only. */
export function previewEntryRules(): import("./types").EntryRules {
  const club = {
    name: "Golden Hour Beach Club",
    joinPath: "/clubs/golden-hour",
  };
  return {
    club,
    event: {
      access: "everyone",
      narrowed: false,
      memberships: [],
      teamRule: "every_player",
    },
    divisions: [
      {
        divisionId: DIVISION.id,
        name: DIVISION.name,
        access: "members_only",
        narrowed: true,
        memberships: ["Club membership", "Founders"],
        teamRule: "every_player",
        inherited: false,
      },
    ],
  };
}

/** `public.live.matchScoring`: the last points of a match in play. */
export function previewMatchPoints(
  match: LiveMatchCard,
): import("./types").MatchPoints["points"] {
  const [a, b] = match.score?.sets.at(-1) ?? [0, 0];
  const order: ("A" | "B")[] = [];
  let left = a;
  let right = b;
  while (left > 0 || right > 0) {
    if (left >= right && left > 0) {
      order.push("A");
      left -= 1;
    } else {
      order.push("B");
      right -= 1;
    }
  }
  return order.reverse().map((winner, index) => ({
    winner,
    at: new Date(Date.now() - (order.length - index) * 40_000).toISOString(),
  }));
}
