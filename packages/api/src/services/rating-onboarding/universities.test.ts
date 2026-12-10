import { describe, expect, it } from "vitest";
import { searchUniversities, universityById } from "./universities";

describe("searchUniversities", () => {
  it("puts US universities first and serves at most the limit", () => {
    const results = searchUniversities({ query: "university of california" });
    expect(results.length).toBeLessThanOrEqual(20);
    expect(results.length).toBeGreaterThan(5);
    expect(results.slice(0, 5).every((row) => row.country === "US")).toBe(true);
  });

  it("matches a prefix and forgives a typo", () => {
    expect(searchUniversities({ query: "stanf" })[0]?.name).toBe(
      "Stanford University",
    );
    expect(
      searchUniversities({ query: "pepperdine univeristy" }).map(
        (row) => row.name,
      ),
    ).toContain("Pepperdine University");
  });

  it("resolves a stable id back to the university", () => {
    const [first] = searchUniversities({ query: "Stanford University" });
    expect(first && universityById(first.id)?.name).toBe("Stanford University");
  });

  it("ranks schools with a volleyball program first, by their common names", () => {
    const cal = searchUniversities({ query: "Cal" });
    expect(cal[0]).toMatchObject({
      name: "University of California, Berkeley",
      shortName: "Cal",
      city: "Berkeley",
      state: "CA",
      program: "D1 · Beach & Indoor",
    });
    expect(cal.slice(0, 3).map((row) => row.shortName)).toContain("Cal Poly");
    for (const [query, name] of [
      ["UCLA", "University of California, Los Angeles"],
      ["USC", "University of Southern California"],
      ["LSU", "Louisiana State University"],
      ["TCU", "Texas Christian University"],
      ["Long Beach State", "California State University, Long Beach"],
      ["Hawai'i", "University of Hawaiʻi at Mānoa"],
      ["hawaii", "University of Hawaiʻi at Mānoa"],
    ] as const) {
      expect(searchUniversities({ query })[0]?.name, query).toBe(name);
    }
  });

  it("keeps the full list as the long tail, without repeating a school", () => {
    const rows = searchUniversities({ query: "Cal" });
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    expect(rows.some((row) => !row.program)).toBe(true);
    const saved = rows.find((row) => row.shortName === "Cal Poly");
    expect(saved && universityById(saved.id)?.program).toBe(
      "D1 · Beach & Indoor",
    );
  });
});
