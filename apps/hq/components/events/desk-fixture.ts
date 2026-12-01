/**
 * A sixteen-court day for the component gallery (`/tideline/event-desk`,
 * development only): the approved board's own illustrative desk, in the
 * shape `operator.live.eventDesk` answers. Names, scores and times are
 * illustrative. Never used by a real event.
 */
import type { DeskData, DeskMatch } from "./desk-model";

const id = (n: number) =>
  `de500000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const court = (n: number) => ({ id: id(n), name: `Court ${n}` });
const team = (n: number, name: string) => ({ id: id(100 + n), name });

let serial = 200;
function match(
  divisionName: string,
  label: string,
  a: string | { awaiting: string },
  b: string | { awaiting: string },
  over: Partial<DeskMatch> = {},
): DeskMatch {
  serial += 1;
  const side = (value: string | { awaiting: string }, n: number) =>
    typeof value === "string" ? { team: team(serial * 2 + n, value) } : value;
  return {
    id: id(serial),
    divisionId: id(90),
    divisionName,
    label,
    bracket: "winners",
    round: 1,
    position: 1,
    state: "ready",
    sideA: side(a, 0),
    sideB: side(b, 1),
    ...over,
  };
}

/** A local time on the fixture's day (Pacific, UTC-8). */
const at = (hour: number, minute: number) =>
  new Date(Date.UTC(2026, 11, 5, hour + 8, minute)).toISOString();
const live = (sets: [number, number][], n: number) => ({
  state: "live" as const,
  court: court(n),
  score: { sets },
  startedAt: at(14, 40),
});

const coedSemiOne = match(
  "Coed AA",
  "Semi-final 1",
  "Ortega / Lim",
  "Haas / Brandt",
  live(
    [
      [21, 17],
      [18, 16],
    ],
    1,
  ),
);
const coedSemiTwo = match(
  "Coed AA",
  "Semi-final 2",
  "Diaz / Moreno",
  "Park / Shah",
  live([[14, 11]], 2),
);
const menQfTwo = match(
  "Men's Open",
  "Quarter-final 2",
  "Shah / Bell",
  "Otto / Reyes",
  live(
    [
      [21, 19],
      [9, 7],
    ],
    7,
  ),
);
const womenQfOne = match(
  "Women's Open",
  "Quarter-final 1",
  "Novak / Ward",
  "Kim / Costa",
  live([[16, 18]], 4),
);
const womenQfTwo = match(
  "Women's Open",
  "Quarter-final 2",
  "Cole / Hart",
  "Roy / West",
  live([[12, 10]], 9),
);
const coedBSemiOne = match(
  "Coed B",
  "Semi-final 1",
  "Fox / Bauer",
  "Lee / Stein",
  live(
    [
      [21, 15],
      [13, 13],
    ],
    12,
  ),
);
const coedBSemiTwo = match(
  "Coed B",
  "Semi-final 2",
  "Hale / Dunn",
  "Ruiz / Koch",
  live([[19, 20]], 14),
);
const menQfFour = match(
  "Men's Open",
  "Quarter-final 4",
  "Vega / Long",
  "Ito / Marsh",
  {
    court: court(11),
    scheduledAt: at(15, 40),
  },
);
const menQfOne = match(
  "Men's Open",
  "Quarter-final 1",
  "Lang / Price",
  "Abe / Flores",
  {
    court: court(8),
    scheduledAt: at(15, 20),
    delayedMinutes: 20,
  },
);
const womenQfThree = match(
  "Women's Open",
  "Quarter-final 3",
  "Brooks / Ito",
  "Silva / Lund",
  {
    court: court(3),
    scheduledAt: at(15, 30),
    state: "called",
    calledAt: at(15, 8),
  },
);
const menQfThree = match(
  "Men's Open",
  "Quarter-final 3",
  "Tran / Fisher",
  "Okafor / Bell",
  {
    scheduledAt: at(15, 0),
  },
);
const coedFinal = match(
  "Coed AA",
  "Final",
  { awaiting: "Winner of Semi-final 1" },
  { awaiting: "Winner of Semi-final 2" },
  {
    state: "waiting",
    court: court(1),
    scheduledAt: at(17, 0),
  },
);
const womenSemi = match(
  "Women's Open",
  "Semi-final 1",
  { awaiting: "Winner of Quarter-final 1" },
  { awaiting: "Winner of Quarter-final 2" },
  {
    state: "waiting",
  },
);
const coedBFinal = match(
  "Coed B",
  "Final",
  { awaiting: "Winner of Semi-final 1" },
  { awaiting: "Winner of Semi-final 2" },
  {
    state: "waiting",
    scheduledAt: at(16, 20),
  },
);

const now = new Map<number, DeskMatch>([
  [1, coedSemiOne],
  [2, coedSemiTwo],
  [4, womenQfOne],
  [7, menQfTwo],
  [9, womenQfTwo],
  [12, coedBSemiOne],
  [14, coedBSemiTwo],
]);
const next = new Map<number, DeskMatch>([
  [1, coedFinal],
  [3, womenQfThree],
  [8, menQfOne],
  [11, menQfFour],
]);

export const deskFixture: DeskData = {
  event: {
    id: id(1),
    slug: "golden-hour-open",
    title: "Golden Hour Open",
    status: "live",
    timezone: "America/Los_Angeles",
  },
  version: "fixture.1",
  scope: "all",
  can: {
    assignCourts: true,
    recordResults: true,
    callTeams: true,
    delay: true,
    score: true,
  },
  autoAssignCourts: false,
  courts: Array.from({ length: 16 }, (_, index) => {
    const n = index + 1;
    const on = now.get(n);
    const up = next.get(n);
    return {
      court: court(n),
      ...(on ? { now: on } : {}),
      ...(up ? { next: up } : {}),
      later: n === 1 ? 0 : up ? 1 : 0,
    };
  }),
  queue: [
    { position: 1, match: menQfThree, free: true },
    {
      position: 2,
      match: coedFinal,
      free: false,
      waitingOn: { reason: "team-on-court", matchId: coedSemiOne.id },
    },
    {
      position: 3,
      match: womenSemi,
      free: false,
      waitingOn: { reason: "team-on-court", matchId: womenQfOne.id },
    },
    {
      position: 4,
      match: coedBFinal,
      free: false,
      waitingOn: { reason: "team-on-court", matchId: coedBSemiOne.id },
    },
  ],
  proposals: [
    { matchId: menQfThree.id, courtId: court(5).id, reason: "next-in-queue" },
  ],
  delays: [
    {
      match: menQfOne,
      minutes: 20,
      reason: "Waiting on a team",
      at: at(15, 5),
    },
  ],
  needsDecision: [],
  calls: [
    {
      id: id(80),
      matchId: womenQfThree.id,
      calledAt: at(15, 8),
      called: 4,
      opened: 3,
    },
  ],
  counts: {
    matches: 46,
    decided: 31,
    live: 7,
    ready: 3,
    waiting: 3,
    courtsInUse: 7,
    courtsFree: 9,
  },
};
