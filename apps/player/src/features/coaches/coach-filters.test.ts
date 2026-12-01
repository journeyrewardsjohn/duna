import { describe, expect, it } from "vitest";
import type { MobileCoach } from "./coach-format";
import {
  coachWhere,
  filterOptions,
  filtersActive,
  NO_FILTERS,
  visibleCoaches,
} from "./coach-filters";
import { previewCoaches } from "./preview-coaches";

function coach(overrides: Partial<MobileCoach>): MobileCoach {
  return {
    personId: "p1",
    organizationId: "o1",
    organizationSlug: "club",
    organizationName: "South Bay Volleyball Club",
    displayName: "Theo Park",
    handle: "theopark",
    availability: [],
    services: [],
    upcomingSessions: [],
    ...overrides,
  };
}

describe("visibleCoaches", () => {
  const near = coach({
    personId: "near",
    organizationId: "a",
    genderCategory: "Men",
  });
  const far = coach({
    personId: "far",
    organizationId: "b",
    displayName: "Sam Rivera",
    playingExperience: "collegiate",
  });
  const venues: Record<string, { latitude: number; longitude: number }> = {
    a: { latitude: 33.88, longitude: -118.41 },
    b: { latitude: 34.4, longitude: -119.7 },
  };
  const origin = { latitude: 33.885, longitude: -118.41 };

  it("sorts nearest first and searches names", () => {
    expect(
      visibleCoaches(
        [far, near],
        NO_FILTERS,
        (c) => venues[c.organizationId],
        origin,
      ).map((c) => c.personId),
    ).toEqual(["near", "far"]);
    expect(
      visibleCoaches(
        [far, near],
        { ...NO_FILTERS, query: "rivera" },
        () => undefined,
        undefined,
      ).map((c) => c.personId),
    ).toEqual(["far"]);
  });

  it("filters by gender, experience, organisation and virtual", () => {
    expect(
      visibleCoaches(
        [far, near],
        { ...NO_FILTERS, gender: "Men" },
        () => undefined,
        undefined,
      ),
    ).toEqual([near]);
    expect(
      visibleCoaches(
        [far, near],
        { ...NO_FILTERS, experience: "collegiate" },
        () => undefined,
        undefined,
      ),
    ).toEqual([far]);
    expect(
      visibleCoaches(
        [far, near],
        { ...NO_FILTERS, organizationId: "b" },
        () => undefined,
        undefined,
      ),
    ).toEqual([far]);
    expect(
      visibleCoaches(
        [far, near],
        { ...NO_FILTERS, mode: "virtual" },
        () => undefined,
        undefined,
      ),
    ).toEqual([]);
  });

  it("offers only the filter values coaches have", () => {
    const options = filterOptions([far, near]);
    expect(options.genders).toEqual(["Men"]);
    expect(options.experiences).toEqual(["collegiate"]);
    expect(options.organizations.map((o) => o.id)).toEqual(["b", "a"]);
    expect(filtersActive(NO_FILTERS)).toBe(false);
    expect(filtersActive({ ...NO_FILTERS, query: " x" })).toBe(true);
  });

  it("says where a coach is without inventing a distance", () => {
    expect(coachWhere(near, "near", 1.234)).toBe("1.2 mi away");
    expect(coachWhere(near, "near", Number.POSITIVE_INFINITY)).toBe(
      "Location on their profile",
    );
    expect(
      coachWhere(
        coach({ homeMarket: "South Bay" }),
        "near",
        Number.POSITIVE_INFINITY,
      ),
    ).toBe("South Bay");
  });
});

describe("previewCoaches", () => {
  it("uses only people and sessions the preview data already has", () => {
    const coaches = previewCoaches();
    expect(coaches.map((c) => c.displayName)).toEqual([
      "Theo Park",
      "Sam Rivera",
    ]);
    for (const c of coaches) {
      expect(c.bio).toBeUndefined();
      expect(c.services).toEqual([]);
    }
    expect(coaches[1]?.upcomingSessions[0]?.title).toBe("Serve + Receive Lab");
  });
});
