/**
 * Demo fixtures: Moments (MOMENTS). One moment of every kind for Mara Lewis
 * at the demo club, the staff moments for the same club, her medal shelf and
 * what her share cards are built from. Times are derived from the `now` the
 * caller passes in. Typed structurally (this package never imports
 * `@duna/api`); `contracts/moments.test.ts` in the API parses every answer
 * with the contract and checks each fixture against the rules.
 */
import { demoOrganization, demoPlayer } from "../demo";
import { demoId } from "./ids";

const id = (sequence: number) => demoId("moments", sequence);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Size = "none" | "puff" | "burst" | "bloom";
type Share = "lead" | "quiet" | "none";
type Metal = "gold" | "silver" | "bronze";

export interface DemoMoment {
  readonly key: string;
  readonly kind: string;
  readonly size: Size;
  readonly lift: boolean;
  readonly reasons: readonly ("upset" | "comeback" | "deciding-set")[];
  readonly share: Share;
  readonly tone?: string;
  readonly title: string;
  readonly detail: string;
  readonly accessibilityLabel: string;
  readonly subject: { readonly type: string; readonly id: string };
  readonly occurredAt: string;
  readonly organization?: {
    readonly id: string;
    readonly name: string;
    readonly colour?: string;
    readonly monogram?: string;
  };
  readonly medal?: {
    readonly metal: Metal | null;
    readonly place: number;
    readonly shared: boolean;
    readonly label: string;
    readonly fieldSize?: number;
    readonly marks: readonly string[];
  };
  readonly prize?: { readonly label: string };
  readonly next?: { readonly label: string; readonly href?: string };
}

interface DemoCardPerson {
  readonly givenName?: string;
  readonly familyName?: string;
  readonly displayName: string;
  readonly isMinor: boolean;
  readonly publiclyNamed: boolean;
}
interface DemoCardSide {
  readonly teamName?: string;
  readonly won: boolean;
  readonly people: readonly DemoCardPerson[];
  readonly sets: readonly number[];
}
/** What a demo share card may draw on (`MomentsCardFacts` in the API). */
export interface DemoMomentFacts {
  readonly owner: DemoCardPerson;
  readonly confirmed: boolean;
  readonly teamSize?: number;
  readonly event?: string;
  readonly division?: string;
  readonly team?: string;
  /** The owner's partners, for a final place (no `sides`). */
  readonly partners?: readonly DemoCardPerson[];
  readonly sides?: readonly [DemoCardSide, DemoCardSide];
  readonly rating?: { readonly value: number; readonly delta?: number };
  readonly memberNumber?: string;
  readonly seePath: string;
}

export const momentsDemoIds = {
  wonMatch: id(1),
  lostMatch: id(2),
  firstMatch: id(3),
  openDivision: id(10),
  mixedDivision: id(11),
  coedDivision: id(12),
  advancedDivision: id(13),
  league: id(20),
  season: id(21),
  program: id(30),
  membership: id(31),
  team: id(32),
  session: id(40),
  booking: id(41),
  credits: id(42),
  completeTeam: id(43),
  pick: id(44),
  video: id(45),
  filledSession: id(50),
  publishedEvent: id(52),
  finishedEvent: id(53),
  milestonePlayer: id(54),
} as const;

const club = {
  id: demoOrganization.id,
  name: demoOrganization.name,
  colour: "#1F6F78",
  monogram: "SB",
} as const;

const mara: DemoCardPerson = {
  givenName: "Mara",
  familyName: "Lewis",
  displayName: demoPlayer.displayName,
  isMinor: false,
  publiclyNamed: true,
};
const person = (displayName: string, publiclyNamed = true): DemoCardPerson => ({
  displayName,
  isMinor: false,
  publiclyNamed,
});
const theo = person("Theo Park");
const noa = person("Noa Williams");
const sam = person("Sam Rivera");
/** Elena keeps her profile private: a card calls her side "Opponents". */
const elena = person("Elena Torres", false);

const EVENT = "Sunset Open";
const EVENT_PATH = "/events/sunset-open";

interface Entry {
  /** Minutes before `now`. */
  readonly ago: number;
  readonly moment: Omit<DemoMoment, "occurredAt" | "lift" | "reasons"> &
    Partial<Pick<DemoMoment, "lift" | "reasons">>;
  readonly facts?: Omit<DemoMomentFacts, "owner" | "confirmed">;
}

const ids = momentsDemoIds;

const PLAYER: readonly Entry[] = [
  {
    ago: 4,
    moment: {
      key: `division-won:${ids.openDivision}`,
      kind: "division-won",
      size: "bloom",
      share: "lead",
      title: "You won Mixed Open",
      detail: `${EVENT}, 1st place`,
      accessibilityLabel: `You won. ${EVENT}, Mixed Open, 1st place`,
      subject: { type: "division", id: ids.openDivision },
      organization: club,
      medal: {
        metal: "gold",
        place: 1,
        shared: false,
        label: "1st",
        fieldSize: 16,
        marks: ["Pool winner"],
      },
      prize: { label: "$400" },
      next: { label: "See final results", href: `${EVENT_PATH}/results` },
    },
    facts: {
      teamSize: 2,
      event: EVENT,
      division: "Mixed Open",
      team: "Mara Lewis / Theo Park",
      partners: [theo],
      seePath: `${EVENT_PATH}/results`,
    },
  },
  {
    ago: 35,
    moment: {
      key: `match-won:${ids.wonMatch}`,
      kind: "match-won",
      size: "burst",
      lift: true,
      reasons: ["comeback", "deciding-set"],
      share: "lead",
      title: "You won",
      detail:
        "Beat Noa Williams / Sam Rivera 18-21, 21-17, 15-12. A comeback after losing the first set. Won in the deciding set.",
      accessibilityLabel: `You won. ${EVENT}, Mixed Open. 18-21, 21-17, 15-12`,
      subject: { type: "match", id: ids.wonMatch },
      organization: club,
    },
    facts: {
      teamSize: 2,
      event: EVENT,
      division: "Mixed Open",
      team: "Mara Lewis / Theo Park",
      sides: [
        { won: true, people: [mara, theo], sets: [18, 21, 15] },
        { won: false, people: [noa, sam], sets: [21, 17, 12] },
      ],
      rating: { value: 4.62, delta: 0.06 },
      seePath: EVENT_PATH,
    },
  },
  {
    ago: (3 * HOUR) / MINUTE,
    moment: {
      key: "rating-milestone:whole:4",
      kind: "rating-milestone",
      size: "bloom",
      share: "lead",
      title: "Level 4 reached",
      detail: "Your Duna Rating is now 4.03, up 0.08.",
      accessibilityLabel:
        "Level 4 reached. Your Duna Rating is now 4.03, up 0.08.",
      subject: { type: "rating", id: demoPlayer.id },
    },
    facts: { rating: { value: 4.03, delta: 0.08 }, seePath: "/" },
  },
  {
    ago: (5 * HOUR) / MINUTE,
    moment: {
      key: `membership-joined:${ids.membership}`,
      kind: "membership-joined",
      size: "burst",
      share: "quiet",
      tone: club.colour,
      title: `Welcome to ${club.name}`,
      detail: "You are a Club member. Member 0418.",
      accessibilityLabel: `Welcome to ${club.name}. You are a Club member. Member 0418.`,
      subject: { type: "membership", id: ids.membership },
      organization: club,
    },
    facts: { memberNumber: "0418", seePath: "/" },
  },
  {
    ago: (8 * HOUR) / MINUTE,
    moment: {
      key: `placed:${ids.mixedDivision}`,
      kind: "placed",
      size: "burst",
      share: "lead",
      title: "You finished 3rd, shared",
      detail: "Pier Classic, Mixed A",
      accessibilityLabel:
        "You finished 3rd, shared. Pier Classic, Mixed A, Semi-finalist, Personal best finish",
      subject: { type: "division", id: ids.mixedDivision },
      organization: club,
      medal: {
        metal: "bronze",
        place: 3,
        shared: true,
        label: "3rd, shared",
        fieldSize: 12,
        marks: ["Semi-finalist", "Personal best finish"],
      },
    },
    facts: {
      teamSize: 2,
      event: "Pier Classic",
      division: "Mixed A",
      team: "Mara Lewis / Theo Park",
      partners: [theo],
      seePath: "/events/pier-classic/results",
    },
  },
  {
    ago: DAY / MINUTE,
    moment: {
      key: `match-lost:${ids.lostMatch}`,
      kind: "match-lost",
      size: "none",
      share: "quiet",
      title: "Result saved",
      detail: "Lost to Elena Torres / Sam Rivera 19-21, 17-21.",
      accessibilityLabel: "You lost. 19-21, 17-21",
      subject: { type: "match", id: ids.lostMatch },
      next: { label: "Find your next match", href: "/play" },
    },
    facts: {
      teamSize: 2,
      sides: [
        { won: false, people: [mara, theo], sets: [19, 17] },
        { won: true, people: [elena, sam], sets: [21, 21] },
      ],
      rating: { value: 4.56, delta: -0.03 },
      seePath: "/",
    },
  },
  {
    ago: (DAY + 2 * HOUR) / MINUTE,
    moment: {
      key: `advanced:${ids.advancedDivision}:bracket`,
      kind: "advanced",
      size: "burst",
      share: "quiet",
      title: "Through to the bracket",
      detail: "Pier Classic, Mixed A",
      accessibilityLabel:
        "You are through to the bracket. Pier Classic, Mixed A",
      subject: { type: "division", id: ids.advancedDivision },
      organization: club,
      next: { label: "See the draw", href: "/events/pier-classic" },
    },
    facts: {
      teamSize: 2,
      event: "Pier Classic",
      division: "Mixed A",
      seePath: "/events/pier-classic",
    },
  },
  {
    ago: (2 * DAY) / MINUTE,
    moment: {
      key: `placed:${ids.coedDivision}`,
      kind: "placed",
      size: "none",
      share: "quiet",
      title: "You finished 5th, shared",
      detail: "Winter Sixes, Coed 6s",
      accessibilityLabel:
        "You finished 5th, shared. Winter Sixes, Coed 6s, Quarter-finalist",
      subject: { type: "division", id: ids.coedDivision },
      organization: club,
      medal: {
        metal: null,
        place: 5,
        shared: true,
        label: "5th, shared",
        fieldSize: 10,
        marks: ["Quarter-finalist"],
      },
    },
    facts: {
      teamSize: 6,
      event: "Winter Sixes",
      division: "Coed 6s",
      team: "Sand Sharks",
      seePath: "/events/winter-sixes/results",
    },
  },
  {
    ago: (3 * DAY) / MINUTE,
    moment: {
      key: `league-won:${ids.league}`,
      kind: "league-won",
      size: "bloom",
      share: "lead",
      title: "You won Tuesday Fours",
      detail: "League champions.",
      accessibilityLabel: "You won Tuesday Fours. League champions.",
      subject: { type: "league", id: ids.league },
      organization: club,
    },
    facts: {
      teamSize: 4,
      event: "Tuesday Fours",
      team: "Sand Sharks",
      seePath: "/",
    },
  },
  {
    ago: (4 * DAY) / MINUTE,
    moment: {
      key: `season-over:${ids.season}`,
      kind: "season-over",
      size: "none",
      share: "quiet",
      title: "Season complete",
      detail: "Thursday Doubles. You finished 4th of 10",
      accessibilityLabel:
        "Season complete. Thursday Doubles. You finished 4th of 10",
      subject: { type: "season", id: ids.season },
      organization: club,
      next: { label: "See next season", href: "/play" },
    },
    facts: { event: "Thursday Doubles", seePath: "/" },
  },
  {
    ago: (5 * DAY) / MINUTE,
    moment: {
      key: "streak:8:2026-W48",
      kind: "streak",
      size: "burst",
      share: "quiet",
      title: "8 weeks in a row",
      detail: "You have played every week for 8 weeks.",
      accessibilityLabel:
        "8 weeks in a row. You have played every week for 8 weeks.",
      subject: { type: "streak", id: demoPlayer.id },
    },
  },
  {
    ago: (6 * DAY) / MINUTE,
    moment: {
      key: `program-finished:${ids.program}`,
      kind: "program-finished",
      size: "burst",
      share: "quiet",
      tone: club.colour,
      title: "Program complete",
      detail: "You finished Serve and Pass Fundamentals.",
      accessibilityLabel:
        "Program complete. You finished Serve and Pass Fundamentals.",
      subject: { type: "program", id: ids.program },
      organization: club,
    },
  },
  {
    ago: (7 * DAY) / MINUTE,
    moment: {
      key: `team-made:${ids.team}`,
      kind: "team-made",
      size: "burst",
      share: "quiet",
      tone: club.colour,
      title: "You made South Bay Black",
      detail: "Winter Travel Program",
      accessibilityLabel: "You made South Bay Black. Winter Travel Program",
      subject: { type: "team", id: ids.team },
      organization: club,
    },
    facts: { teamSize: 6, team: "South Bay Black", seePath: "/" },
  },
  {
    ago: (9 * DAY) / MINUTE,
    moment: {
      key: `first-match:${ids.firstMatch}`,
      kind: "first-match",
      size: "burst",
      share: "quiet",
      title: "First match, first win",
      detail: "It is on your record now. Every match after this builds it.",
      accessibilityLabel:
        "First match, first win. It is on your record now. Every match after this builds it.",
      subject: { type: "match", id: ids.firstMatch },
    },
  },
];

const everyday = (
  ago: number,
  kind: string,
  type: string,
  subjectId: string,
  title: string,
  detail: string,
  next?: { label: string; href?: string },
): Entry => ({
  ago,
  moment: {
    key: `${kind}:${subjectId}`,
    kind,
    size: "puff",
    share: "none",
    ...(kind === "checked-in" ||
    kind === "booking-confirmed" ||
    kind === "credits-added"
      ? { tone: club.colour }
      : {}),
    title,
    detail,
    accessibilityLabel: `${title}. ${detail}`,
    subject: { type, id: subjectId },
    organization: club,
    ...(next ? { next } : {}),
  },
});

const EVERYDAY: readonly Entry[] = [
  everyday(
    1,
    "checked-in",
    "session",
    ids.session,
    "You are checked in",
    "Open Play, Court 4.",
  ),
  everyday(
    12,
    "booking-confirmed",
    "booking",
    ids.booking,
    "Booking confirmed",
    "Court 2, Saturday at 9:00 AM.",
    { label: "Invite players" },
  ),
  everyday(
    50,
    "credits-added",
    "credits",
    ids.credits,
    "Credits added",
    "10 credits are ready to use.",
  ),
  everyday(
    90,
    "team-complete",
    "team",
    ids.completeTeam,
    "Your team is complete",
    "Sand Sharks has all six players.",
  ),
  everyday(
    150,
    "pick-won",
    "pick",
    ids.pick,
    "Your pick won",
    "You called the Manhattan Beach final.",
  ),
  everyday(
    200,
    "first-film",
    "video",
    ids.video,
    "Your first film is ready",
    "Watch it back and mark your best rally.",
    { label: "Watch", href: "/film" },
  ),
];

const staff = (
  ago: number,
  kind: string,
  type: string,
  subjectId: string,
  title: string,
  detail: string,
  size: Size = "puff",
): Entry => ({
  ago,
  moment: {
    key: `${kind}:${subjectId}`,
    kind,
    size,
    share: "none",
    ...(kind === "player-rating-milestone" ? {} : { tone: club.colour }),
    title,
    detail,
    accessibilityLabel: `${title}. ${detail}`,
    subject: { type, id: subjectId },
    organization: club,
  },
});

const STAFF: readonly (Entry & { readonly coach: boolean })[] = [
  {
    ...staff(
      6,
      "session-filled",
      "session",
      ids.filledSession,
      "Session full",
      "Saturday Clinic is full: 12 of 12.",
    ),
    coach: true,
  },
  {
    ...staff(
      40,
      "first-paid-booking",
      "booking",
      demoOrganization.id,
      "First paid booking",
      "Your club took its first paid booking through Duna.",
    ),
    coach: false,
  },
  {
    ...staff(
      3 * 60,
      "event-published",
      "event",
      ids.publishedEvent,
      "Event published",
      "Sunset Open is open for everyone to see.",
    ),
    coach: false,
  },
  {
    ...staff(
      26 * 60,
      "tournament-finished",
      "event",
      ids.finishedEvent,
      "Results confirmed",
      "Pier Classic is finished and every entrant has their place.",
    ),
    coach: false,
  },
  {
    ...staff(
      30 * 60,
      "player-rating-milestone",
      "person",
      ids.milestonePlayer,
      "Theo Park reached 4.0",
      "A player you coach crossed a whole number.",
      "none",
    ),
    coach: true,
  },
];

function build(entry: Entry, now: Date): DemoMoment {
  return {
    lift: false,
    reasons: [],
    ...entry.moment,
    occurredAt: new Date(now.getTime() - entry.ago * MINUTE).toISOString(),
  };
}

/** Every player and everyday moment, newest first. One of each kind and more. */
export function momentsDemoMoments(now: Date): DemoMoment[] {
  return [...PLAYER, ...EVERYDAY]
    .map((entry) => build(entry, now))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}

/**
 * The staff moments for the demo club, newest first. `ownOnly` is a coach:
 * their own session and their own player, nothing about money or the club's
 * events.
 */
export function momentsDemoStaffMoments(
  now: Date,
  viewer: { readonly ownOnly: boolean; readonly paidState: boolean },
): DemoMoment[] {
  return STAFF.filter(
    (entry) =>
      (!viewer.ownOnly || entry.coach) &&
      (entry.moment.kind !== "first-paid-booking" || viewer.paidState),
  )
    .map((entry) => build(entry, now))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}

/** What the share card for a demo moment may draw on. */
export function momentsDemoFacts(key: string): DemoMomentFacts | undefined {
  const entry = [...PLAYER, ...EVERYDAY].find(
    (candidate) => candidate.moment.key === key,
  );
  if (!entry) return undefined;
  return {
    owner: mara,
    confirmed: true,
    seePath: "/",
    ...entry.facts,
  };
}

export function momentsDemoShelf(now: Date) {
  const medals = PLAYER.flatMap((entry) => {
    const moment = build(entry, now);
    return moment.medal?.metal
      ? [
          {
            key: moment.key,
            metal: moment.medal.metal,
            place: moment.medal.place,
            shared: moment.medal.shared,
            label: moment.medal.label,
            event: entry.facts?.event ?? "",
            division: entry.facts?.division ?? "",
            occurredAt: moment.occurredAt,
            organization: club,
          },
        ]
      : [];
  });
  return {
    visible: true,
    medals,
    counts: {
      gold: medals.filter((medal) => medal.metal === "gold").length,
      silver: medals.filter((medal) => medal.metal === "silver").length,
      bronze: medals.filter((medal) => medal.metal === "bronze").length,
    },
  };
}

// --- Share links: nothing is saved in demo mode, so the token carries it ----

const slug = (key: string) => key.replace(/[^A-Za-z0-9]/g, "_");

/** A demo token: the moment and the two switches, readable back. */
export function momentsDemoToken(
  key: string,
  options: { readonly showRating: boolean; readonly hideOpponents: boolean },
): string {
  return `demo-${slug(key)}-${options.showRating ? 1 : 0}${options.hideOpponents ? 1 : 0}`.padEnd(
    22,
    "0",
  );
}

/** A link that was turned off, for the public page's "revoked" state. */
export const momentsDemoRevokedToken = "demo-revoked-share-link-00";

/** The moment and options a demo token stands for. */
export function momentsDemoShareFromToken(token: string, now: Date) {
  for (const moment of momentsDemoMoments(now)) {
    for (const showRating of [false, true]) {
      for (const hideOpponents of [false, true]) {
        const options = { showRating, hideOpponents };
        if (momentsDemoToken(moment.key, options) === token) {
          return { moment, options };
        }
      }
    }
  }
  return undefined;
}

export const momentsDemo = {
  ids: momentsDemoIds,
  club,
  moments: momentsDemoMoments,
  staffMoments: momentsDemoStaffMoments,
  facts: momentsDemoFacts,
  shelf: momentsDemoShelf,
  token: momentsDemoToken,
  revokedToken: momentsDemoRevokedToken,
  shareFromToken: momentsDemoShareFromToken,
} as const;
