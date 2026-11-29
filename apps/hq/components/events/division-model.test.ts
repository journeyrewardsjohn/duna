import { describe, expect, it } from "vitest";
import { drawFormatsFor, poolsOf, promotedBy } from "./division-model";
import type { TeamView } from "./events-model";

const team = (
  id: string,
  selection: TeamView["selection"],
  fullyPaid?: boolean,
): TeamView => ({
  id,
  registrationId: `r-${id}`,
  name: `Team ${id}`,
  captain: "Captain",
  players: ["A", "B"],
  selection,
  locked: false,
  expected: 2,
  ...(fullyPaid === undefined ? {} : { fullyPaid }),
  payment: "",
  needsAttention: false,
  registeredAt: "2026-11-01T10:00:00.000Z",
});

describe("division controls", () => {
  it("moves in fully paid waitlisted teams, in order, up to the new size", () => {
    const division = {
      confirmed: 2,
      teams: [
        team("1", "confirmed", true),
        team("2", "confirmed", true),
        team("3", "waitlisted", false),
        team("4", "waitlisted", true),
        team("5", "waitlisted", true),
        team("6", "waitlisted", true),
      ],
    };
    expect(promotedBy(division, 4).map((entry) => entry.id)).toEqual([
      "4",
      "5",
    ]);
    expect(promotedBy(division, 2)).toEqual([]);
    // Without paid state (no payments scope) the order alone decides.
    expect(
      promotedBy({ confirmed: 0, teams: [team("7", "waitlisted")] }, 1).map(
        (entry) => entry.id,
      ),
    ).toEqual(["7"]);
  });

  it("offers the division's own format first", () => {
    const base = {
      session: {
        id: "s",
        title: "T",
        kind: "tournament",
        status: "draft",
        startsAt: "2026-12-01T10:00:00.000Z",
        timezone: "UTC",
      },
      division: {
        id: "d",
        name: "Open",
        discipline: "beach",
        teamSize: 2,
        capacity: 32,
        entryFeeMinor: 0,
        seeding: "first-come",
        tournamentFormat: "double-elimination-crossover",
      },
    };
    expect(drawFormatsFor(base)[0]).toBe("double-elimination-crossover");
    expect(drawFormatsFor(base)).toHaveLength(6);
    expect(
      drawFormatsFor({
        ...base,
        division: {
          ...base.division,
          poolPlay: {
            enabled: true,
            teamsPerPool: 4,
            format: "full",
            teamsAdvancing: 2,
          },
        },
      })[0],
    ).toBe("pool-play");
    expect(
      drawFormatsFor({
        ...base,
        division: {
          ...base.division,
          kobConfig: {
            entryMode: "team",
            balanceByRating: true,
            avoidRepeatOpponents: true,
            stages: [],
          },
        },
      }),
    ).toEqual(["kob-team-progressive"]);
    expect(
      drawFormatsFor({
        ...base,
        session: { ...base.session, kind: "league" },
      })[0],
    ).toBe("round-robin");
  });

  it("reads the pools with team ids, naming a team not drawn yet", () => {
    expect(
      poolsOf({
        bracket: {
          id: "b",
          version: 2,
          format: "pool-play",
          poolOverrideCount: 0,
          createdAt: "2026-11-01T10:00:00.000Z",
          structure: {
            teams: [{ id: "t1", seed: 1, name: "Chen / Smith" }],
            pools: { A: ["t1", "t9"] },
          },
        },
      }),
    ).toEqual([
      {
        key: "A",
        teams: [
          { id: "t1", seed: 1, name: "Chen / Smith" },
          { id: "t9", name: "Team to be decided" },
        ],
      },
    ]);
    expect(poolsOf({})).toEqual([]);
  });
});
