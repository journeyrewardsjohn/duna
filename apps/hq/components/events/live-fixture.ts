/**
 * Illustrative Duna Live answers for the component gallery (H-LIVE-2): the
 * states the demo day does not have (a projected prize pool, an award
 * changed after it was paid, a scorekeeper gone quiet). Names and amounts
 * are made up; nothing here is read by a real screen.
 */
import type { DeskMatch } from "./desk-model";
import type { Prizes } from "./live-words";

const id = (n: number) =>
  `7f000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const team = (n: number, name: string) => ({ id: id(100 + n), name });

export const fixturePrizes: Prizes = {
  divisions: [
    {
      divisionId: id(1),
      name: "Men's Open",
      mode: "percent_of_fees",
      currency: "USD",
      poolMinor: 86_400,
      poolShareBps: 6_000,
      basis: "projected",
      entries: 12,
      table: [
        { from: 1, to: 1, amountMinor: 43_200, shareBps: 5_000 },
        { from: 2, to: 2, amountMinor: 25_920, shareBps: 3_000 },
        { from: 3, to: 4, amountMinor: 8_640, shareBps: 2_000 },
      ],
      allowed: true,
      fees: {
        entries: 12,
        collectedMinor: 156_000,
        refundedMinor: 12_000,
        basisMinor: 144_000,
      },
    },
    {
      divisionId: id(2),
      name: "Women's Open",
      mode: "fixed",
      currency: "USD",
      poolMinor: 95_000,
      table: [
        { from: 1, to: 1, amountMinor: 50_000 },
        { from: 2, to: 2, amountMinor: 25_000 },
        { from: 3, to: 4, amountMinor: 10_000 },
      ],
      allowed: true,
    },
    {
      divisionId: id(3),
      name: "Juniors 16U",
      mode: "none",
      currency: "USD",
      poolMinor: 0,
      table: [],
      allowed: false,
      refusal:
        "Prize money is for adult divisions only: this division has an age cap or is a junior division.",
    },
  ],
  total: { poolMinor: 181_400, currency: "USD", projected: true },
  resultsVersion: 0,
  resultsConfirmed: false,
  awards: [],
  payout: {
    available: false,
    note: "Sending prize money through Duna Pay is not built.",
  },
};

const split = (amountMinor: number, a: string, b: string, n: number) => [
  { personId: id(200 + n), name: a, amountMinor: Math.ceil(amountMinor / 2) },
  { personId: id(300 + n), name: b, amountMinor: Math.floor(amountMinor / 2) },
];

/** After a second confirmation: one award changed after it was marked paid. */
export const fixtureAwards: Prizes = {
  ...fixturePrizes,
  divisions: fixturePrizes.divisions.map((division) =>
    division.basis ? { ...division, basis: "fixed" as const } : division,
  ),
  total: { poolMinor: 181_400, currency: "USD", projected: false },
  resultsVersion: 2,
  resultsConfirmed: true,
  awards: [
    {
      id: id(401),
      divisionId: id(1),
      resultsVersion: 2,
      team: team(1, "Rafa Moreno / Jonah Whitfield"),
      place: 1,
      amountMinor: 43_200,
      currency: "USD",
      split: split(43_200, "Rafa Moreno", "Jonah Whitfield", 1),
      splitEdited: false,
      status: "marked_paid",
      markedPaid: {
        at: "2026-11-29T23:40:00.000Z",
        by: "Dana Okafor",
        how: "Cash at the event",
      },
      paidBeforeCorrection: false,
    },
    {
      id: id(402),
      divisionId: id(1),
      resultsVersion: 2,
      team: team(2, "Emeka Obi / Tobias Lind"),
      place: 2,
      amountMinor: 25_920,
      currency: "USD",
      split: [
        { personId: id(202), name: "Emeka Obi", amountMinor: 15_920 },
        { personId: id(302), name: "Tobias Lind", amountMinor: 10_000 },
      ],
      splitEdited: true,
      status: "owed",
      paidBeforeCorrection: false,
    },
    {
      id: id(403),
      divisionId: id(1),
      resultsVersion: 2,
      team: team(3, "Owen Farrell / Luca Brandt"),
      place: 3,
      amountMinor: 8_640,
      currency: "USD",
      split: split(8_640, "Owen Farrell", "Luca Brandt", 3),
      splitEdited: false,
      status: "owed",
      paidBeforeCorrection: false,
    },
    {
      id: id(404),
      divisionId: id(1),
      resultsVersion: 1,
      team: team(4, "Caleb Ito / Marcus Dane"),
      place: 2,
      amountMinor: 25_920,
      currency: "USD",
      split: split(25_920, "Caleb Ito", "Marcus Dane", 4),
      splitEdited: false,
      status: "void",
      markedPaid: {
        at: "2026-11-29T23:45:00.000Z",
        by: "Dana Okafor",
        how: "Bank transfer",
      },
      paidBeforeCorrection: true,
    },
  ],
};

/** The same answer as a role without `payments:read` receives it. */
export const fixturePrizesNoMoney: Prizes = {
  ...fixtureAwards,
  divisions: fixtureAwards.divisions.map((division) => {
    const copy = { ...division };
    delete copy.fees;
    return copy;
  }),
  awards: undefined,
};

const card = (n: number, extra: Partial<DeskMatch>): DeskMatch => ({
  id: id(500 + n),
  divisionId: id(1),
  divisionName: "Women's Open",
  label: `Quarter-final ${n}`,
  bracket: "winners",
  round: 1,
  position: n,
  state: "live",
  sideA: { team: team(10 + n, "Tess Fox / Ines Bauer") },
  sideB: { team: team(20 + n, "Vera Otto / Rosa Reyes") },
  court: { id: id(600 + n), name: `Court ${n}` },
  score: {
    sets: [
      [21, 19],
      [12, 14],
    ],
  },
  points: { setIndex: 1, serving: "B", setsWon: [1, 0], entries: 66 },
  ...extra,
});

/** Scorekeeper states, as staff answers carry them. `nowMs` is the fixture's clock. */
export const fixtureScoring = {
  nowMs: Date.parse("2026-12-05T19:20:00.000Z"),
  matches: [
    card(1, {
      scorekeeper: {
        displayName: "Greta Lang",
        capacity: "entrant",
        surface: "player",
        claimedAt: "2026-12-05T19:00:00.000Z",
        lastSeenAt: "2026-12-05T19:12:00.000Z",
      },
      activity: {
        kind: "scorekeeper-changed",
        capacity: "entrant",
        at: "2026-12-05T19:00:00.000Z",
      },
    }),
    card(2, {
      scorekeeper: {
        capacity: "member",
        surface: "web",
        lastSeenAt: "2026-12-05T19:19:30.000Z",
      },
      officiatingTeam: team(31, "Mina Lee / Cora Stein"),
    }),
    card(3, {
      scoringLockedToStaff: true,
      scorekeeper: {
        displayName: "Dana Okafor",
        capacity: "staff",
        surface: "pro",
        lastSeenAt: "2026-12-05T19:19:50.000Z",
      },
      activity: { kind: "scoring-taken-over", at: "2026-12-05T19:05:00.000Z" },
      corrected: { at: "2026-12-05T18:40:00.000Z", afterPlay: true },
    }),
    card(4, { state: "ready", score: undefined, points: undefined }),
  ] as const,
};
