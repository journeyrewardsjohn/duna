import { describe, expect, it } from "vitest";
import {
  divisionRule,
  finishedLead,
  isMembersOnly,
  membersOnlyWords,
  ownPlacings,
  placeRange,
  placingRows,
  prizeDivisions,
  prizeMoney,
  projectedWords,
  totalPoolWords,
  ownPlacingRows,
} from "./event-extras-model";
import type {
  LiveDivisionPrize,
  LiveEntryAccess,
  LiveFinalResults,
  LivePrizes,
} from "./live-types";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const club = {
  name: "South Bay Volleyball Club",
  joinPath: "/clubs/south-bay",
};
const open: LiveEntryAccess["event"] = {
  access: "everyone",
  narrowed: false,
  memberships: [],
  teamRule: "every_player",
};

describe("members only", () => {
  const access: LiveEntryAccess = {
    club,
    event: open,
    divisions: [
      {
        divisionId: id(1),
        name: "Men's Open",
        inherited: false,
        access: "members_only",
        narrowed: true,
        memberships: ["Founders"],
        teamRule: "every_player",
      },
    ],
  };

  it("uses the division's own rule, else the event's", () => {
    expect(isMembersOnly(divisionRule(access, id(1)))).toBe(true);
    expect(isMembersOnly(divisionRule(access, id(2)))).toBe(false);
    expect(divisionRule(undefined, id(1))).toBeUndefined();
  });

  it("names the memberships that qualify, and never a price", () => {
    const words = membersOnlyWords(access.divisions[0]!, club);
    expect(words).toBe(
      "For members of South Bay Volleyball Club. A Founders membership qualifies. Every player on the team needs one.",
    );
    expect(
      membersOnlyWords(
        {
          ...open,
          access: "members_only",
          memberships: ["Club membership", "Founders"],
          teamRule: "captain_only",
        },
        club,
      ),
    ).toBe(
      "For members of South Bay Volleyball Club. Any South Bay Volleyball Club membership qualifies (Club membership, Founders). Only the team's captain needs one.",
    );
    expect(words).not.toMatch(/\$|\d/);
  });
});

const prize: LiveDivisionPrize = {
  divisionId: id(1),
  name: "Men's Open",
  mode: "percent_of_fees",
  currency: "USD",
  poolMinor: 28_800,
  poolShareBps: 6_000,
  basis: "projected",
  entries: 4,
  table: [
    { from: 1, to: 1, amountMinor: 14_400, shareBps: 5_000 },
    { from: 2, to: 2, amountMinor: 8_640, shareBps: 3_000 },
    { from: 3, to: 4, amountMinor: 2_880, shareBps: 2_000 },
  ],
};

describe("prize money", () => {
  it('says "Projected at N entries" exactly as the server returns it', () => {
    expect(projectedWords(prize)).toBe("Projected at 4 entries");
    expect(projectedWords({ basis: "projected", entries: 1 })).toBe(
      "Projected at 1 entry",
    );
    expect(projectedWords({ basis: "fixed", entries: 4 })).toBeUndefined();
    expect(projectedWords({})).toBeUndefined();
  });

  it("shows amounts as published", () => {
    expect(prizeMoney(14_400, "USD")).toBe("$144");
    expect(prizeMoney(8_640, "USD")).toBe("$86.40");
    expect(placeRange({ from: 3, to: 4 })).toBe("3rd–4th");
  });

  it("shows a total only when the server sent one, and no table for a division without prizes", () => {
    const prizes: LivePrizes = {
      divisions: [
        prize,
        { ...prize, divisionId: id(2), mode: "none", table: [] },
      ],
      total: { poolMinor: 28_800, currency: "USD", projected: true },
    };
    expect(prizeDivisions(prizes)).toHaveLength(1);
    expect(totalPoolWords(prizes)).toEqual({ amount: "$288", projected: true });
    expect(totalPoolWords({ divisions: [prize] })).toBeUndefined();
    expect(totalPoolWords(undefined)).toBeUndefined();
    expect(prizeDivisions(undefined)).toEqual([]);
  });
});

describe("final results", () => {
  const team = (n: number, name: string) => ({ id: id(n), name, seed: n });
  const division: LiveFinalResults["divisions"][number] = {
    id: id(1),
    name: "Men's Open",
    placings: [
      { place: 3, tied: true, team: team(13, "Owen / Luca") },
      { place: 1, tied: false, team: team(11, "Rafa / Jonah") },
      { place: 3, tied: true, team: team(14, "Emeka / Tobias") },
      { place: 2, tied: false, team: team(12, "Caleb / Marcus") },
    ],
  };
  const results: LiveFinalResults = {
    phase: "confirmed",
    resultsVersion: 1,
    divisions: [division],
  };

  it("orders the placings, says shared places and puts the published prize beside them", () => {
    expect(
      placingRows(division, prize).map((row) => [
        row.place,
        row.shared,
        row.team,
        row.prize,
      ]),
    ).toEqual([
      ["1st", false, "Rafa / Jonah", "$144"],
      ["2nd", false, "Caleb / Marcus", "$86.40"],
      ["3rd", true, "Owen / Luca", "$28.80"],
      ["3rd", true, "Emeka / Tobias", "$28.80"],
    ]);
    expect(placingRows(division, prize)[0]!.champion).toBe(true);
    // The place as a number, for the medal beside 1st to 3rd.
    expect(placingRows(division, prize).map((row) => row.rank)).toEqual([
      1, 2, 3, 3,
    ]);
  });

  it("gives a person's own place a medal only once the results are confirmed", () => {
    expect(ownPlacingRows(results, [id(13)])).toEqual([
      {
        divisionId: id(1),
        place: 3,
        tied: true,
        sentence: "You finished 3rd (shared) in Men's Open.",
      },
    ]);
    // Not confirmed: no place, so no medal can show early.
    expect(
      ownPlacingRows({ ...results, phase: "finished" } as never, [id(13)]),
    ).toEqual([]);
    expect(ownPlacingRows(undefined, [id(13)])).toEqual([]);
  });

  it("never states a prize the server did not publish", () => {
    // No prize table: no prize.
    expect(placingRows(division, undefined).every((row) => !row.prize)).toBe(
      true,
    );
    // Two teams share 3rd, but 3rd and 4th pay differently: the split is
    // not a published number, so none is shown.
    const split = {
      ...prize,
      table: [
        ...prize.table.slice(0, 2),
        { from: 3, to: 3, amountMinor: 4_000 },
        { from: 4, to: 4, amountMinor: 1_760 },
      ],
    };
    expect(placingRows(division, split).map((row) => row.prize)).toEqual([
      "$144",
      "$86.40",
      undefined,
      undefined,
    ]);
    // A place below the table is paid nothing and shows nothing.
    expect(
      placingRows(
        {
          ...division,
          placings: [{ place: 5, tied: false, team: team(15, "Kai / Ana") }],
        },
        prize,
      )[0]!.prize,
    ).toBeUndefined();
  });

  it("ends a player's day with their placing, only once results are confirmed", () => {
    expect(ownPlacings(results, [id(13)])).toEqual([
      "You finished 3rd (shared) in Men's Open.",
    ]);
    expect(ownPlacings(results, [id(11)], "Juno")).toEqual([
      "Juno finished 1st in Men's Open.",
    ]);
    expect(ownPlacings({ ...results, phase: "finished" }, [id(13)])).toEqual(
      [],
    );
    expect(ownPlacings(results, [id(99)])).toEqual([]);
  });

  it("says where a finished event stands", () => {
    expect(finishedLead("finished")).toMatch(/confirming/);
    expect(finishedLead("confirmed")).toMatch(/confirmed and final/);
    expect(finishedLead("live")).toBeUndefined();
  });
});
