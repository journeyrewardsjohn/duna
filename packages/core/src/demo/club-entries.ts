/**
 * Demo fixtures: a club enters its teams in another club's tournament. The
 * host runs a small indoor tournament (three age divisions of 16 teams); the
 * demo director entered three teams, one roster is in, and two more wait for
 * review. Everything is relative to `now`, so the entry stays open. Typed
 * structurally; parsed with the contracts in
 * packages/api/src/routers/club-entries.test.ts. Names are invented.
 */
import { demoOrganization } from "../demo";
import { demoId } from "./ids";

const id = (n: number) => demoId("club-entries", n);

export const clubEntriesDemoIds = {
  session: id(1),
  slug: "harbor-winter-classic",
  divisions: [id(2), id(3), id(4)],
  entry: id(10),
  places: [id(11), id(12), id(13)],
  teams: [id(21), id(22), id(23)],
  import: id(30),
  token: "demo-invitation-link-0123456789abcdef",
} as const;

const DAY = 86_400_000;
const at = (now: Date, days: number, hour: number) =>
  new Date(
    Math.floor(now.getTime() / DAY) * DAY + days * DAY + hour * 3_600_000,
  ).toISOString();

export const clubEntriesDemoEvent = (now: Date) => ({
  sessionId: clubEntriesDemoIds.session,
  slug: clubEntriesDemoIds.slug,
  title: "Harbor Winter Classic",
  hostName: "Harbor Volleyball",
  startsAt: at(now, 30, 16),
  endsAt: at(now, 31, 25),
  timezone: "America/Denver",
  venue: "Harbor Sports Center",
  registrationClosesAt: at(now, 20, 7),
  imageUrl: "/site/indoor-huddle.webp",
});

const division = (
  index: number,
  name: string,
  ageLimit: number,
  placesLeft: number,
) => ({
  id: clubEntriesDemoIds.divisions[index]!,
  name,
  ageLimit,
  gender: "girls" as const,
  teamPriceMinor: 42_500,
  currency: "USD",
  placesLeft,
  maximumTeams: 16,
});

export const clubEntriesDemoOptions = (now: Date) => ({
  event: clubEntriesDemoEvent(now),
  divisions: [
    division(0, "16U Girls", 16, 9),
    division(1, "15U Girls", 15, 3),
    division(2, "14U Girls", 14, 16),
  ],
  policies: [
    {
      id: "refunds",
      title: "Refund policy",
      markdown:
        "This is a demo. A real tournament shows its own refund policy here.",
      required: true,
      requireFullScroll: false,
    },
  ],
});

const roster: readonly (readonly [string, number, string, number, string?])[] =
  [
    ["Ada Marsh", 3, "Setter", 2028],
    ["Bree Colton", 5, "Outside", 2028, "Example State University"],
    ["Cleo Finch", 7, "Libero", 2029],
    ["Della Rowe", 9, "Middle", 2028],
    ["Esme Hart", 11, "Outside", 2028],
    ["Faye Lindqvist", 12, "Opposite", 2029],
    ["Greta Vance", 15, "Middle", 2028],
    ["Hollis Byrd", 18, "Setter", 2029],
  ];
const ON_DUNA = new Set([0, 4]);
const personId = (team: number, index: number) => id(100 + team * 20 + index);

const entered = roster.map(([displayName, jerseyNumber, position], index) => ({
  personId: personId(0, index),
  displayName,
  jerseyNumber,
  position,
  isCaptain: index === 0,
  onDuna: ON_DUNA.has(index),
}));
const players = entered.map((player, index) => ({
  ...player,
  graduationYear: roster[index]![3],
  college: roster[index]![4],
}));

export const clubEntriesDemoEntry = (now: Date) => ({
  id: clubEntriesDemoIds.entry,
  event: clubEntriesDemoEvent(now),
  clubName: demoOrganization.name,
  clubWebsite: "https://southbay.example.com/",
  club: {
    id: demoOrganization.id,
    name: demoOrganization.name,
    slug: demoOrganization.slug,
  },
  payment: "paid" as const,
  totalMinor: 127_500,
  currency: "USD",
  teams: ["16 Gold", "15 Gold", "14 Gold"].map((name, index) => ({
    id: clubEntriesDemoIds.places[index]!,
    name,
    divisionId: clubEntriesDemoIds.divisions[index]!,
    divisionName: ["16U Girls", "15U Girls", "14U Girls"][index]!,
    amountMinor: 42_500,
    status: "entered" as const,
    clubTeamId: index === 0 ? clubEntriesDemoIds.teams[0] : undefined,
    rosterSubmittedAt: index === 0 ? at(now, -1, 18) : undefined,
    players: index === 0 ? entered : [],
  })),
  invitations: { ready: 4, needEmail: 1, sent: 1, joined: 2 },
});

export const clubEntriesDemoMyClubs = () => ({
  clubs: [
    {
      id: demoOrganization.id,
      name: demoOrganization.name,
      slug: demoOrganization.slug,
      teams: [16, 15, 14].map((ageLimit, index) => ({
        id: clubEntriesDemoIds.teams[index]!,
        name: `${ageLimit} Gold`,
        ageLimit,
        gender: "girls" as const,
        players: index === 0 ? 8 : 0,
      })),
    },
  ],
});

const second: readonly (readonly [
  string,
  number,
  string,
  number,
  string?,
  string?,
])[] = [
  ["Isla Monroe", 1, "Setter", 2029, "monroe.family@example.com"],
  ["June Abbott", 4, "Outside", 2029, "abbott@example.com"],
  ["Kit Sorensen", 4, "Middle", 2030, "sorensen@example.com"],
  [
    "Lena Duarte",
    8,
    "Libero",
    2029,
    "duarte@example.com",
    "Example State University",
  ],
  ["Mira Osei", 10, "Outside", 2030, undefined],
  ["Nell Pryor", 14, "Opposite", 2029, "pryor@example.com"],
];
const third: typeof second = [
  ["Opal Reyes", 2, "Setter", 2031, "reyes@example.com"],
  ["Pia Lund", 6, "Outside", 2031, "lund@example.com"],
  ["Quinn Adair", 9, "Middle", 2030, "adair@example.com"],
  ["Rue Castell", 13, "Libero", 2031, "castell@example.com"],
];

const draftTeam = (index: number, name: string, people: typeof second) => ({
  id: id(40 + index),
  name,
  gender: "girls" as const,
  ageLimit: Number(name.slice(0, 2)),
  included: true,
  clubTeamId: clubEntriesDemoIds.teams[index],
  entryTeamId: clubEntriesDemoIds.places[index],
  people: [
    ...people.map(
      (
        [person, jerseyNumber, position, graduationYear, parentEmail, college],
        row,
      ) => ({
        id: personId(index, row),
        name: person,
        role: "player" as const,
        jerseyNumber,
        position,
        isCaptain: row === 0,
        graduationYear,
        parentEmail,
        ...(college ? { college, commitment: "committed" as const } : {}),
      }),
    ),
    {
      id: personId(index, 19),
      name: index === 1 ? "Sage Whitlock" : "Tamsin Vale",
      role: "head-coach" as const,
      isCaptain: false,
    },
  ],
});

export const clubEntriesDemoDraft = () => ({
  teams: [draftTeam(1, "15 Gold", second), draftTeam(2, "14 Gold", third)],
});

/** Draft people whose address belongs to a Duna account. */
export const clubEntriesDemoOnDuna = [personId(1, 0), personId(2, 1)];

export const clubEntriesDemoSources = [
  {
    id: id(31),
    kind: "file" as const,
    name: "Winter rosters.xlsx",
    outcome: "partly-read" as const,
    teams: 2,
    people: 12,
    note: "No players found on: Practice times.",
  },
];

export const clubEntriesDemoInvitations = () =>
  players.map((player, index) => ({
    personId: player.personId,
    displayName: player.displayName,
    teamName: "16 Gold",
    jerseyNumber: player.jerseyNumber,
    recipient: "guardian" as const,
    email:
      index === 6
        ? undefined
        : `${player.displayName.split(" ")[1]!.toLowerCase()}@example.com`,
    state: ON_DUNA.has(index)
      ? ("joined" as const)
      : index === 6
        ? ("needs-email" as const)
        : index === 7
          ? ("sent" as const)
          : ("ready" as const),
    onDuna: ON_DUNA.has(index) || index === 2,
    canSend: !ON_DUNA.has(index) && index !== 6 && index !== 7,
  }));

/** The club's standing teams, for HQ. */
export const clubEntriesDemoTeams = (now: Date) => {
  const day = (days: number) =>
    new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
  const team = (index: number) => ({
    id: clubEntriesDemoIds.teams[index]!,
    name: `${16 - index} Gold`,
    kind: "junior" as const,
    discipline: "indoor" as const,
    gender: "girls" as const,
    ageLimit: 16 - index,
    level: "Gold",
    status: "active" as const,
    players: index === 0 ? players.length : 0,
    onDuna: index === 0 ? ON_DUNA.size : 0,
    coaches: index === 0 ? ["Sage Whitlock"] : [],
  });
  const event = clubEntriesDemoEvent(now);
  return {
    list: [0, 1, 2].map(team),
    detail: (index: number) => ({
      team: team(index),
      roster:
        index === 0
          ? [
              ...players.map(({ college, ...player }, row) => ({
                ...player,
                id: id(300 + row),
                role: "player" as const,
                startedOn: day(-90),
                isMinor: true,
                ...(college
                  ? { college, commitment: "committed" as const }
                  : {}),
              })),
              {
                id: id(320),
                personId: id(321),
                displayName: "Sage Whitlock",
                role: "head-coach" as const,
                isCaptain: false,
                isMinor: false,
                onDuna: true,
                startedOn: day(-90),
              },
            ]
          : [],
      former:
        index === 0
          ? [
              {
                id: id(330),
                personId: id(331),
                displayName: "Uma Teller",
                role: "player" as const,
                jerseyNumber: 21,
                isCaptain: false,
                isMinor: true,
                onDuna: false,
                startedOn: day(-300),
                endedOn: day(-90),
                endReason: "season-over" as const,
              },
            ]
          : [],
      events: [
        {
          entryId: clubEntriesDemoIds.entry,
          title: event.title,
          slug: event.slug,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          timezone: event.timezone,
          venue: event.venue,
          divisionName: `${16 - index}U Girls`,
          status: "entered" as const,
          rosterSubmitted: index === 0,
        },
      ],
    }),
  };
};

/** What a read of the demo club's website brings back. */
export const clubEntriesDemoLook = () => ({
  status: "found" as const,
  logoUrl: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#0B5D7A"/><path d="M12 38q10-10 20 0t20 0M12 28q10-10 20 0t20 0" fill="none" stroke="#fff" stroke-width="5"/></svg>')}`,
  photoUrl: "/site/indoor-huddle.webp",
  videoUrl: "/site/attack-loop.mp4",
  primaryColor: "#0B5D7A",
  accentColor: "#F2C14E",
  coaches: [
    { name: "Marlo Quist", detail: "Club director" },
    { name: "Sage Whitlock", detail: "Head coach, 16 Gold" },
    { name: "Tamsin Vale", detail: "Head coach, 15 Gold" },
  ].map((coach, index) => ({
    id: `d0280000-0000-4000-8000-0000000007${String(index).padStart(2, "0")}`,
    ...coach,
  })),
  teams: [
    { name: "17 Gold", detail: "17U · girls" },
    { name: "16 Gold", detail: "16U · girls · Coach Sage Whitlock" },
    { name: "15 Gold", detail: "15U · girls · Coach Tamsin Vale" },
    { name: "14 Blue", detail: "14U · girls" },
  ].map((team, index) => ({
    id: `d0280000-0000-4000-8000-0000000008${String(index).padStart(2, "0")}`,
    ...team,
  })),
});
