/**
 * Duna Live in demo mode: a third demo event that is over (LIVE-API-2).
 * "Golden Hour Classic" was played yesterday; the club marked it finished
 * and confirmed its results. One adult division of four teams, single
 * elimination, with prize money: so the final placings, the prize table
 * and the awards (one already marked paid) can be seen without a database.
 *
 * Names, scores and amounts are illustrative.
 */
import type { EventSummary } from "@duna/core";
import { demoEvents, demoOrganization } from "@duna/core/demo";
import { demoId } from "@duna/core/demo/ids";
import { generateSingleElimination } from "@duna/league-engine";
import type { LiveEvent, LiveMatch, LivePerson, LiveTeam } from "./types";

const id = (n: number) => demoId("live", n);

export const liveDemoClassicIds = {
  session: id(2001),
  slug: "golden-hour-classic",
  division: id(2002),
  bracket: id(2003),
  court: (n: number) => id(2100 + n),
  team: (seed: number) => id(2200 + seed),
  person: (seed: number, member: 0 | 1) => id(2300 + seed * 2 + member),
  match: (n: number) => id(2400 + n),
  award: (seed: number) => id(2500 + seed),
  staff: id(2990),
} as const;

const PAIRS: readonly (readonly [
  readonly [string, string],
  readonly [string, string],
])[] = [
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

const DAY = 86_400_000;
const TEN_MINUTES = 600_000;

/** [round.position] to the sets team A and team B scored. */
const SCORES: Readonly<Record<string, readonly [number, number][]>> = {
  "1.1": [
    [21, 16],
    [21, 18],
  ],
  "1.2": [
    [19, 21],
    [21, 17],
    [15, 12],
  ],
  "2.1": [
    [21, 19],
    [18, 21],
    [15, 13],
  ],
};

export function liveDemoClassic(now: number = Date.now()): LiveEvent {
  const anchor = Math.floor(now / TEN_MINUTES) * TEN_MINUTES - DAY;
  const time = (minutes: number) =>
    new Date(anchor + minutes * 60_000).toISOString();
  const people: Record<string, LivePerson> = {};
  const teams: LiveTeam[] = PAIRS.map((pair, index) => {
    const seed = index + 1;
    const memberIds = ([0, 1] as const).map((member) => {
      const personId = liveDemoClassicIds.person(seed, member);
      const [givenName, familyName] = pair[member];
      people[personId] = {
        id: personId,
        givenName,
        familyName,
        displayName: `${givenName} ${familyName}`,
        isMinor: false,
        hidden: false,
      };
      return personId;
    });
    return {
      id: liveDemoClassicIds.team(seed),
      seed,
      name: `${pair[0][0]} ${pair[0][1]} / ${pair[1][0]} ${pair[1][1]}`,
      memberIds,
    };
  });
  const bySeed = new Map(teams.map((team) => [team.seed, team.id]));
  const bracket = generateSingleElimination({
    id: "classic",
    teams: teams.map(({ id: teamId, seed, name }) => ({
      id: teamId,
      seed,
      name,
    })),
  });
  const winners = new Map<string, string>();
  const matches: LiveMatch[] = bracket.matches.map((match, index) => {
    const side = (source: (typeof match)["sideA"]) =>
      source.kind === "seed"
        ? bySeed.get(source.seed)
        : source.kind === "winner"
          ? winners.get(source.matchId)
          : undefined;
    const teamAId = side(match.sideA)!;
    const teamBId = side(match.sideB)!;
    const sets = SCORES[`${match.round}.${match.position}`]!;
    const wonA =
      sets.filter(([a, b]) => a > b).length >
      sets.filter(([a, b]) => b > a).length;
    const winnerTeamId = wonA ? teamAId : teamBId;
    winners.set(match.id, winnerTeamId);
    const at = match.round === 1 ? -420 : -300;
    return {
      id: liveDemoClassicIds.match(index + 1),
      logicalId: match.id,
      bracket: match.bracket,
      round: match.round,
      position: match.position,
      sideA: match.sideA,
      sideB: match.sideB,
      ...(match.label ? { label: match.label } : {}),
      teamAId,
      teamBId,
      status: "complete",
      winnerTeamId,
      courtId: liveDemoClassicIds.court(match.round === 1 ? match.position : 1),
      scheduledAt: time(at),
      startedAt: time(at + 3),
      completedAt: time(at + 44),
      official: {
        revision: 1,
        kind: "scorer",
        winnerTeamId,
        sets,
        recordedAt: time(at + 44),
      },
    };
  });
  return {
    session: {
      id: liveDemoClassicIds.session,
      slug: liveDemoClassicIds.slug,
      title: "Golden Hour Classic",
      status: "completed",
      timezone: "America/Los_Angeles",
      startsAt: time(-480),
      organizationId: demoOrganization.id,
    },
    autoAssignCourts: false,
    scoreAccess: "entrants_and_officials",
    finishedAt: time(-240),
    resultsConfirmedAt: time(-225),
    resultsVersion: 1,
    courts: [1, 2].map((n) => ({
      id: liveDemoClassicIds.court(n),
      name: `Court ${n}`,
    })),
    divisions: [
      {
        id: liveDemoClassicIds.division,
        name: "Men's Open",
        bracketId: liveDemoClassicIds.bracket,
        version: 1,
        format: "single-elimination",
        advancePerPool: 0,
        junior: false,
        teams,
        pools: {},
        matches,
      },
    ],
    people,
    changes: [],
    calls: [],
  };
}

/**
 * The finished event as the public event the site reads
 * (`public.eventBySlug`). Reached by its address; not in the demo listings.
 */
export function liveDemoClassicSummary(now: number = Date.now()): EventSummary {
  const anchor = Math.floor(now / TEN_MINUTES) * TEN_MINUTES - DAY;
  const base = demoEvents[0]!;
  const template = base.divisions![0]!;
  return {
    ...base,
    id: liveDemoClassicIds.session,
    slug: liveDemoClassicIds.slug,
    title: "Golden Hour Classic",
    shortSummary:
      "Four teams, one afternoon. The results are confirmed and the final placings are in.",
    description:
      "A single-elimination afternoon for the club's members. The results are confirmed: see the final placings and the bracket as it was played.",
    startsAt: new Date(anchor - 480 * 60_000).toISOString(),
    endsAt: new Date(anchor - 240 * 60_000).toISOString(),
    spotsRemaining: 0,
    capacity: 4,
    divisions: [
      {
        ...template,
        id: liveDemoClassicIds.division,
        name: "Men's Open",
        description: undefined,
        spotsRemaining: 0,
        capacity: 4,
        minimumTeams: 4,
        maximumTeams: 4,
      },
    ],
    features: [],
    attendees: [],
    registrationTeams: [],
    tags: ["Doubles", "Single elimination"],
    lifecycleStatus: "completed",
    live: false,
  };
}

/** True for the slug or session of the finished demo event. */
export function isLiveDemoClassic(where: {
  readonly slug?: string;
  readonly sessionId?: string;
}): boolean {
  return (
    where.slug === liveDemoClassicIds.slug ||
    where.sessionId === liveDemoClassicIds.session
  );
}
