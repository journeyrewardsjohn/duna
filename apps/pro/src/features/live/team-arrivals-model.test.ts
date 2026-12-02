import { describe, expect, it } from "vitest";
import {
  divisionLine,
  teamLine,
  type TeamDivision,
} from "./team-arrivals-model";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const team = (
  n: number,
  state: "here" | "on-the-way" | "not-yet",
  over: Partial<TeamDivision["teams"][number]> = {},
) => ({
  id: id(n),
  name: `Team ${n}`,
  state,
  checkedIn: state === "here" ? 2 : 0,
  size: 2,
  ...over,
});

function division(teams: TeamDivision["teams"]): TeamDivision {
  const count = (state: string) =>
    teams.filter((entry) => entry.state === state).length;
  return {
    id: id(900),
    name: "Women's Open",
    here: count("here"),
    onTheWay: count("on-the-way"),
    notYet: count("not-yet"),
    teams,
    readyToStart: [],
  };
}

describe("team arrivals", () => {
  it("says teams here, on the way and not yet", () => {
    expect(
      divisionLine(
        division([
          team(1, "here"),
          team(2, "here"),
          team(3, "on-the-way"),
          team(4, "not-yet"),
        ]),
      ),
    ).toBe("2 here · 1 on the way · 1 not yet");
    expect(divisionLine(division([team(1, "here"), team(2, "here")]))).toBe(
      "All 2 teams here",
    );
    expect(divisionLine(division([team(1, "not-yet")]))).toBe(
      "0 here · 1 not yet",
    );
    expect(divisionLine(division([]))).toBe("No teams entered yet");
  });

  it("says how far a missing team is, in words", () => {
    expect(teamLine(team(1, "here"))).toBe("Here");
    expect(teamLine(team(2, "not-yet"))).toBe("Not yet");
    expect(teamLine(team(3, "on-the-way"))).toBe("On the way");
    expect(teamLine(team(4, "on-the-way", { etaMinutes: 10 }))).toBe(
      "about 10 min",
    );
    expect(
      teamLine(team(5, "on-the-way", { etaMinutes: 5, checkedIn: 1 })),
    ).toBe("1 of 2 checked in · about 5 min");
  });
});
