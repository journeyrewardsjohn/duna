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
});
