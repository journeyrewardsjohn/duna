import { describe, expect, it } from "vitest";
import { placeInput, placeProblems, type PlaceDraft } from "./place-model";

const draft: PlaceDraft = {
  locationKind: "public-location",
  environment: "outdoor",
  name: " Hermosa Beach Pier ",
  capacity: 40.4,
  timezone: "America/Los_Angeles",
  description: " ",
  address: {
    addressLine1: "1 Pier Ave",
    locality: "Hermosa Beach",
    administrativeArea: "CA",
    postalCode: "90254",
    countryCode: "US",
    latitude: 33.86,
    longitude: -118.4,
  },
  heroImageUrl: "",
  amenities: ["parking-free"],
  temporary: false,
};

describe("place form", () => {
  it("saves a complete place", () => {
    expect(placeProblems(draft)).toEqual({});
    expect(placeInput(draft)).toMatchObject({
      name: "Hermosa Beach Pier",
      capacity: 40,
      description: undefined,
      heroImageUrl: undefined,
      amenities: ["parking-free"],
      locality: "Hermosa Beach",
      latitude: 33.86,
    });
  });

  it("names what is missing", () => {
    const problems = placeProblems({
      ...draft,
      name: "A",
      timezone: "",
      capacity: -1,
      address: { addressLine1: "1 Pier Ave", countryCode: "US" },
    });
    expect(Object.keys(problems).sort()).toEqual([
      "address",
      "capacity",
      "name",
      "timezone",
    ]);
  });
});
