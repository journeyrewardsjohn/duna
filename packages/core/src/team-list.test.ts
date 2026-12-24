import { describe, expect, it } from "vitest";
import { comparableName, parseTeamList, splitNotes } from "./team-list";

const grid = [
  "\tTeam 1 (Twin Palms)\tTeam 2\tTeam 3 (7Seas)",
  "Open\tAna Reyes (L)\tBo Tran (XXL)\tCy O'Neil ($75)",
  "Girl\tDee Park\tEve Lund\tFay De Boer",
  "Setter\tGus Hall (S)\tHana Ito\tIan Cole (Cash)",
  "6th\tJo Kim\t\t",
].join("\n");

describe("parseTeamList", () => {
  it("reads a grid copied from a spreadsheet, a team per column", () => {
    const { teams, problem } = parseTeamList(grid);
    expect(problem).toBeUndefined();
    expect(teams.map((team) => team.name)).toEqual([
      "Twin Palms",
      "Team 2",
      "7Seas",
    ]);
    expect(teams[0]!.players).toEqual([
      { name: "Ana Reyes", position: "Open", note: "L" },
      { name: "Dee Park", position: "Girl" },
      { name: "Gus Hall", position: "Setter", note: "S" },
      { name: "Jo Kim", position: "6th" },
    ]);
    expect(teams[2]!.players).toHaveLength(3);
    expect(teams[2]!.players[0]).toEqual({
      name: "Cy O'Neil",
      position: "Open",
      note: "$75",
    });
  });

  it("reads a CSV with a player per line", () => {
    const { teams } = parseTeamList(
      [
        "team_number,team_name,sheet_row,full_name,note",
        '1,"Palms, Twin",Setter,Ana Reyes,',
        '1,"Palms, Twin",A,Bo Tran,XL',
        "2,,A,Cy O'Neil,",
      ].join("\r\n"),
    );
    expect(teams).toEqual([
      {
        name: "Palms, Twin",
        players: [
          { name: "Ana Reyes", position: "Setter" },
          { name: "Bo Tran", position: "A" },
        ],
      },
      { name: "Team 2", players: [{ name: "Cy O'Neil", position: "A" }] },
    ]);
  });

  it("joins first and last names", () => {
    expect(
      parseTeamList("Team,First name,Last name\nPalms,Ana,Reyes").teams[0]!
        .players[0]!.name,
    ).toBe("Ana Reyes");
  });

  it("reads a team per row", () => {
    expect(
      parseTeamList("Team 1\tAna Reyes\tBo Tran\nTeam 2\tCy O'Neil\tTBD").teams,
    ).toEqual([
      { name: "Team 1", players: [{ name: "Ana Reyes" }, { name: "Bo Tran" }] },
      { name: "Team 2", players: [{ name: "Cy O'Neil" }] },
    ]);
    expect(
      parseTeamList("Team,Setter,Player 2\nPalms,Ana Reyes,Bo Tran").teams,
    ).toEqual([
      {
        name: "Palms",
        players: [
          { name: "Ana Reyes", position: "Setter" },
          { name: "Bo Tran" },
        ],
      },
    ]);
  });

  it("says when it cannot find teams", () => {
    expect(parseTeamList("")).toEqual({ teams: [] });
    expect(parseTeamList("hello there").problem).toMatch(/couldn't find teams/);
    expect(parseTeamList("x".repeat(40_001)).problem).toMatch(/too long/);
  });
});

describe("names", () => {
  it("keeps every note and a name with no note", () => {
    expect(splitNotes("Ana Reyes (XL) ($75)")).toEqual({
      text: "Ana Reyes",
      note: "XL, $75",
    });
    expect(splitNotes("Ana Reyes")).toEqual({ text: "Ana Reyes" });
  });

  it("compares spellings, not people", () => {
    expect(comparableName("Alaka’i  Núñez-Todd")).toBe(
      comparableName("alaka'i nunez todd"),
    );
    expect(comparableName("Ana Reyes")).not.toBe(comparableName("Ana Reye"));
  });
});
