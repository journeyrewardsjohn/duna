/**
 * Demo fixtures: recruiting, seen by a player's family, their club and a
 * college. Every player, college and tournament here is invented; the rules
 * are the real ones, read through the same engine. Nothing is saved.
 */
import { demoOrganization, demoPlayer } from "../demo";
import {
  type CollegeInterest,
  type NcaaDivision,
  type GoverningBody,
  openingDate,
  type PlayerCollegeStage,
  type RecruitingPosition,
  type RecruitingProgram,
  recruitingStatus,
  schoolYearOf,
  startingRulebook,
  rulebookKey,
  periodOn,
} from "../recruiting";
import { demoId } from "./ids";

const id = (n: number) => demoId("recruiting", n);
const DAY = 86_400_000;

export const recruitingDemoIds = {
  college: id(1),
  secondAccount: id(2),
  joinRequest: id(3),
  listAttack: id(4),
  listVisit: id(5),
  proposal: id(6),
  pendingAccount: id(7),
  coach: id(8),
} as const;

/* Colleges ----------------------------------------------------------------- */

const school = (
  slug: string,
  name: string,
  city: string,
  state: string,
  body: GoverningBody,
  division: NcaaDivision | undefined,
  programs: readonly RecruitingProgram[],
) => ({
  id: `us-demo-${slug}`,
  name,
  city,
  state,
  country: "US",
  programs: programs.map((program) => ({
    program,
    body,
    ...(division ? { division } : {}),
    standing: "checked" as const,
  })),
});

export const recruitingDemoColleges = {
  harbor: school(
    "harbor-state",
    "Harbor State University",
    "Long Harbor",
    "CA",
    "ncaa",
    "I",
    ["womens-indoor", "womens-beach"],
  ),
  lakeshore: school(
    "lakeshore",
    "Lakeshore University",
    "Lakeshore",
    "MI",
    "ncaa",
    "II",
    ["womens-indoor"],
  ),
  mesa: school(
    "mesa-pacific",
    "Mesa Pacific College",
    "Mesa Verde",
    "AZ",
    "naia",
    undefined,
    ["womens-indoor", "mens-indoor", "womens-beach"],
  ),
  juniper: school(
    "juniper",
    "Juniper Hill College",
    "Juniper Hill",
    "MA",
    "ncaa",
    "III",
    ["womens-indoor", "mens-indoor"],
  ),
} as const;
export type RecruitingDemoCollege =
  (typeof recruitingDemoColleges)[keyof typeof recruitingDemoColleges];

const rulesFor = (
  college: RecruitingDemoCollege,
  program: RecruitingProgram,
) => {
  const row = college.programs.find((item) => item.program === program);
  return row
    ? startingRulebook(
        rulebookKey({
          body: row.body,
          ...("division" in row ? { division: row.division } : {}),
          program,
        }),
      )
    : undefined;
};

/* Players ------------------------------------------------------------------ */

interface DemoRecruit {
  readonly n: number;
  readonly name: string;
  /** School years ahead of finishing high school: 0 is a senior. */
  readonly yearsLeft: number;
  readonly programs: readonly RecruitingProgram[];
  readonly positions: readonly RecruitingPosition[];
  /** Two letters; the United States when left out. */
  readonly country?: string;
  readonly state: string;
  readonly inches: number;
  readonly touch: number;
  readonly gpa: number;
  readonly club: string;
  readonly team: string;
  readonly interest?: CollegeInterest;
  readonly wantsUs?: boolean;
  readonly committed?: string;
  readonly events: readonly number[];
}

const recruits: readonly DemoRecruit[] = [
  {
    n: 101,
    name: "Avery Lindqvist",
    yearsLeft: 1,
    programs: ["womens-indoor", "womens-beach"],
    positions: ["outside"],
    state: "CA",
    inches: 73,
    touch: 121,
    gpa: 3.9,
    club: "Tidewater Volleyball",
    team: "17 Navy",
    interest: "priority",
    wantsUs: true,
    events: [0, 1],
  },
  {
    n: 102,
    name: "Noa Castellanos",
    yearsLeft: 1,
    programs: ["womens-indoor"],
    positions: ["setter"],
    state: "AZ",
    inches: 70,
    touch: 116,
    gpa: 3.7,
    club: "Red Rock Juniors",
    team: "17 National",
    interest: "offer",
    wantsUs: true,
    events: [0, 2],
  },
  {
    n: 103,
    name: "Imani Brooks-Tate",
    yearsLeft: 2,
    programs: ["womens-indoor"],
    positions: ["middle"],
    state: "NV",
    inches: 75,
    touch: 123,
    gpa: 3.5,
    club: "High Desert VBC",
    team: "16 Black",
    interest: "interested",
    events: [0],
  },
  {
    n: 104,
    name: "Keira Vandermeer",
    yearsLeft: 0,
    programs: ["womens-indoor"],
    positions: ["libero", "defensive"],
    state: "CA",
    inches: 66,
    touch: 108,
    gpa: 4,
    club: "Tidewater Volleyball",
    team: "18 Navy",
    interest: "watching",
    committed: "Juniper Hill College",
    events: [1],
  },
  {
    n: 105,
    name: "Sofia Marchetti",
    yearsLeft: 1,
    programs: ["womens-beach"],
    positions: ["blocker", "split"],
    state: "FL",
    inches: 72,
    touch: 119,
    gpa: 3.6,
    club: "Gulfside Beach",
    team: "18 Elite",
    interest: "interested",
    wantsUs: true,
    events: [1, 3],
  },
  {
    n: 106,
    name: "Teagan O'Rourke",
    yearsLeft: 2,
    programs: ["womens-indoor", "womens-beach"],
    positions: ["opposite", "blocker"],
    state: "TX",
    inches: 74,
    touch: 120,
    gpa: 3.4,
    club: "Hill Country Juniors",
    team: "16 Elite",
    events: [0, 3],
  },
  {
    n: 107,
    name: "Lucia Ferreira",
    yearsLeft: 1,
    programs: ["womens-beach"],
    positions: ["defender"],
    state: "CA",
    inches: 68,
    touch: 112,
    gpa: 3.8,
    club: "South Bay Sand",
    team: "17 Gold",
    wantsUs: true,
    events: [3],
  },
  {
    n: 108,
    name: "Hana Whitfield",
    yearsLeft: 3,
    programs: ["womens-indoor"],
    positions: ["outside", "opposite"],
    country: "CA",
    state: "British Columbia",
    inches: 71,
    touch: 113,
    gpa: 3.9,
    club: "Sound Juniors",
    team: "15 Blue",
    events: [2],
  },
];

const mm = (inches: number) => Math.round(inches * 25.4);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2);
/** The class finishing high school this school year. */
const seniors = (now: Date) =>
  now.getUTCFullYear() + (now.getUTCMonth() >= 7 ? 1 : 0);
const personOf = (recruit: DemoRecruit) => ({
  personId: id(recruit.n),
  displayName: recruit.name,
  initials: initials(recruit.name),
});

const events = [
  {
    n: 201,
    title: "Winter Kickoff Classic",
    inDays: 23,
    place: "Mesa Convention Center, Mesa, AZ",
    program: "womens-indoor",
    division: "17 Open",
  },
  {
    n: 202,
    title: "Presidents Weekend Invitational",
    inDays: 51,
    place: "Harbor Pavilion, Long Harbor, CA",
    program: "womens-indoor",
    division: "17 Open",
  },
  {
    n: 203,
    title: "Northwest Qualifier",
    inDays: 79,
    place: "Cascade Fieldhouse, Spokane, WA",
    program: "womens-indoor",
    division: "17 National",
  },
  {
    n: 204,
    title: "Spring Sand Series",
    inDays: 100,
    place: "South Bay Courts, Redondo Beach, CA",
    program: "womens-beach",
    division: "18U Girls",
  },
] as const;

const eventStart = (now: Date, inDays: number) =>
  new Date(
    Date.parse(`${now.toISOString().slice(0, 10)}T16:00:00.000Z`) +
      inDays * DAY,
  );

export function demoRecruitingLists() {
  return [
    { id: recruitingDemoIds.listAttack, name: "Pin hitters", players: 3 },
    { id: recruitingDemoIds.listVisit, name: "Spring visits", players: 2 },
  ];
}
const inList = (recruit: DemoRecruit) => [
  ...(recruit.positions.some(
    (item) => item === "outside" || item === "opposite",
  )
    ? [recruitingDemoIds.listAttack]
    : []),
  ...(recruit.interest === "offer" || recruit.interest === "priority"
    ? [recruitingDemoIds.listVisit]
    : []),
];

function card(recruit: DemoRecruit, now: Date) {
  const gradYear = seniors(now) + recruit.yearsLeft;
  return {
    person: personOf(recruit),
    gradYear,
    schoolYear: schoolYearOf(gradYear, now),
    programs: recruit.programs,
    positions: recruit.positions,
    country: recruit.country ?? "US",
    state: recruit.state,
    heightMm: mm(recruit.inches),
    attackTouchMm: mm(recruit.touch),
    gpa: recruit.gpa,
    clubName: recruit.club,
    teamName: recruit.team,
    ...(recruit.committed
      ? {
          commitment: {
            status: "committed" as const,
            collegeName: recruit.committed,
          },
        }
      : {}),
    hasFilm: recruit.n !== 108,
    tournamentsAhead: recruit.events.length,
    interestedInYou: Boolean(recruit.wantsUs),
    ...(recruit.interest
      ? {
          favorite: {
            interest: recruit.interest,
            shared: recruit.interest !== "watching",
            since: new Date(now.getTime() - 40 * DAY).toISOString(),
          },
        }
      : {}),
    listIds: inList(recruit),
  };
}

export const demoRecruitCards = (now: Date) =>
  recruits.map((recruit) => card(recruit, now));

export function demoRecruit(personId: string, now: Date) {
  const recruit = recruits.find((item) => id(item.n) === personId);
  if (!recruit) return undefined;
  const base = card(recruit, now);
  const college = recruitingDemoColleges.harbor;
  return {
    ...base,
    standingReachMm: mm(recruit.inches + 23),
    blockTouchMm: mm(recruit.touch - 5),
    highSchool: "Bayview High School",
    academicInterests: "Marine biology, statistics",
    about:
      "Six-rotation player who loves serve receive. I play year round and lead our team's film sessions.",
    films: base.hasFilm
      ? [
          {
            title: "Fall season highlights",
            videoId: demoFilmIds.highlights,
            durationSeconds: 184,
          },
          {
            title: "Regional final, all three sets",
            videoId: demoFilmIds.match,
            durationSeconds: 4310,
          },
          {
            title: "Club profile reel",
            url: "https://video.example.test/reel",
          },
        ]
      : [],
    ...(recruit.interest
      ? { note: "Quick first step. Watch her out-of-system swings in January." }
      : {}),
    teams: [
      {
        name: recruit.team,
        club: recruit.club,
        jerseyNumber: recruit.n - 95,
        from: `${seniors(now) - 1}-08-15`,
      },
      {
        name: "Juniors development",
        club: recruit.club,
        from: `${seniors(now) - 2}-08-20`,
        to: `${seniors(now) - 1}-07-01`,
      },
    ],
    tournaments: recruit.events.map((index) => {
      const event = events[index]!;
      const startsAt = eventStart(now, event.inDays);
      return {
        sessionId: id(event.n),
        title: event.title,
        startsAt: startsAt.toISOString(),
        place: event.place,
        division: event.division,
        watch: recruitingStatus({
          rulebook: rulesFor(college, event.program),
          gradYear: base.gradYear,
          on: startsAt,
        }).find((item) => item.action === "evaluate")!.state,
      };
    }),
    rules: recruit.programs.map((program) => ({
      program,
      label: "NCAA Division I",
      actions: recruitingStatus({
        rulebook: rulesFor(college, program),
        gradYear: base.gradYear,
        on: now,
      }),
    })),
    contact: {
      people: demoRecruitContact(recruit.club, recruit.name).people.map(
        ({ whose, name, ...reach }) => ({
          whose,
          name,
          email: "email" in reach,
          phone: "phone" in reach,
        }),
      ),
    },
    lists: demoRecruitingLists(),
  };
}

export const demoRecruitContact = (clubName: string, player: string) => ({
  people: [
    {
      whose: "club" as const,
      name: "Jordan Pike",
      title: "Recruiting coordinator",
      email: "recruiting@club.example.test",
      phone: "+13105550148",
      clubName,
    },
    {
      whose: "parent" as const,
      name: `Robin ${player.split(" ").slice(1).join(" ")}`,
      email: "robin@family.example.test",
      phone: "+13105550173",
    },
  ],
});

/** Sample recordings in the Film section. Nothing plays behind them. */
export const demoFilmIds = {
  highlights: id(401),
  match: id(402),
  practice: id(403),
} as const;
export const demoRecruitingVideos = (now: Date) => [
  {
    id: demoFilmIds.match,
    title: "Regional final, all three sets",
    status: "ready" as const,
    category: "match",
    durationSeconds: 4310,
    recordedAt: new Date(now.getTime() - 18 * DAY).toISOString(),
    recordedBy: demoPlayer.displayName,
    context: "Tidewater 17 Navy vs Red Rock 17 National",
  },
  {
    id: demoFilmIds.highlights,
    title: "Fall season highlights",
    status: "ready" as const,
    category: "social",
    durationSeconds: 184,
    recordedAt: new Date(now.getTime() - 34 * DAY).toISOString(),
    recordedBy: demoPlayer.displayName,
  },
  {
    id: demoFilmIds.practice,
    title: "Serve receive, December",
    status: "processing" as const,
    category: "practice",
    recordedAt: new Date(now.getTime() - DAY).toISOString(),
    recordedBy: demoPlayer.displayName,
  },
];

export function demoRecruitingTournaments(
  now: Date,
  only?: { readonly listId?: string; readonly program?: RecruitingProgram },
) {
  const college = recruitingDemoColleges.harbor;
  const weight = { offer: 4, priority: 3, interested: 2, watching: 1 } as const;
  const wanted = recruits.filter((recruit) =>
    only?.listId
      ? inList(recruit).includes(only.listId)
      : Boolean(recruit.interest),
  );
  const tournaments = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => !only?.program || event.program === only.program)
    .map(({ event, index }) => {
      const startsAt = eventStart(now, event.inDays);
      const book = rulesFor(college, event.program);
      const going = recruits.filter((item) => item.events.includes(index));
      const marked = going
        .filter((item) => wanted.includes(item))
        .map((item) => ({
          person: personOf(item),
          interest: item.interest ?? ("watching" as const),
          gradYear: seniors(now) + item.yearsLeft,
          team: item.team,
          division: event.division,
        }))
        .sort((a, b) => weight[b.interest] - weight[a.interest]);
      const period = book && periodOn(book, startsAt)?.kind;
      return {
        sessionId: id(event.n),
        title: event.title,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 2 * DAY).toISOString(),
        timezone: "America/Los_Angeles",
        place: event.place,
        marked,
        others: going.length - marked.length,
        score: marked.reduce((sum, item) => sum + weight[item.interest], 0),
        ...(period ? { period } : {}),
        watch: recruitingStatus({
          rulebook: book,
          gradYear: undefined,
          on: startsAt,
        }).find((item) => item.action === "evaluate")!.state,
      };
    })
    .sort(
      (a, b) =>
        Number(a.watch === "closed") - Number(b.watch === "closed") ||
        b.score - a.score,
    );
  return { tournaments, markedPlayers: wanted.length, withoutTournament: 0 };
}

/* The player's family ------------------------------------------------------ */

const wanted = [
  { college: recruitingDemoColleges.harbor, stage: "interested" },
  { college: recruitingDemoColleges.lakeshore, stage: "talking" },
  { college: recruitingDemoColleges.mesa, stage: "visited" },
  { college: recruitingDemoColleges.juniper, stage: "interested" },
] as const satisfies readonly {
  college: RecruitingDemoCollege;
  stage: PlayerCollegeStage;
}[];

export function demoRecruitingMine(now: Date) {
  // A sophomore: old enough for some divisions, too early for Division I.
  const gradYear = seniors(now) + 2;
  const person = {
    personId: demoPlayer.id,
    displayName: demoPlayer.displayName,
    initials: demoPlayer.initials,
    isJunior: false,
  };
  const divisionOne = rulesFor(recruitingDemoColleges.harbor, "womens-indoor");
  const opens = divisionOne?.rules.find((rule) => rule.action === "messages");
  const nextNamedOn = opens && openingDate(opens.opens, gradYear);
  const interests: Readonly<Record<string, CollegeInterest>> = {
    [recruitingDemoColleges.mesa.id]: "priority",
    [recruitingDemoColleges.lakeshore.id]: "interested",
  };
  return {
    people: [person],
    person,
    status: "live" as const,
    fields: {
      gradYear,
      programs: ["womens-indoor", "womens-beach"] as RecruitingProgram[],
      positions: ["outside", "defender"] as RecruitingPosition[],
      country: "US",
      state: "CA",
      highSchool: "Bayview High School",
      gpa: 3.8,
      heightMm: mm(71),
      standingReachMm: mm(93),
      attackTouchMm: mm(118),
      blockTouchMm: mm(112),
      academicInterests: "Environmental science",
      about: "Six-rotation outside who plays beach all summer.",
      films: [
        {
          title: "Fall season highlights",
          videoId: demoFilmIds.highlights as string,
        },
      ],
      commitment: null,
    },
    sharing: {
      sharesSchedule: true,
      sharesWithClub: true,
      listedPublicly: false,
      clubOrganizationId: demoOrganization.id,
      contactRoute: "club" as "club" | "parent" | "player",
      parent: {
        name: "Robin Hale",
        email: "robin@family.example.test",
        emailToColleges: true,
        emailToClub: true,
        phone: "+13105550173",
        phoneToColleges: false,
        phoneToClub: true,
      },
      player: {
        name: "",
        email: "",
        emailToColleges: false,
        emailToClub: false,
        phone: "",
        phoneToColleges: false,
        phoneToClub: false,
      },
    },
    canAllow: true,
    missing: [] as string[],
    tooYoung: false,
    clubs: [{ id: demoOrganization.id, name: demoOrganization.name }],
    colleges: wanted.map(({ college, stage }, index) => {
      const messages = recruitingStatus({
        rulebook: rulesFor(college, "womens-indoor"),
        gradYear,
        on: now,
      }).find((item) => item.action === "messages")!;
      const interest = interests[college.id];
      return {
        college,
        rank: index + 1,
        stage,
        note:
          index === 2 ? "Loved the campus. Ask about the kinesiology lab." : "",
        visibleToCollege: true,
        program: "womens-indoor" as const,
        messages: messages.state,
        ...(messages.opensOn ? { messagesOpenOn: messages.opensOn } : {}),
        ...(interest ? { interest } : {}),
      };
    }),
    interest: {
      total: 5,
      named: [
        {
          college: recruitingDemoColleges.mesa,
          programs: ["womens-indoor"] as RecruitingProgram[],
          interest: "priority" as const,
          since: new Date(now.getTime() - 12 * DAY).toISOString(),
        },
        {
          college: recruitingDemoColleges.lakeshore,
          programs: ["womens-indoor"] as RecruitingProgram[],
          interest: "interested" as const,
          since: new Date(now.getTime() - 30 * DAY).toISOString(),
        },
      ],
      unnamed: 3,
      ...(nextNamedOn ? { nextNamedOn } : {}),
    },
  };
}

/* The club ----------------------------------------------------------------- */

export function demoRecruitingBoard(now: Date) {
  const mine = demoRecruitingMine(now);
  const top = (list: readonly RecruitingDemoCollege[]) =>
    list.map((college, index) => ({
      id: college.id,
      name: college.name,
      stage: (index === 0 ? "talking" : "interested") as PlayerCollegeStage,
      label:
        college.programs[0]!.body === "naia"
          ? "NAIA"
          : `NCAA Division ${"division" in college.programs[0]! ? college.programs[0]!.division : ""}`,
    }));
  const { harbor, lakeshore, mesa, juniper } = recruitingDemoColleges;
  const row = (
    recruit: DemoRecruit,
    colleges: readonly RecruitingDemoCollege[],
    named: readonly [RecruitingDemoCollege, CollegeInterest][],
    unnamed: number,
    status: "live" | "paused" = "live",
  ) => {
    const gradYear = seniors(now) + recruit.yearsLeft;
    return {
      person: personOf(recruit),
      gradYear,
      schoolYear: schoolYearOf(gradYear, now),
      programs: recruit.programs,
      positions: recruit.positions,
      teamName: recruit.team,
      status,
      ...(recruit.committed
        ? {
            commitment: {
              status: "committed" as const,
              collegeName: recruit.committed,
            },
          }
        : {}),
      topColleges: top(colleges.slice(0, 3)),
      collegeCount: colleges.length,
      interest: {
        total: named.length + unnamed,
        named: named.map(([college, interest]) => ({
          college,
          programs: ["womens-indoor"] as RecruitingProgram[],
          interest,
          since: new Date(now.getTime() - 20 * DAY).toISOString(),
        })),
        unnamed,
        ...(unnamed ? { nextNamedOn: `${gradYear - 2}-06-15` } : {}),
      },
      sharesWithClub: true,
      contacts: [
        {
          whose: "parent" as const,
          name: `Robin ${recruit.name.split(" ").slice(1).join(" ")}`,
          email: "robin@family.example.test",
          phone: "+13105550173",
        },
      ],
    };
  };
  const quiet = (
    n: number,
    displayName: string,
    yearsLeft: number,
    status: "none" | "draft",
    sharesWithClub = true,
  ) => ({
    person: { personId: id(n), displayName, initials: initials(displayName) },
    gradYear: seniors(now) + yearsLeft,
    schoolYear: schoolYearOf(seniors(now) + yearsLeft, now),
    programs: [] as RecruitingProgram[],
    positions: [] as RecruitingPosition[],
    teamName: "16 Gold",
    status,
    topColleges: [],
    collegeCount: 0,
    sharesWithClub,
    contacts: [],
  });
  const players = [
    row(
      recruits[0]!,
      [harbor, lakeshore, mesa, juniper],
      [
        [harbor, "priority"],
        [mesa, "interested"],
        [lakeshore, "watching"],
      ],
      0,
    ),
    {
      person: mine.person,
      gradYear: mine.fields.gradYear,
      schoolYear: schoolYearOf(mine.fields.gradYear, now),
      programs: mine.fields.programs,
      positions: mine.fields.positions,
      teamName: "16 Gold",
      status: "live" as const,
      topColleges: top([harbor, lakeshore, mesa]),
      collegeCount: 4,
      interest: mine.interest,
      sharesWithClub: true,
      contacts: [
        {
          whose: "parent" as const,
          name: mine.sharing.parent.name,
          email: mine.sharing.parent.email,
          phone: mine.sharing.parent.phone,
        },
      ],
    },
    row(recruits[3]!, [juniper, lakeshore], [[juniper, "offer"]], 0),
    row(recruits[2]!, [harbor], [], 2),
    row(recruits[7]!, [mesa], [], 0, "paused"),
    quiet(121, "Billie Nakamura", 2, "draft"),
    quiet(122, "Rowan Achebe", 3, "none"),
    quiet(123, "Piper Solberg", 2, "none", false),
  ];
  return {
    players,
    contact: {
      name: "Jordan Pike",
      title: "Recruiting coordinator",
      email: "recruiting@club.example.test",
      phone: "+13105550148",
    },
    canEdit: true,
    summary: {
      live: players.filter((item) => item.status === "live").length,
      withInterest: players.filter(
        (item) => "interest" in item && item.interest.total > 0,
      ).length,
      colleges: 4,
      committed: players.filter((item) => "commitment" in item).length,
    },
  };
}

/* The college's account ---------------------------------------------------- */

export function demoCollegeAccount(now: Date) {
  return {
    kind: "college" as const,
    organization: {
      id: recruitingDemoIds.college,
      name: "Harbor State Women's Volleyball",
    },
    college: recruitingDemoColleges.harbor,
    programs: ["womens-indoor", "womens-beach"] as RecruitingProgram[],
    status: "verified" as const,
    roleTitle: "Head coach",
    sharesInterest: true,
    siblings: [
      {
        organizationId: recruitingDemoIds.secondAccount,
        name: "Harbor State Beach",
        programs: ["womens-beach"] as RecruitingProgram[],
        status: "verified" as const,
      },
    ],
    joinRequests: [
      {
        id: recruitingDemoIds.joinRequest,
        person: {
          personId: recruitingDemoIds.coach,
          displayName: "Reese Halloran",
          initials: "RH",
        },
        email: "reese@harborstate.example.test",
        message: "I'm the new assistant coach, starting in January.",
        createdAt: new Date(now.getTime() - 2 * DAY).toISOString(),
      },
    ],
    canManage: true,
    aiConfigured: false,
  };
}

export const demoClubAccount = () => ({
  kind: "club" as const,
  organization: { id: demoOrganization.id, name: demoOrganization.name },
  programs: [] as RecruitingProgram[],
  siblings: [],
  joinRequests: [],
  canManage: true,
  aiConfigured: false,
});

export const demoPublicRecruits = (now: Date) =>
  recruits.map((recruit) => {
    const [first, last] = recruit.name.split(/\s+/);
    const name = `${first} ${last![0]}.`;
    return {
      name,
      initials: initials(name),
      gradYear: seniors(now) + recruit.yearsLeft,
      programs: recruit.programs,
      positions: recruit.positions,
      country: recruit.country ?? "US",
      state: recruit.state,
      heightMm: mm(recruit.inches),
      ...(recruit.committed ? { committedTo: recruit.committed } : {}),
    };
  });
