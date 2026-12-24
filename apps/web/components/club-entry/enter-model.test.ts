import { clubEntriesDemoOptions } from "@duna/core/demo/club-entries";
import { describe, expect, it } from "vitest";
import {
  divisionLine,
  type EnterDraft,
  enterProblems,
  entrySubtotal,
  nameTeam,
  NEW_CLUB,
  pickClubTeam,
} from "./enter-model";

const { divisions } = clubEntriesDemoOptions(new Date("2026-12-24T12:00:00Z"));
const [u16, u15] = divisions as [
  (typeof divisions)[number],
  (typeof divisions)[number],
];
const draft = (teams: EnterDraft["teams"]): EnterDraft => ({
  club: NEW_CLUB,
  clubName: "Harbor South",
  clubWebsite: "",
  teams,
});

describe("entering a club's teams", () => {
  it("puts a team in its age division as the name is typed", () => {
    const typed = nameTeam({ key: "a", name: "" }, "16 Gold", divisions);
    expect(typed.divisionId).toBe(u16.id);
    expect(nameTeam(typed, "Gold", divisions).divisionId).toBeUndefined();
  });

  it("never moves a team the person placed", () => {
    const placed = { key: "a", name: "", divisionId: u16.id, chosen: true };
    expect(nameTeam(placed, "15 Gold", divisions).divisionId).toBe(u16.id);
  });

  it("uses what Duna knows of a club's own team", () => {
    const pick = pickClubTeam(
      "a",
      { id: "t", name: "Gold", ageLimit: 15, gender: "girls", players: 9 },
      divisions,
    );
    expect(pick).toMatchObject({ clubTeamId: "t", divisionId: u15.id });
  });

  it("asks for what is missing in page order", () => {
    expect(
      enterProblems(
        { clubName: "", clubWebsite: "", teams: [] },
        divisions,
      ).map((problem) => problem.at),
    ).toEqual(["club", "teams"]);
    expect(
      enterProblems(
        draft([
          { key: "a", name: " " },
          { key: "b", name: "Gold" },
        ]),
        divisions,
      ),
    ).toMatchObject([
      { key: "a", field: "name" },
      { key: "b", field: "division" },
    ]);
  });

  it("says when more teams are entered than places are left", () => {
    const teams = [1, 2, 3, 4].map((n) => ({
      key: `${n}`,
      name: `15 Team ${n}`,
      divisionId: u15.id,
    }));
    expect(enterProblems(draft(teams), divisions)).toMatchObject([
      { key: "4", words: "15U Girls has 3 places left." },
    ]);
  });

  it("refuses two teams of one name in one division", () => {
    const teams = ["a", "b"].map((key) => ({
      key,
      name: key === "a" ? "15 Gold" : "15 gold ",
      divisionId: u15.id,
    }));
    expect(enterProblems(draft(teams), divisions)).toHaveLength(1);
  });

  it("adds up what is placed", () => {
    expect(
      entrySubtotal(
        draft([
          { key: "a", name: "16 Gold", divisionId: u16.id },
          { key: "b", name: "Gold" },
        ]),
        divisions,
      ),
    ).toBe(42_500);
    expect(divisionLine(u15, "$425")).toBe("15U Girls · $425 · 3 places left");
  });
});
