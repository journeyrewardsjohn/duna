import { describe, expect, it } from "vitest";

import { divisionEntryPlaces } from "./database-repository";

describe("divisionEntryPlaces", () => {
  it("counts a team division in teams, not players", () => {
    expect(
      divisionEntryPlaces({ capacity: 64, teamSize: 4, maximumTeams: 16 }),
    ).toBe(16);
  });

  it("falls back to capacity over team size when no team limit is set", () => {
    expect(
      divisionEntryPlaces({ capacity: 24, teamSize: 2, maximumTeams: null }),
    ).toBe(12);
  });

  it("keeps an individual division's capacity", () => {
    expect(
      divisionEntryPlaces({ capacity: 32, teamSize: 1, maximumTeams: null }),
    ).toBe(32);
  });
});
