/**
 * Preview builds only: example answers for the club's event controls, so
 * every sheet can be seen without an API. Two example events: "Golden Hour
 * Open" (live) and "Golden Hour Classic" (finished, then confirmed). The
 * teams are the ones on the example desk (`../preview-desk.ts`). A change
 * answers as it would and nothing is sent.
 */
import type {
  ConfirmPreview,
  CorrectionChoice,
  CorrectionLog,
  CorrectionPreview,
  EntryAccess,
  EventPhase,
  FinishPreview,
  LiveMatchCard,
  LiveResultInput,
  PrizesAnswer,
  PublishPreview,
  SnapshotDivision,
} from "./event-types";
import type { PersonChoice } from "./event-model";

export type PreviewEvent = "open" | "classic";

export const PREVIEW_EVENT_TITLES: Readonly<Record<PreviewEvent, string>> = {
  open: "Golden Hour Open",
  classic: "Golden Hour Classic",
};

/** The live example is the Open; a finished or confirmed one is the Classic. */
export function previewEventFor(phase: EventPhase | undefined): PreviewEvent {
  return phase === "finished" || phase === "confirmed" ? "classic" : "open";
}

const OPEN = { id: "pe-division-open", name: "Open" };
const JUNIORS = { id: "pe-division-juniors", name: "Juniors U16" };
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
};
type Team = (typeof T)[keyof typeof T];

const DAY = "2026-12-01";
const at = (time: string) => `${DAY}T${time}:00.000Z`;

function match(
  id: string,
  input: Partial<LiveMatchCard> &
    Pick<LiveMatchCard, "label" | "state" | "sideA" | "sideB">,
): LiveMatchCard {
  return {
    id,
    divisionId: OPEN.id,
    divisionName: OPEN.name,
    bracket: "winners",
    round: 1,
    position: 1,
    ...input,
  };
}

const decided = (
  id: string,
  label: string,
  a: Team,
  b: Team,
  sets: [number, number][],
  extra: Partial<LiveMatchCard> = {},
): LiveMatchCard => {
  const wonA =
    sets.filter(([x, y]) => x > y).length >=
    sets.filter(([x, y]) => y > x).length;
  return match(id, {
    label,
    state: "decided",
    sideA: { team: a },
    sideB: { team: b },
    score: { sets, winnerTeamId: wonA ? a.id : b.id },
    ...extra,
  });
};

const SEMI_1 = decided(
  "pe-semi-1",
  "Semi-final 1",
  T.ortega,
  T.haas,
  [
    [21, 18],
    [21, 19],
  ],
  { completedAt: at("17:40") },
);
const SEMI_2 = decided(
  "pe-semi-2",
  "Semi-final 2",
  T.stone,
  T.lewis,
  [
    [21, 15],
    [19, 21],
    [15, 11],
  ],
  { completedAt: at("17:45") },
);
const THIRD = decided(
  "pe-third",
  "3rd place match",
  T.haas,
  T.lewis,
  [
    [21, 16],
    [21, 17],
  ],
  { bracket: "consolation", completedAt: at("18:30") },
);
const FINAL = match("pe-final", {
  label: "Final",
  bracket: "final",
  state: "ready",
  sideA: { team: T.ortega },
  sideB: { team: T.stone },
  court: { id: "pv-court-1", name: "Court 1" },
  scheduledAt: at("19:00"),
});
const POOL_A2 = decided(
  "pe-pool-a2",
  "Pool A, match 2",
  T.williams,
  T.brooks,
  [
    [21, 12],
    [21, 14],
  ],
  {
    bracket: "pool",
    pool: "A",
    completedAt: at("15:10"),
    corrected: { at: at("15:32"), afterPlay: false },
  },
);
const POOL_B3 = decided("pe-pool-b3", "Pool B, match 3", T.cole, T.rivera, [], {
  bracket: "pool",
  pool: "B",
  completedAt: at("15:20"),
  score: { sets: [], winnerTeamId: T.cole.id, forfeit: true },
});
const QUARTER = match("pe-pool-b6", {
  label: "Pool B, match 6",
  bracket: "pool",
  pool: "B",
  state: "ready",
  sideA: { team: T.rivera },
  sideB: { team: T.brooks },
});
const STOPPED = match("pe-pool-a5", {
  label: "Pool A, match 5",
  bracket: "pool",
  pool: "A",
  state: "disputed",
  sideA: { team: T.brooks },
  sideB: { team: T.cole },
});

const CLASSIC_FINAL = decided(
  "pe-c-final",
  "Final",
  T.ortega,
  T.stone,
  [
    [21, 19],
    [18, 21],
    [15, 12],
  ],
  { bracket: "final", completedAt: at("19:40") },
);

export function previewDivisions(event: PreviewEvent): SnapshotDivision[] {
  return [
    {
      ...OPEN,
      matches:
        event === "open"
          ? [THIRD, SEMI_2, SEMI_1, POOL_B3, POOL_A2, FINAL, QUARTER]
          : [CLASSIC_FINAL, THIRD, SEMI_2, SEMI_1, POOL_A2],
    },
  ];
}

function winnerOf(card: LiveMatchCard, result: LiveResultInput): Team {
  const a = card.sideA.team as Team;
  const b = card.sideB.team as Team;
  if (result.kind === "forfeit") return result.forfeitTeamId === a.id ? b : a;
  const wonA =
    result.sets.filter(([x, y]) => x > y).length >=
    result.sets.filter(([x, y]) => y > x).length;
  return wonA ? a : b;
}

/**
 * What a correction would change. Changing who won Semi-final 1 re-seats
 * the Final (not started) and reaches the 3rd place match, which was
 * already played: that one needs Replay or Let it stand.
 */
export function previewCorrectionPreview(
  card: LiveMatchCard,
  result: LiveResultInput,
  choices: readonly CorrectionChoice[],
  resultsConfirmed = false,
): CorrectionPreview {
  const winner = winnerOf(card, result);
  const loser = (
    card.sideA.team?.id === winner.id ? card.sideB.team : card.sideA.team
  ) as Team;
  const winnerChanged = winner.id !== card.score?.winnerTeamId;
  const semi = card.id === SEMI_1.id && winnerChanged;
  const pool = card.bracket === "pool" && winnerChanged;
  const choice = choices.find((entry) => entry.matchId === THIRD.id)?.choice;
  const downstream: CorrectionPreview["downstream"] = [];
  if (semi) {
    downstream.push({
      match: FINAL,
      change: "teams-changed",
      before: { teamA: T.ortega, teamB: T.stone },
      after: { teamA: winner, teamB: T.stone },
      played: "not-started",
    });
    if (choice)
      downstream.push({
        match: THIRD,
        change: choice === "replay" ? "replayed" : "stands",
        before: { teamA: T.haas, teamB: T.lewis },
        after:
          choice === "replay"
            ? { teamA: loser, teamB: T.lewis }
            : { teamA: T.haas, teamB: T.lewis },
        played: "played",
        choice,
      });
  }
  if (pool)
    downstream.push({
      match: QUARTER,
      change: "teams-changed",
      before: { teamA: T.rivera, teamB: T.brooks },
      after: { teamA: T.rivera, teamB: loser },
      played: "not-started",
    });
  const needsChoice: CorrectionPreview["needsChoice"] =
    semi && !choice
      ? [
          {
            match: THIRD,
            played: "played",
            expected: { teamA: loser, teamB: T.lewis },
          },
        ]
      : [];
  return {
    match: card,
    winner,
    winnerChanged,
    replaces: card.score ?? { sets: [] },
    standings: pool
      ? [
          {
            pool: `Pool ${card.pool ?? "A"}`,
            rows: [
              {
                team: winner,
                before: { rank: 2, standing: "out" },
                after: { rank: 1, standing: "advances" },
              },
              {
                team: loser,
                before: { rank: 1, standing: "advances" },
                after: { rank: 2, standing: "out" },
              },
            ],
          },
        ]
      : [],
    downstream,
    needsChoice,
    ratingWillBeRecomputed: card.id === SEMI_1.id,
    resultsConfirmed,
    canApply: needsChoice.length === 0 && !resultsConfirmed,
    previewHash: `preview-${card.id}-${choices.length}`,
  };
}

/** The result that opens the "Replay or Let it stand" choice in a screenshot. */
export const PREVIEW_CHOICE_MATCH = SEMI_1;
export const PREVIEW_CHOICE_SETS: readonly (readonly [string, string])[] = [
  ["18", "21"],
  ["19", "21"],
];

export function previewCorrections(event: PreviewEvent): CorrectionLog {
  return {
    corrections: [
      {
        id: "pe-correction-1",
        matchId: POOL_A2.id,
        match: POOL_A2,
        before: {
          sets: [
            [12, 21],
            [14, 21],
          ],
          winnerTeamId: T.brooks.id,
        },
        after: POOL_A2.score ?? { sets: [] },
        reason: "Teams swapped on the score sheet.",
        choices: [],
        teamsAffected: event === "open" ? 4 : 2,
        ratingRecomputed: true,
        predictionsResettled: 0,
        correctedBy: "Dana Cole",
        at: at("15:32"),
      },
    ],
  };
}

/** The schedule as it would be published; `blocked` shows the server's blockers. */
export function previewPublishPreview(
  phase: EventPhase,
  blocked = false,
): PublishPreview {
  return {
    phase,
    divisions: [
      {
        id: OPEN.id,
        name: OPEN.name,
        matches: 15,
        scheduled: blocked ? 13 : 15,
        withCourt: 12,
      },
      {
        id: JUNIORS.id,
        name: JUNIORS.name,
        matches: 6,
        scheduled: 6,
        withCourt: 6,
      },
    ],
    blockers: blocked
      ? ["Open has 2 matches without a time. Give each one a time first."]
      : [],
    peopleTold: 38,
    canPublish: !blocked,
    previewHash: `preview.publish.${phase}.${blocked ? "blocked" : "ready"}`,
  };
}

export function previewFinishPreview(phase: EventPhase): FinishPreview {
  const live = phase === "live" || phase === "upcoming";
  return {
    phase,
    inPlay: [],
    undecided: live ? [FINAL, QUARTER] : [],
    needsDecision: live ? [STOPPED] : [],
    flagged: [],
    canFinish: phase === "live",
    canConfirm: phase === "finished",
    previewHash: "preview-finish",
  };
}

export function previewConfirmPreview(phase: EventPhase): ConfirmPreview {
  return {
    phase,
    divisions: [
      {
        ...OPEN,
        placings: [
          { place: 1, tied: false, team: T.ortega },
          { place: 2, tied: false, team: T.stone },
          { place: 3, tied: true, team: T.haas },
          { place: 3, tied: true, team: T.lewis },
        ],
        unplaced: 0,
      },
    ],
    needsDecision: [],
    flagged: [],
    canConfirm: phase === "finished",
    previewHash: "preview-confirm",
  };
}

const split = (members: readonly string[], amountMinor: number) =>
  members.map((name, index) => ({
    personId: `pe-person-${name.toLowerCase().replace(/\W+/g, "-")}`,
    name,
    amountMinor:
      Math.floor(amountMinor / members.length) +
      (index === 0 ? amountMinor % members.length : 0),
  }));

/**
 * Prize money as the server answers it: `fees` and `awards` are present
 * only for a viewer with payments:read (`money`), never zero otherwise.
 */
export function previewPrizes(
  event: PreviewEvent,
  phase: EventPhase | undefined,
  money: boolean,
): PrizesAnswer {
  const payout = {
    available: false as const,
    note: "Prize money is recorded here and paid by the club.",
  };
  if (event === "open")
    return {
      divisions: [
        {
          divisionId: OPEN.id,
          name: OPEN.name,
          mode: "percent_of_fees",
          currency: "USD",
          poolMinor: 32_000,
          poolShareBps: 5000,
          basis: "projected",
          entries: 8,
          table: [
            { from: 1, to: 1, amountMinor: 19_200, shareBps: 6000 },
            { from: 2, to: 2, amountMinor: 9600, shareBps: 3000 },
            { from: 3, to: 4, amountMinor: 1600, shareBps: 1000 },
          ],
          allowed: true,
          ...(money
            ? {
                fees: {
                  entries: 8,
                  collectedMinor: 72_000,
                  refundedMinor: 8000,
                  basisMinor: 64_000,
                },
              }
            : {}),
        },
        {
          divisionId: JUNIORS.id,
          name: JUNIORS.name,
          mode: "none",
          currency: "USD",
          poolMinor: 0,
          table: [],
          allowed: false,
          refusal:
            "Prize money is for adult divisions only: this division has an age cap or is a junior division.",
        },
      ],
      total: { poolMinor: 32_000, currency: "USD", projected: true },
      resultsVersion: 0,
      resultsConfirmed: false,
      ...(money ? { awards: [] } : {}),
      payout,
    };
  const confirmed = phase === "confirmed";
  const award = (
    id: string,
    winner: Team,
    place: number,
    amountMinor: number,
    extra: Partial<NonNullable<PrizesAnswer["awards"]>[number]> = {},
  ): NonNullable<PrizesAnswer["awards"]>[number] => ({
    id,
    divisionId: OPEN.id,
    resultsVersion: 1,
    team: winner,
    place,
    amountMinor,
    currency: "USD",
    split: split(
      winner.name.split("/").map((part) => part.trim()),
      amountMinor,
    ),
    splitEdited: false,
    status: "owed",
    paidBeforeCorrection: false,
    ...extra,
  });
  return {
    divisions: [
      {
        divisionId: OPEN.id,
        name: OPEN.name,
        mode: "fixed",
        currency: "USD",
        poolMinor: 95_000,
        basis: "fixed",
        table: [
          { from: 1, to: 1, amountMinor: 50_000 },
          { from: 2, to: 2, amountMinor: 25_000 },
          { from: 3, to: 4, amountMinor: 10_000 },
        ],
        allowed: true,
      },
    ],
    total: { poolMinor: 95_000, currency: "USD", projected: false },
    resultsVersion: confirmed ? 1 : 0,
    resultsConfirmed: confirmed,
    ...(money
      ? {
          awards: confirmed
            ? [
                award("pe-award-1", T.ortega, 1, 50_000, {
                  status: "marked_paid",
                  markedPaid: {
                    at: at("20:15"),
                    by: "Dana Cole",
                    how: "Cash at the event",
                  },
                }),
                award("pe-award-2", T.stone, 2, 25_000),
                award("pe-award-3", T.haas, 3, 10_000),
                award("pe-award-4", T.lewis, 3, 10_000),
              ]
            : [],
        }
      : {}),
    payout,
  };
}

/** A preview "write": the award as the next read would return it. */
export function previewMarkAward(
  answer: PrizesAnswer,
  awardId: string,
  paid: boolean,
  how: string | undefined,
  nowIso: string,
): PrizesAnswer {
  if (!answer.awards) return answer;
  return {
    ...answer,
    awards: answer.awards.map((award) => {
      if (award.id !== awardId) return award;
      if (paid)
        return {
          ...award,
          status: "marked_paid" as const,
          markedPaid: { at: nowIso, by: "You", ...(how ? { how } : {}) },
        };
      const rest = { ...award, status: "owed" as const };
      delete rest.markedPaid;
      return rest;
    }),
  };
}

export function previewEntryAccess(event: PreviewEvent): EntryAccess {
  const everyone = {
    access: "everyone" as const,
    narrowed: false,
    memberships: [],
    teamRule: "every_player" as const,
    tierIds: [],
  };
  return {
    club: { name: "Golden Hour Beach Club", joinPath: "/clubs/golden-hour" },
    event: everyone,
    divisions: [
      event === "open"
        ? {
            divisionId: OPEN.id,
            name: OPEN.name,
            inherited: false,
            access: "members_only",
            narrowed: true,
            memberships: ["Club membership", "Founders"],
            teamRule: "every_player",
            tierIds: ["pe-tier-club", "pe-tier-founders"],
          }
        : {
            ...everyone,
            divisionId: OPEN.id,
            name: OPEN.name,
            inherited: true,
          },
    ],
    memberships: [
      { id: "pe-tier-club", name: "Club membership" },
      { id: "pe-tier-founders", name: "Founders" },
    ],
    exceptions:
      event === "open"
        ? [
            {
              personId: "pe-person-rivera",
              name: "Nico Rivera",
              reason: "Guest of a member",
              at: at("14:02"),
            },
          ]
        : [],
  };
}

export function previewSetException(
  access: EntryAccess,
  person: PersonChoice,
  allowed: boolean,
  reason: string,
  nowIso: string,
): EntryAccess {
  const others = access.exceptions.filter(
    (entry) => entry.personId !== person.id,
  );
  return {
    ...access,
    exceptions: allowed
      ? [
          ...others,
          { personId: person.id, name: person.name, reason, at: nowIso },
        ]
      : others,
  };
}

/** People the example club knows, for the non-member search. */
export const previewPeople: readonly PersonChoice[] = [
  { id: "pe-person-rivera", name: "Nico Rivera" },
  { id: "pe-person-cruz", name: "Elena Cruz" },
  { id: "pe-person-diaz", name: "Marco Diaz" },
  { id: "pe-person-ward", name: "Tess Ward" },
  { id: "pe-person-kim", name: "Jae Kim" },
  { id: "pe-person-novak", name: "Iva Novak" },
];
