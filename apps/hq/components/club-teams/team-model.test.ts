import type { ClubTeamsTeam } from "@duna/api";
import { describe, expect, it } from "vitest";
import { matchesTeam, spellWords, teamLine } from "./team-model";

const team: ClubTeamsTeam = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "15 Gold",
  kind: "junior",
  discipline: "indoor",
  gender: "girls",
  ageLimit: 15,
  status: "active",
  players: 10,
  onDuna: 3,
  coaches: ["Sage Whitlock"],
};

describe("the club's teams", () => {
  it("says who a team is for, and falls back to its kind", () => {
    expect(teamLine(team)).toBe("15U Girls · Indoor");
    const college: ClubTeamsTeam = {
      ...team,
      kind: "college",
      gender: undefined,
      ageLimit: undefined,
      level: "Division I",
    };
    expect(teamLine(college)).toBe("College · Indoor · Division I");
  });

  it("finds a team by name or coach and keeps archived ones apart", () => {
    expect(matchesTeam(team, "current", "gold")).toBe(true);
    expect(matchesTeam(team, "current", "whit")).toBe(true);
    expect(matchesTeam(team, "college", "")).toBe(false);
    const archived: ClubTeamsTeam = { ...team, status: "archived" };
    expect(matchesTeam(archived, "current", "")).toBe(false);
    expect(matchesTeam(archived, "archived", "")).toBe(true);
  });

  it("words a spell by its months", () => {
    expect(spellWords("2026-08-15")).toBe("Since Aug 2026");
    expect(spellWords("2026-08-15", "2026-12-02")).toBe("Aug 2026 to Dec 2026");
    expect(spellWords("2026-08-15", "2026-08-20")).toBe("Aug 2026");
  });
});
