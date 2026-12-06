import { describe, expect, it } from "vitest";
import {
  MESSAGE_TEAMS_MAX,
  divisionLine,
  missingTeamsMessage,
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

describe("the check-in message goes to the missing teams only", () => {
  const draft = "Check-in is open. Still to check in: Team 3, Team 4.";

  it("passes the ids of the teams not checked in and says how many", () => {
    const message = missingTeamsMessage({
      ...division([
        team(1, "here"),
        team(2, "here"),
        team(3, "on-the-way"),
        team(4, "not-yet"),
      ]),
      missingMessage: draft,
    })!;
    expect(message.teamIds).toEqual([id(3), id(4)]);
    expect(message.text).toBe(draft);
    expect(message.label).toBe("Message 2 teams about check-in");
    expect(message.title).toBe(
      "Draft a check-in message for 2 teams in Women's Open?",
    );
    expect(message.to).toBe("2 teams not checked in: Team 3, Team 4");
  });

  it("says one team as one team, and trims a long list of names", () => {
    expect(
      missingTeamsMessage({
        ...division([team(1, "here"), team(2, "not-yet")]),
        missingMessage: draft,
      }),
    ).toMatchObject({
      teamIds: [id(2)],
      label: "Message 1 team about check-in",
      to: "1 team not checked in: Team 2",
    });
    const many = missingTeamsMessage({
      ...division(Array.from({ length: 9 }, (_, n) => team(n + 1, "not-yet"))),
      missingMessage: draft,
    })!;
    expect(many.teamIds).toHaveLength(9);
    expect(many.to).toBe(
      "9 teams not checked in: Team 1, Team 2, Team 3, Team 4, Team 5, Team 6 and 3 more",
    );
  });

  it("offers nothing without the server's draft or when nobody is missing", () => {
    expect(
      missingTeamsMessage(division([team(1, "here"), team(2, "not-yet")])),
    ).toBeNull();
    expect(
      missingTeamsMessage({
        ...division([team(1, "here")]),
        missingMessage: draft,
      }),
    ).toBeNull();
  });

  it("falls back to the whole division, and says so, past what one message can name", () => {
    const message = missingTeamsMessage({
      ...division(
        Array.from({ length: MESSAGE_TEAMS_MAX + 1 }, (_, n) =>
          team(n + 1, "not-yet"),
        ),
      ),
      missingMessage: draft,
    })!;
    expect(message.teamIds).toBeUndefined();
    expect(message.label).toBe("Message Women's Open about check-in");
    expect(message.to).toContain("Everyone entered in Women's Open");
  });
});
