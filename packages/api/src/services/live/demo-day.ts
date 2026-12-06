/**
 * Duna Live in demo mode: a second demo event, a whole tournament day in
 * play today (SITE-LIVE). Sixteen courts; a pool division going into a
 * bracket, a bracket division part-way through and a junior division, so
 * every public and player state can be seen without a database: a live
 * match, a pool table with who advances, "which court am I on", a junior
 * (first name and last initial) and a player hidden from search.
 *
 * Its times are set around the moment it is read, so the event is always
 * "today". Names, scores and times are illustrative.
 */
import type { EventSummary } from "@duna/core";
import { demoEvents, demoOrganization, demoPlayer } from "@duna/core/demo";
import { demoId } from "@duna/core/demo/ids";
import {
  generatePoolPlay,
  generatePoolPlayoff,
  generateSingleElimination,
  type BracketMatch,
  type CompetitionSource,
} from "@duna/league-engine";
import type {
  LiveDivision,
  LiveEvent,
  LiveMatch,
  LivePerson,
  LiveScorekeeperCapacity,
  LiveScorekeeperSurface,
  LiveTeam,
} from "./types";

const id = (n: number) => demoId("live", n);

export const liveDemoDayIds = {
  session: id(1001),
  slug: "golden-hour-open",
  coed: id(1002),
  women: id(1003),
  juniors: id(1004),
  /** LIVE-API-2: members only, with prize money; played out this morning. */
  men: id(1005),
  court: (n: number) => id(1100 + n),
  team: (division: number, seed: number) => id(1200 + division * 20 + seed),
  person: (division: number, seed: number, member: 0 | 1) =>
    id(1400 + division * 40 + seed * 2 + member),
  match: (division: number, n: number) => id(1700 + division * 40 + n),
  /** LIVE-API-2: the club's scorer on Court 4. */
  staff: id(1990),
} as const;

const TEN_MINUTES = 600_000;

type Pair = readonly [
  readonly [string, string],
  readonly [string, string],
  { readonly hidden?: 0 | 1 }?,
];

const COED: readonly Pair[] = [
  [
    ["Kai", "Ortega"],
    ["Ana", "Lim"],
  ],
  [
    ["Mara", "Lewis"],
    ["Theo", "Park"],
  ],
  [
    ["Jonas", "Haas"],
    ["Lena", "Brandt"],
  ],
  [
    ["Maya", "Rivera"],
    ["Jordan", "Cruz"],
  ],
  [
    ["Drew", "Park"],
    ["Jamie", "Stone"],
  ],
  [
    ["Noa", "Brooks"],
    ["Luis", "Moreno"],
  ],
  [["Iris", "Nguyen"], ["Cole", "Diaz"], { hidden: 1 }],
  [
    ["Sofia", "Gomez"],
    ["Evan", "Cole"],
  ],
];
const WOMEN: readonly Pair[] = [
  [
    ["Elena", "Shah"],
    ["Priya", "Bell"],
  ],
  [
    ["Greta", "Lang"],
    ["Nora", "Price"],
  ],
  [
    ["Aiko", "Abe"],
    ["Luz", "Flores"],
  ],
  [
    ["Tess", "Fox"],
    ["Ines", "Bauer"],
  ],
  [
    ["Vera", "Otto"],
    ["Rosa", "Reyes"],
  ],
  [
    ["Hana", "Ito"],
    ["June", "Marsh"],
  ],
  [
    ["Zoe", "Hale"],
    ["Ada", "Dunn"],
  ],
  [
    ["Mina", "Lee"],
    ["Cora", "Stein"],
  ],
];
const MEN: readonly Pair[] = [
  [
    ["Rafa", "Moreno"],
    ["Jonah", "Whitfield"],
  ],
  [
    ["Caleb", "Ito"],
    ["Marcus", "Dane"],
  ],
  [
    ["Owen", "Farrell"],
    ["Luca", "Brandt"],
  ],
  [
    ["Emeka", "Obi"],
    ["Tobias", "Lind"],
  ],
];

const JUNIORS: readonly Pair[] = [
  [
    ["Juno", "Reyes"],
    ["Sam", "Cole"],
  ],
  [
    ["Milo", "Vega"],
    ["Remy", "Long"],
  ],
  [
    ["Nico", "Roy"],
    ["Eli", "West"],
  ],
  [
    ["Finn", "Koch"],
    ["Otis", "Ruiz"],
  ],
];

interface Roster {
  readonly teams: LiveTeam[];
  readonly people: Record<string, LivePerson>;
}

function roster(
  division: number,
  pairs: readonly Pair[],
  minors: boolean,
): Roster {
  const people: Record<string, LivePerson> = {};
  const teams = pairs.map((pair, index) => {
    const seed = index + 1;
    const memberIds = ([0, 1] as const).map((member) => {
      const [givenName, familyName] = pair[member];
      const mara =
        division === 0 && givenName === "Mara" && familyName === "Lewis";
      const personId = mara
        ? demoPlayer.id
        : liveDemoDayIds.person(division, seed, member);
      people[personId] = {
        id: personId,
        givenName,
        familyName,
        displayName: `${givenName} ${familyName}`,
        isMinor: minors,
        hidden: pair[2]?.hidden === member,
      };
      return personId;
    });
    return {
      id: liveDemoDayIds.team(division, seed),
      seed,
      name: `${pair[0][0]} ${pair[0][1]} / ${pair[1][0]} ${pair[1][1]}`,
      memberIds,
    };
  });
  return { teams, people };
}

type Sets = readonly (readonly [number, number])[];
type Play =
  | { readonly kind: "decided"; readonly sets: Sets }
  | { readonly kind: "live"; readonly sets: Sets }
  | { readonly kind: "scheduled" };

interface Plan {
  readonly play: Play;
  readonly court?: number;
  /** Minutes from the anchor ("now", to ten minutes). */
  readonly at?: number;
  /** LIVE-API-2: who is keeping score of a match in play. */
  readonly keeper?: {
    /** Omit for a player in the match: team A's first player. */
    readonly personId?: string;
    readonly capacity: LiveScorekeeperCapacity;
    readonly surface: LiveScorekeeperSurface;
  };
  /** The result was corrected this many minutes from the anchor. */
  readonly correctedAt?: number;
  /** LIVE-FINISH: this team did not play; the other advanced by forfeit. */
  readonly forfeitBy?: "A" | "B";
}

function liveMatch(
  division: number,
  index: number,
  match: Omit<BracketMatch, "sideA" | "sideB"> & {
    readonly sideA: CompetitionSource;
    readonly sideB: CompetitionSource;
  },
  teams: readonly LiveTeam[],
  plan: Plan,
  anchor: number,
): LiveMatch {
  const bySeed = new Map(teams.map((team) => [team.seed, team.id]));
  const teamAId =
    match.sideA.kind === "seed" ? bySeed.get(match.sideA.seed) : undefined;
  const teamBId =
    match.sideB.kind === "seed" ? bySeed.get(match.sideB.seed) : undefined;
  const time = (minutes: number) =>
    new Date(anchor + minutes * 60_000).toISOString();
  const base = {
    id: liveDemoDayIds.match(division, index),
    logicalId: match.id,
    bracket: match.bracket,
    round: match.round,
    position: match.position,
    sideA: match.sideA,
    sideB: match.sideB,
    ...(match.label ? { label: match.label } : {}),
    ...(teamAId ? { teamAId } : {}),
    ...(teamBId ? { teamBId } : {}),
    ...(plan.court ? { courtId: liveDemoDayIds.court(plan.court) } : {}),
    ...(plan.at === undefined ? {} : { scheduledAt: time(plan.at) }),
  };
  if (plan.play.kind === "scheduled" || !teamAId || !teamBId) {
    return { ...base, status: "scheduled" };
  }
  const at = plan.at ?? 0;
  if (plan.play.kind === "live") {
    const sets = plan.play.sets;
    const current = sets.at(-1) ?? [0, 0];
    return {
      ...base,
      status: "live",
      startedAt: time(at + 2),
      scoredSets: sets,
      points: {
        setIndex: Math.max(0, sets.length - 1),
        serving: current[0] >= current[1] ? "A" : "B",
        setsWon: [
          sets.slice(0, -1).filter(([a, b]) => a > b).length,
          sets.slice(0, -1).filter(([a, b]) => b > a).length,
        ],
        entries: 1 + sets.reduce((total, [a, b]) => total + a + b, 0),
      },
      ...(plan.keeper
        ? {
            scorekeeper: {
              personId:
                plan.keeper.personId ??
                teams.find((team) => team.id === teamAId)!.memberIds[0]!,
              capacity: plan.keeper.capacity,
              surface: plan.keeper.surface,
              deviceId: "demo-device",
              claimedAt: time(at + 2),
              lastSeenAt: time(0),
            },
            activity: {
              kind: "scorekeeper-started" as const,
              capacity: plan.keeper.capacity,
              at: time(at + 2),
            },
          }
        : {}),
    };
  }
  if (plan.forfeitBy) {
    const winnerTeamId = plan.forfeitBy === "A" ? teamBId : teamAId;
    return {
      ...base,
      status: "forfeit",
      winnerTeamId,
      completedAt: time(at + 12),
      official: {
        revision: 1,
        kind: "forfeit",
        winnerTeamId,
        sets: [],
        forfeitTeamId: plan.forfeitBy === "A" ? teamAId : teamBId,
        recordedAt: time(at + 12),
      },
    };
  }
  const wonA =
    plan.play.sets.filter(([a, b]) => a > b).length >
    plan.play.sets.filter(([a, b]) => b > a).length;
  const winnerTeamId = wonA ? teamAId : teamBId;
  return {
    ...base,
    status: "complete",
    winnerTeamId,
    startedAt: time(at + 2),
    completedAt: time(at + 38),
    official: {
      revision: plan.correctedAt === undefined ? 1 : 2,
      kind: plan.correctedAt === undefined ? "scorer" : "score",
      winnerTeamId,
      sets: plan.play.sets,
      recordedAt: time(plan.correctedAt ?? at + 38),
    },
    ...(plan.correctedAt === undefined
      ? {}
      : {
          correctedAt: time(plan.correctedAt),
          activity: {
            kind: "result-corrected" as const,
            at: time(plan.correctedAt),
          },
        }),
  };
}

const decided = (...sets: [number, number][]): Play => ({
  kind: "decided",
  sets,
});
const inPlay = (...sets: [number, number][]): Play => ({ kind: "live", sets });
const later: Play = { kind: "scheduled" };

function coedDivision(teams: readonly LiveTeam[], anchor: number) {
  const pools = generatePoolPlay({
    id: "coed",
    teams: teams.map(({ id: teamId, seed, name }) => ({
      id: teamId,
      seed,
      name,
    })),
    poolCount: 2,
  });
  const playoff = generatePoolPlayoff({
    id: "coed",
    poolKeys: Object.keys(pools.pools).sort(),
    advancePerPool: 2,
    format: "single-elimination",
  });
  // Pool A (courts 1 and 2) is finished. Pool B (courts 5 to 7) has its
  // last round to play: one match in play, one waiting for Court 7.
  const scores: Sets[] = [
    [
      [21, 17],
      [21, 19],
    ],
    [
      [18, 21],
      [21, 16],
      [15, 11],
    ],
    [
      [21, 14],
      [21, 18],
    ],
    [
      [19, 21],
      [17, 21],
    ],
    [
      [21, 12],
      [21, 15],
    ],
    [
      [21, 19],
      [16, 21],
      [15, 13],
    ],
  ];
  const count: Record<string, number> = {};
  const poolMatches = pools.matches.map((match, index) => {
    const pool = match.id.includes("-pool-A") ? "A" : "B";
    const nth = (count[pool] = (count[pool] ?? 0) + 1) - 1;
    const round = match.round;
    const startsAt = -150 + (round - 1) * 50;
    let plan: Plan;
    if (pool === "A") {
      plan = {
        play: decided(...(scores[nth % scores.length] as [number, number][])),
        court: 1 + (match.position - 1),
        at: startsAt,
      };
    } else if (round < 3) {
      plan = {
        play: decided(
          ...(scores[(nth + 2) % scores.length] as [number, number][]),
        ),
        court: 5 + (match.position - 1),
        at: startsAt,
      };
    } else {
      const mine = [match.sideA, match.sideB].some(
        (side) => side.kind === "seed" && side.seed === 2,
      );
      plan = mine
        ? { play: later, court: 7, at: 40 }
        : { play: inPlay([21, 18], [9, 7]), court: 6, at: -20 };
    }
    return liveMatch(0, index + 1, match, teams, plan, anchor);
  });
  const playoffMatches = playoff.matches.map((match, index) =>
    liveMatch(
      0,
      20 + index,
      match,
      teams,
      {
        play: later,
        court: match.round === 1 ? match.position : 1,
        at: match.round === 1 ? 120 : 210,
      },
      anchor,
    ),
  );
  return {
    id: liveDemoDayIds.coed,
    name: "Coed AA",
    bracketId: id(1012),
    version: 1,
    format: "pool-play",
    advancePerPool: 2,
    teams: [...teams],
    pools: pools.pools,
    matches: [...poolMatches, ...playoffMatches],
    junior: false,
  } satisfies LiveDivision;
}

function bracketDivision(input: {
  readonly division: number;
  readonly divisionId: string;
  readonly bracketId: string;
  readonly key: string;
  readonly name: string;
  readonly teams: readonly LiveTeam[];
  readonly plans: Readonly<Record<string, Plan>>;
  readonly anchor: number;
  readonly junior?: boolean;
}) {
  const bracket = generateSingleElimination({
    id: input.key,
    teams: input.teams.map(({ id: teamId, seed, name }) => ({
      id: teamId,
      seed,
      name,
    })),
  });
  return {
    id: input.divisionId,
    name: input.name,
    bracketId: input.bracketId,
    version: 1,
    format: "single-elimination",
    advancePerPool: 0,
    junior: input.junior === true,
    teams: [...input.teams],
    pools: {},
    matches: bracket.matches.map((match, index) =>
      liveMatch(
        input.division,
        index + 1,
        match,
        input.teams,
        input.plans[`${match.round}.${match.position}`] ?? { play: later },
        input.anchor,
      ),
    ),
  } satisfies LiveDivision;
}

function menDivision(teams: readonly LiveTeam[], anchor: number) {
  const division = bracketDivision({
    division: 3,
    divisionId: liveDemoDayIds.men,
    bracketId: id(1015),
    key: "men",
    name: "Men's Open",
    teams,
    anchor,
    plans: {
      "1.1": {
        play: decided([21, 18], [21, 19]),
        at: -330,
        correctedAt: -280,
      },
      "1.2": { play: decided([17, 21], [21, 19], [15, 12]), at: -330 },
      "2.1": { play: decided([21, 19], [18, 21], [15, 13]), at: -270 },
    },
  });
  // A played bracket: each later match holds the teams that reached it.
  const winnerOf = new Map<string, string>();
  return {
    ...division,
    matches: division.matches.map((match): LiveMatch => {
      const seat = (
        side: LiveMatch["sideA"],
        written: string | undefined,
      ): string | undefined =>
        side.kind === "winner" ? winnerOf.get(side.matchId) : written;
      const teamAId = seat(match.sideA, match.teamAId);
      const teamBId = seat(match.sideB, match.teamBId);
      const sets = match.official?.sets ?? MEN_FINAL;
      const wonA =
        sets.filter(([a, b]) => a > b).length >
        sets.filter(([a, b]) => b > a).length;
      const winnerTeamId = (wonA ? teamAId : teamBId)!;
      winnerOf.set(match.logicalId, winnerTeamId);
      const at = match.scheduledAt!;
      const done = new Date(Date.parse(at) + 40 * 60_000).toISOString();
      return {
        ...match,
        ...(teamAId ? { teamAId } : {}),
        ...(teamBId ? { teamBId } : {}),
        status: "complete",
        winnerTeamId,
        startedAt: match.startedAt ?? at,
        completedAt: match.completedAt ?? done,
        official: match.official
          ? { ...match.official, winnerTeamId }
          : {
              revision: 1,
              kind: "scorer",
              winnerTeamId,
              sets,
              recordedAt: done,
            },
      };
    }),
  } satisfies LiveDivision;
}

const MEN_FINAL: Sets = [
  [21, 19],
  [18, 21],
  [15, 13],
];

/** The demo tournament day, with its times set around `now`. */
export function liveDemoDay(now: number = Date.now()): LiveEvent {
  const anchor = Math.floor(now / TEN_MINUTES) * TEN_MINUTES;
  const coed = roster(0, COED, false);
  const women = roster(1, WOMEN, false);
  const juniors = roster(2, JUNIORS, true);
  const men = roster(3, MEN, false);
  return {
    session: {
      id: liveDemoDayIds.session,
      slug: liveDemoDayIds.slug,
      title: "Golden Hour Open",
      status: "live",
      timezone: "America/Los_Angeles",
      startsAt: new Date(anchor - 180 * 60_000).toISOString(),
      organizationId: demoOrganization.id,
    },
    autoAssignCourts: false,
    scoreAccess: "anyone_signed_in",
    resultsVersion: 0,
    courts: Array.from({ length: 16 }, (_, index) => ({
      id: liveDemoDayIds.court(index + 1),
      name: `Court ${index + 1}`,
    })),
    divisions: [
      coedDivision(coed.teams, anchor),
      bracketDivision({
        division: 1,
        divisionId: liveDemoDayIds.women,
        bracketId: id(1013),
        key: "women",
        name: "Women's Open",
        teams: women.teams,
        anchor,
        plans: {
          // LIVE-FINISH: the first quarter-final was a forfeit, so every
          // surface has one to show ("Won by forfeit").
          "1.1": { play: decided(), court: 4, at: -60, forfeitBy: "B" },
          // LIVE-API-2: a scorekeeper on two courts. Court 4 is scored by
          // club staff from Pro; Court 7 by a player in the match.
          "1.2": {
            play: inPlay([21, 19], [12, 14]),
            court: 4,
            at: -10,
            keeper: {
              personId: liveDemoDayIds.staff,
              capacity: "staff",
              surface: "pro",
            },
          },
          "1.3": {
            play: inPlay([17, 21], [6, 4]),
            court: 7,
            at: -30,
            keeper: { capacity: "entrant", surface: "player" },
          },
          // LIVE-FINISH: delayed ten minutes by the desk (see `changes`).
          "1.4": { play: later, court: 7, at: 20 },
          "2.1": { play: later, court: 4, at: 90 },
          "2.2": { play: later, court: 7, at: 90 },
          "3.1": { play: later, court: 1, at: 250 },
        },
      }),
      bracketDivision({
        division: 2,
        divisionId: liveDemoDayIds.juniors,
        bracketId: id(1014),
        key: "juniors",
        name: "Juniors",
        teams: juniors.teams,
        anchor,
        junior: true,
        plans: {
          "1.1": { play: inPlay([14, 11]), court: 12, at: -15 },
          "1.2": { play: later, court: 12, at: 30 },
          "2.1": { play: later, court: 12, at: 110 },
        },
      }),
      // LIVE-API-2. A members-only division with prize money, played out
      // before the other courts started (so it holds no court now). Its
      // first semi-final was corrected once: correcting it again would
      // change who played the final, which is the replay-or-stand choice.
      menDivision(men.teams, anchor),
    ],
    people: {
      ...coed.people,
      ...women.people,
      ...juniors.people,
      ...men.people,
      [liveDemoDayIds.staff]: {
        id: liveDemoDayIds.staff,
        givenName: "Dana",
        familyName: "Okafor",
        displayName: "Dana Okafor",
        isMinor: false,
        hidden: false,
      },
    },
    changes: [
      {
        id: id(1901),
        matchId: liveDemoDayIds.match(1, 4),
        kind: "delay",
        fromScheduledAt: new Date(anchor + 10 * 60_000).toISOString(),
        toScheduledAt: new Date(anchor + 20 * 60_000).toISOString(),
        delayMinutes: 10,
        reason: "Court 7 is running long.",
        at: new Date(anchor - 5 * 60_000).toISOString(),
      },
    ],
    calls: [],
  };
}

/**
 * The demo day as the public event the site reads (`public.eventBySlug`):
 * in play now, with the same divisions. Reached by its address; it is not
 * in the demo listings.
 */
export function liveDemoDaySummary(now: number = Date.now()): EventSummary {
  const anchor = Math.floor(now / TEN_MINUTES) * TEN_MINUTES;
  const base = demoEvents[0]!;
  const template = base.divisions![0]!;
  const division = (divisionId: string, name: string, teams: number) => ({
    ...template,
    id: divisionId,
    name,
    description: undefined,
    spotsRemaining: 0,
    capacity: teams,
    minimumTeams: 4,
    maximumTeams: teams,
  });
  return {
    ...base,
    id: liveDemoDayIds.session,
    slug: liveDemoDayIds.slug,
    title: "Golden Hour Open",
    shortSummary:
      "Pool play into brackets on sixteen courts. Courts, scores and the draw update here through the day.",
    description:
      "Pool play in the morning, brackets through the afternoon and finals as the light turns gold. Find your court, follow a team and watch the draw fill in.",
    startsAt: new Date(anchor - 180 * 60_000).toISOString(),
    endsAt: new Date(anchor + 540 * 60_000).toISOString(),
    imageUrl: "/media/event-library/duna-event-oceanfront-finals.webp",
    spotsRemaining: 0,
    capacity: 20,
    divisions: [
      division(liveDemoDayIds.coed, "Coed AA", 8),
      division(liveDemoDayIds.women, "Women's Open", 8),
      division(liveDemoDayIds.juniors, "Juniors", 4),
      division(liveDemoDayIds.men, "Men's Open", 4),
    ],
    features: [],
    attendees: [],
    registrationTeams: [],
    tags: ["Doubles", "Pool play"],
    lifecycleStatus: "active",
    live: true,
  };
}

/** True for a slug or session of a demo event that is in play today. */
export function isLiveDemoDay(where: {
  readonly slug?: string;
  readonly sessionId?: string;
}): boolean {
  return (
    where.slug === liveDemoDayIds.slug ||
    where.sessionId === liveDemoDayIds.session
  );
}
