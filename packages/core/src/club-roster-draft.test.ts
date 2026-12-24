import { describe, expect, it } from "vitest";
import { readRosterSheets } from "./club-roster";
import { addReading, isJuniorOn, rosterProblems } from "./club-roster-draft";

const now = new Date("2026-12-24T12:00:00Z");
let next = 0;
const newId = () => `id-${(next += 1)}`;
const read = (name: string, rows: string[][]) =>
  readRosterSheets([{ name, rows }], now);

describe("addReading", () => {
  it("fills gaps from a second file and keeps the director's changes", () => {
    const first = addReading(
      { teams: [] },
      read("16 Gold", [
        ["#", "Player"],
        ["4", "Ana Reyes"],
        ["7", "Bo Lind"],
      ]),
      { now, newId },
    );
    const edited = {
      teams: first.teams.map((team) => ({
        ...team,
        people: team.people.map((person) =>
          person.name === "Ana Reyes" ? { ...person, jerseyNumber: 5 } : person,
        ),
      })),
    };
    const second = addReading(
      edited,
      read("contacts", [
        ["Team", "Player", "No", "Email"],
        ["16 Gold", "Reyes, Ana", "4", "family@reyes.test"],
        ["16 Gold", "Cy Park", "9", ""],
      ]),
      { now, newId },
    );
    expect(second.teams).toHaveLength(1);
    expect(
      second.teams[0]!.people.map((person) => [
        person.name,
        person.jerseyNumber,
        person.parentEmail,
      ]),
    ).toEqual([
      ["Ana Reyes", 5, "family@reyes.test"],
      ["Bo Lind", 7, undefined],
      ["Cy Park", 9, undefined],
    ]);
  });

  it("pairs teams with the entry by name, then by an only age", () => {
    const rows = (team: string) => [
      ["Team", "Player", "#"],
      [team, `Player of ${team}`, "1"],
    ];
    const reading = {
      teams: ["16 Elite Gold", "15 Black", "14 Red", "14 Blue"].flatMap(
        (team) => read("x", rows(team)).teams,
      ),
      unread: [],
    };
    const draft = addReading({ teams: [] }, reading, {
      now,
      newId,
      entryTeams: [
        { id: "e16", name: "16 Gold" },
        { id: "e15", name: "15 black" },
        { id: "e14", name: "14 National" },
      ],
      clubTeams: [{ id: "c15", name: "15 Black" }],
    });
    expect(draft.teams.map((team) => team.entryTeamId)).toEqual([
      "e16",
      "e15",
      undefined,
      undefined,
    ]);
    expect(draft.teams[1]!.clubTeamId).toBe("c15");
  });
});

describe("rosterProblems", () => {
  it("names what needs a look", () => {
    const person = {
      role: "player" as const,
      isCaptain: false,
      parentEmail: "p@x.test",
    };
    const problems = rosterProblems(
      {
        teams: [
          {
            id: "t",
            name: "16 Gold",
            ageLimit: 16,
            included: true,
            people: [
              { ...person, id: "a", name: "Ana Reyes", jerseyNumber: 4 },
              { ...person, id: "b", name: "Bo Lind", jerseyNumber: 4 },
              { ...person, id: "c", name: "ana reyes" },
              { ...person, id: "d", name: "Di Ro", parentEmail: undefined },
              { ...person, id: "e", name: "Ed Fo", commitment: "committed" },
              { ...person, id: "f", name: "Ana Reyes", role: "head-coach" },
            ],
          },
        ],
      },
      now,
    );
    expect(problems).toEqual({
      a: ["listed-twice", "jersey-taken"],
      b: ["jersey-taken"],
      c: ["listed-twice"],
      d: ["no-parent-email"],
      e: ["college-missing"],
    });
  });

  it("knows a junior by birth date first, then by team", () => {
    const player = { role: "player" as const };
    expect(isJuniorOn({ ageLimit: 18 }, player, now)).toBe(true);
    expect(isJuniorOn({ gender: "women" }, player, now)).toBe(false);
    expect(
      isJuniorOn({ ageLimit: 18 }, { ...player, birthDate: "2008-12-24" }, now),
    ).toBe(false);
    expect(
      isJuniorOn(
        { gender: "women" },
        { ...player, birthDate: "2008-12-25" },
        now,
      ),
    ).toBe(true);
  });
});
