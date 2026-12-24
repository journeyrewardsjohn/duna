import { describe, expect, it } from "vitest";
import {
  emptyPlace,
  placePeople,
  placesComplete,
  placesToAttendees,
  SELF_KEY,
  setPlaceCount,
  setPlaceName,
  togglePlacePerson,
} from "./checkout-places";

const member = (
  id: string,
  extra: Partial<{
    role: "guardian" | "dependent";
    verified: boolean;
    canApproveSpending: boolean;
  }> = {},
) => ({
  person: { id, displayName: id.toUpperCase() },
  role: "dependent" as const,
  verified: true,
  canApproveSpending: true,
  ...extra,
});

const people = placePeople({
  self: { id: "ana", displayName: "Ana" },
  household: [member("mia"), member("leo")],
});

describe("checkout places", () => {
  it("offers the buyer and only the children they may book for", () => {
    expect(
      placePeople({
        self: { id: "ana", displayName: "Ana" },
        household: [
          member("mia"),
          member("ben", { role: "guardian" }),
          member("new", { verified: false }),
          member("view", { canApproveSpending: false }),
        ],
      }).map((person) => person.personId),
    ).toEqual(["ana", "mia"]);
  });

  it("carries each person's photo, and leaves it out when there is none", () => {
    const [ana, mia, leo] = placePeople({
      self: { id: "ana", displayName: "Ana", avatarUrl: "https://x.test/ana" },
      household: [
        {
          ...member("mia"),
          person: {
            id: "mia",
            displayName: "Mia",
            avatarUrl: "https://x.test/mia",
          },
        },
        member("leo"),
      ],
    });
    expect(ana?.avatarUrl).toBe("https://x.test/ana");
    expect(mia?.avatarUrl).toBe("https://x.test/mia");
    expect(leo).not.toHaveProperty("avatarUrl");
  });

  it("adds a family member on a new place, and a second tap clears it", () => {
    const both = togglePlacePerson([{ key: SELF_KEY, name: "" }], "mia", 4);
    expect(placesToAttendees(both, people)).toEqual([
      { personId: "ana" },
      { personId: "mia" },
    ]);
    // Only the child plays: the parent comes off, the child takes the place.
    const childOnly = togglePlacePerson(
      togglePlacePerson([{ key: SELF_KEY, name: "" }], SELF_KEY, 4),
      "mia",
      4,
    );
    expect(placesToAttendees(childOnly, people)).toEqual([{ personId: "mia" }]);
  });

  it("never goes past the places that are left", () => {
    const full = [{ key: SELF_KEY, name: "" }, { name: "Kai" }];
    expect(togglePlacePerson(full, "mia", 2)).toBe(full);
  });

  it("takes away empty places before named ones", () => {
    const places = [{ name: "Kai" }, emptyPlace, { name: "Lani" }];
    expect(setPlaceCount(places, 2)).toEqual([
      { name: "Kai" },
      { name: "Lani" },
    ]);
    expect(setPlaceCount([{ name: "Kai" }], 0)).toHaveLength(1);
    expect(setPlaceCount([{ name: "Kai" }], 3)).toHaveLength(3);
  });

  it("is complete only when required places are all named", () => {
    const places = setPlaceName([emptyPlace, emptyPlace], 0, "Kai");
    expect(placesComplete(places, "optional")).toBe(true);
    expect(placesComplete(places, "required")).toBe(false);
    expect(placesComplete(setPlaceName(places, 1, "  "), "required")).toBe(
      false,
    );
    expect(placesComplete(setPlaceName(places, 1, "Lani"), "required")).toBe(
      true,
    );
  });

  it("keeps a signed-out buyer's own place until they sign in", () => {
    const places = [{ key: SELF_KEY, name: "" }];
    expect(placesComplete(places, "required")).toBe(true);
    expect(placesToAttendees(places, placePeople({}))).toEqual([{}]);
    expect(placesToAttendees(places, people)).toEqual([{ personId: "ana" }]);
  });
});
