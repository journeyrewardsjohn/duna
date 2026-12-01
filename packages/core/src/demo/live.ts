/**
 * Demo fixtures: Duna Live (owner: LIVE-API). One tournament day part-way
 * through: a four-team bracket on two courts with one semi-final finished,
 * one in play and the final waiting. Shaped like the event the live service
 * loads, so the same pure model builds every demo answer. Names, scores and
 * times are illustrative.
 */
import { demoOrganization, demoPlayer } from "../demo";
import { demoId } from "./ids";

const id = (n: number) => demoId("live", n);

export const liveDemoIds = {
  session: "10000000-0000-4000-8000-000000000201",
  slug: "sunset-open-qualifier",
  division: id(1),
  bracket: id(2),
  courtOne: id(11),
  courtTwo: id(12),
  teams: [id(21), id(22), id(23), id(24)],
  people: [
    demoPlayer.id,
    id(32),
    id(33),
    id(34),
    id(35),
    id(36),
    id(37),
    id(38),
  ],
  semiOne: id(41),
  semiTwo: id(42),
  final: id(43),
  call: id(51),
  conversation: id(61),
} as const;

const [mara, theo, noa, kai, ana, lena, juno, sam] = liveDemoIds.people;
const [one, two, three, four] = liveDemoIds.teams;
const person = (
  personId: string,
  givenName: string,
  familyName: string,
  extra: { isMinor?: boolean; hidden?: boolean } = {},
) => ({
  id: personId,
  givenName,
  familyName,
  displayName: `${givenName} ${familyName}`,
  isMinor: extra.isMinor ?? false,
  hidden: extra.hidden ?? false,
});

export const liveDemoEvent = {
  session: {
    id: liveDemoIds.session,
    slug: liveDemoIds.slug,
    title: "Sunset Open: Qualifier",
    status: "live",
    timezone: "America/Los_Angeles",
    startsAt: "2026-07-30T16:00:00.000Z",
    organizationId: demoOrganization.id,
  },
  autoAssignCourts: false,
  scoreAccess: "anyone_signed_in",
  resultsVersion: 0,
  courts: [
    { id: liveDemoIds.courtOne, name: "Court 1" },
    { id: liveDemoIds.courtTwo, name: "Court 2" },
  ],
  divisions: [
    {
      id: liveDemoIds.division,
      name: "Open",
      bracketId: liveDemoIds.bracket,
      version: 1,
      format: "single-elimination",
      advancePerPool: 0,
      junior: false,
      teams: [
        {
          id: one,
          seed: 1,
          name: "Mara Lewis / Theo Park",
          memberIds: [mara, theo],
        },
        {
          id: two,
          seed: 2,
          name: "Noa Williams / Kai Ortega",
          memberIds: [noa, kai],
        },
        {
          id: three,
          seed: 3,
          name: "Ana Lim / Lena Brooks",
          memberIds: [ana, lena],
        },
        {
          id: four,
          seed: 4,
          name: "Juno Reyes / Sam Cole",
          memberIds: [juno, sam],
        },
      ],
      pools: {},
      matches: [
        {
          id: liveDemoIds.semiOne,
          logicalId: "open-w-r1-m1",
          bracket: "winners",
          round: 1,
          position: 1,
          sideA: { kind: "seed", seed: 1 },
          sideB: { kind: "seed", seed: 4 },
          status: "complete",
          teamAId: one,
          teamBId: four,
          winnerTeamId: one,
          courtId: liveDemoIds.courtOne,
          scheduledAt: "2026-07-30T16:00:00.000Z",
          startedAt: "2026-07-30T16:02:00.000Z",
          completedAt: "2026-07-30T16:41:00.000Z",
          official: {
            revision: 1,
            kind: "scorer",
            winnerTeamId: one,
            sets: [
              [21, 17],
              [21, 19],
            ],
            recordedAt: "2026-07-30T16:41:00.000Z",
          },
        },
        {
          id: liveDemoIds.semiTwo,
          logicalId: "open-w-r1-m2",
          bracket: "winners",
          round: 1,
          position: 2,
          sideA: { kind: "seed", seed: 2 },
          sideB: { kind: "seed", seed: 3 },
          status: "live",
          teamAId: two,
          teamBId: three,
          courtId: liveDemoIds.courtTwo,
          scheduledAt: "2026-07-30T16:00:00.000Z",
          startedAt: "2026-07-30T16:05:00.000Z",
          scoredSets: [
            [21, 18],
            [14, 12],
          ],
        },
        {
          id: liveDemoIds.final,
          logicalId: "open-w-r2-m1",
          bracket: "winners",
          round: 2,
          position: 1,
          sideA: { kind: "winner", matchId: "open-w-r1-m1" },
          sideB: { kind: "winner", matchId: "open-w-r1-m2" },
          label: "Championship",
          status: "scheduled",
          teamAId: one,
          courtId: liveDemoIds.courtOne,
          scheduledAt: "2026-07-30T17:30:00.000Z",
        },
      ],
    },
  ],
  people: {
    [mara]: person(mara, "Mara", "Lewis"),
    [theo]: person(theo, "Theo", "Park"),
    [noa]: person(noa, "Noa", "Williams"),
    [kai]: person(kai, "Kai", "Ortega", { hidden: true }),
    [ana]: person(ana, "Ana", "Lim"),
    [lena]: person(lena, "Lena", "Brooks"),
    [juno]: person(juno, "Juno", "Reyes", { isMinor: true }),
    [sam]: person(sam, "Sam", "Cole", { isMinor: true }),
  },
  changes: [
    {
      id: id(71),
      matchId: liveDemoIds.final,
      kind: "court",
      fromCourtId: liveDemoIds.courtTwo,
      toCourtId: liveDemoIds.courtOne,
      reason: "Court 2 is running late.",
      at: "2026-07-30T16:45:00.000Z",
    },
  ],
  calls: [],
} as const;

/** What `operator.live.changeDivisionFeePreview` answers in demo mode. */
export const liveDemoFeePreview = {
  divisionId: liveDemoIds.division,
  currency: "USD",
  currentFeeMinor: 8000,
  entrants: [
    {
      teamName: "Ana Lim / Lena Brooks",
      payerName: "Ana Lim",
      paidMinor: 8000,
      state: "paid",
    },
    {
      teamName: "Juno Reyes / Sam Cole",
      payerName: "Juno Reyes",
      paidMinor: 0,
      state: "complimentary",
    },
    {
      teamName: "Mara Lewis / Theo Park",
      payerName: "Mara Lewis",
      paidMinor: 8000,
      state: "paid",
    },
    {
      teamName: "Noa Williams / Kai Ortega",
      payerName: "Noa Williams",
      paidMinor: 0,
      state: "unpaid",
    },
  ],
} as const;
