/**
 * Demo fixtures: tryouts and teams (TEAMS-A). The fictional demo club's
 * training program "Fall competition build" (the training-programs demo's
 * active program, so HQ's program pages and these agree): one tryout (27
 * signed up, 24 attended), teams Tide (head coach Maya Rivera, assistant
 * Theo Park, 10 players) and Swell (head coach Alex Chen, 9 players). The
 * operator sees the draft; the demo player (Mara Lewis, on Tide) sees the
 * published result, sealed until opened, and an older result from the
 * "Summer elite" tryouts where she was not placed. One upcoming "second
 * look" tryout gives the Player sign-up screen something to show. Typed
 * structurally; parsed with the contract in
 * packages/api/src/contracts/training-teams.test.ts. Names are invented.
 */
import { demoOrganization, demoPeople, demoPlayer, demoVenues } from "../demo";
import { demoId } from "./ids";
import {
  trainingProgramsDemoIds,
  trainingProgramsDemoSummaries,
} from "./training-programs";

const id = (n: number) => demoId("training-teams", n);
const timezone = "America/Los_Angeles";
const programTitleOf = (programId: string) =>
  trainingProgramsDemoSummaries.find((program) => program.id === programId)!
    .title;
const programTitle = programTitleOf(trainingProgramsDemoIds.activeProgram);
const venue = demoVenues[0]!;
const theo = demoPeople.find((person) => person.handle === "theopark")!;

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0]!.toUpperCase())
    .join("")
    .slice(0, 2);
const ref = (personId: string, displayName: string) => ({
  personId,
  displayName,
  initials: initialsOf(displayName),
});
/** How a junior appears to teammates: first name and last initial. */
const short = (name: string) => {
  const [given, ...rest] = name.split(" ");
  const family = rest.at(-1);
  return family ? `${given} ${family[0]}.` : given!;
};

export const trainingTeamsDemoIds = {
  /** The training-programs demo's active program. */
  program: trainingProgramsDemoIds.activeProgram,
  tryout: id(2),
  secondLookTryout: id(3),
  set: id(4),
  /** Next season's tryout: a fee, a waiver and a choice of program. */
  seasonTryout: id(5),
  seasonWaiver: id(6),
  tide: id(10),
  swell: id(11),
  maya: id(20),
  alex: id(21),
  result: id(30),
  /** Summer elite's result, where the demo player was not placed. */
  notPlacedResult: id(31),
  notice: id(40),
  /** The next step offered to people who were not placed. */
  nextProgram: trainingProgramsDemoIds.draftProgram,
  /** The program of the not-placed result. */
  summerProgram: trainingProgramsDemoIds.completedProgram,
  firstPractice: id(50),
} as const;

const maya = ref(trainingTeamsDemoIds.maya, "Maya Rivera");
const alex = ref(trainingTeamsDemoIds.alex, "Alex Chen");
const theoRef = ref(theo.id, theo.displayName);

/** 27 people signed up: Mara (the demo player) and 26 invented juniors. */
const names = [
  "Ava Moreno",
  "Lena Brooks",
  "Kai Nakamura",
  "Sofia Duarte",
  "Isla Bennett",
  "Noelani Kahale",
  "Priya Raman",
  "Zoe Whitfield",
  "Camila Reyes",
  "Harper Quinn",
  "Mila Novak",
  "Jade Okafor",
  "Ruby Castillo",
  "Tessa Lindqvist",
  "Nora Haddad",
  "Elise Fontaine",
  "Maren Holt",
  "Luz Herrera",
  "Ivy Sato",
  "Paige Donnelly",
  "Celine Marchetti",
  "Aria Patel",
  "Willa Grant",
  "Daniela Cruz",
  "Hana Kim",
  "Rosa Albright",
];

interface DemoAthlete {
  readonly personId: string;
  readonly displayName: string;
  readonly isMinor: boolean;
  readonly attended: boolean;
  readonly score?: number;
}

const scores = [4.5, 4, 3.5, 4.5, 3, 4, 5, 3.5, 4, 3, 4.5, 3.5, 4, 3, 2.5];
const athletes: readonly DemoAthlete[] = [
  {
    personId: demoPlayer.id,
    displayName: demoPlayer.displayName,
    isMinor: false,
    attended: true,
    score: 4.5,
  },
  ...names.map((displayName, index) => ({
    personId: id(100 + index),
    displayName,
    isMinor: true,
    // The last three signed up and did not come.
    attended: index < names.length - 3,
    ...(index < names.length - 3
      ? { score: scores[index % scores.length]! }
      : {}),
  })),
];

const tidePlayers = athletes.slice(0, 10);
const swellPlayers = athletes.slice(10, 19);
const unplacedAthletes = athletes.slice(19);

const draftPlayer = (athlete: DemoAthlete) => ({
  person: ref(athlete.personId, athlete.displayName),
  isMinor: athlete.isMinor,
  attended: athlete.attended,
  ...(athlete.score !== undefined ? { averageScore: athlete.score } : {}),
});

const tryout = {
  id: trainingTeamsDemoIds.tryout,
  programId: trainingTeamsDemoIds.program,
  title: `${programTitle} tryout`,
  startsAt: "2026-11-21T17:00:00.000Z",
  endsAt: "2026-11-21T20:00:00.000Z",
  timezone,
  venueId: venue.id,
  venueName: venue.name,
  placeNote: "Courts 1–4, north of the pier",
  note: "Bring water, sunscreen and a light layer.",
  signupOpen: false,
  status: "scheduled" as const,
  feeMinor: 0,
  currency: "USD",
  programs: [],
  counts: { signedUp: 27, attended: 24, absent: 3, paying: 0 },
};

const attendees = athletes.map((athlete, index) => ({
  person: ref(athlete.personId, athlete.displayName),
  isMinor: athlete.isMinor,
  source: (index % 4 === 0 ? "self" : "guardian") as "self" | "guardian",
  attendance: (athlete.attended ? "attended" : "absent") as
    "attended" | "absent",
  ...(athlete.score !== undefined ? { score: athlete.score } : {}),
  ...(index === 0
    ? { note: "Reads the block early; strong serve receive." }
    : {}),
  ...(index === 5 ? { note: "Second look at setting next session." } : {}),
  signedUpAt: `2026-11-${String(10 + (index % 9)).padStart(2, "0")}T18:00:00.000Z`,
}));

const draftTeams = [
  {
    id: trainingTeamsDemoIds.tide,
    name: "Tide",
    colourKey: "tide" as const,
    playerLimit: 12,
    sortOrder: 0,
    status: "draft" as const,
    coaches: [
      { person: maya, role: "head" as const },
      { person: theoRef, role: "assistant" as const },
    ],
    players: tidePlayers.map(draftPlayer),
  },
  {
    id: trainingTeamsDemoIds.swell,
    name: "Swell",
    colourKey: "reef" as const,
    playerLimit: 12,
    sortOrder: 1,
    status: "draft" as const,
    coaches: [{ person: alex, role: "head" as const }],
    players: swellPlayers.map(draftPlayer),
  },
];

const draft = {
  programId: trainingTeamsDemoIds.program,
  programTitle,
  timezone,
  setId: trainingTeamsDemoIds.set,
  status: "draft" as const,
  version: 7,
  canPublish: true,
  teams: draftTeams,
  unplaced: [...unplacedAthletes]
    .sort(
      (a, b) =>
        Number(b.attended) - Number(a.attended) ||
        a.displayName.localeCompare(b.displayName),
    )
    .map(draftPlayer),
  asksToAccept: false,
  declined: [],
  teamChoices: draftTeams.map((team) => ({
    teamId: team.id,
    name: team.name,
    programId: trainingTeamsDemoIds.program,
    programTitle,
  })),
};

const publishedAt = "2026-11-28T02:00:00.000Z";
const firstPractice = {
  id: trainingTeamsDemoIds.firstPractice,
  title: `${programTitle} practice`,
  startsAt: "2026-12-08T00:30:00.000Z",
  endsAt: "2026-12-08T02:30:00.000Z",
  timezone,
  venueName: venue.name,
};
const secondPractice = {
  ...firstPractice,
  id: id(51),
  startsAt: "2026-12-12T17:00:00.000Z",
  endsAt: "2026-12-12T19:00:00.000Z",
};

const playerView = (athlete: DemoAthlete) => {
  const displayName = athlete.isMinor
    ? short(athlete.displayName)
    : athlete.displayName;
  return {
    personId: athlete.personId,
    displayName,
    initials: initialsOf(displayName),
  };
};

const pageOf = (team: (typeof draftTeams)[number]) => {
  const head = team.coaches.find((coach) => coach.role === "head");
  const roster =
    team.id === trainingTeamsDemoIds.tide ? tidePlayers : swellPlayers;
  return {
    teamId: team.id,
    programId: trainingTeamsDemoIds.program,
    programTitle,
    organizationName: demoOrganization.name,
    name: team.name,
    colourKey: team.colourKey,
    ...(head ? { headCoach: head.person } : {}),
    assistants: team.coaches
      .filter((coach) => coach.role === "assistant")
      .map((coach) => coach.person),
    players: roster
      .map(playerView)
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    nextPractices: [firstPractice, secondPractice],
  };
};

const tidePage = pageOf(draftTeams[0]!);

/**
 * "Preview the reveal" in HQ: what one placed player would see from the
 * draft, or undefined when they are on no team.
 */
export function trainingTeamsDemoPreview(personId: string) {
  const team = draftTeams.find((item) =>
    item.players.some((player) => player.person.personId === personId),
  );
  const athlete = athletes.find((item) => item.personId === personId);
  if (!team || !athlete) return undefined;
  return {
    person: { personId, displayName: athlete.displayName },
    team: pageOf(team),
    firstPractice,
  };
}

/** An upcoming second look that anyone can join with one tap. */
const openTryout = {
  id: trainingTeamsDemoIds.secondLookTryout,
  programId: trainingTeamsDemoIds.program,
  programTitle,
  organizationName: demoOrganization.name,
  organizationId: demoOrganization.id,
  title: `${programTitle} second look`,
  startsAt: "2026-12-13T17:00:00.000Z",
  endsAt: "2026-12-13T19:00:00.000Z",
  timezone,
  venueName: venue.name,
  placeNote: "Courts 1–4, north of the pier",
  signupOpen: true,
  feeMinor: 0,
  currency: "USD",
  programs: [{ programId: trainingTeamsDemoIds.program, title: programTitle }],
  needsRegistration: false,
  people: [
    {
      personId: demoPlayer.id,
      displayName: demoPlayer.displayName,
      self: true,
      signedUp: false,
      fits: "yes" as const,
    },
  ],
};

/** Next season's tryout: families register, sign, choose a program and pay. */
const seasonTryout = {
  ...openTryout,
  id: trainingTeamsDemoIds.seasonTryout,
  title: "Spring season tryout",
  startsAt: "2027-01-16T17:00:00.000Z",
  endsAt: "2027-01-16T20:00:00.000Z",
  note: "Arrive 20 minutes early to check in.",
  feeMinor: 45_00,
  placesLeft: 14,
  waiverDocumentId: trainingTeamsDemoIds.seasonWaiver,
  programs: [
    { programId: trainingTeamsDemoIds.program, title: programTitle },
    {
      programId: trainingTeamsDemoIds.nextProgram,
      title: programTitleOf(trainingTeamsDemoIds.nextProgram),
    },
  ],
  needsRegistration: true,
};

const signedUp = <T extends { readonly people: readonly object[] }>(
  item: T,
) => ({
  ...item,
  people: item.people.map((person) => ({
    ...person,
    signedUp: true,
    registration: { status: "confirmed" as const },
  })),
});

/** The demo tryout with this id, for the player's writes. */
export function trainingTeamsDemoTryout(
  tryoutId: string,
  answer: "open" | "signed-up",
) {
  const item = tryoutId === seasonTryout.id ? seasonTryout : openTryout;
  return (answer === "signed-up" ? signedUp(item) : item) as typeof openTryout;
}

/** The season tryout's waiver, as the signing screens read it. */
export const trainingTeamsDemoWaiver = {
  documentId: trainingTeamsDemoIds.seasonWaiver,
  title: "Tryout participation waiver",
  markdown: [
    "## What this covers",
    "This sample waiver is for the demo club's tryout. Volleyball is a sport with a risk of falls, contact and overuse.",
    "## Your agreement",
    "You confirm the player is fit to take part, and that the club may arrange first aid if a guardian cannot be reached.",
    "## Photos",
    "The club may take photos of play. Tell the desk if you would rather not be in them.",
  ].join("\n\n"),
  versionId: id(62),
  contentHash: "demo-season-waiver",
  requiresSignature: true,
  signatureValidityDays: 365,
  keySections: [
    {
      id: "agreement",
      title: "Your agreement",
      markdown:
        "You confirm the player is fit to take part, and that the club may arrange first aid if a guardian cannot be reached.",
      acknowledgementRequired: true,
    },
  ],
  requiredSigners: ["adult-player" as const],
  completedSigners: [] as never[],
  complete: false,
};

const summerTitle = programTitleOf(trainingTeamsDemoIds.summerProgram);
const notPlacedNote =
  "Thank you for trying out. We'd love to see you in Spring juniors in March.";

/** What a list that asks families to accept adds to the reveal. */
const invitation = {
  answer: "pending" as const,
  answerBy: "2027-01-09T04:00:00.000Z",
  closed: false,
};

export const trainingTeamsDemo = {
  programId: trainingTeamsDemoIds.program,
  tryouts: {
    programId: trainingTeamsDemoIds.program,
    programTitle,
    timezone,
    items: [tryout],
  },
  tryout,
  attendees: { tryoutId: trainingTeamsDemoIds.tryout, items: attendees },
  draft,
  publishCheck: {
    ready: false,
    // One verified guardian per junior: 18 of the placed are juniors, and
    // the 5 who came and were not placed are juniors too.
    guardians: { placed: 18, withNotPlaced: 23 },
    problems: [
      {
        code: "not-placed-choice-required" as const,
        message:
          "5 who attended are not on a team: write the club's note or choose not to notify them.",
      },
    ],
    counts: { teams: 2, placed: 19, attendedNotPlaced: 5 },
    attendedNotPlaced: unplacedAthletes
      .filter((athlete) => athlete.attended)
      .map((athlete) => ref(athlete.personId, athlete.displayName)),
  },
  /** The draft as it reads once published (what publishNow returns). */
  published: {
    ...draft,
    status: "published" as const,
    version: 8,
    publishedAt,
    publishedBy: ref(demoPlayer.id, demoPlayer.displayName),
    notPlaced: {
      mode: "note" as const,
      note: notPlacedNote,
      nextProgramId: trainingTeamsDemoIds.nextProgram,
    },
    teams: draftTeams.map((team) => ({ ...team, status: "active" as const })),
  },
  changes: { items: [] as never[] },
  myTeams: {
    items: [
      {
        ...tidePage,
        players: tidePlayers.map((athlete) =>
          ref(athlete.personId, athlete.displayName),
        ),
        role: "head" as const,
      },
    ],
  },
  openTryouts: { items: [openTryout, seasonTryout] },
  registration: {
    registrationId: id(60),
    status: "confirmed" as const,
    tryout: signedUp(seasonTryout),
    checkout: { orderId: id(61), demoPaymentSimulated: true },
  },
  invitation,
  steppedTo: {
    teamId: trainingTeamsDemoIds.swell,
    name: "Swell",
    programTitle,
  },
  stepDown: {
    offer: {
      team: { ...pageOf(draftTeams[1]!), players: [] },
      placesLeft: 3,
    },
  },
  myResults: {
    items: [
      {
        resultId: trainingTeamsDemoIds.result,
        programId: trainingTeamsDemoIds.program,
        programTitle,
        organizationName: demoOrganization.name,
        person: {
          personId: demoPlayer.id,
          displayName: demoPlayer.displayName,
        },
        actingAsGuardian: false,
        state: "sealed" as const,
        publishedAt,
        timezone,
      },
      {
        resultId: trainingTeamsDemoIds.notPlacedResult,
        programId: trainingTeamsDemoIds.summerProgram,
        programTitle: summerTitle,
        organizationName: demoOrganization.name,
        person: {
          personId: demoPlayer.id,
          displayName: demoPlayer.displayName,
        },
        actingAsGuardian: false,
        state: "not-placed" as const,
        publishedAt: "2026-05-20T01:00:00.000Z",
        timezone,
      },
    ],
  },
  /** Summer elite: the demo player was not placed (the club's note). */
  notPlacedReveal: {
    outcome: "not-placed" as const,
    resultId: trainingTeamsDemoIds.notPlacedResult,
    person: { personId: demoPlayer.id, displayName: demoPlayer.displayName },
    programTitle: summerTitle,
    organizationName: demoOrganization.name,
    note: notPlacedNote,
    nextProgram: {
      programId: trainingTeamsDemoIds.nextProgram,
      title: programTitleOf(trainingTeamsDemoIds.nextProgram),
    },
    club: { slug: demoOrganization.slug, name: demoOrganization.name },
  },
  reveal: {
    outcome: "made" as const,
    resultId: trainingTeamsDemoIds.result,
    person: { personId: demoPlayer.id, displayName: demoPlayer.displayName },
    team: tidePage,
    firstPractice,
    invitation,
  },
  teamPage: { ...tidePage, resultId: trainingTeamsDemoIds.result },
  notices: {
    items: [
      {
        id: trainingTeamsDemoIds.notice,
        kind: "results" as const,
        title: "Tryout results are in",
        body: programTitle,
        aboutPersonId: demoPlayer.id,
        resultId: trainingTeamsDemoIds.result,
        createdAt: publishedAt,
      },
    ],
  },
};
