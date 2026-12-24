import { describe, expect, it } from "vitest";
import {
  readBirthDate,
  readCommitment,
  readDelimitedRows,
  readEmail,
  readGraduationYear,
  readJersey,
  readName,
  readRosterSheets,
  suggestDivision,
  teamFacts,
  teamNameFromLabel,
} from "./club-roster";

const now = new Date("2026-12-24T12:00:00Z");
const read = (name: string, text: string) =>
  readRosterSheets([{ name, rows: readDelimitedRows(text) }], now);

describe("club rosters", () => {
  it("reads one long sheet with a team column", () => {
    const { teams, unread } = read(
      "export.csv",
      [
        "Team,First Name,Last Name,#,Position,Grad Year,HS,Committed,College,Parent 1 Email,Player Email",
        '16 Gold,Ana,Reyes,7,Setter,2028,Lakeshore High,Yes,"Harbor State, East",pat@family.example,ana@mail.example',
        "16 Gold,Mia,Chen,12,Libero,'29,,No,,lee@family.example,",
        "15 Black,Zoe,Park,7,OH,2029,,,,,",
        "15 Black,Sam,Ortiz,,Head Coach,,,,,,",
      ].join("\n"),
    );
    expect(unread).toEqual([]);
    expect(teams.map((team) => [team.name, team.people.length])).toEqual([
      ["16 Gold", 2],
      ["15 Black", 2],
    ]);
    expect(teams[0]!.people[0]).toEqual({
      name: "Ana Reyes",
      role: "player",
      jerseyNumber: 7,
      position: "Setter",
      graduationYear: 2028,
      highSchool: "Lakeshore High",
      commitment: "committed",
      college: "Harbor State, East",
      playerEmail: "ana@mail.example",
      parentEmail: "pat@family.example",
    });
    expect(teams[0]!.people[1]).toMatchObject({
      commitment: "uncommitted",
      graduationYear: 2029,
    });
    expect(teams[1]!.people[1]).toEqual({
      name: "Sam Ortiz",
      role: "head-coach",
    });
  });

  it("names a team after its sheet or its section title", () => {
    const rows = [
      ["Name", "Jersey"],
      ["Reyes, Ana (C)", "0"],
    ];
    expect(
      readRosterSheets(
        [
          { name: "17 Elite", rows },
          { name: "Sheet1", rows: [["14U Teal"], ...rows] },
        ],
        now,
      ).teams,
    ).toEqual([
      {
        name: "17 Elite",
        people: [
          {
            name: "Ana Reyes",
            role: "player",
            jerseyNumber: 0,
            isCaptain: true,
          },
        ],
      },
      expect.objectContaining({ name: "14U Teal" }),
    ]);
  });

  it("starts a new team at each section of one sheet", () => {
    const { teams } = read(
      "Rosters 2026-27.csv",
      "16 Gold,\nName,Jersey\nAna Reyes,1\n15 Black,\nName,Jersey\nZoe Park,2",
    );
    expect(teams.map((team) => team.name)).toEqual(["16 Gold", "15 Black"]);
  });

  it("says which sheet it could not read", () => {
    expect(read("Notes", "Bring water\nand snacks, please").unread).toEqual([
      "Notes",
    ]);
  });

  it("reads the small fields without guessing", () => {
    expect(readJersey("#12")).toBe(12);
    expect(readJersey("112")).toBeUndefined();
    expect(readGraduationYear("Class of 2028", now)).toBe(2028);
    expect(readGraduationYear("Junior", now)).toBeUndefined();
    expect(readBirthDate("4/30/2010", now)).toBe("2010-04-30");
    expect(readBirthDate("40298", now)).toBe("2010-04-30");
    expect(readBirthDate("13/40/2010", now)).toBeUndefined();
    expect(readEmail("Pat <Pat@Family.example>")).toBe("pat@family.example");
    expect(readName("Total")).toEqual({});
    expect(readName("1. Ana Reyes")).toEqual({ name: "Ana Reyes" });
    expect(readCommitment("Signed: Harbor State", "")).toEqual({
      commitment: "signed",
      college: "Harbor State",
    });
    // A commitment without a college is not a commitment we can record.
    expect(readCommitment("Yes", "")).toEqual({});
  });

  it("knows a team name from a file name that says nothing", () => {
    expect(teamNameFromLabel("16_Gold_Roster_2026-27.xlsx")).toBe("16 Gold");
    expect(teamNameFromLabel("Sheet1")).toBeUndefined();
    expect(teamNameFromLabel("Rosters (2).csv")).toBeUndefined();
  });

  it("reads age and gender from a team's name", () => {
    expect(teamFacts("16 Elite Gold")).toEqual({ ageLimit: 16 });
    expect(teamFacts("Boys 14 National")).toEqual({
      ageLimit: 14,
      gender: "boys",
    });
    expect(teamFacts("U15 Girls")).toEqual({ ageLimit: 15, gender: "girls" });
    expect(teamFacts("16-1 Black")).toEqual({ ageLimit: 16 });
    expect(teamFacts("Women's Team")).toEqual({ gender: "women" });
  });

  it("suggests a division only when one clearly fits", () => {
    const division = (id: string, name: string, open = true) => ({
      id,
      name,
      open,
    });
    const divisions = [
      division("a", "14U"),
      division("b", "16U"),
      division("c", "18U"),
    ];
    expect(suggestDivision({ name: "15 Black" }, divisions)).toBe("b");
    expect(suggestDivision({ name: "16 Gold" }, divisions)).toBe("b");
    expect(suggestDivision({ name: "Gold" }, divisions)).toBeUndefined();
    expect(
      suggestDivision({ name: "16 Gold" }, [
        ...divisions,
        division("d", "16 Open"),
      ]),
    ).toBeUndefined();
    expect(
      suggestDivision({ name: "16 Gold" }, [
        division("a", "14U"),
        division("b", "16U", false),
        division("c", "18U"),
      ]),
    ).toBe("c");
  });
});
