import { describe, expect, it } from "vitest";
import {
  applyMove,
  applyName,
  boardTeams,
  captainOf,
  checkMove,
  countWords,
  nameProblem,
  playerWords,
  type BoardTeam,
} from "./team-board-model";

const team = (
  id: string,
  players: readonly string[],
  extra: Partial<BoardTeam> = {},
): BoardTeam => ({
  id,
  name: `Team ${id}`,
  waitlisted: false,
  expected: 4,
  limit: 6,
  players: players.map((player, index) => ({
    id: player,
    name: player,
    captain: index === 0,
    invited: false,
  })),
  ...extra,
});
const names = (list: readonly BoardTeam[], id: string) =>
  list.find((entry) => entry.id === id)!.players.map((player) => player.id);

describe("team board", () => {
  const teams = [team("1", ["a", "b", "c"]), team("2", ["d", "e", "f", "g"])];

  it("moves a player and hands the captaincy on", () => {
    const move = { personId: "a", fromId: "1", toId: "2" };
    const after = applyMove(teams, move);
    expect(names(after, "1")).toEqual(["b", "c"]);
    expect(names(after, "2")).toEqual(["d", "e", "f", "g", "a"]);
    expect(captainOf(after[0])).toBe("b");
    expect(captainOf(after[1])).toBe("d");
  });

  it("puts everyone and both captains back when undone", () => {
    const after = applyMove(teams, {
      personId: "a",
      fromId: "1",
      toId: "2",
      swapWithId: "d",
    });
    expect(names(after, "1")).toContain("d");
    const back = applyMove(
      after,
      { personId: "a", fromId: "2", toId: "1", swapWithId: "d" },
      { from: "d", to: "a" },
    );
    expect(names(back, "1").sort()).toEqual(["a", "b", "c"]);
    expect(captainOf(back[0])).toBe("a");
    expect(captainOf(back[1])).toBe("d");
  });

  it("changes nothing when the player already left", () => {
    expect(applyMove(teams, { personId: "z", fromId: "1", toId: "2" })).toEqual(
      teams,
    );
  });

  it("asks who changes places when a team is full or would be left empty", () => {
    const full = team("3", ["h", "i", "j", "k", "l", "m"]);
    const alone = team("4", ["n"]);
    const all = [...teams, full, alone];
    expect(checkMove(all, { personId: "a", fromId: "1", toId: "3" })).toEqual({
      needsSwap: true,
    });
    expect(checkMove(all, { personId: "n", fromId: "4", toId: "1" })).toEqual({
      needsSwap: true,
    });
    expect(
      checkMove(all, {
        personId: "a",
        fromId: "1",
        toId: "3",
        swapWithId: "h",
      }),
    ).toEqual({});
  });

  it("refuses a team that has played, and says which", () => {
    const all = [
      ...teams,
      team("5", ["p", "q"], { closed: "Has played, so its players stay" }),
    ];
    expect(
      checkMove(all, { personId: "a", fromId: "1", toId: "5" }).refusal,
    ).toBe("Team 5: Has played, so its players stay.");
  });

  it("says how many a team has and is short of", () => {
    expect(countWords(team("1", ["a", "b", "c"]))).toBe("3 players, 1 short");
    expect(countWords(team("1", ["a", "b", "c", "d", "e"]))).toBe("5 players");
    expect(
      playerWords({
        name: "Ana",
        position: "Setter",
        captain: true,
        invited: false,
        paid: false,
      }),
    ).toBe("Setter · Captain · Not paid");
  });

  it("reads the teams from the division and closes the ones that played", () => {
    const entry = (id: string, name: string, selectionStatus: string) => ({
      id,
      name,
      selectionStatus,
      status: "confirmed",
      registrationStatus: "confirmed",
      expectedTeamSize: 2,
      roster: [
        { personId: `${id}-a`, displayName: "Ana", status: "captain" },
        { displayName: "ben@…", status: "invited" },
      ],
    });
    const read = boardTeams({
      division: {},
      teams: [
        entry("1", "Twin Palms", "confirmed"),
        entry("2", "North Jetty", "waitlisted"),
        entry("3", "Gone", "withdrawn"),
      ],
      matches: [
        { status: "live", teamAName: "Twin Palms" },
        { status: "scheduled", teamAName: "North Jetty" },
      ],
    } as unknown as Parameters<typeof boardTeams>[0]);
    expect(read.map((item) => [item.name, Boolean(item.closed)])).toEqual([
      ["Twin Palms", true],
      ["North Jetty", false],
    ]);
    expect(read[0]!.limit).toBe(2);
    expect(read[0]!.players.map((player) => player.invited)).toEqual([
      false,
      true,
    ]);
  });
});

describe("a team's own name", () => {
  const teams = [team("1", ["a", "b", "c"]), team("2", ["d", "e"])];
  const [first, second] = teams.map((entry) => entry.players);

  it("shows the name, and the first two players without one", () => {
    const named = applyName(teams, "1", "Twin Palms");
    expect(named[0]).toMatchObject({
      name: "Twin Palms",
      ownName: "Twin Palms",
    });
    expect(named[1]).toBe(teams[1]);
    const cleared = applyName(named, "1")[0]!;
    expect(cleared.name).toBe(`${first![0]!.name} / ${first![1]!.name}`);
    expect(cleared.ownName).toBeUndefined();
    expect(second).toHaveLength(2);
  });

  it("refuses another team's name however it is spelled, never its own", () => {
    const named = applyName(teams, "1", "Twin Palms");
    expect(nameProblem(named, "2", "twin  PALMS")).toMatch(/already a team/);
    expect(nameProblem(named, "1", "Twin palms")).toBeUndefined();
    expect(nameProblem(named, "2", "")).toBeUndefined();
    expect(nameProblem(named, "2", "X")).toMatch(/2 characters/);
  });
});
